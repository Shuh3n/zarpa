//! Sending files to another Zarpa PC: plans the files, runs the job in the background and
//! reports progress to the window.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;
use zarpa_client::{SendError, Sender};

/// Tauri event with every [`SendEvent`].
pub const SEND_EVENT: &str = "send-progress";

/// Why a pairing or a send failed, as the UI words it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SendFailure {
    /// The other PC does not know this one: ask for its PIN again.
    Unpaired,
    NotAccepted,
    DiskFull,
    Rejected {
        detail: String,
    },
    BadPin,
    #[serde(rename_all = "camelCase")]
    TooManyAttempts {
        retry_after: u64,
    },
    /// Unreachable, a local file problem or an unexpected reply.
    Network {
        detail: String,
    },
}

impl From<&SendError> for SendFailure {
    fn from(err: &SendError) -> Self {
        match err {
            SendError::Unpaired => Self::Unpaired,
            SendError::BadPin => Self::BadPin,
            SendError::NotAccepted => Self::NotAccepted,
            SendError::DiskFull => Self::DiskFull,
            SendError::Rejected(detail) => Self::Rejected {
                detail: detail.clone(),
            },
            SendError::TooManyAttempts { retry_after } => Self::TooManyAttempts {
                retry_after: retry_after.as_secs(),
            },
            SendError::Cancelled | SendError::Io(_) | SendError::Http(_) | SendError::GaveUp(_) => {
                Self::Network {
                    detail: err.to_string(),
                }
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SendState {
    Sending,
    Done,
    Skipped,
    Failed,
    Finished,
    Cancelled,
}

/// Per-file progress (`file` set) or the end of a job (`file` unset).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendEvent {
    pub job_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sent: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    pub state: SendState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<SendFailure>,
}

/// The jobs running now, so they can be cancelled.
#[derive(Default)]
pub struct Jobs {
    next: AtomicU64,
    running: Mutex<HashMap<String, CancellationToken>>,
}

impl Jobs {
    /// Registers a new job and returns its id and cancellation token.
    pub fn create(&self) -> (String, CancellationToken) {
        let id = format!("job-{}", self.next.fetch_add(1, Ordering::Relaxed) + 1);
        let cancel = CancellationToken::new();
        self.lock().insert(id.clone(), cancel.clone());
        (id, cancel)
    }

    pub fn finish(&self, id: &str) {
        self.lock().remove(id);
    }

    /// `false` when the job is unknown or already over.
    pub fn cancel(&self, id: &str) -> bool {
        match self.lock().get(id) {
            Some(token) => {
                token.cancel();
                true
            }
            None => false,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, CancellationToken>> {
        self.running.lock().unwrap_or_else(|p| p.into_inner())
    }
}

/// Files and folders as `(local path, name on the receiver)`: a folder keeps its structure,
/// a file goes by its own name.
pub fn plan(paths: &[String]) -> std::io::Result<Vec<(PathBuf, String)>> {
    let mut files = Vec::new();
    for path in paths {
        let path = PathBuf::from(path);
        if path.is_dir() {
            files.extend(zarpa_client::plan_folder(&path)?);
        } else {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .ok_or_else(|| std::io::Error::other("the path has no file name"))?;
            std::fs::metadata(&path)?;
            files.push((path, name));
        }
    }
    Ok(files)
}

/// Sends `files` in order, reporting to the window. Returns the error that makes the saved
/// token useless (`Unpaired`), so the caller can drop it.
pub async fn run(
    app: AppHandle,
    job_id: String,
    sender: Sender,
    files: Vec<(PathBuf, String)>,
    cancel: CancellationToken,
) -> bool {
    let total = files.len();
    let mut unpaired = false;
    let mut failed_any = false;
    let mut end: Option<SendEvent> = None;
    for (index, (local, name)) in files.iter().enumerate() {
        let event =
            |sent: u64, size: u64, state: SendState, error: Option<SendFailure>| SendEvent {
                job_id: job_id.clone(),
                file: Some(name.clone()),
                index: Some(index),
                total: Some(total),
                sent: Some(sent),
                size: Some(size),
                state,
                error,
            };
        let size = std::fs::metadata(local).map_or(0, |m| m.len());
        let _ = app.emit(SEND_EVENT, event(0, size, SendState::Sending, None));
        let progress = |p: zarpa_client::Progress| {
            let _ = app.emit(SEND_EVENT, event(p.sent, p.size, SendState::Sending, None));
        };
        match sender.send_file(local, name, progress, &cancel).await {
            Ok(sent) => {
                let state = if sent.skipped {
                    SendState::Skipped
                } else {
                    SendState::Done
                };
                let _ = app.emit(SEND_EVENT, event(size, size, state, None));
            }
            Err(SendError::Cancelled) => break,
            Err(err) => {
                failed_any = true;
                let failure = SendFailure::from(&err);
                let _ = app.emit(
                    SEND_EVENT,
                    event(0, size, SendState::Failed, Some(failure.clone())),
                );
                // These end the batch: the next file would fail the same way.
                if matches!(err, SendError::Unpaired | SendError::NotAccepted) {
                    unpaired = matches!(err, SendError::Unpaired);
                    end = Some(finish_event(&job_id, SendState::Failed, Some(failure)));
                    break;
                }
            }
        }
    }
    let end = end.unwrap_or_else(|| {
        let state = if cancel.is_cancelled() {
            SendState::Cancelled
        } else if failed_any {
            SendState::Failed
        } else {
            SendState::Finished
        };
        finish_event(&job_id, state, None)
    });
    let _ = app.emit(SEND_EVENT, end);
    unpaired
}

fn finish_event(job_id: &str, state: SendState, error: Option<SendFailure>) -> SendEvent {
    SendEvent {
        job_id: job_id.to_string(),
        file: None,
        index: None,
        total: None,
        sent: None,
        size: None,
        state,
        error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn errors_map_to_codes_the_ui_knows() {
        let kind = |e: SendError| serde_json::to_value(SendFailure::from(&e)).unwrap();
        assert_eq!(kind(SendError::Unpaired)["kind"], "unpaired");
        assert_eq!(kind(SendError::NotAccepted)["kind"], "notAccepted");
        assert_eq!(kind(SendError::DiskFull)["kind"], "diskFull");
        assert_eq!(kind(SendError::BadPin)["kind"], "badPin");
        assert_eq!(kind(SendError::Rejected("x".into()))["kind"], "rejected");
        assert_eq!(kind(SendError::Http("boom".into()))["kind"], "network");
        let limited = kind(SendError::TooManyAttempts {
            retry_after: Duration::from_secs(30),
        });
        assert_eq!(limited["kind"], "tooManyAttempts");
        assert_eq!(limited["retryAfter"], 30);
    }

    #[test]
    fn plan_keeps_folder_structure_and_file_names() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("pics");
        std::fs::create_dir_all(folder.join("sub")).unwrap();
        std::fs::write(folder.join("a.jpg"), "a").unwrap();
        std::fs::write(folder.join("sub").join("b.jpg"), "b").unwrap();
        let single = dir.path().join("notes.txt");
        std::fs::write(&single, "n").unwrap();
        let planned = plan(&[folder.display().to_string(), single.display().to_string()]).unwrap();
        let names: Vec<_> = planned.iter().map(|(_, n)| n.as_str()).collect();
        assert_eq!(names, ["pics/a.jpg", "pics/sub/b.jpg", "notes.txt"]);
    }

    #[test]
    fn plan_fails_for_a_missing_file() {
        assert!(plan(&["Z:\\definitely\\missing.bin".into()]).is_err());
    }

    #[test]
    fn jobs_can_be_cancelled_until_they_finish() {
        let jobs = Jobs::default();
        let (id, token) = jobs.create();
        let (other, _) = jobs.create();
        assert_ne!(id, other);
        assert!(jobs.cancel(&id));
        assert!(token.is_cancelled());
        jobs.finish(&id);
        assert!(!jobs.cancel(&id));
    }
}
