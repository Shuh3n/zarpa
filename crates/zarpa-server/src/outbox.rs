//! Files the PC offers to paired phones, served with resumable `Range` downloads.

use std::io::SeekFrom;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use axum::Extension;
use axum::Json;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::sync::watch;

use crate::api::error;
use crate::auth::{Access, Device};

/// An offered file as clients see it. The local path is never part of it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxItem {
    pub id: String,
    pub name: String,
    pub size: u64,
    /// Set on a file relayed from a phone: the only device that may see it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub for_device: Option<String>,
    /// Set on a relayed file: the name of the phone that sent it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
}

struct Entry {
    item: OutboxItem,
    path: PathBuf,
}

/// The files the PC offers, in memory. Cheap to clone.
#[derive(Clone)]
pub struct Outbox {
    entries: Arc<Mutex<Vec<Entry>>>,
    changed: Arc<watch::Sender<()>>,
}

impl Default for Outbox {
    fn default() -> Self {
        Self::new()
    }
}

impl Outbox {
    pub fn new() -> Self {
        Self {
            entries: Arc::new(Mutex::new(Vec::new())),
            changed: Arc::new(watch::channel(()).0),
        }
    }

    fn entries(&self) -> MutexGuard<'_, Vec<Entry>> {
        self.entries.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Offers the regular file at `path` to everyone, under a new random id.
    pub fn add(&self, path: PathBuf) -> std::io::Result<OutboxItem> {
        self.push(path, None, None)
    }

    /// Offers the regular file at `path` only to the device `to_device_id`, sent by `from_name`.
    pub fn add_for(
        &self,
        path: PathBuf,
        to_device_id: &str,
        from_name: &str,
    ) -> std::io::Result<OutboxItem> {
        self.push(
            path,
            Some(to_device_id.to_string()),
            Some(from_name.to_string()),
        )
    }

    fn push(
        &self,
        path: PathBuf,
        for_device: Option<String>,
        from: Option<String>,
    ) -> std::io::Result<OutboxItem> {
        let meta = std::fs::metadata(&path)?;
        if !meta.is_file() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "not a regular file",
            ));
        }
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "no file name"))?;
        let mut entries = self.entries();
        // A file relayed again to the same device is offered once.
        if for_device.is_some()
            && let Some(existing) = entries
                .iter()
                .find(|e| e.path == path && e.item.for_device == for_device)
        {
            return Ok(existing.item.clone());
        }
        let item = OutboxItem {
            id: random_id(),
            name,
            size: meta.len(),
            for_device,
            from,
        };
        entries.push(Entry {
            item: item.clone(),
            path,
        });
        drop(entries);
        self.changed.send_replace(());
        Ok(item)
    }

    /// Stops offering `id`. False if it was not offered.
    pub fn remove(&self, id: &str) -> bool {
        let removed = {
            let mut entries = self.entries();
            let before = entries.len();
            entries.retain(|e| e.item.id != id);
            entries.len() != before
        };
        if removed {
            self.changed.send_replace(());
        }
        removed
    }

    /// What is offered, in the order it was added.
    pub fn list(&self) -> Vec<OutboxItem> {
        self.entries().iter().map(|e| e.item.clone()).collect()
    }

    /// What `device_id` may see: items for everyone and items relayed to it. `None` is a
    /// caller that is not a paired device and sees only items for everyone.
    pub fn list_for(&self, device_id: Option<&str>) -> Vec<OutboxItem> {
        self.entries()
            .iter()
            .filter(|e| visible(&e.item, device_id))
            .map(|e| e.item.clone())
            .collect()
    }

    /// Drops relayed items whose target device is no longer in `paired`.
    pub(crate) fn retain_targets(&self, paired: &[String]) {
        let removed = {
            let mut entries = self.entries();
            let before = entries.len();
            entries.retain(|e| {
                e.item
                    .for_device
                    .as_ref()
                    .is_none_or(|d| paired.contains(d))
            });
            entries.len() != before
        };
        if removed {
            self.changed.send_replace(());
        }
    }

    /// Fires after every add or remove.
    pub fn changes(&self) -> watch::Receiver<()> {
        self.changed.subscribe()
    }

    fn find(&self, id: &str, device_id: Option<&str>) -> Option<(OutboxItem, PathBuf)> {
        self.entries()
            .iter()
            .find(|e| e.item.id == id && visible(&e.item, device_id))
            .map(|e| (e.item.clone(), e.path.clone()))
    }
}

fn visible(item: &OutboxItem, device_id: Option<&str>) -> bool {
    item.for_device
        .as_deref()
        .is_none_or(|target| Some(target) == device_id)
}

fn random_id() -> String {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("the OS random source is available");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Drops relayed items of devices that were revoked, so none outlives its target.
pub(crate) fn prune(outbox: &Outbox, access: &Access) {
    let paired: Vec<String> = access.devices().into_iter().map(|d| d.id).collect();
    outbox.retain_targets(&paired);
}

pub(crate) async fn list(
    State(outbox): State<Outbox>,
    State(access): State<Access>,
    device: Option<Extension<Device>>,
) -> Json<Vec<OutboxItem>> {
    prune(&outbox, &access);
    Json(outbox.list_for(device.as_ref().map(|d| d.id.as_str())))
}

/// A satisfiable byte range, both ends inclusive.
#[derive(Debug, PartialEq, Eq)]
enum Range {
    /// No usable `Range` header: send everything.
    Full,
    Bytes(u64, u64),
    Unsatisfiable,
}

/// Parses a single `bytes=` range. Malformed or multiple ranges are ignored (`Full`).
fn parse_range(value: Option<&HeaderValue>, size: u64) -> Range {
    let Some(spec) = value
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("bytes="))
    else {
        return Range::Full;
    };
    let Some((first, last)) = spec.trim().split_once('-') else {
        return Range::Full;
    };
    let digits = |s: &str| {
        (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse::<u64>().ok())
            .flatten()
    };
    match (digits(first), digits(last)) {
        (Some(a), Some(b)) if a > b => Range::Full,
        (Some(a), _) if a >= size => Range::Unsatisfiable,
        (Some(a), Some(b)) => Range::Bytes(a, b.min(size - 1)),
        (Some(a), None) if last.is_empty() => Range::Bytes(a, size - 1),
        (None, Some(n)) if first.is_empty() => {
            if n == 0 || size == 0 {
                Range::Unsatisfiable
            } else {
                Range::Bytes(size.saturating_sub(n), size - 1)
            }
        }
        _ => Range::Full,
    }
}

/// `filename*=UTF-8''...` per RFC 5987: everything but unreserved bytes is percent-encoded.
fn content_disposition(name: &str) -> String {
    let mut out = String::from("attachment; filename*=UTF-8''");
    for b in name.bytes() {
        if b.is_ascii_alphanumeric() || b"!#$&+-.^_`|~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub(crate) async fn download(
    State(outbox): State<Outbox>,
    State(access): State<Access>,
    device: Option<Extension<Device>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let not_found = || error(StatusCode::NOT_FOUND, "notFound");
    prune(&outbox, &access);
    let Some((item, path)) = outbox.find(&id, device.as_ref().map(|d| d.id.as_str())) else {
        return not_found();
    };
    let Ok(mut file) = tokio::fs::File::open(&path).await else {
        return not_found();
    };
    // A file that changed size since it was offered would corrupt resumed downloads.
    match file.metadata().await {
        Ok(meta) if meta.is_file() && meta.len() == item.size => {}
        _ => return not_found(),
    }

    let (status, start, len, content_range) =
        match parse_range(headers.get(header::RANGE), item.size) {
            Range::Full => (StatusCode::OK, 0, item.size, None),
            Range::Bytes(a, b) => (
                StatusCode::PARTIAL_CONTENT,
                a,
                b - a + 1,
                Some(format!("bytes {a}-{b}/{}", item.size)),
            ),
            Range::Unsatisfiable => {
                return (
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    [(header::CONTENT_RANGE, format!("bytes */{}", item.size))],
                )
                    .into_response();
            }
        };
    if start > 0 && file.seek(SeekFrom::Start(start)).await.is_err() {
        return not_found();
    }

    let mut response = Response::new(Body::from_stream(file_stream(file, len)));
    *response.status_mut() = status;
    let h = response.headers_mut();
    h.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    h.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    h.insert(header::CONTENT_LENGTH, HeaderValue::from(len));
    if let Ok(v) = HeaderValue::from_str(&content_disposition(&item.name)) {
        h.insert(header::CONTENT_DISPOSITION, v);
    }
    if let Some(v) = content_range.and_then(|v| HeaderValue::from_str(&v).ok()) {
        h.insert(header::CONTENT_RANGE, v);
    }
    response
}

/// Streams `len` bytes from the file's current position in 64 KiB reads.
fn file_stream(
    file: tokio::fs::File,
    len: u64,
) -> impl futures_util::Stream<Item = std::io::Result<Vec<u8>>> {
    futures_util::stream::unfold((file, len), |(mut file, left)| async move {
        if left == 0 {
            return None;
        }
        let mut buf = vec![0u8; left.min(64 * 1024) as usize];
        match file.read(&mut buf).await {
            // The file shrank under us: fail the body so the client does not accept a short one.
            Ok(0) => Some((Err(std::io::ErrorKind::UnexpectedEof.into()), (file, 0))),
            Ok(n) => {
                buf.truncate(n);
                Some((Ok(buf), (file, left - n as u64)))
            }
            Err(err) => Some((Err(err), (file, 0))),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn range(v: &str, size: u64) -> Range {
        parse_range(Some(&HeaderValue::from_str(v).unwrap()), size)
    }

    #[test]
    fn parses_single_ranges() {
        assert_eq!(range("bytes=2-5", 10), Range::Bytes(2, 5));
        assert_eq!(range("bytes=5-", 10), Range::Bytes(5, 9));
        assert_eq!(range("bytes=-3", 10), Range::Bytes(7, 9));
        assert_eq!(range("bytes=-30", 10), Range::Bytes(0, 9));
        assert_eq!(range("bytes=10-", 10), Range::Unsatisfiable);
        assert_eq!(range("bytes=-0", 10), Range::Unsatisfiable);
        assert_eq!(range("bytes=0-", 0), Range::Unsatisfiable);
        assert_eq!(range("bytes=1-2,4-5", 10), Range::Full);
        assert_eq!(range("bytes=-", 10), Range::Full);
        assert_eq!(parse_range(None, 10), Range::Full);
    }
}
