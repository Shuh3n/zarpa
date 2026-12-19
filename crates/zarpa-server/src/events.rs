//! Live transfer events, published in process and over Server-Sent Events.

use std::convert::Infallible;
use std::path::PathBuf;

use axum::extract::State;
use axum::response::sse::{Event, KeepAlive, Sse};
use futures_util::Stream;
use futures_util::stream;
use serde::Serialize;
use tokio::sync::broadcast;

/// The paired device sending a file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Sender {
    pub id: String,
    pub name: String,
}

/// What a listener learns about an upload in progress. `from` is the paired device sending
/// it, or none when no PIN is required.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TransferEvent {
    /// Bytes saved so far. `name` is the sanitized relative path the client asked for.
    Progress {
        name: String,
        size: u64,
        received: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<Sender>,
    },
    /// The file is complete and saved at `path` (which may differ from `name` to avoid
    /// overwriting another file).
    Completed {
        name: String,
        size: u64,
        path: PathBuf,
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<Sender>,
    },
    /// The sender paused the upload; what arrived stays for when it resumes.
    Paused {
        name: String,
        size: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<Sender>,
    },
    /// The upload was cancelled, by the PC or by the sender, and what had arrived was deleted.
    Cancelled {
        name: String,
        size: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<Sender>,
    },
}

/// Events waiting for a slow listener before it starts missing old ones.
const BUFFER: usize = 1024;

/// Fan-out of [`TransferEvent`]s. Cheap to clone; every clone publishes to the same listeners.
#[derive(Clone, Debug)]
pub struct Events(broadcast::Sender<TransferEvent>);

impl Default for Events {
    fn default() -> Self {
        Self::new()
    }
}

impl Events {
    pub fn new() -> Self {
        Self(broadcast::channel(BUFFER).0)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<TransferEvent> {
        self.0.subscribe()
    }

    /// Publishing never fails: with nobody listening the event is simply dropped.
    pub(crate) fn publish(&self, event: TransferEvent) {
        let _ = self.0.send(event);
    }
}

/// `GET /api/events`: one JSON object per `data:` line. A listener that falls behind skips
/// the events it missed; the next progress event carries the current totals anyway.
pub(crate) async fn stream(
    State(events): State<Events>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let updates = stream::unfold(events.subscribe(), |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(event) => {
                    let data = Event::default().json_data(&event).unwrap_or_default();
                    return Some((Ok(data), rx));
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return None,
            }
        }
    });
    Sse::new(updates).keep_alive(KeepAlive::default())
}
