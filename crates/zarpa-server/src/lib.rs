//! HTTP adapter for Zarpa: chunked uploads, downloads and the embedded phone web client.

mod api;
mod events;
mod store;
mod web;

use std::future::Future;
use std::path::PathBuf;

use axum::Router;
use tokio::net::TcpListener;

pub use events::{Events, TransferEvent};

/// All routes, saving uploads under `dest`. Nobody listens to its events.
pub fn router(dest: PathBuf) -> Router {
    router_with_events(dest, Events::new())
}

/// All routes, saving uploads under `dest` and publishing progress to `events`.
pub fn router_with_events(dest: PathBuf, events: Events) -> Router {
    api::router(dest, events)
}

/// Serves Zarpa on `listener` until `shutdown` completes or the listener fails.
/// Requests already running are allowed to finish.
pub async fn serve(
    listener: TcpListener,
    dest: PathBuf,
    events: Events,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    axum::serve(listener, router_with_events(dest, events))
        .with_graceful_shutdown(shutdown)
        .await
}
