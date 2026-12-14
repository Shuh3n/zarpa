//! Phone to phone: a paired phone sends a file to another paired phone through the PC.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use axum::extract::{Query, Request, State};
use axum::http::StatusCode;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use serde::{Deserialize, Serialize};
use tokio::runtime::Handle;

use crate::auth::{Access, Device, json_error};
use crate::outbox::{self, Outbox};

/// A validated relay request: who sends and which paired device gets the file.
#[derive(Clone)]
pub(crate) struct Relay {
    to: String,
    from: String,
    from_id: String,
}

/// Which paired device uploaded each received file. Only the device that uploaded a file may
/// relay it later without sending its bytes again.
#[derive(Clone, Default)]
pub(crate) struct Uploaders(Arc<Mutex<HashMap<PathBuf, String>>>);

impl Uploaders {
    pub(crate) fn record(&self, saved: PathBuf, device_id: &str) {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        map.insert(saved, device_id.to_string());
    }

    fn by(&self, saved: &Path) -> Option<String> {
        let map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        map.get(saved).cloned()
    }
}

impl Relay {
    /// Whether this sender is the device that uploaded `saved`.
    pub(crate) fn uploaded(&self, uploaders: &Uploaders, saved: &Path) -> bool {
        uploaders.by(saved).as_deref() == Some(self.from_id.as_str())
    }

    /// Offers the saved file to the target, unless it was revoked while uploading.
    pub(crate) fn offer(&self, access: &Access, outbox: &Outbox, saved: PathBuf) {
        if access.devices().iter().any(|d| d.id == self.to) {
            // The upload itself succeeded and is saved; the offer is best effort.
            let _ = outbox.add_for(saved, &self.to, &self.from);
        }
    }
}

#[derive(Deserialize)]
struct ToQuery {
    to: Option<String>,
}

/// Middleware for status and chunk uploads: a `to` device must be another paired device and
/// the sender must be paired too. Refused before the PC is asked or anything is written.
pub(crate) async fn require_target(
    State(access): State<Access>,
    mut request: Request,
    next: Next,
) -> Response {
    let to = match Query::<ToQuery>::try_from_uri(request.uri()) {
        Ok(q) => q.0.to,
        // A `to` the query cannot be read with (it is repeated, say) is refused, not ignored.
        Err(_) if has_to(request.uri().query()) => {
            return json_error(StatusCode::BAD_REQUEST, "unknownDevice");
        }
        Err(_) => None,
    };
    let Some(to) = to else {
        return next.run(request).await;
    };
    let sender = request.extensions().get::<Device>().cloned();
    let target = access.devices().into_iter().find(|d| d.id == to);
    match (sender, target) {
        (Some(sender), Some(target)) if sender.id != target.id => {
            request.extensions_mut().insert(Relay {
                to: target.id,
                from: sender.name,
                from_id: sender.id,
            });
            next.run(request).await
        }
        _ => json_error(StatusCode::BAD_REQUEST, "unknownDevice"),
    }
}

/// Whether the raw query names a `to` parameter at all.
fn has_to(query: Option<&str>) -> bool {
    query
        .unwrap_or_default()
        .split('&')
        .any(|pair| pair == "to" || pair.starts_with("to="))
}

#[derive(Serialize)]
struct DeviceBody {
    id: String,
    name: String,
}

/// `GET /api/devices`: the other paired devices. Empty for a caller that is not paired.
pub(crate) async fn devices(
    State(access): State<Access>,
    caller: Option<Extension<Device>>,
) -> Response {
    let Some(Extension(caller)) = caller else {
        return Json(Vec::<DeviceBody>::new()).into_response();
    };
    let others: Vec<DeviceBody> = access
        .devices()
        .into_iter()
        .filter(|d| d.id != caller.id)
        .map(|d| DeviceBody {
            id: d.id,
            name: d.name,
        })
        .collect();
    Json(others).into_response()
}

/// Removes relayed items whenever their target device is revoked.
pub(crate) fn spawn_pruning(access: &Access, outbox: &Outbox) {
    // Without a runtime (plain construction in sync code) the handlers still prune on read.
    let Ok(handle) = Handle::try_current() else {
        return;
    };
    let (access, outbox) = (access.clone(), outbox.clone());
    let mut changes = access.changes();
    handle.spawn(async move {
        while changes.changed().await.is_ok() {
            outbox::prune(&outbox, &access);
        }
    });
}
