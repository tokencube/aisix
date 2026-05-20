use axum::response::{IntoResponse, Response};

pub async fn metrics() -> Response {
    let output = format!(
        "aisix_info{{version=\"{}\",git_hash=\"{}\"}} 1\n",
        env!("CARGO_PKG_VERSION"),
        crate::GIT_HASH,
    );
    (
        axum::http::StatusCode::OK,
        [(axum::http::header::CONTENT_TYPE, "text/plain; version=0.0.4")],
        output,
    )
        .into_response()
}
