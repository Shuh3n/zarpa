//! The page phones and other PCs open in their browser.

use axum::response::Html;

pub async fn index() -> Html<&'static str> {
    Html(include_str!("../web/index.html"))
}
