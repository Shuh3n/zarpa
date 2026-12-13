//! HTTP adapter for Zarpa: chunked uploads, downloads and the embedded phone web client.

mod api;
mod store;
mod web;

use std::path::PathBuf;

use axum::Router;
use tokio::net::TcpListener;

/// All routes, saving uploads under `dest`.
pub fn router(dest: PathBuf) -> Router {
    api::router(dest)
}

/// Serves Zarpa on `listener` until the task is dropped or the listener fails.
pub async fn serve(listener: TcpListener, dest: PathBuf) -> std::io::Result<()> {
    axum::serve(listener, router(dest)).await
}
