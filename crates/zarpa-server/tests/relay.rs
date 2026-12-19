//! Phone to phone: files a paired phone sends to another one through the PC.

use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;
use zarpa_server::{Access, Device, Events, Outbox};

const TOKEN_A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TOKEN_B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOKEN_C: &str = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

fn device(id: &str, token: &str, name: &str, at: u64) -> Device {
    Device {
        id: id.into(),
        token: token.into(),
        name: name.into(),
        paired_at: at,
        trusted: false,
    }
}

struct Fixture {
    dir: TempDir,
    app: Router,
    access: Access,
    outbox: Outbox,
}

fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let access = Access::with_devices(vec![
        device("a", TOKEN_A, "Phone A", 1),
        device("b", TOKEN_B, "Phone B", 2),
        device("c", TOKEN_C, "Phone C", 3),
    ]);
    let outbox = Outbox::new();
    let app = zarpa_server::router_full(
        dir.path().join("inbox"),
        Events::new(),
        access.clone(),
        outbox.clone(),
    );
    Fixture {
        dir,
        app,
        access,
        outbox,
    }
}

fn req(
    method: &str,
    uri: &str,
    token: Option<&str>,
    extra: &[(&str, String)],
    body: &[u8],
) -> Request<Body> {
    let mut r = Request::builder().method(method).uri(uri);
    if let Some(t) = token {
        r = r.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    for (k, v) in extra {
        r = r.header(*k, v);
    }
    r.body(Body::from(body.to_vec())).unwrap()
}

async fn call(app: &Router, req: Request<Body>) -> (StatusCode, Vec<u8>) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let body = res.into_body().collect().await.unwrap().to_bytes().to_vec();
    (status, body)
}

async fn json_of(app: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let (status, body) = call(app, req).await;
    (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
}

async fn upload(
    app: &Router,
    token: Option<&str>,
    to: Option<&str>,
    data: &[u8],
) -> (StatusCode, Value) {
    let size = data.len();
    let to = to.map(|t| format!("&to={t}")).unwrap_or_default();
    let mut last = (StatusCode::OK, Value::Null);
    for (i, part) in data.chunks(4).enumerate() {
        let uri = format!("/api/chunk?name=pic.bin&size={size}&offset={}{to}", i * 4);
        last = json_of(
            app,
            req(
                "PUT",
                &uri,
                token,
                &[("content-length", part.len().to_string())],
                part,
            ),
        )
        .await;
        if last.0 != StatusCode::OK {
            return last;
        }
    }
    last
}

async fn list(app: &Router, token: &str) -> Vec<Value> {
    let (status, body) = json_of(app, req("GET", "/api/outbox", Some(token), &[], b"")).await;
    assert_eq!(status, StatusCode::OK);
    body.as_array().unwrap().clone()
}

const DATA: &[u8] = b"0123456789abcdefXYZ";

#[tokio::test]
async fn devices_list_excludes_the_caller_and_is_empty_for_anonymous() {
    let f = fixture();
    let (status, body) = json_of(&f.app, req("GET", "/api/devices", Some(TOKEN_A), &[], b"")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        json!([{"id": "b", "name": "Phone B"}, {"id": "c", "name": "Phone C"}])
    );

    let (status, _) = json_of(&f.app, req("GET", "/api/devices", None, &[], b"")).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "behind the token guard");

    let dir = tempfile::tempdir().unwrap();
    let open = zarpa_server::router(dir.path().to_path_buf());
    let (status, body) = json_of(&open, req("GET", "/api/devices", None, &[], b"")).await;
    assert_eq!((status, body), (StatusCode::OK, json!([])));
}

#[tokio::test]
async fn relayed_file_reaches_only_its_target_and_resumes() {
    let f = fixture();
    let (status, body) = upload(&f.app, Some(TOKEN_A), Some("b"), DATA).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["complete"], true);
    // Saved like any upload.
    assert_eq!(
        std::fs::read(f.dir.path().join("inbox/pic.bin")).unwrap(),
        DATA
    );

    let items = list(&f.app, TOKEN_B).await;
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["from"], "Phone A");
    assert_eq!(items[0]["forDevice"], "b");
    assert_eq!(items[0]["size"], DATA.len());
    let id = items[0]["id"].as_str().unwrap().to_string();

    let get = |token: &str, range: Option<&str>| {
        let extra: Vec<(&str, String)> = range
            .map(|r| vec![("range", r.to_string())])
            .unwrap_or_default();
        req(
            "GET",
            &format!("/api/outbox/{id}"),
            Some(token),
            &extra,
            b"",
        )
    };
    let (status, full) = call(&f.app, get(TOKEN_B, None)).await;
    assert_eq!((status, full.as_slice()), (StatusCode::OK, DATA));
    let (status, tail) = call(&f.app, get(TOKEN_B, Some("bytes=10-"))).await;
    assert_eq!(
        (status, tail.as_slice()),
        (StatusCode::PARTIAL_CONTENT, &DATA[10..])
    );
    // Still there after downloading.
    assert_eq!(list(&f.app, TOKEN_B).await.len(), 1);

    for token in [TOKEN_A, TOKEN_C] {
        assert!(list(&f.app, token).await.is_empty());
        let (status, _) = call(&f.app, get(token, None)).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
}

#[tokio::test]
async fn pc_items_stay_visible_to_everyone() {
    let f = fixture();
    let file = f.dir.path().join("shared.txt");
    std::fs::write(&file, b"hi").unwrap();
    f.outbox.add(file).unwrap();
    upload(&f.app, Some(TOKEN_A), Some("b"), DATA).await;
    for (token, n) in [(TOKEN_A, 1), (TOKEN_B, 2), (TOKEN_C, 1)] {
        let items = list(&f.app, token).await;
        assert_eq!(items.len(), n);
        assert!(items[0].get("from").is_none() && items[0].get("forDevice").is_none());
    }
    assert_eq!(f.outbox.list().len(), 2, "the PC sees everything");
}

#[tokio::test]
async fn unknown_target_or_unpaired_sender_is_refused_before_writing() {
    let f = fixture();
    for to in ["nobody", "a-gone"] {
        let st = format!("/api/status?name=pic.bin&size=3&to={to}");
        let (code, body) = json_of(&f.app, req("GET", &st, Some(TOKEN_A), &[], b"")).await;
        assert_eq!(
            (code, body),
            (StatusCode::BAD_REQUEST, json!({"error": "unknownDevice"}))
        );
        let (code, body) = upload(&f.app, Some(TOKEN_A), Some(to), b"abc").await;
        assert_eq!(
            (code, body),
            (StatusCode::BAD_REQUEST, json!({"error": "unknownDevice"}))
        );
    }
    assert!(
        !f.dir.path().join("inbox").exists()
            || std::fs::read_dir(f.dir.path().join("inbox"))
                .unwrap()
                .count()
                == 0
    );
    assert!(f.outbox.list().is_empty());

    // Anonymous sender (PIN off).
    let dir = tempfile::tempdir().unwrap();
    let open = zarpa_server::router(dir.path().to_path_buf());
    let (code, body) = upload(&open, None, Some("b"), b"abc").await;
    assert_eq!(
        (code, body),
        (StatusCode::BAD_REQUEST, json!({"error": "unknownDevice"}))
    );
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn revoking_the_target_removes_its_relayed_items() {
    let f = fixture();
    upload(&f.app, Some(TOKEN_A), Some("b"), DATA).await;
    assert_eq!(f.outbox.list().len(), 1);
    f.access.revoke("b");
    for _ in 0..50 {
        if f.outbox.list().is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(f.outbox.list().is_empty());
}

#[tokio::test]
async fn upload_without_target_is_unchanged() {
    let f = fixture();
    let (status, body) = upload(&f.app, Some(TOKEN_A), None, DATA).await;
    assert_eq!(
        (status, body["complete"].clone()),
        (StatusCode::OK, json!(true))
    );
    assert!(f.outbox.list().is_empty());
}

#[tokio::test]
async fn ask_before_receiving_gates_a_relayed_upload() {
    let f = fixture();
    f.access.approvals().set_enabled(true);
    let (code, body) = upload(&f.app, Some(TOKEN_A), Some("b"), DATA).await;
    assert_eq!(
        (code, body),
        (StatusCode::FORBIDDEN, json!({"error": "notAccepted"}))
    );
    assert!(f.outbox.list().is_empty());
}

#[tokio::test]
async fn uploads_to_the_pc_are_refused_while_receiving_is_off() {
    let f = fixture();
    f.access.set_receiving(false);
    assert!(!f.access.receiving());

    let (status, body) = upload(&f.app, Some(TOKEN_A), None, DATA).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body, json!({"error": "notReceiving"}));
    let (status, body) = json_of(
        &f.app,
        req(
            "GET",
            "/api/status?name=pic.bin&size=3",
            Some(TOKEN_A),
            &[],
            b"",
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body, json!({"error": "notReceiving"}));
    assert!(!f.dir.path().join("inbox").join("pic.bin").exists());

    f.access.set_receiving(true);
    let (status, _) = upload(&f.app, Some(TOKEN_A), None, DATA).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        std::fs::read(f.dir.path().join("inbox").join("pic.bin")).unwrap(),
        DATA
    );
}

#[tokio::test]
async fn relays_and_the_outbox_keep_working_while_receiving_is_off() {
    let f = fixture();
    f.access.set_receiving(false);
    let (status, body) = upload(&f.app, Some(TOKEN_A), Some("b"), DATA).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(list(&f.app, TOKEN_B).await.len(), 1);
}

#[tokio::test]
async fn receiving_is_on_by_default_and_changes_notify() {
    let access = Access::with_devices(Vec::new());
    assert!(access.receiving());
    let mut changes = access.changes();
    changes.borrow_and_update();
    access.set_receiving(false);
    assert!(changes.has_changed().unwrap());
}
