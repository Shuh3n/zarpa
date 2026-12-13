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
use zarpa_server::{Events, TransferEvent};

use error::AppError;
use history::{Entry, History};
use settings::Settings;

/// Default port for the phone page.
const DEFAULT_PORT: u16 = 8000;

/// Tauri event with every [`TransferEvent`].
const TRANSFER_EVENT: &str = "transfer";
/// Tauri event sent after the history changes.
const HISTORY_EVENT: &str = "history-changed";

struct AppState {
    settings_file: PathBuf,
    events: Events,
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
    let Settings { dest, port } = state.settings().clone();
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

/// Restarts the server with `next` and keeps it only if the server starts. On failure the
/// previous settings are restored and the error is returned for the user.
#[tauri::command]
async fn save_settings(state: State<'_, AppState>, next: Settings) -> Result<Settings, AppError> {
    next.validate()?;
    let mut running = state.running.lock().await;
    if let Some(current) = running.take() {
        current.stop().await;
    }
    match server::start(next.dest.clone(), next.port, state.events.clone()).await {
        Ok(started) => {
            *running = Some(started);
            *state.error() = None;
            *state.settings() = next.clone();
            // The server already runs with `next`, so report success either way.
            if let Err(err) = settings::save(&state.settings_file, &next) {
                eprintln!("Zarpa could not save the settings: {err}");
            }
            Ok(next)
        }
        Err(err) => {
            let previous = state.settings().clone();
            match server::start(previous.dest, previous.port, state.events.clone()).await {
                Ok(restored) => *running = Some(restored),
                Err(restore_err) => *state.error() = Some(restore_err),
            }
            Err(err)
        }
    }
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
            };
            let settings = settings::load(&settings_file, defaults);
            let history = History::load(paths.app_data_dir()?.join("history.json"));

            let events = Events::new();
            let started = tauri::async_runtime::block_on(server::start(
                settings.dest.clone(),
                settings.port,
                events.clone(),
            ));
            let (running, error) = match started {
                Ok(running) => (Some(running), None),
                Err(err) => (None, Some(err)),
            };
            // Managed before forwarding starts: the forwarder reads this state.
            app.manage(AppState {
                settings_file,
                events: events.clone(),
                settings: Mutex::new(settings),
                error: Mutex::new(error),
                history: Mutex::new(history),
                running: tokio::sync::Mutex::new(running),
            });
            forward_events(app.handle().clone(), &events);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            server_info,
            get_settings,
            save_settings,
            history_list,
            clear_history,
            qr_svg
        ])
        .run(tauri::generate_context!())
        .expect("error while running Zarpa");
}
