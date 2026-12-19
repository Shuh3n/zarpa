//! Live transfer events: the in-process bus and `GET /api/events`.

use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use tempfile::TempDir;
use tokio::sync::broadcast::Receiver;
use tower::ServiceExt;
use zarpa_server::{Events, TransferEvent};

fn app() -> (TempDir, Events, Router) {
    let dir = tempfile::tempdir().unwrap();
    let events = Events::new();
    let router = zarpa_server::router_with_events(dir.path().to_path_buf(), events.clone());
    (dir, events, router)
}

async fn put(app: &Router, name: &str, size: usize, offset: usize, bytes: &[u8]) -> StatusCode {
    let req = Request::put(format!(
        "/api/chunk?name={name}&size={size}&offset={offset}"
    ))
    .header(header::CONTENT_LENGTH, bytes.len())
    .body(Body::from(bytes.to_vec()))
    .unwrap();
    app.clone().oneshot(req).await.unwrap().status()
}

async fn next(rx: &mut Receiver<TransferEvent>) -> TransferEvent {
    tokio::time::timeout(Duration::from_secs(5), rx.recv())
        .await
        .expect("an event in time")
        .expect("bus open")
}

#[tokio::test]
async fn upload_reports_progress_then_completion() {
    let (dir, events, app) = app();
    let mut rx = events.subscribe();

    assert_eq!(
        put(&app, "clips%2Fa.mov", 10, 0, b"hello").await,
        StatusCode::OK
    );
    assert_eq!(
        next(&mut rx).await,
        TransferEvent::Progress {
            name: "clips/a.mov".into(),
            size: 10,
            received: 5,
            from: None,
        }
    );

    assert_eq!(
        put(&app, "clips%2Fa.mov", 10, 5, b"world").await,
        StatusCode::OK
    );
    assert_eq!(
        next(&mut rx).await,
        TransferEvent::Progress {
            name: "clips/a.mov".into(),
            size: 10,
            received: 10,
            from: None,
        }
    );
    assert_eq!(
        next(&mut rx).await,
        TransferEvent::Completed {
            name: "clips/a.mov".into(),
            size: 10,
            path: dir.path().join("clips").join("a.mov"),
            from: None,
        }
    );
}

#[tokio::test]
async fn completion_reports_the_name_actually_used() {
    let (dir, events, app) = app();
    std::fs::write(dir.path().join("a.txt"), b"other").unwrap();
    let mut rx = events.subscribe();

    put(&app, "a.txt", 3, 0, b"abc").await;
    next(&mut rx).await; // progress
    let TransferEvent::Completed { path, .. } = next(&mut rx).await else {
        panic!("expected completion");
    };
    assert_eq!(path, dir.path().join("a (1).txt"));
}

#[tokio::test]
async fn rejected_chunk_publishes_nothing() {
    let (_dir, events, app) = app();
    let mut rx = events.subscribe();
    assert_eq!(put(&app, "a.txt", 10, 4, b"xx").await, StatusCode::CONFLICT);
    assert!(rx.try_recv().is_err());
}

#[tokio::test]
async fn events_endpoint_streams_json_events() {
    let (_dir, _events, app) = app();
    let res = app
        .clone()
        .oneshot(Request::get("/api/events").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()[header::CONTENT_TYPE], "text/event-stream");

    put(&app, "b.bin", 2, 0, b"ok").await;

    let mut body = res.into_body();
    let mut text = String::new();
    while !text.contains("\"completed\"") {
        let frame = tokio::time::timeout(Duration::from_secs(5), body.frame())
            .await
            .expect("an event in time")
            .expect("stream open")
            .unwrap();
        if let Ok(data) = frame.into_data() {
            text.push_str(std::str::from_utf8(&data).unwrap());
        }
    }
    assert!(
        text.contains(r#"data: {"type":"progress","name":"b.bin","size":2,"received":2}"#),
        "{text}"
    );
    assert!(
        text.contains(r#""type":"completed","name":"b.bin","size":2"#),
        "{text}"
    );
}

#[tokio::test]
async fn serve_stops_on_shutdown() {
    let dir = tempfile::tempdir().unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let server = tokio::spawn(zarpa_server::serve(
        listener,
        zarpa_server::router(dir.path().to_path_buf()),
        async {
            let _ = stopped.await;
        },
    ));
    stop.send(()).unwrap();
    tokio::time::timeout(Duration::from_secs(5), server)
        .await
        .expect("server stops in time")
        .unwrap()
        .unwrap();
}

#[tokio::test]
async fn long_chunk_reports_progress_while_it_arrives() {
    const MIB: usize = 1024 * 1024;
    let (_dir, events, app) = app();
    let mut rx = events.subscribe();
    let parts = (0..3).map(|_| Ok::<_, std::io::Error>(vec![7u8; MIB]));
    let req = Request::put(format!("/api/chunk?name=big.bin&size={}&offset=0", 3 * MIB))
        .header(header::CONTENT_LENGTH, 3 * MIB)
        .body(Body::from_stream(futures_util::stream::iter(parts)))
        .unwrap();
    assert_eq!(
        app.clone().oneshot(req).await.unwrap().status(),
        StatusCode::OK
    );

    let mut received = Vec::new();
    while let TransferEvent::Progress { received: r, .. } = next(&mut rx).await {
        received.push(r);
    }
    assert_eq!(received, [MIB as u64, 2 * MIB as u64, 3 * MIB as u64]);
}
