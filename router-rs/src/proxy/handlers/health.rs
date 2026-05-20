use axum::{Json, extract::State, http::StatusCode, response::IntoResponse};
use serde_json::json;

use crate::proxy::AppState;

pub async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let model_count = state.resources().models.list().len();
    let provider_count = state.resources().providers.list().len();

    let healthy = model_count > 0 && provider_count > 0;
    let code = if healthy {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };

    (
        code,
        Json(json!({
            "status": if healthy { "ok" } else { "degraded" },
            "version": env!("CARGO_PKG_VERSION"),
            "models": model_count,
            "providers": provider_count,
        })),
    )
        .into_response()
}

pub async fn ready(State(state): State<AppState>) -> impl IntoResponse {
    let model_count = state.resources().models.list().len();

    if model_count > 0 {
        (StatusCode::OK, Json(json!({ "status": "ready" }))).into_response()
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "status": "not_ready", "reason": "no models loaded" })),
        )
            .into_response()
    }
}

pub async fn live() -> impl IntoResponse {
    Json(json!({ "status": "alive", "uptime_secs": 0 }))
}
