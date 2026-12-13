//! HTTP client adapter for Zarpa: pairs with another PC and sends files with resumable chunks.
//!
//! The protocol is the one the phone page uses: ask `/api/status` where the receiver is, then
//! `PUT /api/chunk` 8 MiB slices from that offset, asking `/api/status` again after any error.
//! Transient failures (connection refused or reset, timeouts, 5xx) are retried with backoff and the
//! transfer resumes from the receiver's offset; fatal ones (see [`SendError`]) return at once.
//!
//! Timeouts: connecting is limited to 10 s, `pair` to 15 s and `status` to 90 s (the receiver may
//! hold it up to 60 s while its user answers "ask before receiving"). A chunk has no overall limit,
//! so slow links work; instead it fails after 60 s without any network activity.

mod error;
mod plan;
mod sender;

pub use error::SendError;
pub use plan::plan_folder;
pub use sender::{Progress, RetryPolicy, Sender, Sent, pair};
