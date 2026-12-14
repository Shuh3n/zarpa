//! End-to-end tests of the upload API against a temporary destination folder.

use std::fs;
use std::path::Path;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

fn app() -> (TempDir, Router) {
    let dir = tempfile::tempdir().unwrap();
    let router = zarpa_server::router(dir.path().to_path_buf());
    (dir, router)
}

fn query(name: &str, size: usize) -> String {
    let mut encoded = String::new();
    for b in name.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            encoded.push(b as char);
        } else {
            encoded.push_str(&format!("%{b:02X}"));
        }
    }
    format!("name={encoded}&size={size}")
}

async fn send(app: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

async fn status(app: &Router, name: &str, size: usize) -> (StatusCode, Value) {
    let req = Request::get(format!("/api/status?{}", query(name, size)))
        .body(Body::empty())
        .unwrap();
    send(app, req).await
}

async fn put_chunk(
    app: &Router,
    name: &str,
    size: usize,
    offset: usize,
    data: &[u8],
) -> (StatusCode, Value) {
    let req = Request::put(format!("/api/chunk?{}&offset={offset}", query(name, size)))
        .header(header::CONTENT_LENGTH, data.len())
        .body(Body::from(data.to_vec()))
        .unwrap();
    send(app, req).await
}

fn read(dir: &Path, rel: &str) -> Vec<u8> {
    fs::read(dir.join(rel)).unwrap()
}

#[tokio::test]
async fn status_of_unknown_file_is_zero() {
    let (_dir, app) = app();
    assert_eq!(
        status(&app, "a.txt", 10).await,
        (StatusCode::OK, json!({"offset": 0, "complete": false}))
    );
}

#[tokio::test]
async fn upload_in_chunks_creates_file_and_removes_part() {
    let (dir, app) = app();
    let data = b"hello world";
    assert_eq!(
        put_chunk(&app, "Trip/day 1/a.txt", 11, 0, &data[..6]).await,
        (StatusCode::OK, json!({"offset": 6, "complete": false}))
    );
    assert!(dir.path().join("Trip/day 1/a.txt.11.part").is_file());
    assert_eq!(
        put_chunk(&app, "Trip/day 1/a.txt", 11, 6, &data[6..]).await,
        (StatusCode::OK, json!({"offset": 11, "complete": true}))
    );
    assert_eq!(read(dir.path(), "Trip/day 1/a.txt"), data);
    assert!(!dir.path().join("Trip/day 1/a.txt.11.part").exists());
    assert_eq!(
        status(&app, "Trip/day 1/a.txt", 11).await,
        (StatusCode::OK, json!({"offset": 11, "complete": true}))
    );
}

#[tokio::test]
async fn status_resumes_from_partial_upload() {
    let (_dir, app) = app();
    put_chunk(&app, "v.mov", 10, 0, b"1234").await;
    assert_eq!(
        status(&app, "v.mov", 10).await,
        (StatusCode::OK, json!({"offset": 4, "complete": false}))
    );
}

#[tokio::test]
async fn resumes_partial_uploads_left_by_drop_py() {
    let (dir, app) = app();
    fs::write(dir.path().join("v.mov.10.part"), b"12345").unwrap();
    assert_eq!(
        put_chunk(&app, "v.mov", 10, 5, b"67890").await,
        (StatusCode::OK, json!({"offset": 10, "complete": true}))
    );
    assert_eq!(read(dir.path(), "v.mov"), b"1234567890");
}

#[tokio::test]
async fn wrong_offset_is_rejected_without_writing() {
    let (dir, app) = app();
    put_chunk(&app, "v.mov", 10, 0, b"1234").await;
    assert_eq!(
        put_chunk(&app, "v.mov", 10, 0, b"1234").await,
        (
            StatusCode::CONFLICT,
            json!({"offset": 4, "complete": false})
        )
    );
    assert_eq!(read(dir.path(), "v.mov.10.part"), b"1234");
}

#[tokio::test]
async fn finished_file_is_skipped() {
    let (dir, app) = app();
    put_chunk(&app, "v.mov", 3, 0, b"abc").await;
    assert_eq!(
        put_chunk(&app, "v.mov", 3, 0, b"abc").await,
        (StatusCode::CONFLICT, json!({"offset": 3, "complete": true}))
    );
    assert_eq!(read(dir.path(), "v.mov"), b"abc");
}

#[tokio::test]
async fn chunk_past_size_is_rejected() {
    let (dir, app) = app();
    let (code, _) = put_chunk(&app, "v.mov", 3, 0, b"abcd").await;
    assert_eq!(code, StatusCode::PAYLOAD_TOO_LARGE);
    assert!(!dir.path().join("v.mov.3.part").exists());
}

#[tokio::test]
async fn chunk_without_content_length_is_rejected() {
    let (_dir, app) = app();
    let req = Request::put(format!("/api/chunk?{}&offset=0", query("v.mov", 3)))
        .body(Body::from_stream(futures_util::stream::iter([Ok::<
            _,
            std::io::Error,
        >(
            axum::body::Bytes::from_static(b"abc"),
        )])))
        .unwrap();
    let (code, _) = send(&app, req).await;
    assert_eq!(code, StatusCode::LENGTH_REQUIRED);
}

#[tokio::test]
async fn body_longer_than_declared_is_rejected_and_rolled_back() {
    let (dir, app) = app();
    put_chunk(&app, "v.mov", 10, 0, b"12").await;
    let req = Request::put(format!("/api/chunk?{}&offset=2", query("v.mov", 10)))
        .header(header::CONTENT_LENGTH, 2)
        .body(Body::from_stream(futures_util::stream::iter([Ok::<
            _,
            std::io::Error,
        >(
            axum::body::Bytes::from_static(b"3456"),
        )])))
        .unwrap();
    let (code, _) = send(&app, req).await;
    assert_eq!(code, StatusCode::BAD_REQUEST);
    assert_eq!(read(dir.path(), "v.mov.10.part"), b"12");
}

#[tokio::test]
async fn path_traversal_stays_inside_destination() {
    let (dir, app) = app();
    put_chunk(&app, "../../evil.txt", 1, 0, b"x").await;
    put_chunk(&app, r"C:\Windows\win.ini", 1, 0, b"y").await;
    assert_eq!(read(dir.path(), "evil.txt"), b"x");
    assert_eq!(read(dir.path(), "C/Windows/win.ini"), b"y");
    assert!(!dir.path().parent().unwrap().join("evil.txt").exists());
}

#[tokio::test]
async fn empty_file_is_created() {
    let (dir, app) = app();
    assert_eq!(
        put_chunk(&app, "empty.txt", 0, 0, b"").await,
        (StatusCode::OK, json!({"offset": 0, "complete": true}))
    );
    assert_eq!(read(dir.path(), "empty.txt"), b"");
}

#[tokio::test]
async fn different_file_with_same_name_is_not_overwritten() {
    let (dir, app) = app();
    fs::write(dir.path().join("a.txt"), b"old file").unwrap();
    put_chunk(&app, "a.txt", 3, 0, b"new").await;
    assert_eq!(read(dir.path(), "a.txt"), b"old file");
    assert_eq!(read(dir.path(), "a (1).txt"), b"new");
}

#[tokio::test]
async fn concurrent_uploads_of_the_same_chunk_write_it_once() {
    let (dir, app) = app();
    let data = vec![7u8; 64 * 1024];
    let (a, b) = tokio::join!(
        put_chunk(&app, "big.bin", data.len() * 2, 0, &data),
        put_chunk(&app, "big.bin", data.len() * 2, 0, &data),
    );
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [StatusCode::OK, StatusCode::CONFLICT]);
    assert_eq!(
        read(dir.path(), &format!("big.bin.{}.part", data.len() * 2)).len(),
        data.len()
    );
}

#[tokio::test]
async fn same_name_different_sizes_at_once_keeps_both_files() {
    for _ in 0..50 {
        let (dir, app) = app();
        let (a, b) = tokio::join!(
            put_chunk(&app, "r.bin", 3, 0, b"AAA"),
            put_chunk(&app, "r.bin", 4, 0, b"BBBB"),
        );
        assert_eq!((a.0, b.0), (StatusCode::OK, StatusCode::OK));
        let mut contents: Vec<Vec<u8>> = fs::read_dir(dir.path())
            .unwrap()
            .map(|e| fs::read(e.unwrap().path()).unwrap())
            .collect();
        contents.sort();
        assert_eq!(contents, [b"AAA".to_vec(), b"BBBB".to_vec()]);
    }
}

#[tokio::test]
async fn part_shaped_name_is_not_confused_with_an_upload_in_progress() {
    let (dir, app) = app();
    put_chunk(&app, "x", 3, 0, b"ab").await;
    assert_eq!(
        status(&app, "x.3.part", 2).await,
        (StatusCode::OK, json!({"offset": 0, "complete": false}))
    );
    put_chunk(&app, "x.3.part", 2, 0, b"zz").await;
    assert_eq!(read(dir.path(), "x.3.part"), b"ab");
    assert_eq!(read(dir.path(), "x.3.part_"), b"zz");
}

#[tokio::test]
async fn very_long_name_is_saved_shortened() {
    let (dir, app) = app();
    let name = format!("{}.txt", "n".repeat(300));
    let (code, _) = put_chunk(&app, &name, 2, 0, b"ok").await;
    assert_eq!(code, StatusCode::OK);
    let saved = fs::read_dir(dir.path()).unwrap().next().unwrap().unwrap();
    let saved = saved.file_name().into_string().unwrap();
    assert_eq!(saved.len(), 200);
    assert!(saved.ends_with(".txt"));
}

#[tokio::test]
async fn phone_page_is_served() {
    let (_dir, app) = app();
    let res = app
        .oneshot(Request::get("/").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let html = res.into_body().collect().await.unwrap().to_bytes();
    let html = String::from_utf8_lossy(&html);
    assert!(html.contains("Zarpa"));
    assert!(html.contains("/api/chunk"));
    assert!(html.contains("/api/devices"), "lists devices to relay to");
    assert!(
        html.contains("nameTaken"),
        "explains a name the PC already has"
    );
    assert!(html.contains("Enviar a este PC"), "has the Spanish texts");
    assert!(html.contains("/api/pair"), "asks for the PIN");
    assert!(html.contains("/api/outbox"), "lists downloads from the PC");
    assert!(html.contains("/api/session"), "checks pairing on load");
    assert!(html.contains("status === 507"), "explains a full disk");
    assert!(html.contains("status === 403"), "explains a refusal");
}

#[tokio::test]
async fn design_tokens_are_served_as_css() {
    let (_dir, app) = app();
    let res = app
        .oneshot(Request::get("/tokens.css").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers()[header::CONTENT_TYPE],
        "text/css; charset=utf-8"
    );
    let css = res.into_body().collect().await.unwrap().to_bytes();
    assert!(String::from_utf8_lossy(&css).contains("--c-primary"));
}
