//! Pairing with a PIN, session tokens and the disk check.

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;
use zarpa_server::{Access, Device, Events};

fn app(access: Access) -> (TempDir, Router) {
    let dir = tempfile::tempdir().unwrap();
    let router = zarpa_server::router_with(dir.path().to_path_buf(), Events::new(), access);
    (dir, router)
}

async fn call(app: &Router, req: Request<Body>) -> (StatusCode, Option<String>, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let cookie = res
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().to_string());
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        cookie,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn pair_req(pin: &str) -> Request<Body> {
    Request::post("/api/pair")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({ "pin": pin, "name": "iPhone" }).to_string(),
        ))
        .unwrap()
}

fn status_req(auth: Option<(&str, &str)>) -> Request<Body> {
    let mut req = Request::get("/api/status?name=a.txt&size=3");
    if let Some((name, value)) = auth {
        req = req.header(name, value);
    }
    req.body(Body::empty()).unwrap()
}

fn chunk_req(token: &str, size: u64) -> Request<Body> {
    Request::put(format!("/api/chunk?name=a.txt&size={size}&offset=0"))
        .header(header::CONTENT_LENGTH, 3)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::from("abc"))
        .unwrap()
}

async fn pair(app: &Router, access: &Access) -> String {
    let (status, _, body) = call(app, pair_req(&access.pin())).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["token"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn unpaired_clients_get_401_on_every_upload_api() {
    let (_dir, app) = app(Access::with_devices(Vec::new()));
    let requests = [
        status_req(None),
        Request::put("/api/chunk?name=a.txt&size=3&offset=0")
            .header(header::CONTENT_LENGTH, 3)
            .body(Body::from("abc"))
            .unwrap(),
        Request::get("/api/events").body(Body::empty()).unwrap(),
        status_req(Some((header::AUTHORIZATION.as_str(), "Bearer not-a-token"))),
    ];
    for req in requests {
        let uri = req.uri().clone();
        let (status, _, body) = call(&app, req).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{uri}");
        assert_eq!(body, json!({ "error": "unpaired" }), "{uri}");
    }
}

#[tokio::test]
async fn unpaired_upload_writes_nothing() {
    let (dir, app) = app(Access::with_devices(Vec::new()));
    let req = Request::put("/api/chunk?name=a.txt&size=3&offset=0")
        .header(header::CONTENT_LENGTH, 3)
        .body(Body::from("abc"))
        .unwrap();
    call(&app, req).await;
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn public_routes_stay_open() {
    let (_dir, app) = app(Access::with_devices(Vec::new()));
    for uri in ["/", "/tokens.css"] {
        let (status, _, _) = call(&app, Request::get(uri).body(Body::empty()).unwrap()).await;
        assert_eq!(status, StatusCode::OK, "{uri}");
    }
    let (status, _, body) = call(
        &app,
        Request::get("/api/session").body(Body::empty()).unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "pinRequired": true, "paired": false }));
}

#[tokio::test]
async fn right_pin_gives_a_token_that_works_as_header_and_cookie() {
    let access = Access::with_devices(Vec::new());
    let (_dir, app) = app(access.clone());
    let (status, cookie, body) = call(&app, pair_req(&access.pin())).await;
    assert_eq!(status, StatusCode::OK);
    let token = body["token"].as_str().unwrap();
    assert_eq!(token.len(), 64);
    let cookie = cookie.expect("sets a cookie");
    assert!(
        cookie.starts_with(&format!("zarpa_token={token};")),
        "{cookie}"
    );
    assert!(cookie.contains("HttpOnly"), "{cookie}");
    assert!(cookie.contains("SameSite=Strict"), "{cookie}");

    let bearer = format!("Bearer {token}");
    let (status, _, _) = call(&app, status_req(Some(("authorization", &bearer)))).await;
    assert_eq!(status, StatusCode::OK);
    let cookie_header = format!("other=1; zarpa_token={token}");
    let (status, _, _) = call(&app, status_req(Some(("cookie", &cookie_header)))).await;
    assert_eq!(status, StatusCode::OK);

    let (_, _, session) = call(
        &app,
        Request::get("/api/session")
            .header(header::COOKIE, &cookie_header)
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(session, json!({ "pinRequired": true, "paired": true }));

    let devices = access.devices();
    assert_eq!(devices.len(), 1);
    assert_eq!(devices[0].name, "iPhone");
}

#[tokio::test]
async fn wrong_pin_is_refused() {
    let access = Access::with_devices(Vec::new());
    let (_dir, app) = app(access.clone());
    let wrong = if access.pin() == "000000" {
        "111111"
    } else {
        "000000"
    };
    let (status, cookie, body) = call(&app, pair_req(wrong)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body, json!({ "error": "badPin" }));
    assert!(cookie.is_none());
    assert!(access.devices().is_empty());
}

#[tokio::test]
async fn pin_changes_after_pairing() {
    let access = Access::with_devices(Vec::new());
    let (_dir, app) = app(access.clone());
    let first = access.pin();
    pair(&app, &access).await;
    assert_ne!(access.pin(), first);
    let (status, _, _) = call(&app, pair_req(&first)).await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "an old PIN no longer works"
    );
}

#[tokio::test]
async fn five_wrong_pins_lock_pairing() {
    let access = Access::with_devices(Vec::new());
    let (_dir, app) = app(access.clone());
    let wrong = if access.pin() == "000000" {
        "111111"
    } else {
        "000000"
    };
    for _ in 0..5 {
        assert_eq!(
            call(&app, pair_req(wrong)).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
    let (status, _, body) = call(&app, pair_req(&access.pin())).await;
    assert_eq!(
        status,
        StatusCode::TOO_MANY_REQUESTS,
        "even the right PIN waits"
    );
    assert_eq!(body["error"], "tooManyAttempts");
    assert!(body["retryAfter"].as_u64().unwrap() > 0);
}

#[tokio::test]
async fn revoked_token_gets_401() {
    let access = Access::with_devices(Vec::new());
    let (_dir, app) = app(access.clone());
    let token = pair(&app, &access).await;
    let id = access.devices()[0].id.clone();
    assert!(access.revoke(&id));
    let bearer = format!("Bearer {token}");
    let (status, _, _) = call(&app, status_req(Some(("authorization", &bearer)))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn remembered_devices_stay_paired() {
    let device = Device {
        id: "d1".into(),
        token: "a".repeat(64),
        name: "Pixel".into(),
        paired_at: 1,
        trusted: false,
    };
    let (_dir, app) = app(Access::with_devices(vec![device]));
    let bearer = format!("Bearer {}", "a".repeat(64));
    let (status, _, _) = call(&app, status_req(Some(("authorization", &bearer)))).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn without_required_pin_anyone_can_upload() {
    let access = Access::with_devices(Vec::new());
    access.set_require_pin(false);
    let (_dir, app) = app(access);
    let (status, _, _) = call(&app, status_req(None)).await;
    assert_eq!(status, StatusCode::OK);
    let (_, _, session) = call(
        &app,
        Request::get("/api/session").body(Body::empty()).unwrap(),
    )
    .await;
    assert_eq!(session, json!({ "pinRequired": false, "paired": true }));
}

#[tokio::test]
async fn upload_larger_than_free_space_is_refused() {
    let access = Access::with_devices(Vec::new());
    let (dir, app) = app(access.clone());
    let token = pair(&app, &access).await;
    let (status, _, body) = call(&app, chunk_req(&token, u64::MAX / 2)).await;
    assert_eq!(status, StatusCode::INSUFFICIENT_STORAGE);
    assert_eq!(body, json!({ "error": "diskFull" }));
    assert_eq!(
        std::fs::read_dir(dir.path()).unwrap().count(),
        0,
        "nothing written"
    );

    let (status, _, _) = call(&app, chunk_req(&token, 3)).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "a file that fits still goes through"
    );
}

#[test]
fn pins_are_six_digits() {
    for _ in 0..50 {
        let pin = Access::with_devices(Vec::new()).pin();
        assert_eq!(pin.len(), 6, "{pin}");
        assert!(pin.chars().all(|c| c.is_ascii_digit()), "{pin}");
    }
}

#[test]
fn devices_saved_before_always_allow_existed_load_as_not_trusted() {
    let saved = json!([{ "id": "d1", "token": "t", "name": "iPhone", "pairedAt": 5 }]);
    let devices: Vec<Device> = serde_json::from_value(saved).unwrap();
    assert!(!devices[0].trusted);
    let access = Access::with_devices(devices);
    assert!(access.set_trusted("d1", true));
    assert!(access.devices()[0].trusted);
    assert_eq!(
        serde_json::to_value(&access.devices()[0]).unwrap()["trusted"],
        true
    );
    assert!(!access.set_trusted("nope", true));
}

#[test]
fn a_device_can_be_renamed_but_not_to_a_blank_name() {
    let device = Device {
        id: "d1".into(),
        token: "t".into(),
        name: "iPhone".into(),
        paired_at: 5,
        trusted: false,
    };
    let access = Access::with_devices(vec![device]);
    let mut changes = access.changes();
    changes.mark_unchanged();
    assert!(access.rename("d1", "  iPhone de Ana  "));
    assert_eq!(access.devices()[0].name, "iPhone de Ana");
    assert!(changes.has_changed().unwrap(), "saved after a rename");
    assert!(!access.rename("d1", "   "));
    assert_eq!(access.devices()[0].name, "iPhone de Ana");
    assert!(!access.rename("nope", "x"));
    assert!(access.rename("d1", &"x".repeat(100)));
    assert_eq!(access.devices()[0].name.chars().count(), 40);
}
