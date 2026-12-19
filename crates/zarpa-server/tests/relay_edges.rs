//! Edge cases of the phone to phone relay, first written as probes by the F6 verifier.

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
    _dir: TempDir,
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
        _dir: dir,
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

const DATA: &[u8] = b"0123456789abcdefXYZ";

#[tokio::test]
async fn a_file_the_pc_already_has_is_still_relayed_once() {
    let f = fixture();
    // A first sends the file to the PC only, then the same file to B: the PC already has it,
    // so the sender skips every chunk, and B must still be offered it.
    let (s, _) = upload(&f.app, Some(TOKEN_A), None, DATA).await;
    assert_eq!(s, StatusCode::OK);
    let st = "/api/status?name=pic.bin&size=19&to=b";
    for _ in 0..2 {
        let (s, body) = json_of(&f.app, req("GET", st, Some(TOKEN_A), &[], b"")).await;
        assert_eq!(
            (s, body),
            (StatusCode::OK, json!({"offset": 19, "complete": true}))
        );
    }
    let items = f.outbox.list();
    assert_eq!(items.len(), 1, "offered to B exactly once: {items:?}");
    assert_eq!(items[0].for_device.as_deref(), Some("b"));
    let (s, b) = json_of(&f.app, req("GET", "/api/outbox", Some(TOKEN_B), &[], b"")).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(b.as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn with_the_pin_off_anonymous_callers_see_nothing_relayed() {
    let f = fixture();
    upload(&f.app, Some(TOKEN_A), Some("b"), DATA).await;
    let id = f.outbox.list()[0].id.clone();
    f.access.set_require_pin(false);
    let (s, b) = json_of(&f.app, req("GET", "/api/outbox", None, &[], b"")).await;
    assert_eq!((s, b), (StatusCode::OK, json!([])));
    for m in ["GET", "HEAD"] {
        let (s, _) = call(
            &f.app,
            req(
                m,
                &format!("/api/outbox/{id}"),
                None,
                &[("range", "bytes=0-3".into())],
                b"",
            ),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{m}");
        let (s, _) = call(
            &f.app,
            req(m, &format!("/api/outbox/{id}"), Some(TOKEN_C), &[], b""),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{m} C");
    }
    let (s, b) = json_of(&f.app, req("GET", "/api/devices", None, &[], b"")).await;
    assert_eq!((s, b), (StatusCode::OK, json!([])));
    let (s, b) = upload(&f.app, None, Some("b"), DATA).await;
    assert_eq!(
        (s, b),
        (StatusCode::BAD_REQUEST, json!({"error":"unknownDevice"}))
    );
    // cookie token
    let (s, _) = call(
        &f.app,
        req(
            "GET",
            &format!("/api/outbox/{id}"),
            None,
            &[("cookie", format!("zarpa_token={TOKEN_B}"))],
            b"",
        ),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = call(
        &f.app,
        req(
            "GET",
            &format!("/api/outbox/{id}"),
            None,
            &[("cookie", format!("zarpa_token={TOKEN_C}"))],
            b"",
        ),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_bad_target_is_refused_before_asking_and_a_revoke_mid_upload_stops_it() {
    let f = fixture();
    f.access.approvals().set_enabled(true);
    let st = "/api/status?name=pic.bin&size=3&to=zzz";
    let r = tokio::time::timeout(
        Duration::from_millis(500),
        json_of(&f.app, req("GET", st, Some(TOKEN_A), &[], b"")),
    )
    .await
    .expect("must not wait for approval");
    assert_eq!(r.0, StatusCode::BAD_REQUEST);
    f.access.approvals().set_enabled(false);
    // revoke mid upload
    let (s, _) = json_of(
        &f.app,
        req(
            "PUT",
            "/api/chunk?name=pic.bin&size=19&offset=0&to=b",
            Some(TOKEN_A),
            &[("content-length", "4".into())],
            b"0123",
        ),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    f.access.revoke("b");
    let (s, b) = json_of(
        &f.app,
        req(
            "PUT",
            "/api/chunk?name=pic.bin&size=19&offset=4&to=b",
            Some(TOKEN_A),
            &[("content-length", "15".into())],
            &DATA[4..],
        ),
    )
    .await;
    assert_eq!(
        (s, b),
        (StatusCode::BAD_REQUEST, json!({"error":"unknownDevice"}))
    );
    assert!(f.outbox.list().is_empty());
}

#[tokio::test]
async fn a_file_another_device_sent_is_never_relayed_by_name() {
    let f = fixture();
    // C sent pic.bin to the PC. A guesses its name and size and asks to relay it: A never
    // uploaded those bytes, so the PC must not hand C's file to anyone.
    let (s, _) = upload(&f.app, Some(TOKEN_C), None, DATA).await;
    assert_eq!(s, StatusCode::OK);
    let st = "/api/status?name=pic.bin&size=19&to=b";
    let (s, body) = json_of(&f.app, req("GET", st, Some(TOKEN_A), &[], b"")).await;
    assert_eq!(
        (s, body),
        (StatusCode::CONFLICT, json!({"error": "nameTaken"}))
    );
    assert!(f.outbox.list().is_empty());
}

#[tokio::test]
async fn a_device_cannot_relay_to_itself() {
    let f = fixture();
    let (s, _) = upload(&f.app, Some(TOKEN_C), None, DATA).await;
    assert_eq!(s, StatusCode::OK);
    let st = "/api/status?name=pic.bin&size=19&to=a";
    let (s, body) = json_of(&f.app, req("GET", st, Some(TOKEN_A), &[], b"")).await;
    assert_eq!(
        (s, body),
        (StatusCode::BAD_REQUEST, json!({"error": "unknownDevice"}))
    );
    assert!(f.outbox.list().is_empty());
}

#[tokio::test]
async fn a_repeated_to_is_refused() {
    let f = fixture();
    let (s, b) = json_of(
        &f.app,
        req(
            "PUT",
            "/api/chunk?name=d.bin&size=2&offset=0&to=zzz&to=b",
            Some(TOKEN_A),
            &[("content-length", "2".into())],
            b"ab",
        ),
    )
    .await;
    assert_eq!(
        (s, b),
        (StatusCode::BAD_REQUEST, json!({"error": "unknownDevice"}))
    );
    assert!(f.outbox.list().is_empty());
}
