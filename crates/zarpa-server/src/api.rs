//! Upload API: `GET /api/status`, `PUT /api/chunk` and `GET /api/events`.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{FromRef, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use zarpa_core::safe_path::SafeRelPath;
use zarpa_core::transfer::{self, ChunkRejection, Progress};

use crate::auth::Device;
use crate::auth::{self, Access};
use crate::events::{self, Events, TransferEvent};
use crate::outbox::{self, Outbox};
use crate::relay::{self, Relay, Uploaders};
use crate::store::FsStore;
use crate::web;

#[derive(Clone)]
struct AppState {
    store: Arc<FsStore>,
    events: Events,
    access: Access,
    outbox: Outbox,
    uploaders: Uploaders,
}

impl FromRef<AppState> for Uploaders {
    fn from_ref(state: &AppState) -> Self {
        state.uploaders.clone()
    }
}

impl FromRef<AppState> for Outbox {
    fn from_ref(state: &AppState) -> Self {
        state.outbox.clone()
    }
}

impl FromRef<AppState> for Arc<FsStore> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.store)
    }
}

impl FromRef<AppState> for Access {
    fn from_ref(state: &AppState) -> Self {
        state.access.clone()
    }
}

impl FromRef<AppState> for Events {
    fn from_ref(state: &AppState) -> Self {
        state.events.clone()
    }
}

pub fn router(dest: PathBuf, events: Events, access: Access, outbox: Outbox) -> Router {
    relay::spawn_pruning(&access, &outbox);
    let state = AppState {
        store: Arc::new(FsStore::new(dest)),
        events,
        access,
        outbox,
        uploaders: Uploaders::default(),
    };
    // Layers run outside in: the token check, the relay target, "receiving is on", then
    // "ask before receiving".
    let uploads = Router::new()
        .route("/api/status", get(status))
        .route("/api/chunk", put(chunk))
        .route_layer(middleware::from_fn_with_state(
            state.access.clone(),
            auth::require_approval,
        ))
        .route_layer(middleware::from_fn_with_state(
            state.access.clone(),
            auth::require_receiving,
        ))
        // The relay target is checked before the PC is asked about the file.
        .route_layer(middleware::from_fn_with_state(
            state.access.clone(),
            relay::require_target,
        ))
        .route("/api/devices", get(relay::devices))
        .route("/api/events", get(events::stream))
        .route("/api/outbox", get(outbox::list))
        .route("/api/outbox/{id}", get(outbox::download))
        .route_layer(middleware::from_fn_with_state(
            state.access.clone(),
            auth::require_token,
        ));
    Router::new()
        .route("/", get(web::index))
        .route("/tokens.css", get(web::tokens))
        .route("/api/pair", post(auth::pair))
        .route("/api/session", get(auth::session))
        .merge(uploads)
        .with_state(state)
}

#[derive(Deserialize)]
struct FileQuery {
    name: String,
    size: u64,
}

#[derive(Deserialize)]
struct ChunkQuery {
    name: String,
    size: u64,
    offset: u64,
}

#[derive(Serialize)]
struct ProgressBody {
    offset: u64,
    complete: bool,
}

impl From<Progress> for ProgressBody {
    fn from(p: Progress) -> Self {
        Self {
            offset: p.offset,
            complete: p.complete,
        }
    }
}

async fn status(
    State(store): State<Arc<FsStore>>,
    State(access): State<Access>,
    State(outbox): State<Outbox>,
    State(uploaders): State<Uploaders>,
    relay: Option<Extension<Relay>>,
    Query(q): Query<FileQuery>,
) -> Response {
    let path = transfer::upload_path(&q.name);
    let progress = store.progress(&path, q.size).await;
    // The PC may already have this file: the sender would skip every chunk, so the relay is
    // offered here. Only if this sender uploaded it, though: a name and a size prove nothing,
    // and another device's file must never be handed out by guessing them.
    if progress.complete
        && let Some(Extension(relay)) = relay
    {
        let saved = store.absolute(&path);
        if !relay.uploaded(&uploaders, &saved) {
            return error(StatusCode::CONFLICT, "nameTaken");
        }
        relay.offer(&access, &outbox, saved);
    }
    Json(ProgressBody::from(progress)).into_response()
}

/// How long a chunk upload may stay silent before the server stops waiting for it.
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);

async fn chunk(
    State(state): State<AppState>,
    Query(q): Query<ChunkQuery>,
    relay: Option<Extension<Relay>>,
    device: Option<Extension<Device>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let Some(len) = content_length(&headers) else {
        return error(StatusCode::LENGTH_REQUIRED, "Content-Length is required");
    };
    // The work runs in its own task so a client that disconnects cannot cancel it half way:
    // the bytes that arrived are written, the lock is released, and the client resumes.
    let sender = device.map(|d| d.0.id);
    tokio::spawn(receive_chunk(
        state,
        q,
        relay.map(|r| r.0),
        sender,
        len,
        body,
    ))
    .await
    .unwrap_or_else(|err| error(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()))
}

async fn receive_chunk(
    state: AppState,
    q: ChunkQuery,
    relay: Option<Relay>,
    sender: Option<String>,
    len: u64,
    body: Body,
) -> Response {
    let AppState {
        store,
        events,
        access,
        outbox,
        uploaders,
    } = state;
    let path = transfer::upload_path(&q.name);
    let name = path.to_string();
    let _lock = store.lock(&path, q.size).await;

    let progress = store.progress(&path, q.size).await;
    match transfer::check_chunk(progress, q.offset, len, q.size) {
        Ok(()) => {}
        Err(ChunkRejection::AlreadyComplete | ChunkRejection::OffsetMismatch) => {
            // Read the body anyway: some browsers report a network error if the server
            // answers before the upload is consumed. The client then resumes from `offset`.
            drain(body).await;
            return (StatusCode::CONFLICT, Json(ProgressBody::from(progress))).into_response();
        }
        Err(ChunkRejection::ExceedsSize | ChunkRejection::TooLarge) => {
            return (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(ProgressBody::from(progress)),
            )
                .into_response();
        }
    }

    let progress = |received| {
        events.publish(TransferEvent::Progress {
            name: name.clone(),
            size: q.size,
            received,
        })
    };
    // Refuse up front what cannot fit, instead of filling the disk and failing half way.
    if !store.has_room_for(q.size - q.offset) {
        drain(body).await;
        return error(StatusCode::INSUFFICIENT_STORAGE, "diskFull");
    }

    match write_chunk(&store, &path, q.size, q.offset, len, body, &progress).await {
        Ok(WriteOutcome::Written(offset)) => {
            progress(offset);
            let complete = offset == q.size;
            if complete {
                match store.finalize(&path, q.size).await {
                    Ok(saved) => {
                        let saved = store.absolute(&saved);
                        events.publish(TransferEvent::Completed {
                            name: name.clone(),
                            size: q.size,
                            path: saved.clone(),
                        });
                        if let Some(id) = &sender {
                            uploaders.record(saved.clone(), id);
                        }
                        if let Some(relay) = relay {
                            relay.offer(&access, &outbox, saved);
                        }
                    }
                    Err(err) => return error(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()),
                }
            }
            Json(ProgressBody { offset, complete }).into_response()
        }
        Ok(WriteOutcome::LongerThanDeclared) => error(
            StatusCode::BAD_REQUEST,
            "body is longer than Content-Length",
        ),
        Err(err) => error(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()),
    }
}

enum WriteOutcome {
    /// New offset after writing what arrived (less than declared if the client disconnected).
    Written(u64),
    LongerThanDeclared,
}

/// Bytes between progress events while a chunk is still arriving.
const PROGRESS_STEP: u64 = 1024 * 1024;

async fn write_chunk(
    store: &FsStore,
    path: &SafeRelPath,
    size: u64,
    offset: u64,
    len: u64,
    body: Body,
    progress: &impl Fn(u64),
) -> std::io::Result<WriteOutcome> {
    let mut file = store.open_part(path, size, offset).await?;
    let mut written = 0u64;
    let mut stream = body.into_data_stream();
    // A broken frame or a silent client means it went away: keep what arrived, it resumes.
    while let Ok(Some(Ok(bytes))) = tokio::time::timeout(IDLE_TIMEOUT, stream.next()).await {
        if written + bytes.len() as u64 > len {
            file.set_len(offset).await?;
            return Ok(WriteOutcome::LongerThanDeclared);
        }
        file.write_all(&bytes).await?;
        let before = written;
        written += bytes.len() as u64;
        if before / PROGRESS_STEP != written / PROGRESS_STEP && written < len {
            progress(offset + written);
        }
    }
    file.flush().await?;
    Ok(WriteOutcome::Written(offset + written))
}

fn content_length(headers: &HeaderMap) -> Option<u64> {
    headers
        .get(header::CONTENT_LENGTH)?
        .to_str()
        .ok()?
        .parse()
        .ok()
}

/// Reads and discards a rejected body, up to one chunk's worth.
async fn drain(body: Body) {
    let mut stream = body.into_data_stream();
    let mut read = 0u64;
    while let Ok(Some(Ok(bytes))) = tokio::time::timeout(IDLE_TIMEOUT, stream.next()).await {
        read += bytes.len() as u64;
        if read > transfer::MAX_CHUNK_BYTES {
            break;
        }
    }
}

pub(crate) fn error(code: StatusCode, message: &str) -> Response {
    (code, Json(serde_json::json!({ "error": message }))).into_response()
}
