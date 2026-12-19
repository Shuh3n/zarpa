//! The outbox: files the PC offers to paired phones, with resumable `Range` downloads.

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;
use zarpa_server::{Access, Device, Events, Outbox};

const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const CONTENT: &[u8] = b"0123456789";

struct Fixture {
    _dir: TempDir,
    app: Router,
    outbox: Outbox,
    access: Access,
    id: String,
}

fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("photo é.bin");
    std::fs::write(&file, CONTENT).unwrap();
    let access = Access::with_devices(vec![Device {
        id: "dev1".into(),
        token: TOKEN.into(),
        name: "iPhone".into(),
        paired_at: 1,
        trusted: false,
    }]);
    let outbox = Outbox::new();
    let id = outbox.add(file).unwrap().id;
    let app = zarpa_server::router_full(
        dir.path().join("inbox"),
        Events::new(),
        access.clone(),
        outbox.clone(),
    );
    Fixture {
        _dir: dir,
        app,
        outbox,
        access,
        id,
    }
}

fn get(uri: &str, range: Option<&str>) -> Request<Body> {
    let mut req = Request::get(uri).header(header::AUTHORIZATION, format!("Bearer {TOKEN}"));
    if let Some(range) = range {
        req = req.header(header::RANGE, range);
    }
    req.body(Body::empty()).unwrap()
}

async fn call(app: &Router, req: Request<Body>) -> (StatusCode, axum::http::HeaderMap, Vec<u8>) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let headers = res.headers().clone();
    let body = res.into_body().collect().await.unwrap().to_bytes().to_vec();
    (status, headers, body)
}

fn header_of(headers: &axum::http::HeaderMap, name: header::HeaderName) -> &str {
    headers.get(name).unwrap().to_str().unwrap()
}

#[tokio::test]
async fn both_routes_need_a_paired_token() {
    let f = fixture();
    for uri in ["/api/outbox".to_string(), format!("/api/outbox/{}", f.id)] {
        let (status, _, _) = call(&f.app, Request::get(&uri).body(Body::empty()).unwrap()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{uri}");
    }
}

#[tokio::test]
async fn list_follows_add_and_remove_without_exposing_paths() {
    let f = fixture();
    let (status, _, body) = call(&f.app, get("/api/outbox", None)).await;
    assert_eq!(status, StatusCode::OK);
    let list: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(
        list,
        json!([{ "id": f.id, "name": "photo é.bin", "size": 10 }])
    );
    assert!(!String::from_utf8_lossy(&body).contains("inbox"));

    assert!(f.outbox.remove(&f.id));
    assert!(!f.outbox.remove(&f.id), "removing twice reports nothing");
    let (_, _, body) = call(&f.app, get("/api/outbox", None)).await;
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap(), json!([]));
}

#[tokio::test]
async fn full_download_has_the_download_headers() {
    let f = fixture();
    let (status, headers, body) = call(&f.app, get(&format!("/api/outbox/{}", f.id), None)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, CONTENT);
    assert_eq!(header_of(&headers, header::ACCEPT_RANGES), "bytes");
    assert_eq!(header_of(&headers, header::CONTENT_LENGTH), "10");
    assert_eq!(
        header_of(&headers, header::CONTENT_TYPE),
        "application/octet-stream"
    );
    assert_eq!(
        header_of(&headers, header::CONTENT_DISPOSITION),
        "attachment; filename*=UTF-8''photo%20%C3%A9.bin"
    );
}

#[tokio::test]
async fn ranges_answer_206_with_the_exact_bytes() {
    let f = fixture();
    let uri = format!("/api/outbox/{}", f.id);
    for (range, expected, content_range) in [
        ("bytes=2-5", &b"2345"[..], "bytes 2-5/10"),
        ("bytes=5-", &b"56789"[..], "bytes 5-9/10"),
        ("bytes=-3", &b"789"[..], "bytes 7-9/10"),
        ("bytes=8-100", &b"89"[..], "bytes 8-9/10"),
    ] {
        let (status, headers, body) = call(&f.app, get(&uri, Some(range))).await;
        assert_eq!(status, StatusCode::PARTIAL_CONTENT, "{range}");
        assert_eq!(body, expected, "{range}");
        assert_eq!(
            header_of(&headers, header::CONTENT_RANGE),
            content_range,
            "{range}"
        );
        assert_eq!(
            header_of(&headers, header::CONTENT_LENGTH),
            expected.len().to_string(),
            "{range}"
        );
    }
}

#[tokio::test]
async fn unsatisfiable_range_answers_416() {
    let f = fixture();
    let (status, headers, _) = call(
        &f.app,
        get(&format!("/api/outbox/{}", f.id), Some("bytes=100-")),
    )
    .await;
    assert_eq!(status, StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(header_of(&headers, header::CONTENT_RANGE), "bytes */10");
}

#[tokio::test]
async fn malformed_or_multiple_ranges_are_ignored() {
    let f = fixture();
    let uri = format!("/api/outbox/{}", f.id);
    for range in [
        "bytes=abc",
        "bytes=5-2",
        "items=1-2",
        "bytes=0-1,4-5",
        "bytes=",
    ] {
        let (status, _, body) = call(&f.app, get(&uri, Some(range))).await;
        assert_eq!(status, StatusCode::OK, "{range}");
        assert_eq!(body, CONTENT, "{range}");
    }
}

#[tokio::test]
async fn unknown_and_removed_ids_are_404() {
    let f = fixture();
    let (status, _, body) = call(&f.app, get("/api/outbox/deadbeef", None)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({ "error": "notFound" })
    );

    f.outbox.remove(&f.id);
    let (status, _, _) = call(&f.app, get(&format!("/api/outbox/{}", f.id), None)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn file_deleted_from_disk_is_404() {
    let f = fixture();
    let path = f._dir.path().join("photo é.bin");
    std::fs::remove_file(path).unwrap();
    let (status, _, _) = call(&f.app, get(&format!("/api/outbox/{}", f.id), None)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn downloads_do_not_wait_for_approval() {
    let f = fixture();
    f.access.approvals().set_enabled(true);
    let (status, _, body) = call(&f.app, get(&format!("/api/outbox/{}", f.id), None)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, CONTENT);
    let (status, _, _) = call(&f.app, get("/api/outbox", None)).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn add_rejects_directories_and_missing_files() {
    let dir = tempfile::tempdir().unwrap();
    let outbox = Outbox::new();
    assert!(outbox.add(dir.path().to_path_buf()).is_err());
    assert!(outbox.add(dir.path().join("nope")).is_err());
    assert!(outbox.list().is_empty());
}

#[tokio::test]
async fn changes_fire_on_add_and_remove() {
    let f = fixture();
    let mut rx = f.outbox.changes();
    rx.borrow_and_update();
    assert!(f.outbox.remove(&f.id));
    assert!(rx.has_changed().unwrap());
}
