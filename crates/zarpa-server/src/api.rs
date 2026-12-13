//! Upload API: `GET /api/status` and `PUT /api/chunk`.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, put};
use axum::{Json, Router};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use zarpa_core::safe_path::SafeRelPath;
use zarpa_core::transfer::{self, ChunkRejection, Progress};

use crate::store::FsStore;
use crate::web;

type AppState = Arc<FsStore>;

pub fn router(dest: PathBuf) -> Router {
    Router::new()
        .route("/", get(web::index))
        .route("/tokens.css", get(web::tokens))
        .route("/api/status", get(status))
        .route("/api/chunk", put(chunk))
        .with_state(Arc::new(FsStore::new(dest)))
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

async fn status(State(store): State<AppState>, Query(q): Query<FileQuery>) -> Json<ProgressBody> {
    let path = transfer::upload_path(&q.name);
    Json(store.progress(&path, q.size).await.into())
}

/// How long a chunk upload may stay silent before the server stops waiting for it.
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);

async fn chunk(
    State(store): State<AppState>,
    Query(q): Query<ChunkQuery>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let Some(len) = content_length(&headers) else {
        return error(StatusCode::LENGTH_REQUIRED, "Content-Length is required");
    };
    // The work runs in its own task so a client that disconnects cannot cancel it half way:
    // the bytes that arrived are written, the lock is released, and the client resumes.
    tokio::spawn(receive_chunk(store, q, len, body))
        .await
        .unwrap_or_else(|err| error(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()))
}

async fn receive_chunk(store: AppState, q: ChunkQuery, len: u64, body: Body) -> Response {
    let path = transfer::upload_path(&q.name);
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

    match write_chunk(&store, &path, q.size, q.offset, len, body).await {
        Ok(WriteOutcome::Written(offset)) => {
            let complete = offset == q.size;
            if complete {
                if let Err(err) = store.finalize(&path, q.size).await {
                    return error(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string());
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

async fn write_chunk(
    store: &FsStore,
    path: &SafeRelPath,
    size: u64,
    offset: u64,
    len: u64,
    body: Body,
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
        written += bytes.len() as u64;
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

fn error(code: StatusCode, message: &str) -> Response {
    (code, Json(serde_json::json!({ "error": message }))).into_response()
}
