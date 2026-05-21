use axum::{
    Json,
    extract::{Path, State},
    response::{IntoResponse, Response},
};
use http::StatusCode;
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

use crate::{
    config::entities::ApiKey,
    proxy::{AppState, hooks::RequestContext},
};

#[derive(Serialize)]
struct KeysListResponse {
    data: Vec<KeyData>,
}

#[derive(Serialize)]
struct KeyResponse {
    data: KeyData,
}

#[derive(Serialize)]
struct KeyData {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<String>,
    label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    scopes: Option<Vec<String>>,
    created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    limit_remaining: Option<u64>,
    usage: u64,
    #[serde(rename = "spending_limit_usd")]
    spending_limit_usd: u64,
    is_provisioning_key: bool,
    disabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    rate_limit: Option<serde_json::Value>,
}

fn generate_api_key() -> String {
    let bytes: [u8; 32] = rand::random();
    format!("zb_{}", hex::encode(bytes))
}

fn mask_key(key: &str) -> String {
    if key.len() > 11 {
        format!("{}***{}", &key[..7], &key[key.len().saturating_sub(4)..])
    } else {
        key.to_string()
    }
}

fn now_iso8601() -> String {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    // Format as ISO 8601 in UTC: "2024-01-15T10:30:00Z"
    let secs = ts % 86400;
    let days_since_epoch = ts / 86400;
    // Compute year/month/day from days since epoch (approximate, good enough for display)
    let (y, m, d) = days_to_ymd(days_since_epoch);
    let h = secs / 3600;
    let min = (secs % 3600) / 60;
    let s = secs % 60;
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{min:02}:{s:02}Z")
}

fn days_to_ymd(days: u64) -> (u64, u64, u64) {
    // Algorithm from http://howardhinnant.github.io/date_algorithms.html
    let z = days + 719468;
    let era = z / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y, m, d)
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateKeyRequest {
    #[serde(default)]
    key: Option<String>,
    #[serde(default)]
    allowed_models: Option<Vec<String>>,
}

fn to_key_data(entry_id: &str, api_key: &ApiKey, reveal_full_key: bool) -> KeyData {
    let rate_limit = api_key.rate_limit.as_ref().map(|rl| {
        serde_json::json!({
            "requests": rl.request_per_minute.unwrap_or(100),
            "interval": "1m",
        })
    });

    KeyData {
        id: entry_id.to_string(),
        key: if reveal_full_key {
            Some(api_key.key.clone())
        } else {
            Some(mask_key(&api_key.key))
        },
        label: entry_id.chars().take(8).collect(),
        scopes: Some(vec!["*".to_string()]),
        created_at: now_iso8601(),
        limit: None,
        limit_remaining: None,
        usage: 0,
        spending_limit_usd: 0,
        is_provisioning_key: false,
        disabled: false,
        rate_limit,
    }
}

/// POST /v1/keys — create a new API key.
#[fastrace::trace]
pub async fn create_key(State(state): State<AppState>, _request_ctx: RequestContext) -> Response {
    let raw_key = generate_api_key();
    let key_id = Uuid::new_v4().to_string();
    let api_key = ApiKey {
        key: raw_key.clone(),
        allowed_models: vec![],
        rate_limit: None,
    };

    let etcd_key = format!("/apikeys/{}", key_id);

    match state.config_provider().put(&etcd_key, &api_key).await {
        Ok(_) => {
            let data = KeyData {
                id: key_id.clone(),
                key: Some(raw_key),
                label: key_id.chars().take(8).collect(),
                scopes: Some(vec!["*".to_string()]),
                created_at: now_iso8601(),
                limit: None,
                limit_remaining: None,
                usage: 0,
                spending_limit_usd: 0,
                is_provisioning_key: false,
                disabled: false,
                rate_limit: None,
            };

            (StatusCode::CREATED, Json(KeyResponse { data })).into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": { "message": format!("Failed to create API key: {}", err), "code": 500 }
            })),
        )
            .into_response(),
    }
}

/// PUT /v1/keys/:key_id — update an API key.
#[fastrace::trace]
pub async fn update_key(
    State(state): State<AppState>,
    Path(key_id): Path<String>,
    _request_ctx: RequestContext,
    Json(req): Json<UpdateKeyRequest>,
) -> Response {
    let etcd_key = format!("/apikeys/{}", key_id);

    match state.config_provider().get::<ApiKey>(&etcd_key).await {
        Ok(Some(entry)) => {
            let mut api_key = entry.value;
            if let Some(new_key) = req.key {
                api_key.key = new_key;
            }
            if let Some(allowed_models) = req.allowed_models {
                api_key.allowed_models = allowed_models;
            }

            match state.config_provider().put(&etcd_key, &api_key).await {
                Ok(_) => {
                    let data = to_key_data(&key_id, &api_key, true);
                    Json(KeyResponse { data }).into_response()
                }
                Err(err) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(serde_json::json!({
                        "error": { "message": format!("Failed to update API key: {}", err), "code": 500 }
                    })),
                )
                    .into_response(),
            }
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({
                "error": { "message": "Key not found", "code": 404 }
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": { "message": format!("Failed to fetch API key: {}", err), "code": 500 }
            })),
        )
            .into_response(),
    }
}

/// GET /v1/keys — list all API keys.
#[fastrace::trace]
pub async fn list_keys(State(state): State<AppState>, _request_ctx: RequestContext) -> Response {
    match state.config_provider().get_all::<ApiKey>("/apikeys").await {
        Ok(entries) => {
            let data: Vec<KeyData> = entries
                .iter()
                .map(|entry| {
                    let rel_key = entry.key.strip_prefix("/apikeys/").unwrap_or(&entry.key);
                    to_key_data(rel_key, &entry.value, false)
                })
                .collect();

            Json(KeysListResponse { data }).into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": { "message": format!("Failed to list API keys: {}", err), "code": 500 }
            })),
        )
            .into_response(),
    }
}

/// GET /v1/keys/:key_id — get a specific API key.
#[fastrace::trace]
pub async fn get_key(
    State(state): State<AppState>,
    Path(key_id): Path<String>,
    _request_ctx: RequestContext,
) -> Response {
    let etcd_key = format!("/apikeys/{}", key_id);

    match state.config_provider().get::<ApiKey>(&etcd_key).await {
        Ok(Some(entry)) => {
            let usage = state
                .billing()
                .get_ledger(&entry.value.key, 2000, 0)
                .await
                .unwrap_or_default()
                .iter()
                .filter(|tx| {
                    tx.amount.0 < 0
                        && matches!(tx.kind, crate::billing_types::TransactionKind::LlmCall)
                })
                .count() as u64;

            let mut data = to_key_data(&key_id, &entry.value, false);
            data.usage = usage;
            Json(KeyResponse { data }).into_response()
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({
                "error": { "message": "Key not found", "code": 404 }
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": { "message": format!("Failed to fetch API key: {}", err), "code": 500 }
            })),
        )
            .into_response(),
    }
}

/// DELETE /v1/keys/:key_id — revoke an API key.
#[fastrace::trace]
pub async fn delete_key(
    State(state): State<AppState>,
    Path(key_id): Path<String>,
    _request_ctx: RequestContext,
) -> Response {
    let etcd_key = format!("/apikeys/{}", key_id);

    match state.config_provider().delete(&etcd_key).await {
        Ok(deleted) if deleted > 0 => {
            Json(serde_json::json!({ "data": { "success": true } })).into_response()
        }
        Ok(_) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({
                "error": { "message": "Key not found or already revoked", "code": 404 }
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": { "message": format!("Failed to revoke API key: {}", err), "code": 500 }
            })),
        )
            .into_response(),
    }
}
