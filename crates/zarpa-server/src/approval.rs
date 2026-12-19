//! "Ask before receiving": a device waits for the PC to accept it before it may upload.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::{broadcast, watch};

/// How long a device waits for an answer before it counts as declined.
pub const ANSWER_TIMEOUT: Duration = Duration::from_secs(60);
/// An accepted device may keep sending until it has been quiet this long.
const IDLE: Duration = Duration::from_secs(5 * 60);

/// What the PC is asked, and when the question goes away.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ApprovalEvent {
    /// `from` wants to send files, starting with `file` of `size` bytes. An empty `file`
    /// means it asks to connect, before picking any.
    Requested {
        id: String,
        from: String,
        file: String,
        size: u64,
    },
    /// Answered, timed out, or no longer needed.
    Resolved { id: String, accepted: bool },
}

/// A question waiting for the PC, as the UI shows it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct IncomingRequest {
    pub id: String,
    pub from: String,
    pub file: String,
    pub size: u64,
    /// The paired device asking, so the PC can always allow it; none without a PIN.
    #[serde(rename = "deviceId", skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
}

struct Pending {
    request: IncomingRequest,
    /// The device asking: its paired id, or its address.
    key: String,
    answer: watch::Sender<Option<bool>>,
    /// Requests still waiting on this question; it closes when the last one hangs up.
    waiters: usize,
}

struct State {
    enabled: bool,
    /// Accepted devices and when they last sent something.
    accepted: HashMap<String, Instant>,
    /// Open questions by id.
    pending: HashMap<String, Pending>,
    next_id: u64,
}

/// Shared approval state. Cheap to clone.
#[derive(Clone)]
pub struct Approvals {
    state: Arc<Mutex<State>>,
    events: broadcast::Sender<ApprovalEvent>,
    timeout: Duration,
}

impl Default for Approvals {
    fn default() -> Self {
        Self::with_timeout(ANSWER_TIMEOUT)
    }
}

impl Approvals {
    /// Off until [`Approvals::set_enabled`]; devices wait at most `timeout` for an answer.
    pub fn with_timeout(timeout: Duration) -> Self {
        let state = State {
            enabled: false,
            accepted: HashMap::new(),
            pending: HashMap::new(),
            next_id: 1,
        };
        Self {
            state: Arc::new(Mutex::new(state)),
            events: broadcast::channel(64).0,
            timeout,
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn subscribe(&self) -> broadcast::Receiver<ApprovalEvent> {
        self.events.subscribe()
    }

    pub fn enabled(&self) -> bool {
        self.state().enabled
    }

    /// Turning it off lets every waiting device in.
    pub fn set_enabled(&self, enabled: bool) {
        let open: Vec<String> = {
            let mut state = self.state();
            state.enabled = enabled;
            if enabled {
                Vec::new()
            } else {
                state.accepted.clear();
                state.pending.keys().cloned().collect()
            }
        };
        // Waiting devices go ahead, but that is not an acceptance: switching it back on
        // asks them again.
        for id in open {
            self.resolve(&id, true, false);
        }
    }

    /// Open questions, oldest first.
    pub fn pending(&self) -> Vec<IncomingRequest> {
        let mut list: Vec<(u64, IncomingRequest)> = self
            .state()
            .pending
            .values()
            .map(|p| (p.request.id.parse().unwrap_or(0), p.request.clone()))
            .collect();
        list.sort_by_key(|(n, _)| *n);
        list.into_iter().map(|(_, r)| r).collect()
    }

    /// Answers question `id`. False if it is no longer open.
    pub fn answer(&self, id: &str, accept: bool) -> bool {
        self.resolve(id, accept, true)
    }

    /// Closes question `id` with `accept`; `remember` records the device as accepted.
    fn resolve(&self, id: &str, accept: bool, remember: bool) -> bool {
        let Some(pending) = ({
            let mut state = self.state();
            let pending = state.pending.remove(id);
            if let Some(p) = &pending
                && accept
                && remember
            {
                state.accepted.insert(p.key.clone(), Instant::now());
            }
            pending
        }) else {
            return false;
        };
        pending.answer.send_replace(Some(accept));
        let _ = self.events.send(ApprovalEvent::Resolved {
            id: id.to_string(),
            accepted: accept,
        });
        true
    }

    /// Whether `key` may upload now, without asking. Keeps an accepted device fresh.
    pub(crate) fn allowed(&self, key: &str) -> bool {
        let mut state = self.state();
        if !state.enabled {
            return true;
        }
        match state.accepted.get_mut(key) {
            Some(seen) if seen.elapsed() < IDLE => {
                *seen = Instant::now();
                true
            }
            _ => false,
        }
    }

    /// Asks the PC about `key` (unless already accepted) and waits for the answer.
    /// Parallel requests from one device share one question.
    pub(crate) async fn ask(&self, key: &str, from: &str, file: &str, size: u64) -> bool {
        if self.allowed(key) {
            return true;
        }
        let (id, mut answer) = {
            let mut state = self.state();
            if let Some(p) = state.pending.values_mut().find(|p| p.key == key) {
                p.waiters += 1;
                (p.request.id.clone(), p.answer.subscribe())
            } else {
                let id = state.next_id.to_string();
                state.next_id += 1;
                let request = IncomingRequest {
                    id: id.clone(),
                    from: from.to_string(),
                    file: file.to_string(),
                    size,
                    device_id: key
                        .strip_prefix(crate::auth::DEVICE_KEY)
                        .map(str::to_string),
                };
                let (sender, receiver) = watch::channel(None);
                state.pending.insert(
                    id.clone(),
                    Pending {
                        request: request.clone(),
                        key: key.to_string(),
                        answer: sender,
                        waiters: 1,
                    },
                );
                let _ = self.events.send(ApprovalEvent::Requested {
                    id: id.clone(),
                    from: request.from,
                    file: request.file,
                    size,
                });
                (id, receiver)
            }
        };
        // If this request is dropped (the device hung up), the guard lets the question go.
        let _waiter = Waiter {
            approvals: self,
            id: &id,
        };
        let decided = tokio::time::timeout(self.timeout, answer.wait_for(Option::is_some)).await;
        match decided {
            Ok(Ok(value)) => value.unwrap_or(false),
            _ => {
                // No answer in time: close the question so the PC stops showing it.
                self.answer(&id, false);
                false
            }
        }
    }
}

/// One request waiting on a question. Dropping the last one closes the question as declined.
struct Waiter<'a> {
    approvals: &'a Approvals,
    id: &'a str,
}

impl Drop for Waiter<'_> {
    fn drop(&mut self) {
        let last = {
            let mut state = self.approvals.state();
            match state.pending.get_mut(self.id) {
                Some(p) => {
                    p.waiters -= 1;
                    p.waiters == 0
                }
                None => false,
            }
        };
        if last {
            self.approvals.resolve(self.id, false, false);
        }
    }
}
