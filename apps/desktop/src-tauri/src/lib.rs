//! Composition root: wires the Zarpa adapters into the Tauri app.

mod addresses;
mod error;
mod history;
mod json_file;
mod server;
mod settings;

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::broadcast::error::RecvError;
use zarpa_server::{Access, ApprovalEvent, Device, Events, IncomingRequest, TransferEvent};

use error::AppError;
use history::{Entry, History};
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
    )
    .await
    {
        Ok(started) => {
            *running = Some(started);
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

#[tauri::command]
fn answer_request(state: State<'_, AppState>, id: String, accept: bool) -> bool {
    state.access.approvals().answer(&id, accept)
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
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AccessInfo {
    require_pin: bool,
    pin: String,
    devices: Vec<DeviceInfo>,
}

#[tauri::command]
fn access_info(state: State<'_, AppState>) -> AccessInfo {
    let access = &state.access;
    AccessInfo {
        require_pin: access.require_pin(),
        pin: access.pin(),
        devices: access
            .devices()
            .into_iter()
            .map(|d| DeviceInfo {
                id: d.id,
                name: d.name,
                paired_at: d.paired_at,
            })
            .collect(),
    }
}

#[tauri::command]
fn renew_pin(state: State<'_, AppState>) -> String {
    state.access.renew_pin()
}

#[tauri::command]
fn revoke_device(state: State<'_, AppState>, id: String) -> bool {
    state.access.revoke(&id)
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
            if let TransferEvent::Completed { name, size, path } = event {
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
        .setup(|app| {
            let paths = app.path();
            let settings_file = paths.app_config_dir()?.join("settings.json");
            let defaults = Settings {
                dest: paths.download_dir()?.join("Zarpa"),
                port: DEFAULT_PORT,
                require_pin: true,
                ask_before_receiving: false,
            };
            let settings = settings::load(&settings_file, defaults);
            let data_dir = paths.app_data_dir()?;
            let history = History::load(data_dir.join("history.json"));
            let devices_file = data_dir.join("devices.json");
            let devices: Vec<Device> = json_file::read(&devices_file).unwrap_or_default();
            let access = Access::with_devices(devices);
            apply_access(&access, &settings);

            let events = Events::new();
            let started = tauri::async_runtime::block_on(server::start(
                settings.dest.clone(),
                settings.port,
                events.clone(),
                access.clone(),
            ));
            let (running, error) = match started {
                Ok(running) => (Some(running), None),
                Err(err) => (None, Some(err)),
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
            });
            forward_events(app.handle().clone(), &events);
            watch_access(app.handle().clone(), &access, devices_file);
            forward_approvals(app.handle().clone(), &access);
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
            revoke_device,
            pending_requests,
            answer_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running Zarpa");
}
