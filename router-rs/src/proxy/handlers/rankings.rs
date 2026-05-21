use axum::{
    Json,
    extract::State,
    response::{IntoResponse, Response},
};
use http::StatusCode;

use crate::proxy::AppState;

/// GET /v1/rankings — model usage rankings (last 7 days).
///
/// Aggregates billing transactions for LLM calls across all API keys,
/// grouped by model name extracted from the transaction description.
#[fastrace::trace]
pub async fn rankings(State(state): State<AppState>) -> Response {
    match state.billing().get_model_rankings(7).await {
        Ok(data) => {
            let total: u64 = data.iter().map(|r| r.total_calls as u64).sum();
            Json(serde_json::json!({
                "object": "list",
                "data": data,
                "total": total,
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": {
                    "message": format!("Failed to fetch rankings: {}", err),
                    "code": 500,
                }
            })),
        )
            .into_response(),
    }
}
