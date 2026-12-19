//! "Ask before receiving": a device waits for the PC to accept it before uploading.

use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;
use zarpa_server::{Access, ApprovalEvent, Device, Events};

const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn device() -> Device {
    Device {
        id: "dev1".into(),
        token: TOKEN.into(),
        name: "iPhone".into(),
        paired_at: 1,
        trusted: false,
    }
}

fn app(timeout: Duration) -> (TempDir, Router, Access) {
    let dir = tempfile::tempdir().unwrap();
    let access = Access::with_devices(vec![device()]).with_answer_timeout(timeout);
    access.approvals().set_enabled(true);
    let router = zarpa_server::router_with(dir.path().to_path_buf(), Events::new(), access.clone());
    (dir, router, access)
}

fn status() -> Request<Body> {
    Request::get("/api/status?name=a.txt&size=3")
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::empty())
        .unwrap()
}

fn chunk() -> Request<Body> {
    Request::put("/api/chunk?name=a.txt&size=3&offset=0")
        .header(header::CONTENT_LENGTH, 3)
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::from("abc"))
        .unwrap()
}

async fn call(app: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// The next request the PC is asked about.
async fn next_request(events: &mut tokio::sync::broadcast::Receiver<ApprovalEvent>) -> String {
    loop {
        if let ApprovalEvent::Requested {
            id,
            from,
            file,
            size,
        } = events.recv().await.unwrap()
        {
            assert_eq!((from.as_str(), file.as_str(), size), ("iPhone", "a.txt", 3));
            return id;
        }
    }
}

#[tokio::test]
async fn accepted_device_uploads_without_asking_again() {
    let (dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    let id = next_request(&mut events).await;
    assert_eq!(access.approvals().pending().len(), 1);
    assert!(access.approvals().answer(&id, true));

    assert_eq!(waiting.await.unwrap().0, StatusCode::OK);
    assert_eq!(call(&app, chunk()).await.0, StatusCode::OK);
    assert_eq!(
        call(&app, status()).await.0,
        StatusCode::OK,
        "no second prompt"
    );
    assert!(access.approvals().pending().is_empty());
    assert_eq!(std::fs::read(dir.path().join("a.txt")).unwrap(), b"abc");
}

#[tokio::test]
async fn declined_device_gets_403() {
    let (dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    let id = next_request(&mut events).await;
    access.approvals().answer(&id, false);
    let (code, body) = waiting.await.unwrap();
    assert_eq!(code, StatusCode::FORBIDDEN);
    assert_eq!(body, json!({ "error": "declined" }));
    assert_eq!(
        events.recv().await.unwrap(),
        ApprovalEvent::Resolved {
            id,
            accepted: false
        }
    );
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn no_answer_in_time_counts_as_declined() {
    let (_dir, app, access) = app(Duration::from_millis(100));
    let mut events = access.approvals().subscribe();
    let (code, body) = call(&app, status()).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    assert_eq!(body, json!({ "error": "declined" }));
    let id = next_request(&mut events).await;
    assert_eq!(
        events.recv().await.unwrap(),
        ApprovalEvent::Resolved {
            id,
            accepted: false
        },
        "the PC's modal closes"
    );
    assert!(access.approvals().pending().is_empty());
}

#[tokio::test]
async fn chunk_before_acceptance_is_refused_without_asking() {
    let (dir, app, access) = app(Duration::from_secs(10));
    let (code, body) = call(&app, chunk()).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    assert_eq!(body, json!({ "error": "notAccepted" }));
    assert!(access.approvals().pending().is_empty());
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn parallel_requests_from_one_device_ask_once() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let first = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    let id = next_request(&mut events).await;
    let second = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(access.approvals().pending().len(), 1);
    access.approvals().answer(&id, true);
    assert_eq!(first.await.unwrap().0, StatusCode::OK);
    assert_eq!(second.await.unwrap().0, StatusCode::OK);
}

#[tokio::test]
async fn turning_the_setting_off_lets_waiting_devices_in() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    next_request(&mut events).await;
    access.approvals().set_enabled(false);
    assert_eq!(waiting.await.unwrap().0, StatusCode::OK);
}

#[tokio::test]
async fn off_by_default() {
    let access = Access::with_devices(vec![device()]);
    assert!(!access.approvals().enabled());
    let dir = tempfile::tempdir().unwrap();
    let app = zarpa_server::router_with(dir.path().to_path_buf(), Events::new(), access);
    assert_eq!(call(&app, status()).await.0, StatusCode::OK);
}

#[tokio::test]
async fn without_a_pin_the_requester_is_named_by_address() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    access.set_require_pin(false);
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move {
            let req = Request::get("/api/status?name=a.txt&size=3")
                .body(Body::empty())
                .unwrap();
            call(&app, req).await
        }
    });
    let ApprovalEvent::Requested { id, from, .. } = events.recv().await.unwrap() else {
        panic!("expected a request");
    };
    assert_eq!(from, "unknown", "no socket address in this test");
    access.approvals().answer(&id, true);
    assert_eq!(waiting.await.unwrap().0, StatusCode::OK);
}

#[tokio::test]
async fn turning_the_setting_off_and_on_asks_waiting_devices_again() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    next_request(&mut events).await;
    access.approvals().set_enabled(false);
    assert_eq!(waiting.await.unwrap().0, StatusCode::OK);
    access.approvals().set_enabled(true);
    let (code, body) = call(&app, chunk()).await;
    assert_eq!(
        code,
        StatusCode::FORBIDDEN,
        "letting it in while off is no acceptance"
    );
    assert_eq!(body, json!({ "error": "notAccepted" }));
}

#[tokio::test]
async fn question_closes_when_the_device_hangs_up() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    let id = next_request(&mut events).await;
    waiting.abort();
    let resolved = tokio::time::timeout(Duration::from_secs(2), events.recv())
        .await
        .expect("the PC's question closes")
        .unwrap();
    assert_eq!(
        resolved,
        ApprovalEvent::Resolved {
            id,
            accepted: false
        }
    );
    assert!(access.approvals().pending().is_empty());
}

#[tokio::test]
async fn question_stays_while_another_request_still_waits() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let first = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    let id = next_request(&mut events).await;
    let second = tokio::spawn({
        let app = app.clone();
        async move { call(&app, status()).await }
    });
    tokio::time::sleep(Duration::from_millis(50)).await;
    first.abort();
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(access.approvals().pending().len(), 1);
    access.approvals().answer(&id, true);
    assert_eq!(second.await.unwrap().0, StatusCode::OK);
}

fn access_request() -> Request<Body> {
    Request::get("/api/access")
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::empty())
        .unwrap()
}

/// The next connection request the PC is asked about: no file yet.
async fn next_connect(events: &mut tokio::sync::broadcast::Receiver<ApprovalEvent>) -> String {
    loop {
        if let ApprovalEvent::Requested {
            id,
            from,
            file,
            size,
        } = events.recv().await.unwrap()
        {
            assert_eq!((from.as_str(), file.as_str(), size), ("iPhone", "", 0));
            return id;
        }
    }
}

#[tokio::test]
async fn connecting_asks_the_pc_before_any_file_and_lets_uploads_in() {
    let (dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, access_request()).await }
    });
    let id = next_connect(&mut events).await;
    assert!(access.approvals().answer(&id, true));
    assert_eq!(
        waiting.await.unwrap(),
        (StatusCode::OK, json!({ "accepted": true }))
    );

    assert_eq!(
        call(&app, status()).await.0,
        StatusCode::OK,
        "no second prompt"
    );
    assert_eq!(call(&app, chunk()).await.0, StatusCode::OK);
    assert_eq!(call(&app, access_request()).await.0, StatusCode::OK);
    assert!(access.approvals().pending().is_empty());
    assert_eq!(std::fs::read(dir.path().join("a.txt")).unwrap(), b"abc");
}

#[tokio::test]
async fn a_declined_connection_gets_403_and_can_ask_again() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, access_request()).await }
    });
    let id = next_connect(&mut events).await;
    access.approvals().answer(&id, false);
    assert_eq!(
        waiting.await.unwrap(),
        (StatusCode::FORBIDDEN, json!({ "error": "declined" }))
    );
    assert_eq!(call(&app, chunk()).await.0, StatusCode::FORBIDDEN);

    let again = tokio::spawn({
        let app = app.clone();
        async move { call(&app, access_request()).await }
    });
    let id = next_connect(&mut events).await;
    access.approvals().answer(&id, true);
    assert_eq!(again.await.unwrap().0, StatusCode::OK);
}

#[tokio::test]
async fn connecting_without_asking_is_allowed_at_once() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    access.approvals().set_enabled(false);
    assert_eq!(
        call(&app, access_request()).await,
        (StatusCode::OK, json!({ "accepted": true }))
    );
}

#[tokio::test]
async fn connecting_needs_a_paired_device() {
    let (_dir, app, _access) = app(Duration::from_secs(10));
    let req = Request::get("/api/access").body(Body::empty()).unwrap();
    assert_eq!(call(&app, req).await.0, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn an_always_allowed_device_connects_and_uploads_without_asking() {
    let (dir, app, access) = app(Duration::from_secs(10));
    assert!(access.set_trusted("dev1", true));
    assert_eq!(call(&app, access_request()).await.0, StatusCode::OK);
    assert_eq!(call(&app, status()).await.0, StatusCode::OK);
    assert_eq!(call(&app, chunk()).await.0, StatusCode::OK);
    assert!(access.approvals().pending().is_empty());
    assert_eq!(std::fs::read(dir.path().join("a.txt")).unwrap(), b"abc");
}

#[tokio::test]
async fn a_device_no_longer_always_allowed_is_asked_again() {
    let (_dir, app, access) = app(Duration::from_millis(200));
    access.set_trusted("dev1", true);
    access.set_trusted("dev1", false);
    assert_eq!(call(&app, chunk()).await.0, StatusCode::FORBIDDEN);
    assert_eq!(call(&app, access_request()).await.0, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn a_request_names_the_paired_device_asking() {
    let (_dir, app, access) = app(Duration::from_secs(10));
    let mut events = access.approvals().subscribe();
    let waiting = tokio::spawn({
        let app = app.clone();
        async move { call(&app, access_request()).await }
    });
    let id = next_connect(&mut events).await;
    let pending = access.approvals().pending();
    assert_eq!(pending[0].device_id.as_deref(), Some("dev1"));
    assert_eq!(
        serde_json::to_value(&pending[0]).unwrap()["deviceId"],
        "dev1"
    );
    access.approvals().answer(&id, true);
    waiting.await.unwrap();
}
