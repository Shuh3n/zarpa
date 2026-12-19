//! Who may upload: devices paired with the PIN shown on the PC.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::Json;
use std::net::SocketAddr;

use axum::extract::{ConnectInfo, Query, Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use crate::approval::Approvals;
use crate::connections::Connections;

/// Wrong PINs allowed before pairing pauses.
const MAX_FAILURES: u32 = 5;
/// How long pairing pauses after too many wrong PINs.
const LOCKOUT: Duration = Duration::from_secs(30);
/// Name of the session cookie the phone page uses.
const COOKIE: &str = "zarpa_token";
/// About 400 days, the longest browsers keep a cookie.
const COOKIE_MAX_AGE_SECS: u64 = 400 * 24 * 60 * 60;
const MAX_NAME_CHARS: usize = 40;

/// A paired device. `token` is its secret; `id` names it in the UI without revealing it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub token: String,
    pub name: String,
    /// Unix time in milliseconds.
    pub paired_at: u64,
    /// Sends without "ask before receiving" asking the PC each time.
    #[serde(default)]
    pub trusted: bool,
}

struct AccessState {
    require_pin: bool,
    /// Whether files may be uploaded to this PC. Relays and the outbox ignore it.
    receiving: bool,
    pin: String,
    /// Paired devices by token.
    devices: HashMap<String, Device>,
    failures: u32,
    locked_until: Option<Instant>,
}

/// Pairing state shared by the server and the app. Cheap to clone.
#[derive(Clone)]
pub struct Access {
    state: Arc<Mutex<AccessState>>,
    changed: Arc<watch::Sender<()>>,
    approvals: Approvals,
    connections: Connections,
}

pub(crate) enum PairError {
    BadPin,
    Locked { retry_after: Duration },
}

impl Access {
    /// Anyone may upload (no PIN), as before pairing existed.
    pub fn open() -> Self {
        let access = Self::with_devices(Vec::new());
        access.set_require_pin(false);
        access
    }

    /// A PIN is required; `devices` stay paired.
    pub fn with_devices(devices: Vec<Device>) -> Self {
        let state = AccessState {
            require_pin: true,
            receiving: true,
            pin: new_pin(),
            devices: devices.into_iter().map(|d| (d.token.clone(), d)).collect(),
            failures: 0,
            locked_until: None,
        };
        Self {
            state: Arc::new(Mutex::new(state)),
            changed: Arc::new(watch::channel(()).0),
            approvals: Approvals::default(),
            connections: Connections::default(),
        }
    }

    /// Devices wait at most `timeout` for the PC to accept them.
    pub fn with_answer_timeout(mut self, timeout: Duration) -> Self {
        self.approvals = Approvals::with_timeout(timeout);
        self
    }

    /// "Ask before receiving" state.
    pub fn approvals(&self) -> &Approvals {
        &self.approvals
    }

    /// Open phone pages, running uploads and cancellations.
    pub fn connections(&self) -> &Connections {
        &self.connections
    }

    /// Forgets the device with `id` and stops everything it is doing: running uploads end
    /// and its open pages are closed.
    pub fn disconnect(&self, id: &str) -> bool {
        let removed = self.revoke(id);
        self.connections.drop_device(id);
        removed
    }

    pub(crate) fn device(&self, token: &str) -> Option<Device> {
        self.state().devices.get(token).cloned()
    }

    fn state(&self) -> MutexGuard<'_, AccessState> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn notify(&self) {
        self.changed.send_replace(());
    }

    /// Fires after every pairing, revocation or PIN change.
    pub fn changes(&self) -> watch::Receiver<()> {
        self.changed.subscribe()
    }

    pub fn require_pin(&self) -> bool {
        self.state().require_pin
    }

    pub fn set_require_pin(&self, required: bool) {
        self.state().require_pin = required;
        self.notify();
    }

    /// Whether this PC accepts files right now.
    pub fn receiving(&self) -> bool {
        self.state().receiving
    }

    /// Turns receiving on or off. While off, uploads to this PC are refused with
    /// `notReceiving`; relays between devices, pairing and the outbox keep working.
    pub fn set_receiving(&self, on: bool) {
        self.state().receiving = on;
        self.notify();
    }

    /// The PIN to show on the PC.
    pub fn pin(&self) -> String {
        self.state().pin.clone()
    }

    /// Replaces the PIN, for example when someone may have seen it.
    pub fn renew_pin(&self) -> String {
        let pin = new_pin();
        self.state().pin = pin.clone();
        self.notify();
        pin
    }

    /// Paired devices, oldest first.
    pub fn devices(&self) -> Vec<Device> {
        let mut devices: Vec<Device> = self.state().devices.values().cloned().collect();
        devices.sort_by(|a, b| a.paired_at.cmp(&b.paired_at).then(a.id.cmp(&b.id)));
        devices
    }

    /// Lets the device with `id` send without being asked about, or asks again.
    /// `false` if there is no such device.
    pub fn set_trusted(&self, id: &str, trusted: bool) -> bool {
        self.update(id, |d| d.trusted = trusted)
    }

    /// Renames the device with `id` as the PC shows it. A blank name is refused.
    pub fn rename(&self, id: &str, name: &str) -> bool {
        if name.trim().is_empty() {
            return false;
        }
        let name = clean_name(name);
        self.update(id, |d| d.name = name.clone())
    }

    fn update(&self, id: &str, change: impl Fn(&mut Device)) -> bool {
        let found = {
            let mut state = self.state();
            let device = state.devices.values_mut().find(|d| d.id == id);
            device.map(change).is_some()
        };
        if found {
            self.notify();
        }
        found
    }

    /// Forgets the device with `id`; its token stops working at once.
    pub fn revoke(&self, id: &str) -> bool {
        let removed = {
            let mut state = self.state();
            let before = state.devices.len();
            state.devices.retain(|_, d| d.id != id);
            state.devices.len() != before
        };
        if removed {
            self.notify();
        }
        removed
    }

    /// Whether a request carrying `token` may upload.
    pub(crate) fn allows(&self, token: Option<&str>) -> bool {
        let state = self.state();
        !state.require_pin || token.is_some_and(|t| state.devices.contains_key(t))
    }

    pub(crate) fn pair(&self, pin: &str, name: &str, now: Instant) -> Result<Device, PairError> {
        let device = {
            let mut state = self.state();
            if let Some(until) = state.locked_until.filter(|until| *until > now) {
                return Err(PairError::Locked {
                    retry_after: until - now,
                });
            }
            if !same(pin.as_bytes(), state.pin.as_bytes()) {
                state.failures += 1;
                if state.failures >= MAX_FAILURES {
                    state.failures = 0;
                    state.locked_until = Some(now + LOCKOUT);
                }
                return Err(PairError::BadPin);
            }
            state.failures = 0;
            state.locked_until = None;
            // A PIN pairs one device; the next one needs the new PIN.
            state.pin = new_pin();
            let device = Device {
                id: random_hex(8),
                token: random_hex(32),
                name: clean_name(name),
                paired_at: now_ms(),
                trusted: false,
            };
            state.devices.insert(device.token.clone(), device.clone());
            device
        };
        self.notify();
        Ok(device)
    }
}

/// Compares in constant time, so response timing does not reveal how much of a PIN is right.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn random_bytes(n: usize) -> Vec<u8> {
    let mut bytes = vec![0u8; n];
    getrandom::fill(&mut bytes).expect("the OS random source is available");
    bytes
}

fn random_hex(n: usize) -> String {
    random_bytes(n).iter().map(|b| format!("{b:02x}")).collect()
}

/// Six random digits. Rejection sampling keeps every PIN equally likely.
fn new_pin() -> String {
    const LIMIT: u32 = u32::MAX - u32::MAX % 1_000_000;
    loop {
        let n = u32::from_le_bytes(random_bytes(4).try_into().unwrap());
        if n < LIMIT {
            return format!("{:06}", n % 1_000_000);
        }
    }
}

fn clean_name(name: &str) -> String {
    let name: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME_CHARS)
        .collect();
    let name = name.trim();
    if name.is_empty() {
        "Device".into()
    } else {
        name.into()
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// The session token from `Authorization: Bearer` or the session cookie.
fn token(headers: &HeaderMap) -> Option<&str> {
    if let Some(bearer) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
    {
        return Some(bearer.trim());
    }
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

pub(crate) fn json_error(code: StatusCode, error: &str) -> Response {
    (code, Json(serde_json::json!({ "error": error }))).into_response()
}

/// Middleware for the upload APIs: 401 unless the request carries a paired token.
pub(crate) async fn require_token(
    State(access): State<Access>,
    mut request: Request,
    next: Next,
) -> Response {
    let token = token(request.headers());
    if access.allows(token) {
        // Handlers that care who asks read the paired device from the request.
        if let Some(device) = token.and_then(|t| access.device(t)) {
            request.extensions_mut().insert(device);
        }
        next.run(request).await
    } else {
        json_error(StatusCode::UNAUTHORIZED, "unpaired")
    }
}

/// Middleware for status and chunk uploads: refuses files for this PC while receiving is off.
/// Runs after the relay check, so relays to another device pass through.
pub(crate) async fn require_receiving(
    State(access): State<Access>,
    request: Request,
    next: Next,
) -> Response {
    let relayed = request.extensions().get::<crate::relay::Relay>().is_some();
    if relayed || access.receiving() {
        next.run(request).await
    } else {
        json_error(StatusCode::FORBIDDEN, "notReceiving")
    }
}

#[derive(Deserialize)]
struct FileQuery {
    #[serde(default)]
    name: String,
    #[serde(default)]
    size: u64,
}

/// Middleware for status and chunk uploads when "ask before receiving" is on. Status waits
/// for the PC's answer; a chunk from a device that was not accepted is refused at once.
pub(crate) async fn require_approval(
    State(access): State<Access>,
    request: Request,
    next: Next,
) -> Response {
    let (key, from, trusted) = asker(&access, &request);
    let approvals = access.approvals();
    if trusted {
        // Always allowed: nothing to ask.
    } else if request.uri().path() == "/api/status" {
        let file = Query::<FileQuery>::try_from_uri(request.uri()).map(|q| q.0);
        let (name, size) = file.map_or((String::new(), 0), |f| (f.name, f.size));
        if !approvals.ask(&key, &from, &name, size).await {
            return json_error(StatusCode::FORBIDDEN, "declined");
        }
    } else if !approvals.allowed(&key) {
        return json_error(StatusCode::FORBIDDEN, "notAccepted");
    }
    next.run(request).await
}

/// Who is asking, for "ask before receiving": its approval key, the name the PC shows, and
/// whether the PC always allows it. A paired device by its id; without a PIN, by its
/// address (never always allowed).
fn asker(access: &Access, request: &Request) -> (String, String, bool) {
    match token(request.headers()).and_then(|t| access.device(t)) {
        Some(device) => (
            format!("{DEVICE_KEY}{}", device.id),
            device.name,
            device.trusted,
        ),
        None => {
            let ip = request
                .extensions()
                .get::<ConnectInfo<SocketAddr>>()
                .map_or_else(|| "unknown".to_string(), |c| c.0.ip().to_string());
            (format!("ip:{ip}"), ip, false)
        }
    }
}

/// Approval keys of paired devices start with this, then the device id.
pub(crate) const DEVICE_KEY: &str = "device:";

/// `GET /api/access`: waits until the PC lets this device send, before it picks any file.
/// `200` when it may (at once if "ask before receiving" is off or it was already accepted),
/// `403 declined` when the PC said no or did not answer in time. Calling it again while
/// accepted keeps the acceptance fresh.
pub(crate) async fn request_access(State(access): State<Access>, request: Request) -> Response {
    let (key, from, trusted) = asker(&access, &request);
    if trusted || access.approvals().ask(&key, &from, "", 0).await {
        Json(serde_json::json!({ "accepted": true })).into_response()
    } else {
        json_error(StatusCode::FORBIDDEN, "declined")
    }
}

#[derive(Deserialize)]
pub(crate) struct PairRequest {
    pin: String,
    #[serde(default)]
    name: String,
}

/// `POST /api/pair`: trades the PIN for a session token (also set as a cookie).
pub(crate) async fn pair(State(access): State<Access>, Json(req): Json<PairRequest>) -> Response {
    match access.pair(req.pin.trim(), &req.name, Instant::now()) {
        Ok(device) => {
            let cookie = format!(
                "{COOKIE}={}; HttpOnly; SameSite=Strict; Path=/; Max-Age={COOKIE_MAX_AGE_SECS}",
                device.token
            );
            (
                [(header::SET_COOKIE, cookie)],
                Json(serde_json::json!({ "token": device.token })),
            )
                .into_response()
        }
        Err(PairError::BadPin) => json_error(StatusCode::UNAUTHORIZED, "badPin"),
        Err(PairError::Locked { retry_after }) => (
            StatusCode::TOO_MANY_REQUESTS,
            Json(serde_json::json!({
                "error": "tooManyAttempts",
                "retryAfter": retry_after.as_secs().max(1),
            })),
        )
            .into_response(),
    }
}

/// `GET /api/session`: whether this browser may upload, so the page knows to ask for a PIN.
pub(crate) async fn session(State(access): State<Access>, headers: HeaderMap) -> Response {
    Json(serde_json::json!({
        "pinRequired": access.require_pin(),
        "paired": access.allows(token(&headers)),
    }))
    .into_response()
}
