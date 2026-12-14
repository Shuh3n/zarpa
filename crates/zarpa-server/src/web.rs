//! The page phones and other PCs open in their browser.

use axum::http::header;
use axum::response::{Html, IntoResponse};

pub async fn index() -> Html<&'static str> {
    Html(include_str!("../web/index.html"))
}

/// Design tokens shared with the desktop app (single source: `design/tokens.css`).
pub async fn tokens() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/css; charset=utf-8")],
        include_str!("../../../design/tokens.css"),
    )
}
