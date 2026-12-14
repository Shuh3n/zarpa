use std::io;
use std::time::Duration;

/// Why a pairing or a send stopped.
#[derive(Debug, thiserror::Error)]
pub enum SendError {
    /// The receiver does not know this token (never paired, or it was revoked): ask for the PIN again.
    #[error("this PC is not paired with the receiver")]
    Unpaired,
    #[error("the PIN is wrong")]
    BadPin,
    /// The receiver's user declined (or never answered) "ask before receiving".
    #[error("the receiver did not accept the transfer")]
    NotAccepted,
    #[error("the receiver has no room for this file")]
    DiskFull,
    /// The receiver refused the request itself (bad name, bad offset, body too large...).
    #[error("the receiver rejected the request: {0}")]
    Rejected(String),
    #[error("too many wrong PINs, try again in {retry_after:?}")]
    TooManyAttempts { retry_after: Duration },
    #[error("cancelled")]
    Cancelled,
    #[error("local file error: {0}")]
    Io(#[from] io::Error),
    /// A request that cannot succeed by retrying (bad address, unexpected reply).
    #[error("{0}")]
    Http(String),
    /// Only with a `give_up_after` policy: the receiver stayed unreachable for too long.
    #[error("gave up after the receiver stayed unreachable: {0}")]
    GaveUp(String),
}

/// Internal: what one request attempt can end in.
pub(crate) enum Failure {
    Fatal(SendError),
    /// Worth retrying after a pause; carries the reason.
    Retry(String),
}

impl From<SendError> for Failure {
    fn from(err: SendError) -> Self {
        Self::Fatal(err)
    }
}

impl From<io::Error> for Failure {
    fn from(err: io::Error) -> Self {
        Self::Fatal(err.into())
    }
}

impl From<reqwest::Error> for Failure {
    fn from(err: reqwest::Error) -> Self {
        if err.is_builder() {
            Self::Fatal(SendError::Http(err.to_string()))
        } else {
            Self::Retry(err.to_string())
        }
    }
}
