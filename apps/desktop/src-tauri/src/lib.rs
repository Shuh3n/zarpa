//! Composition root: wires the Zarpa adapters into the Tauri app.

mod addresses;
mod error;
mod history;
mod json_file;
mod peers;
mod send;
mod server;
mod settings;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::broadcast::error::RecvError;
use zarpa_discovery::{Announcement, Discovery};
use zarpa_server::{
    Access, ApprovalEvent, Device, Events, IncomingRequest, Outbox, OutboxItem, TransferEvent,
};

use error::AppError;
use history::{Entry, History};
use peers::{PeerInfo, Target, TokenStore};
use send::{Jobs, SendFailure};
use settings::Settings;

/// Default port for the phone page.
const DEFAULT_PORT: u16 = 8000;

/// Tauri event with every [`TransferEvent`].
const TRANSFER_EVENT: &str = "transfer";
/// Tauri event sent after the history changes.
const HISTORY_EVENT: &str = "history-changed";
/// Tauri event sent after a pairing, a revocation or a new PIN.
const ACCESS_EVENT: &str = "access-changed";
/// Tauri event with every [`ApprovalEvent`].
const APPROVAL_EVENT: &str = "incoming-request";
/// Tauri event sent after the outbox changes.
const OUTBOX_EVENT: &str = "outbox-changed";
/// Tauri event sent after the list of PCs on the network changes.
const PEERS_EVENT: &str = "peers-changed";
/// A paired phone opened or closed the Zarpa page.
const PRESENCE_EVENT: &str = "presence";
/// Name shown to other PCs when the system gives none.
const FALLBACK_PC_NAME: &str = "Zarpa PC";

struct AppState {
    settings_file: PathBuf,
    events: Events,
    access: Access,
    settings: Mutex<Settings>,
    /// Why the server is not running, if it is not.
    error: Mutex<Option<AppError>>,
    history: Mutex<History>,
    /// Held across a whole restart so two restarts never interleave.
    running: tokio::sync::Mutex<Option<server::Running>>,
    /// Files offered to phones. Shared with every server run, so a restart keeps them.
    outbox: Outbox,
    /// `None` when mDNS could not start (no network, for instance).
    discovery: Mutex<Option<Discovery>>,
    tokens: Mutex<TokenStore>,
    jobs: Jobs,
    /// This PC's name, for other PCs and for pairing.
    pc_name: String,
}

impl AppState {
    fn settings(&self) -> MutexGuard<'_, Settings> {
        self.settings.lock().unwrap_or_else(|p| p.into_inner())
    }
    fn error(&self) -> MutexGuard<'_, Option<AppError>> {
        self.error.lock().unwrap_or_else(|p| p.into_inner())
    }
    fn history(&self) -> MutexGuard<'_, History> {
        self.history.lock().unwrap_or_else(|p| p.into_inner())
    }
    fn tokens(&self) -> MutexGuard<'_, TokenStore> {
        self.tokens.lock().unwrap_or_else(|p| p.into_inner())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfo {
    port: u16,
    dest: String,
    error: Option<AppError>,
    addresses: Vec<addresses::Address>,
}

#[tauri::command]
fn server_info(state: State<'_, AppState>) -> ServerInfo {
    let Settings { dest, port, .. } = state.settings().clone();
    let error = state.error().clone();
    ServerInfo {
        port,
        dest: dest.display().to_string(),
        addresses: if error.is_none() {
            addresses::current(port)
        } else {
            Vec::new()
        },
        error,
    }
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings().clone()
}

/// Applies `next`. A new folder or port restarts the server, and is kept only if the server
/// starts; on failure the previous settings are restored and the error is returned.
#[tauri::command]
async fn save_settings(state: State<'_, AppState>, next: Settings) -> Result<Settings, AppError> {
    next.validate()?;
    let mut running = state.running.lock().await;
    let previous = state.settings().clone();
    apply_access(&state.access, &next);
    if previous.dest == next.dest && previous.port == next.port && running.is_some() {
        *state.settings() = next.clone();
        store_settings(&state, &next);
        return Ok(next);
    }
    if let Some(current) = running.take() {
        current.stop().await;
    }
    match server::start(
        next.dest.clone(),
        next.port,
        state.events.clone(),
        state.access.clone(),
        state.outbox.clone(),
    )
    .await
    {
        Ok(started) => {
            *running = Some(started);
            announce_port(&state, next.port);
            *state.error() = None;
            *state.settings() = next.clone();
            store_settings(&state, &next);
            Ok(next)
        }
        Err(err) => {
            apply_access(&state.access, &previous);
            match server::start(
                previous.dest,
                previous.port,
                state.events.clone(),
                state.access.clone(),
                state.outbox.clone(),
            )
            .await
            {
                Ok(restored) => *running = Some(restored),
                Err(restore_err) => *state.error() = Some(restore_err),
            }
            Err(err)
        }
    }
}

/// Tells the other PCs which port this one listens on now.
fn announce_port(state: &AppState, port: u16) {
    let discovery = state.discovery.lock().unwrap_or_else(|p| p.into_inner());
    if let Some(Err(err)) = discovery.as_ref().map(|d| d.update_port(port)) {
        eprintln!("Zarpa could not update its announced port: {err}");
    }
}

/// Settings that apply at once, without restarting the server.
fn apply_access(access: &Access, settings: &Settings) {
    access.set_require_pin(settings.require_pin);
    access
        .approvals()
        .set_enabled(settings.ask_before_receiving);
}

#[tauri::command]
fn pending_requests(state: State<'_, AppState>) -> Vec<IncomingRequest> {
    state.access.approvals().pending()
}

/// Answers a device's request. `always` (with `accept`) also lets that device send from now
/// on without being asked about.
#[tauri::command]
fn answer_request(
    state: State<'_, AppState>,
    id: String,
    accept: bool,
    always: Option<bool>,
) -> bool {
    let approvals = state.access.approvals();
    if accept && always == Some(true) {
        let device = approvals.pending().into_iter().find(|r| r.id == id);
        if let Some(device_id) = device.and_then(|r| r.device_id) {
            state.access.set_trusted(&device_id, true);
        }
    }
    approvals.answer(&id, accept)
}

/// Whether a paired device sends without being asked about.
#[tauri::command]
fn set_device_trusted(state: State<'_, AppState>, id: String, trusted: bool) -> bool {
    state.access.set_trusted(&id, trusted)
}

#[tauri::command]
fn rename_device(state: State<'_, AppState>, id: String, name: String) -> bool {
    state.access.rename(&id, &name)
}

/// Sends approval questions to the window and brings it forward so the user sees them.
fn forward_approvals(app: AppHandle, access: &Access) {
    let mut events = access.approvals().subscribe();
    tauri::async_runtime::spawn(async move {
        loop {
            match events.recv().await {
                Ok(event) => {
                    if matches!(event, ApprovalEvent::Requested { .. })
                        && let Some(window) = app.get_webview_window("main")
                    {
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }
                    let _ = app.emit(APPROVAL_EVENT, &event);
                }
                // The window reloads pending questions on its own; keep going.
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    let _ = app.emit(APPROVAL_EVENT, ());
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
        }
    });
}

/// The app already runs with `settings`, so a failed write is only logged.
fn store_settings(state: &AppState, settings: &Settings) {
    if let Err(err) = settings::save(&state.settings_file, settings) {
        eprintln!("Zarpa could not save the settings: {err}");
    }
}

/// A paired device as the UI sees it: never its token.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceInfo {
    id: String,
    name: String,
    paired_at: u64,
    /// Sends without being asked about.
    trusted: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AccessInfo {
    require_pin: bool,
    receiving: bool,
    pin: String,
    devices: Vec<DeviceInfo>,
}

#[tauri::command]
fn access_info(state: State<'_, AppState>) -> AccessInfo {
    let access = &state.access;
    AccessInfo {
        require_pin: access.require_pin(),
        receiving: access.receiving(),
        pin: access.pin(),
        devices: access
            .devices()
            .into_iter()
            .map(|d| DeviceInfo {
                id: d.id,
                name: d.name,
                paired_at: d.paired_at,
                trusted: d.trusted,
            })
            .collect(),
    }
}

/// Turns receiving on or off. Off refuses files for this PC; sending and the outbox still work.
/// Turning it on issues a fresh PIN, so each receiving session starts its 30 s count anew.
#[tauri::command]
fn set_receiving(state: State<'_, AppState>, on: bool) -> bool {
    if on {
        state.access.renew_pin();
    }
    state.access.set_receiving(on);
    on
}

#[tauri::command]
fn renew_pin(state: State<'_, AppState>) -> String {
    state.access.renew_pin()
}

#[tauri::command]
fn revoke_device(state: State<'_, AppState>, id: String) -> bool {
    state.access.revoke(&id)
}

/// Unpairs the device and stops everything it is sending; its page goes back to the PIN.
#[tauri::command]
fn disconnect_device(state: State<'_, AppState>, id: String) -> bool {
    state.access.disconnect(&id)
}

/// Stops an incoming file and deletes what arrived. `from` is the sending device's id.
#[tauri::command]
fn cancel_transfer(state: State<'_, AppState>, name: String, size: u64, from: Option<String>) {
    state
        .access
        .connections()
        .cancel(from.as_deref(), &name, size);
}

/// Ids of the paired devices that have the Zarpa page open.
#[tauri::command]
fn online_devices(state: State<'_, AppState>) -> Vec<String> {
    state.access.connections().online()
}

/// Tells the window when a paired phone opens or closes the page.
fn forward_presence(app: AppHandle, access: &Access) {
    let mut events = access.connections().subscribe();
    tauri::async_runtime::spawn(async move {
        loop {
            match events.recv().await {
                Ok(event) => {
                    let _ = app.emit(PRESENCE_EVENT, &event);
                }
                // The window reloads the online list on its own; keep going.
                Err(RecvError::Lagged(_)) => {
                    let _ = app.emit(PRESENCE_EVENT, ());
                }
                Err(RecvError::Closed) => break,
            }
        }
    });
}

/// Saves paired devices after every change and tells the window.
fn watch_access(app: AppHandle, access: &Access, devices_file: PathBuf) {
    let mut changes = access.changes();
    let access = access.clone();
    tauri::async_runtime::spawn(async move {
        // Saves once up front: a device paired before this watcher subscribed is not lost.
        loop {
            if let Err(err) = json_file::write(&devices_file, &access.devices()) {
                eprintln!("Zarpa could not save the paired devices: {err}");
            }
            let _ = app.emit(ACCESS_EVENT, ());
            if changes.changed().await.is_err() {
                break;
            }
        }
    });
}

#[tauri::command]
fn history_list(state: State<'_, AppState>) -> Vec<Entry> {
    state.history().entries().to_vec()
}

#[tauri::command]
fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<(), AppError> {
    state.history().clear().map_err(|e| AppError::Other {
        detail: e.to_string(),
    })?;
    let _ = app.emit(HISTORY_EVENT, ());
    Ok(())
}

#[tauri::command]
fn qr_svg(text: String) -> Result<String, AppError> {
    server::qr_svg(&text).map_err(|detail| AppError::Other { detail })
}

/// An outbox item as the window shows it: a relayed item also names the device it waits for.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OutboxEntry {
    #[serde(flatten)]
    item: OutboxItem,
    #[serde(skip_serializing_if = "Option::is_none")]
    for_name: Option<String>,
}

#[tauri::command]
fn outbox_list(state: State<'_, AppState>) -> Vec<OutboxEntry> {
    let devices = state.access.devices();
    state
        .outbox
        .list()
        .into_iter()
        .map(|item| {
            let for_name = item.for_device.as_ref().map(|id| {
                devices
                    .iter()
                    .find(|d| &d.id == id)
                    .map_or_else(|| id.clone(), |d| d.name.clone())
            });
            OutboxEntry { item, for_name }
        })
        .collect()
}

/// Offers each file to phones. Stops at the first one that cannot be read.
#[tauri::command]
fn outbox_add(state: State<'_, AppState>, paths: Vec<String>) -> Result<(), AppError> {
    for path in paths {
        state
            .outbox
            .add(PathBuf::from(path))
            .map_err(|e| AppError::Other {
                detail: e.to_string(),
            })?;
    }
    Ok(())
}

#[tauri::command]
fn outbox_remove(state: State<'_, AppState>, id: String) -> bool {
    state.outbox.remove(&id)
}

/// Tells the window whenever the outbox changes.
fn watch_outbox(app: AppHandle, outbox: &Outbox) {
    let mut changes = outbox.changes();
    tauri::async_runtime::spawn(async move {
        while changes.changed().await.is_ok() {
            let _ = app.emit(OUTBOX_EVENT, ());
        }
    });
}

#[tauri::command]
fn peers_list(state: State<'_, AppState>) -> Vec<PeerInfo> {
    let discovery = state.discovery.lock().unwrap_or_else(|p| p.into_inner());
    discovery
        .as_ref()
        .map(|d| d.peers().iter().map(PeerInfo::from).collect())
        .unwrap_or_default()
}

/// Pairs with another PC using the PIN it shows, and remembers the token it gives.
#[tauri::command]
async fn pair_peer(
    state: State<'_, AppState>,
    target: Target,
    pin: String,
) -> Result<(), SendFailure> {
    if !target.is_valid() {
        return Err(SendFailure::Rejected {
            detail: "invalid address".into(),
        });
    }
    let token = zarpa_client::pair(&target.base_url(), pin.trim(), &state.pc_name)
        .await
        .map_err(|e| SendFailure::from(&e))?;
    state
        .tokens()
        .set(&target, token)
        .map_err(|e| SendFailure::Network {
            detail: e.to_string(),
        })
}

/// Starts sending files and folders to another PC. Progress comes as `send-progress` events.
#[tauri::command]
async fn send_to_peer(
    app: AppHandle,
    state: State<'_, AppState>,
    target: Target,
    paths: Vec<String>,
) -> Result<String, SendFailure> {
    if !target.is_valid() {
        return Err(SendFailure::Rejected {
            detail: "invalid address".into(),
        });
    }
    let files = send::plan(&paths).map_err(|e| SendFailure::Network {
        detail: e.to_string(),
    })?;
    if files.is_empty() {
        return Err(SendFailure::Rejected {
            detail: "there are no files to send".into(),
        });
    }
    let token = state.tokens().get(&target).ok_or(SendFailure::Unpaired)?;
    let sender = zarpa_client::Sender::new(&target.base_url(), &token);
    let job = send::Job {
        id: state.jobs.new_id(),
        target,
        sender: Arc::new(sender),
        files: Arc::new(files),
        next: 0,
    };
    let job_id = job.id.clone();
    spawn_send(app, &state, job);
    Ok(job_id)
}

/// Runs `job` in the background until it ends or is paused.
fn spawn_send(app: AppHandle, state: &AppState, job: send::Job) {
    let control = state.jobs.start(&job.id);
    tauri::async_runtime::spawn(async move {
        let (id, target) = (job.id.clone(), job.target.clone());
        let outcome = send::run(&app, job, &control).await;
        let state = app.state::<AppState>();
        match outcome {
            send::Outcome::Ended { unpaired } => {
                if unpaired && let Err(err) = state.tokens().remove(&target) {
                    eprintln!("Zarpa could not forget a token: {err}");
                }
                state.jobs.stopped(&id, None);
            }
            send::Outcome::Paused(job) => state.jobs.stopped(&id, Some(job)),
        }
    });
}

/// Size and file count of picked files and folders, shown before sending them.
#[tauri::command]
fn measure_paths(paths: Vec<String>) -> Result<Vec<send::Measured>, SendFailure> {
    send::measure(&paths).map_err(|e| SendFailure::Network {
        detail: e.to_string(),
    })
}

/// Pauses a running send; what arrived stays on the receiver. `false` if it is not running.
#[tauri::command]
fn pause_send(state: State<'_, AppState>, job_id: String) -> bool {
    state.jobs.pause(&job_id)
}

/// Resumes a paused send from where the receiver is. `false` if it is not paused.
#[tauri::command]
fn resume_send(app: AppHandle, state: State<'_, AppState>, job_id: String) -> bool {
    match state.jobs.take_paused(&job_id) {
        Some(job) => {
            spawn_send(app, &state, job);
            true
        }
        None => false,
    }
}

/// Cancels a send, running or paused; what arrived of the unfinished file is deleted on the
/// receiver. `false` if the job is over or unknown.
#[tauri::command]
fn cancel_send(app: AppHandle, state: State<'_, AppState>, job_id: String) -> bool {
    match state.jobs.cancel(&job_id) {
        send::Cancelled::Running => true,
        send::Cancelled::Paused(job) => {
            tauri::async_runtime::spawn(async move {
                job.withdraw_current().await;
                let end = send::finish_event(&job.id, send::SendState::Cancelled, None);
                let _ = app.emit(send::SEND_EVENT, end);
            });
            true
        }
        send::Cancelled::Unknown => false,
    }
}

/// The computer name, so other PCs show something familiar.
fn pc_name() -> String {
    clean_pc_name(system_pc_name())
}

/// The name set in macOS System Settings.
#[cfg(target_os = "macos")]
fn system_pc_name() -> Option<String> {
    std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The Windows computer name.
#[cfg(not(target_os = "macos"))]
fn system_pc_name() -> Option<String> {
    std::env::var("COMPUTERNAME").ok()
}

/// Trims the system name; a missing or blank one becomes the fallback.
fn clean_pc_name(name: Option<String>) -> String {
    name.map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| FALLBACK_PC_NAME.to_string())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Sends every transfer event to the window and records finished files in the history.
fn forward_events(app: AppHandle, events: &Events) {
    let mut rx = events.subscribe();
    tauri::async_runtime::spawn(async move {
        loop {
            let event = match rx.recv().await {
                Ok(event) => event,
                Err(RecvError::Lagged(_)) => continue,
                Err(RecvError::Closed) => break,
            };
            let _ = app.emit(TRANSFER_EVENT, &event);
            if let TransferEvent::Completed {
                name, size, path, ..
            } = event
            {
                let entry = Entry {
                    name,
                    path,
                    size,
                    received_at: now_ms(),
                };
                let state = app.state::<AppState>();
                if let Err(err) = state.history().add(entry) {
                    eprintln!("Zarpa could not save the history: {err}");
                }
                let _ = app.emit(HISTORY_EVENT, ());
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let paths = app.path();
            let settings_file = paths.app_config_dir()?.join("settings.json");
            let defaults = Settings {
                dest: paths.download_dir()?.join("Zarpa"),
                port: DEFAULT_PORT,
                require_pin: true,
                ask_before_receiving: true,
            };
            let settings = settings::load(&settings_file, defaults);
            let data_dir = paths.app_data_dir()?;
            let history = History::load(data_dir.join("history.json"));
            let devices_file = data_dir.join("devices.json");
            let devices: Vec<Device> = json_file::read(&devices_file).unwrap_or_default();
            let access = Access::with_devices(devices);
            apply_access(&access, &settings);
            // Receiving starts off: the user turns it on from the home screen.
            access.set_receiving(false);

            let events = Events::new();
            let outbox = Outbox::new();
            let started = tauri::async_runtime::block_on(server::start(
                settings.dest.clone(),
                settings.port,
                events.clone(),
                access.clone(),
                outbox.clone(),
            ));
            let (running, error) = match started {
                Ok(running) => (Some(running), None),
                Err(err) => (None, Some(err)),
            };
            let pc_name = pc_name();
            let announcement = Announcement {
                id: peers::instance_id(&data_dir.join("instance.json")),
                name: pc_name.clone(),
                port: settings.port,
            };
            let handle = app.handle().clone();
            let discovery = match Discovery::start(announcement, move || {
                let _ = handle.emit(PEERS_EVENT, ());
            }) {
                Ok(discovery) => Some(discovery),
                Err(err) => {
                    eprintln!("Zarpa could not start discovery: {err}");
                    None
                }
            };
            // Managed before forwarding starts: the forwarder reads this state.
            app.manage(AppState {
                settings_file,
                events: events.clone(),
                access: access.clone(),
                settings: Mutex::new(settings),
                error: Mutex::new(error),
                history: Mutex::new(history),
                running: tokio::sync::Mutex::new(running),
                outbox: outbox.clone(),
                discovery: Mutex::new(discovery),
                tokens: Mutex::new(TokenStore::load(data_dir.join("peers.json"))),
                jobs: Jobs::default(),
                pc_name,
            });
            watch_outbox(app.handle().clone(), &outbox);
            forward_events(app.handle().clone(), &events);
            watch_access(app.handle().clone(), &access, devices_file);
            forward_approvals(app.handle().clone(), &access);
            forward_presence(app.handle().clone(), &access);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            server_info,
            get_settings,
            save_settings,
            history_list,
            clear_history,
            qr_svg,
            access_info,
            renew_pin,
            set_receiving,
            revoke_device,
            disconnect_device,
            cancel_transfer,
            online_devices,
            set_device_trusted,
            rename_device,
            pending_requests,
            answer_request,
            outbox_list,
            outbox_add,
            outbox_remove,
            peers_list,
            pair_peer,
            send_to_peer,
            cancel_send,
            pause_send,
            resume_send,
            measure_paths
        ])
        .run(tauri::generate_context!())
        .expect("error while running Zarpa");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_the_system_name_and_falls_back() {
        assert_eq!(
            clean_pc_name(Some("  Ana's MacBook\n".to_string())),
            "Ana's MacBook"
        );
        assert_eq!(clean_pc_name(Some(" \n".to_string())), FALLBACK_PC_NAME);
        assert_eq!(clean_pc_name(None), FALLBACK_PC_NAME);
    }
}
