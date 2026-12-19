//! Which paired devices have the phone page open, which uploads are running, and the PC's
//! requests to cancel them.

use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use axum::Extension;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use futures_util::{StreamExt, stream};
use serde::Serialize;
use tokio::sync::{broadcast, watch};

use crate::auth::{Access, Device};

/// How long a cancelled upload keeps refusing the device's retries.
const CANCEL_TTL: Duration = Duration::from_secs(2 * 60);
/// Pings on the presence stream. A closed page is noticed within about this long.
const PRESENCE_PING: Duration = Duration::from_secs(5);

/// A device came or went.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum PresenceEvent {
    Online { device: String },
    Offline { device: String },
}

/// One upload: who sends it (empty when no PIN is required), its name and its size.
type UploadId = (String, String, u64);

struct Online {
    streams: usize,
    /// Set to true to close every presence stream of the device.
    kick: watch::Sender<bool>,
}

#[derive(Default)]
struct Inner {
    online: HashMap<String, Online>,
    /// Uploads being written now, with the signal that stops them.
    active: HashMap<UploadId, watch::Sender<bool>>,
    /// Uploads the PC cancelled, and when.
    cancelled: HashMap<UploadId, Instant>,
    /// Who sent the bytes of each unfinished upload, by name and size.
    parts: HashMap<(String, u64), String>,
}

/// Shared connection state. Cheap to clone.
#[derive(Clone)]
pub struct Connections {
    state: Arc<Mutex<Inner>>,
    events: broadcast::Sender<PresenceEvent>,
}

impl Default for Connections {
    fn default() -> Self {
        Self {
            state: Arc::default(),
            events: broadcast::channel(64).0,
        }
    }
}

fn upload_id(device: Option<&str>, name: &str, size: u64) -> UploadId {
    (
        device.unwrap_or_default().to_string(),
        name.to_string(),
        size,
    )
}

impl Connections {
    fn state(&self) -> MutexGuard<'_, Inner> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn subscribe(&self) -> broadcast::Receiver<PresenceEvent> {
        self.events.subscribe()
    }

    /// Ids of the devices that have the phone page open.
    pub fn online(&self) -> Vec<String> {
        let mut ids: Vec<String> = self.state().online.keys().cloned().collect();
        ids.sort();
        ids
    }

    /// Cancels the upload of `name` (`size` bytes) from `device`: a running chunk stops and
    /// the device's next requests for it are refused for a while.
    pub fn cancel(&self, device: Option<&str>, name: &str, size: u64) {
        let id = upload_id(device, name, size);
        let mut state = self.state();
        let now = Instant::now();
        state
            .cancelled
            .retain(|_, at| now.duration_since(*at) < CANCEL_TTL);
        if let Some(stop) = state.active.get(&id) {
            stop.send_replace(true);
        }
        state.cancelled.insert(id, now);
    }

    /// Stops every running upload of `device` and closes its presence streams.
    pub(crate) fn drop_device(&self, device: &str) {
        let state = self.state();
        for ((owner, _, _), stop) in &state.active {
            if owner == device {
                stop.send_replace(true);
            }
        }
        if let Some(online) = state.online.get(device) {
            online.kick.send_replace(true);
        }
    }

    /// Records that `device` sent part of `name` (`size` bytes).
    pub(crate) fn record_part(&self, device: Option<&str>, name: &str, size: u64) {
        self.state().parts.insert(
            (name.to_string(), size),
            device.unwrap_or_default().to_string(),
        );
    }

    /// The upload finished or was deleted.
    pub(crate) fn forget_part(&self, name: &str, size: u64) {
        self.state().parts.remove(&(name.to_string(), size));
    }

    /// Whether the unfinished upload of `name` was sent by `device`, so it may pause or
    /// withdraw it. Another device's upload, or one this server never saw, is not.
    pub(crate) fn owns_part(&self, device: Option<&str>, name: &str, size: u64) -> bool {
        self.state()
            .parts
            .get(&(name.to_string(), size))
            .is_some_and(|owner| owner == device.unwrap_or_default())
    }

    /// Whether the PC cancelled this upload recently.
    pub(crate) fn is_cancelled(&self, device: Option<&str>, name: &str, size: u64) -> bool {
        let id = upload_id(device, name, size);
        self.state()
            .cancelled
            .get(&id)
            .is_some_and(|at| at.elapsed() < CANCEL_TTL)
    }

    /// Registers a running upload; the receiver turns true when it must stop.
    pub(crate) fn start(&self, device: Option<&str>, name: &str, size: u64) -> RunningUpload {
        let id = upload_id(device, name, size);
        let (stop, stopped) = watch::channel(false);
        self.state().active.insert(id.clone(), stop);
        RunningUpload {
            connections: self.clone(),
            id,
            stopped,
        }
    }

    /// Counts one open page of `device` until the returned guard is dropped.
    fn join(&self, device: &str) -> (Presence, watch::Receiver<bool>) {
        let (kicked, first) = {
            let mut state = self.state();
            let online = state
                .online
                .entry(device.to_string())
                .or_insert_with(|| Online {
                    streams: 0,
                    kick: watch::channel(false).0,
                });
            online.streams += 1;
            (online.kick.subscribe(), online.streams == 1)
        };
        if first {
            let _ = self.events.send(PresenceEvent::Online {
                device: device.to_string(),
            });
        }
        let presence = Presence {
            connections: self.clone(),
            device: device.to_string(),
        };
        (presence, kicked)
    }
}

/// A running upload. Dropping it unregisters it.
pub(crate) struct RunningUpload {
    connections: Connections,
    id: UploadId,
    pub(crate) stopped: watch::Receiver<bool>,
}

impl Drop for RunningUpload {
    fn drop(&mut self) {
        self.connections.state().active.remove(&self.id);
    }
}

/// One open phone page. Dropping the last one of a device marks it offline.
struct Presence {
    connections: Connections,
    device: String,
}

impl Drop for Presence {
    fn drop(&mut self) {
        let last = {
            let mut state = self.connections.state();
            match state.online.get_mut(&self.device) {
                Some(online) => {
                    online.streams -= 1;
                    let last = online.streams == 0;
                    if last {
                        state.online.remove(&self.device);
                    }
                    last
                }
                None => false,
            }
        };
        if last {
            let _ = self.connections.events.send(PresenceEvent::Offline {
                device: self.device.clone(),
            });
        }
    }
}

/// `GET /api/presence`: held open while the phone page is open, so the PC knows the device is
/// connected. Sends nothing but pings; ends when the PC disconnects the device.
pub(crate) async fn presence(
    State(access): State<Access>,
    device: Option<Extension<Device>>,
) -> Response {
    let Some(Extension(device)) = device else {
        return StatusCode::NO_CONTENT.into_response();
    };
    let (guard, mut kicked) = access.connections().join(&device.id);
    let hello = stream::once(async { Ok::<Event, Infallible>(Event::default().comment("online")) });
    let held = stream::once(async move {
        let _ = kicked.wait_for(|k| *k).await;
        drop(guard);
    })
    .filter_map(|()| async { None::<Result<Event, Infallible>> });
    Sse::new(hello.chain(held))
        .keep_alive(KeepAlive::new().interval(PRESENCE_PING))
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_is_online_while_a_page_is_open() {
        let connections = Connections::default();
        let mut events = connections.subscribe();
        let (first, _) = connections.join("a");
        let (second, _) = connections.join("a");
        assert_eq!(connections.online(), vec!["a".to_string()]);
        drop(first);
        assert_eq!(connections.online(), vec!["a".to_string()]);
        drop(second);
        assert!(connections.online().is_empty());
        assert_eq!(
            events.try_recv().unwrap(),
            PresenceEvent::Online { device: "a".into() }
        );
        assert_eq!(
            events.try_recv().unwrap(),
            PresenceEvent::Offline { device: "a".into() }
        );
        assert!(events.try_recv().is_err());
    }

    #[test]
    fn cancel_stops_the_running_upload_and_is_remembered() {
        let connections = Connections::default();
        let upload = connections.start(Some("a"), "f.bin", 10);
        connections.cancel(Some("a"), "f.bin", 10);
        assert!(*upload.stopped.borrow());
        assert!(connections.is_cancelled(Some("a"), "f.bin", 10));
        assert!(!connections.is_cancelled(Some("b"), "f.bin", 10));
        assert!(!connections.is_cancelled(Some("a"), "f.bin", 11));
    }

    #[test]
    fn only_the_sender_owns_an_unfinished_upload() {
        let connections = Connections::default();
        assert!(!connections.owns_part(Some("a"), "f", 1));
        connections.record_part(Some("a"), "f", 1);
        assert!(connections.owns_part(Some("a"), "f", 1));
        assert!(!connections.owns_part(Some("b"), "f", 1));
        assert!(!connections.owns_part(None, "f", 1));
        assert!(!connections.owns_part(Some("a"), "f", 2));
        connections.forget_part("f", 1);
        assert!(!connections.owns_part(Some("a"), "f", 1));
    }

    #[test]
    fn dropping_a_device_stops_its_uploads_and_pages() {
        let connections = Connections::default();
        let mine = connections.start(Some("a"), "x", 1);
        let other = connections.start(Some("b"), "x", 1);
        let (_page, kicked) = connections.join("a");
        connections.drop_device("a");
        assert!(*mine.stopped.borrow());
        assert!(!*other.stopped.borrow());
        assert!(*kicked.borrow());
    }
}
