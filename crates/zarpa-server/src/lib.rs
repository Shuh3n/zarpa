//! HTTP adapter for Zarpa: chunked uploads, downloads and the embedded phone web client.

mod api;
mod approval;
mod auth;
mod events;
mod store;
mod web;

use std::future::Future;
use std::net::SocketAddr;
use std::path::PathBuf;

use axum::Router;
use tokio::net::TcpListener;

pub use approval::{ApprovalEvent, Approvals, IncomingRequest};
pub use auth::{Access, Device};
pub use events::{Events, TransferEvent};

/// All routes, saving uploads under `dest`, open to anyone, with nobody listening to events.
pub fn router(dest: PathBuf) -> Router {
    router_with(dest, Events::new(), Access::open())
}

/// All routes, open to anyone, publishing progress to `events`.
pub fn router_with_events(dest: PathBuf, events: Events) -> Router {
    router_with(dest, events, Access::open())
}

/// All routes, publishing progress to `events`, with uploads limited by `access`.
pub fn router_with(dest: PathBuf, events: Events, access: Access) -> Router {
    api::router(dest, events, access)
}

/// Serves `app` on `listener` until `shutdown` completes or the listener fails.
/// Requests already running are allowed to finish.
pub async fn serve(
    listener: TcpListener,
    app: Router,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    // Connection info names devices by address when no PIN is required.
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown)
    .await
}
