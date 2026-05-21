use axum::{extract::State, http::StatusCode, response::IntoResponse};

use crate::proxy::AppState;

pub async fn metrics(State(state): State<AppState>) -> impl IntoResponse {
    let model_count = state.resources().models.list().len();
    let provider_count = state.resources().providers.list().len();

    let mut output = state.metrics_handle().render();

    // Append static info metrics
    output.push_str(&format!(
        "\naisix_info{{version=\"{v}\",git_hash=\"{h}\"}} 1\n\
         aisix_models{{type=\"registered\"}} {m}\n\
         aisix_providers{{type=\"registered\"}} {p}\n",
        v = env!("CARGO_PKG_VERSION"),
        h = crate::GIT_HASH,
        m = model_count,
        p = provider_count,
    ));

    (
        StatusCode::OK,
        [(
            axum::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4",
        )],
        output,
    )
        .into_response()
}
