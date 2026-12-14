//! Composition root: wires the Zarpa adapters into the Tauri app.

mod addresses;

use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;

use serde::Serialize;
use tauri::{Manager, State};
use tokio::net::TcpListener;

/// Port the phone page is served on. Settings come in a later phase.
const PORT: u16 = 8000;

struct ServerStatus {
    dest: PathBuf,
    /// Why the server is not running, if it is not.
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfo {
    port: u16,
    dest: String,
    error: Option<String>,
    addresses: Vec<addresses::Address>,
}

#[tauri::command]
fn server_info(status: State<'_, ServerStatus>) -> ServerInfo {
    ServerInfo {
        port: PORT,
        dest: status.dest.display().to_string(),
        error: status.error.clone(),
        addresses: if status.error.is_none() {
            addresses::current(PORT)
        } else {
            Vec::new()
        },
    }
}

/// Binds the port and serves uploads into `dest` in the background.
fn start_server(dest: PathBuf) -> Result<(), String> {
    std::fs::create_dir_all(&dest).map_err(|e| format!("cannot create {}: {e}", dest.display()))?;
    let addr = SocketAddr::from((Ipv4Addr::UNSPECIFIED, PORT));
    let listener = tauri::async_runtime::block_on(TcpListener::bind(addr))
        .map_err(|e| format!("port {PORT} is not available: {e}"))?;
    tauri::async_runtime::spawn(async move {
        if let Err(err) = zarpa_server::serve(listener, dest).await {
            eprintln!("Zarpa server stopped: {err}");
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dest = app.path().download_dir()?.join("Zarpa");
            let error = start_server(dest.clone()).err();
            app.manage(ServerStatus { dest, error });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![server_info])
        .run(tauri::generate_context!())
        .expect("error while running Zarpa");
}
