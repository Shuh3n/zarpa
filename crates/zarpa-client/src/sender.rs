use std::future::Future;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use reqwest::{Body, Client, Response, StatusCode, header};
use serde::Deserialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;
use tokio_util::sync::CancellationToken;

use crate::error::{Failure, SendError};

/// Bytes per `PUT /api/chunk`.
const CHUNK: u64 = 8 * 1024 * 1024;
const _: () = assert!(CHUNK <= zarpa_core::transfer::MAX_CHUNK_BYTES);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);
const PAIR_TIMEOUT: Duration = Duration::from_secs(15);
const STATUS_TIMEOUT: Duration = Duration::from_secs(90);

/// How a [`Sender`] waits after a transient failure.
#[derive(Debug, Clone, Copy)]
pub struct RetryPolicy {
    /// First pause; it doubles after each consecutive failure.
    pub initial_delay: Duration,
    pub max_delay: Duration,
    /// Stop with [`SendError::GaveUp`] after this long without any success. `None` retries until cancelled.
    pub give_up_after: Option<Duration>,
}

impl Default for RetryPolicy {
    /// 1 s doubling up to 15 s, never giving up: the user cancels.
    fn default() -> Self {
        Self {
            initial_delay: Duration::from_secs(1),
            max_delay: Duration::from_secs(15),
            give_up_after: None,
        }
    }
}

/// Confirmed progress of one file: bytes the receiver has stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub sent: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sent {
    /// The receiver already had the whole file, nothing was uploaded.
    pub skipped: bool,
}

#[derive(Deserialize)]
struct ProgressBody {
    offset: u64,
    complete: bool,
}

#[derive(Deserialize, Default)]
struct ErrorBody {
    error: Option<String>,
    #[serde(rename = "retryAfter")]
    retry_after: Option<u64>,
}

fn http_client() -> Client {
    // Zarpa talks plain HTTP on the LAN, but when another crate in the same build (the Tauri
    // updater) turns on reqwest's TLS without a crypto provider, building any client panics
    // unless a provider is installed. Installing one is a no-op if one is already there.
    // Same provider the updater installs; TLS is never used by this client, so the missing
    // post-quantum key exchange behind the deprecation does not matter here.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(IDLE_TIMEOUT)
        .build()
        .expect("the HTTP client configuration is valid")
}

fn trim_base(base_url: &str) -> String {
    base_url.trim_end_matches('/').to_string()
}

/// Percent-encodes a query value.
fn encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for b in value.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Pairs with the PC at `base_url` (like `http://192.168.1.5:8000`) using the PIN it shows, and
/// returns the token to build a [`Sender`] with.
pub async fn pair(base_url: &str, pin: &str, device_name: &str) -> Result<String, SendError> {
    #[derive(Deserialize)]
    struct Paired {
        token: String,
    }
    let url = format!("{}/api/pair", trim_base(base_url));
    let request = http_client()
        .post(url)
        .timeout(PAIR_TIMEOUT)
        .json(&serde_json::json!({ "pin": pin, "name": device_name }));
    let response = request
        .send()
        .await
        .map_err(|e| SendError::Http(e.to_string()))?;
    match response.status() {
        StatusCode::UNAUTHORIZED => Err(SendError::BadPin),
        StatusCode::TOO_MANY_REQUESTS => {
            let body: ErrorBody = response.json().await.unwrap_or_default();
            Err(SendError::TooManyAttempts {
                retry_after: Duration::from_secs(body.retry_after.unwrap_or(1)),
            })
        }
        status if status.is_success() => response
            .json::<Paired>()
            .await
            .map(|p| p.token)
            .map_err(|e| SendError::Http(e.to_string())),
        status => Err(SendError::Http(format!("HTTP {}", status.as_u16()))),
    }
}

/// Sends files to one paired PC.
pub struct Sender {
    base: String,
    token: String,
    client: Client,
    retry: RetryPolicy,
}

impl Sender {
    pub fn new(base_url: &str, token: &str) -> Self {
        Self {
            base: trim_base(base_url),
            token: token.to_string(),
            client: http_client(),
            retry: RetryPolicy::default(),
        }
    }

    pub fn with_retry(mut self, retry: RetryPolicy) -> Self {
        self.retry = retry;
        self
    }

    /// Sends `local` as `remote_name` (a relative path with `/` separators), resuming from what the
    /// receiver already has. Retries transient failures until `cancel` fires (or the policy gives up).
    /// `progress` is called with the receiver's confirmed offset: at the start and after each chunk.
    /// The file is streamed from disk one chunk at a time and must not change while it is sent.
    pub async fn send_file(
        &self,
        local: &Path,
        remote_name: &str,
        progress: impl Fn(Progress) + Send + Sync,
        cancel: &CancellationToken,
    ) -> Result<Sent, SendError> {
        let size = tokio::fs::metadata(local).await?.len();
        let query = format!("name={}&size={size}", encode(remote_name));
        let mut state: Option<ProgressBody> = None;
        let mut skipped = None;
        let mut delay = self.retry.initial_delay;
        let mut last_ok = Instant::now();
        loop {
            let step = self.step(local, &query, size, &mut state, &mut skipped, &progress);
            let failure = match cancellable(cancel, step).await? {
                Ok(true) => {
                    return Ok(Sent {
                        skipped: skipped == Some(true),
                    });
                }
                Ok(false) => {
                    delay = self.retry.initial_delay;
                    last_ok = Instant::now();
                    continue;
                }
                Err(failure) => failure,
            };
            let reason = match failure {
                Failure::Fatal(err) => return Err(err),
                Failure::Retry(reason) => reason,
            };
            state = None;
            if self
                .retry
                .give_up_after
                .is_some_and(|max| last_ok.elapsed() > max)
            {
                return Err(SendError::GaveUp(reason));
            }
            cancellable(cancel, tokio::time::sleep(delay)).await?;
            delay = (delay * 2).min(self.retry.max_delay);
        }
    }

    /// Sends several files in order; entry `i` of the result is file `i`. A failure of one file
    /// (disk full, rejected, unreachable) does not stop the rest, but `Unpaired`, `NotAccepted` and
    /// `Cancelled` end the batch, so the result may be shorter than `files`.
    /// `progress` gets the index of the file along with its progress.
    pub async fn send_files(
        &self,
        files: &[(PathBuf, String)],
        progress: impl Fn(usize, Progress) + Send + Sync,
        cancel: &CancellationToken,
    ) -> Vec<Result<Sent, SendError>> {
        let mut results = Vec::with_capacity(files.len());
        for (index, (local, name)) in files.iter().enumerate() {
            let result = self
                .send_file(local, name, |p| progress(index, p), cancel)
                .await;
            let stop = matches!(
                result,
                Err(SendError::Unpaired | SendError::NotAccepted | SendError::Cancelled)
            );
            results.push(result);
            if stop {
                break;
            }
        }
        results
    }

    /// Tells the receiver the unfinished upload of `remote_name` (`size` bytes) is paused, so
    /// it shows it as paused rather than stalled. What arrived stays there.
    pub async fn notify_paused(&self, remote_name: &str, size: u64) -> Result<(), SendError> {
        self.upload_control(
            reqwest::Method::POST,
            "/api/upload/pause",
            remote_name,
            size,
        )
        .await
    }

    /// Deletes what the receiver has of the unfinished upload of `remote_name` (`size` bytes).
    /// Nothing to delete (never started, or already complete) is not an error.
    pub async fn withdraw(&self, remote_name: &str, size: u64) -> Result<(), SendError> {
        self.upload_control(reqwest::Method::DELETE, "/api/upload", remote_name, size)
            .await
    }

    async fn upload_control(
        &self,
        method: reqwest::Method,
        path: &str,
        remote_name: &str,
        size: u64,
    ) -> Result<(), SendError> {
        let response = self
            .client
            .request(
                method,
                format!(
                    "{}{path}?name={}&size={size}",
                    self.base,
                    encode(remote_name)
                ),
            )
            .bearer_auth(&self.token)
            .timeout(STATUS_TIMEOUT)
            .send()
            .await
            .map_err(|e| SendError::Http(e.to_string()))?;
        match response.status() {
            s if s.is_success() || s == StatusCode::NOT_FOUND => Ok(()),
            StatusCode::UNAUTHORIZED => Err(SendError::Unpaired),
            s => Err(SendError::Http(format!("HTTP {}", s.as_u16()))),
        }
    }

    /// One round of the protocol: learn the receiver's offset if unknown, else upload one chunk.
    /// `Ok(true)` once the receiver has the whole file.
    async fn step(
        &self,
        local: &Path,
        query: &str,
        size: u64,
        state: &mut Option<ProgressBody>,
        skipped: &mut Option<bool>,
        progress: &(impl Fn(Progress) + Send + Sync),
    ) -> Result<bool, Failure> {
        let current = match state {
            Some(s) => s,
            None => {
                let s = self.status(query).await?;
                // Complete before sending anything: nothing to upload (an empty file is not "skipped").
                skipped.get_or_insert(s.complete && size > 0);
                progress(Progress {
                    sent: if s.complete { size } else { s.offset },
                    size,
                });
                state.insert(s)
            }
        };
        if current.complete {
            return Ok(true);
        }
        let offset = current.offset;
        let next = self.chunk(local, query, size, offset).await?;
        progress(Progress {
            sent: if next.complete { size } else { next.offset },
            size,
        });
        let done = next.complete;
        *state = Some(next);
        Ok(done)
    }

    async fn status(&self, query: &str) -> Result<ProgressBody, Failure> {
        let response = self
            .client
            .get(format!("{}/api/status?{query}", self.base))
            .bearer_auth(&self.token)
            .timeout(STATUS_TIMEOUT)
            .send()
            .await?;
        Ok(check(response, false).await?.json().await?)
    }

    async fn chunk(
        &self,
        local: &Path,
        query: &str,
        size: u64,
        offset: u64,
    ) -> Result<ProgressBody, Failure> {
        let len = CHUNK.min(size.saturating_sub(offset));
        let mut file = tokio::fs::File::open(local).await?;
        if file.metadata().await?.len() != size {
            return Err(std::io::Error::other("the file changed while it was being sent").into());
        }
        file.seek(SeekFrom::Start(offset)).await?;
        let body = Body::wrap_stream(ReaderStream::with_capacity(file.take(len), 256 * 1024));
        let response = self
            .client
            .put(format!("{}/api/chunk?{query}&offset={offset}", self.base))
            .bearer_auth(&self.token)
            .header(header::CONTENT_LENGTH, len)
            .body(body)
            .send()
            .await?;
        Ok(check(response, true).await?.json().await?)
    }
}

/// Runs `fut` unless `cancel` fires first.
async fn cancellable<T>(
    cancel: &CancellationToken,
    fut: impl Future<Output = T>,
) -> Result<T, SendError> {
    tokio::select! {
        biased;
        () = cancel.cancelled() => Err(SendError::Cancelled),
        value = fut => Ok(value),
    }
}

/// Maps the receiver's answer to success (2xx, or 409 when `conflict_ok`: it carries the offset to resume
/// from) or the matching failure.
async fn check(response: Response, conflict_ok: bool) -> Result<Response, Failure> {
    let status = response.status();
    if status.is_success() || (conflict_ok && status == StatusCode::CONFLICT) {
        return Ok(response);
    }
    let body: ErrorBody = response.json().await.unwrap_or_default();
    let detail = || {
        body.error
            .clone()
            .unwrap_or_else(|| format!("HTTP {}", status.as_u16()))
    };
    Err(match status {
        StatusCode::UNAUTHORIZED => SendError::Unpaired.into(),
        StatusCode::FORBIDDEN => SendError::NotAccepted.into(),
        StatusCode::INSUFFICIENT_STORAGE => SendError::DiskFull.into(),
        StatusCode::BAD_REQUEST | StatusCode::PAYLOAD_TOO_LARGE => {
            SendError::Rejected(detail()).into()
        }
        s if s.is_server_error() || s == StatusCode::REQUEST_TIMEOUT => Failure::Retry(detail()),
        _ => SendError::Http(detail()).into(),
    })
}
