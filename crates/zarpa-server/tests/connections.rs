//! The PC sees who sends each file and whether the phone page is open, and can cancel an
//! upload or disconnect the device.

use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::http::{Request, StatusCode, header};
use futures_util::stream;
use http_body_util::BodyExt;
use serde_json::Value;
use tempfile::TempDir;
use tokio::sync::broadcast::Receiver;
use tokio::sync::mpsc;
use tower::ServiceExt;
use zarpa_server::{Access, Device, Events, Outbox, PresenceEvent, Sender, TransferEvent};

const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn device() -> Device {
    Device {
        id: "dev1".into(),
        token: TOKEN.into(),
        name: "Pixel".into(),
        paired_at: 1,
    }
}

fn sender() -> Option<Sender> {
    Some(Sender {
        id: "dev1".into(),
        name: "Pixel".into(),
    })
}

fn app() -> (TempDir, Router, Access, Events) {
    let dir = tempfile::tempdir().unwrap();
    let access = Access::with_devices(vec![device()]);
    let events = Events::new();
    let router = zarpa_server::router_full(
        dir.path().to_path_buf(),
        events.clone(),
        access.clone(),
        Outbox::new(),
    );
    (dir, router, access, events)
}

fn chunk(offset: usize, size: usize, bytes: &'static [u8]) -> Request<Body> {
    Request::put(format!("/api/chunk?name=a.bin&size={size}&offset={offset}"))
        .header(header::CONTENT_LENGTH, bytes.len())
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::from(bytes))
        .unwrap()
}

fn status(size: usize) -> Request<Body> {
    Request::get(format!("/api/status?name=a.bin&size={size}"))
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::empty())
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

async fn next<T: Clone>(rx: &mut Receiver<T>) -> T {
    tokio::time::timeout(Duration::from_secs(5), rx.recv())
        .await
        .expect("an event in time")
        .expect("bus open")
}

/// A chunk whose body arrives only as the test sends it.
fn streaming_chunk(size: usize) -> (mpsc::Sender<Bytes>, Request<Body>) {
    let (tx, rx) = mpsc::channel::<Bytes>(4);
    let body = stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|b| (Ok::<_, std::io::Error>(b), rx))
    });
    let req = Request::put(format!("/api/chunk?name=a.bin&size={size}&offset=0"))
        .header(header::CONTENT_LENGTH, size)
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::from_stream(body))
        .unwrap();
    (tx, req)
}

#[tokio::test]
async fn transfer_events_name_the_sending_device() {
    let (_dir, app, _access, events) = app();
    let mut rx = events.subscribe();
    assert_eq!(call(&app, chunk(0, 3, b"abc")).await.0, StatusCode::OK);
    assert_eq!(
        next(&mut rx).await,
        TransferEvent::Progress {
            name: "a.bin".into(),
            size: 3,
            received: 3,
            from: sender(),
        }
    );
    let TransferEvent::Completed { from, .. } = next(&mut rx).await else {
        panic!("expected completion");
    };
    assert_eq!(from, sender());
}

#[tokio::test]
async fn cancelled_upload_is_deleted_and_refused() {
    let (dir, app, access, events) = app();
    assert_eq!(call(&app, chunk(0, 6, b"abc")).await.0, StatusCode::OK);
    let part = std::fs::read_dir(dir.path()).unwrap().count();
    assert_eq!(part, 1, "the .part file is there");
    let mut rx = events.subscribe();

    access.connections().cancel(Some("dev1"), "a.bin", 6);

    let (code, body) = call(&app, chunk(3, 6, b"def")).await;
    assert_eq!(code, StatusCode::GONE);
    assert_eq!(body["error"], "cancelled");
    assert_eq!(
        next(&mut rx).await,
        TransferEvent::Cancelled {
            name: "a.bin".into(),
            size: 6,
            from: sender(),
        }
    );
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    // Retries keep being refused, so the phone does not start over.
    assert_eq!(call(&app, status(6)).await.0, StatusCode::GONE);
}

#[tokio::test]
async fn cancel_stops_a_chunk_that_is_arriving() {
    let (dir, app, access, _events) = app();
    let (tx, req) = streaming_chunk(10);
    let upload = tokio::spawn({
        let app = app.clone();
        async move { app.oneshot(req).await.unwrap().status() }
    });
    tx.send(Bytes::from_static(b"hello")).await.unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;

    access.connections().cancel(Some("dev1"), "a.bin", 10);

    let code = tokio::time::timeout(Duration::from_secs(5), upload)
        .await
        .expect("the upload ends")
        .unwrap();
    assert_eq!(code, StatusCode::GONE);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    drop(tx);
}

#[tokio::test]
async fn cancelling_another_file_changes_nothing() {
    let (_dir, app, access, _events) = app();
    access.connections().cancel(Some("dev1"), "other.bin", 3);
    access.connections().cancel(Some("dev2"), "a.bin", 3);
    assert_eq!(call(&app, chunk(0, 3, b"abc")).await.0, StatusCode::OK);
}

fn presence() -> Request<Body> {
    Request::get("/api/presence")
        .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
        .body(Body::empty())
        .unwrap()
}

#[tokio::test]
async fn an_open_page_marks_the_device_online_until_it_closes() {
    let (_dir, app, access, _events) = app();
    let mut rx = access.connections().subscribe();
    let res = app.clone().oneshot(presence()).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        next(&mut rx).await,
        PresenceEvent::Online {
            device: "dev1".into()
        }
    );
    assert_eq!(access.connections().online(), vec!["dev1".to_string()]);

    drop(res);
    assert_eq!(
        next(&mut rx).await,
        PresenceEvent::Offline {
            device: "dev1".into()
        }
    );
    assert!(access.connections().online().is_empty());
}

#[tokio::test]
async fn presence_needs_a_paired_device() {
    let (_dir, app, _access, _events) = app();
    let req = Request::get("/api/presence").body(Body::empty()).unwrap();
    assert_eq!(call(&app, req).await.0, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn disconnect_closes_the_page_stops_uploads_and_unpairs() {
    let (_dir, app, access, _events) = app();
    let mut rx = access.connections().subscribe();
    let page = app.clone().oneshot(presence()).await.unwrap();
    next(&mut rx).await; // online
    let (tx, req) = streaming_chunk(10);
    let upload = tokio::spawn({
        let app = app.clone();
        async move { app.oneshot(req).await.unwrap().status() }
    });
    tx.send(Bytes::from_static(b"hello")).await.unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;

    assert!(access.disconnect("dev1"));

    let body = tokio::time::timeout(Duration::from_secs(5), page.into_body().collect())
        .await
        .expect("the page stream ends");
    assert!(body.is_ok());
    assert_eq!(
        next(&mut rx).await,
        PresenceEvent::Offline {
            device: "dev1".into()
        }
    );
    let code = tokio::time::timeout(Duration::from_secs(5), upload)
        .await
        .expect("the upload ends")
        .unwrap();
    assert_eq!(code, StatusCode::GONE);
    assert!(access.devices().is_empty());
    assert_eq!(call(&app, status(10)).await.0, StatusCode::UNAUTHORIZED);
    drop(tx);
}
