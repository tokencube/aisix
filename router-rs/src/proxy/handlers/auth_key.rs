use axum::{
    Json,
    extract::State,
    response::{IntoResponse, Response},
};
use serde::Serialize;

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    proxy::{AppState, hooks::RequestContext},
};

#[derive(Serialize)]
struct AuthKeyResponse {
    data: AuthKeyData,
}

#[derive(Serialize)]
struct AuthKeyData {
    label: String,
    key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    limit: Option<serde_json::Value>,
    usage: u64,
    is_free_tier: bool,
    rate_limit: Option<AuthKeyRateLimit>,
}

#[derive(Serialize)]
struct AuthKeyRateLimit {
    requests: u64,
    interval: String,
}

pub async fn auth_key(State(state): State<AppState>, request_ctx: RequestContext) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let masked_key = if api_key.key.len() > 11 {
        format!(
            "{}***{}",
            &api_key.key[..7],
            &api_key.key[api_key.key.len().saturating_sub(4)..]
        )
    } else {
        api_key.key.clone()
    };

    let rate_limit = api_key.rate_limit.as_ref().map(|rl| AuthKeyRateLimit {
        requests: rl.request_per_minute.unwrap_or(100),
        interval: "1m".to_string(),
    });

    let usage = state
        .billing()
        .get_ledger(&api_key.key, 2000, 0)
        .await
        .unwrap_or_default()
        .iter()
        .filter(|tx| {
            tx.amount.0 < 0 && matches!(tx.kind, crate::billing_types::TransactionKind::LlmCall)
        })
        .count() as u64;

    Json(AuthKeyResponse {
        data: AuthKeyData {
            label: api_key.id.clone(),
            key: masked_key,
            limit: None,
            usage,
            is_free_tier: true,
            rate_limit,
        },
    })
    .into_response()
}
