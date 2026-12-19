//! Sending files to another Zarpa PC: plans the files, runs the job in the background and
//! reports progress to the window.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;
use zarpa_client::{SendError, Sender};

use crate::peers::Target;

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
    /// The job stopped on request and can be resumed; what arrived stays on the receiver.
    Paused,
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

/// One send: where to, and what. `next` is the file it is on or starts from.
#[derive(Clone)]
pub struct Job {
    pub id: String,
    pub target: Target,
    pub sender: Arc<Sender>,
    pub files: Arc<Vec<(PathBuf, String)>>,
    pub next: usize,
}

impl Job {
    /// The file `next` points at, with its size, if any is left.
    fn current(&self) -> Option<(&str, u64)> {
        let (local, name) = self.files.get(self.next)?;
        Some((name, std::fs::metadata(local).map_or(0, |m| m.len())))
    }

    /// Deletes what the receiver has of the file this job stopped on. Best effort: a receiver
    /// that cannot be reached keeps it until the same file is sent again.
    pub async fn withdraw_current(&self) {
        if let Some((name, size)) = self.current()
            && let Err(err) = self.sender.withdraw(name, size).await
        {
            eprintln!("Zarpa could not withdraw {name}: {err}");
        }
    }
}

/// How a running job is told to stop. A pause keeps what arrived; a cancel deletes it.
#[derive(Clone, Default)]
pub struct Control {
    stop: CancellationToken,
    pause: Arc<AtomicBool>,
}

impl Control {
    fn paused(&self) -> bool {
        self.pause.load(Ordering::SeqCst)
    }
}

/// The jobs running now, and the paused ones, so they can be paused, resumed or cancelled.
#[derive(Default)]
pub struct Jobs {
    next: AtomicU64,
    inner: Mutex<JobsInner>,
}

#[derive(Default)]
struct JobsInner {
    running: HashMap<String, Control>,
    paused: HashMap<String, Job>,
}

/// What [`Jobs::cancel`] found.
pub enum Cancelled {
    /// It was running: it stops and cleans up by itself.
    Running,
    /// It was paused: the caller withdraws what arrived and reports the end.
    Paused(Job),
    Unknown,
}

impl Jobs {
    pub fn new_id(&self) -> String {
        format!("job-{}", self.next.fetch_add(1, Ordering::Relaxed) + 1)
    }

    /// Marks `id` as running and returns how to stop it.
    pub fn start(&self, id: &str) -> Control {
        let control = Control::default();
        self.lock().running.insert(id.to_string(), control.clone());
        control
    }

    /// The job stopped running; a paused one is kept to resume.
    pub fn stopped(&self, id: &str, paused: Option<Job>) {
        let mut inner = self.lock();
        inner.running.remove(id);
        if let Some(job) = paused {
            inner.paused.insert(id.to_string(), job);
        }
    }

    /// `false` when the job is not running.
    pub fn pause(&self, id: &str) -> bool {
        match self.lock().running.get(id) {
            Some(control) => {
                control.pause.store(true, Ordering::SeqCst);
                control.stop.cancel();
                true
            }
            None => false,
        }
    }

    /// The paused job to run again, if `id` is one.
    pub fn take_paused(&self, id: &str) -> Option<Job> {
        self.lock().paused.remove(id)
    }

    pub fn cancel(&self, id: &str) -> Cancelled {
        let mut inner = self.lock();
        if let Some(control) = inner.running.get(id) {
            control.stop.cancel();
            return Cancelled::Running;
        }
        match inner.paused.remove(id) {
            Some(job) => Cancelled::Paused(job),
            None => Cancelled::Unknown,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, JobsInner> {
        self.inner.lock().unwrap_or_else(|p| p.into_inner())
    }
}

/// How [`run`] ended.
pub enum Outcome {
    /// Finished, failed or cancelled. `unpaired`: the saved token is useless, drop it.
    Ended { unpaired: bool },
    /// Paused on request: run the job again to resume.
    Paused(Job),
}

/// A picked file or folder with what sending it means.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Measured {
    pub path: String,
    pub name: String,
    /// Total bytes; a folder adds up its files.
    pub size: u64,
    pub files: usize,
}

/// Size and file count of each of `paths`, before sending them.
pub fn measure(paths: &[String]) -> std::io::Result<Vec<Measured>> {
    paths
        .iter()
        .map(|path| {
            let files = plan(std::slice::from_ref(path))?;
            let mut size = 0;
            for (local, _) in &files {
                size += std::fs::metadata(local)?.len();
            }
            let name = PathBuf::from(path)
                .file_name()
                .map_or_else(|| path.clone(), |n| n.to_string_lossy().into_owned());
            Ok(Measured {
                path: path.clone(),
                name,
                size,
                files: files.len(),
            })
        })
        .collect()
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

/// Sends the job's files in order from `job.next`, reporting to the window, until they are
/// done or `control` stops it.
pub async fn run(app: &AppHandle, mut job: Job, control: &Control) -> Outcome {
    let (job_id, sender, files) = (
        job.id.clone(),
        Arc::clone(&job.sender),
        Arc::clone(&job.files),
    );
    let cancel = &control.stop;
    let total = files.len();
    let mut unpaired = false;
    let mut failed_any = false;
    let mut end: Option<SendEvent> = None;
    for (index, (local, name)) in files.iter().enumerate().skip(job.next) {
        job.next = index;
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
        match sender.send_file(local, name, progress, cancel).await {
            Ok(sent) => {
                let state = if sent.skipped {
                    SendState::Skipped
                } else {
                    SendState::Done
                };
                let _ = app.emit(SEND_EVENT, event(size, size, state, None));
            }
            Err(SendError::Cancelled) if control.paused() => {
                if let Err(err) = sender.notify_paused(name, size).await {
                    eprintln!("Zarpa could not tell the receiver {name} is paused: {err}");
                }
                let _ = app.emit(SEND_EVENT, finish_event(&job_id, SendState::Paused, None));
                return Outcome::Paused(job);
            }
            Err(SendError::Cancelled) => {
                job.withdraw_current().await;
                break;
            }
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
    Outcome::Ended { unpaired }
}

pub fn finish_event(job_id: &str, state: SendState, error: Option<SendFailure>) -> SendEvent {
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
    fn measure_adds_up_a_folder_and_counts_its_files() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("pics");
        std::fs::create_dir_all(folder.join("sub")).unwrap();
        std::fs::write(folder.join("a.jpg"), "abc").unwrap();
        std::fs::write(folder.join("sub").join("b.jpg"), "de").unwrap();
        let single = dir.path().join("notes.txt");
        std::fs::write(&single, "n").unwrap();
        let (folder, single) = (folder.display().to_string(), single.display().to_string());
        let measured = measure(&[folder.clone(), single.clone()]).unwrap();
        assert_eq!(
            measured,
            [
                Measured {
                    path: folder,
                    name: "pics".into(),
                    size: 5,
                    files: 2
                },
                Measured {
                    path: single,
                    name: "notes.txt".into(),
                    size: 1,
                    files: 1
                },
            ]
        );
        assert!(measure(&["Z:\\definitely\\missing.bin".into()]).is_err());
    }

    #[test]
    fn plan_fails_for_a_missing_file() {
        assert!(plan(&["Z:\\definitely\\missing.bin".into()]).is_err());
    }

    fn job(id: &str) -> Job {
        Job {
            id: id.into(),
            target: Target {
                peer_id: None,
                address: "127.0.0.1".into(),
                port: 1,
            },
            sender: Arc::new(Sender::new("http://127.0.0.1:1", "t")),
            files: Arc::new(Vec::new()),
            next: 0,
        }
    }

    #[test]
    fn jobs_can_be_cancelled_until_they_finish() {
        let jobs = Jobs::default();
        let (id, other) = (jobs.new_id(), jobs.new_id());
        assert_ne!(id, other);
        let control = jobs.start(&id);
        assert!(matches!(jobs.cancel(&id), Cancelled::Running));
        assert!(control.stop.is_cancelled());
        assert!(!control.paused());
        jobs.stopped(&id, None);
        assert!(matches!(jobs.cancel(&id), Cancelled::Unknown));
    }

    #[test]
    fn a_paused_job_is_kept_to_resume_or_cancel() {
        let jobs = Jobs::default();
        let id = jobs.new_id();
        let control = jobs.start(&id);
        assert!(jobs.pause(&id));
        assert!(control.stop.is_cancelled() && control.paused());
        jobs.stopped(&id, Some(job(&id)));
        assert!(!jobs.pause(&id), "a paused job is not running");

        assert!(jobs.take_paused(&id).is_some());
        assert!(jobs.take_paused(&id).is_none());

        jobs.stopped(&id, Some(job(&id)));
        assert!(matches!(jobs.cancel(&id), Cancelled::Paused(_)));
        assert!(jobs.take_paused(&id).is_none());
    }
}
