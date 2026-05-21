use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    proxy::{AppState, hooks::RequestContext},
};

#[derive(Serialize)]
struct BalanceResponse {
    data: BalanceData,
}

#[derive(Serialize)]
struct BalanceData {
    balance_usd: String,
    balance_micro_dollars: i64,
}

/// GET /v1/billing/balance — current balance for the authenticated agent.
pub async fn balance(State(state): State<AppState>, request_ctx: RequestContext) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let balance = state
        .billing()
        .get_balance(&api_key.key)
        .await
        .unwrap_or(crate::billing_types::MicroDollars(0));

    Json(BalanceResponse {
        data: BalanceData {
            balance_usd: format!("${:.2}", balance.to_dollars()),
            balance_micro_dollars: balance.0,
        },
    })
    .into_response()
}

#[derive(Deserialize)]
pub(crate) struct LedgerQuery {
    #[serde(default = "ledger_default_limit")]
    limit: u32,
    #[serde(default)]
    offset: u32,
}

fn ledger_default_limit() -> u32 {
    50
}

#[derive(Serialize)]
struct LedgerResponse {
    data: Vec<LedgerEntry>,
}

#[derive(Serialize)]
struct LedgerEntry {
    id: String,
    kind: String,
    amount_usd: String,
    amount_micro_dollars: i64,
    balance_after_micro_dollars: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    created_at_ms: i64,
}

/// GET /v1/billing/ledger — transaction history for the authenticated agent.
pub async fn ledger(
    State(state): State<AppState>,
    Query(query): Query<LedgerQuery>,
    request_ctx: RequestContext,
) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let limit = query.limit.clamp(1, 200);
    let offset = query.offset;

    let txs = state
        .billing()
        .get_ledger(&api_key.key, limit, offset)
        .await
        .unwrap_or_default();

    let data: Vec<LedgerEntry> = txs
        .into_iter()
        .map(|tx| LedgerEntry {
            id: tx.id,
            kind: format!("{:?}", tx.kind).to_lowercase(),
            amount_usd: format!("${:.6}", tx.amount.to_dollars()),
            amount_micro_dollars: tx.amount.0,
            balance_after_micro_dollars: tx.balance_after.0,
            description: if tx.description.is_empty() {
                None
            } else {
                Some(tx.description)
            },
            created_at_ms: tx.created_at_ms,
        })
        .collect();

    Json(LedgerResponse { data }).into_response()
}

#[derive(Deserialize)]
pub(crate) struct CheckoutRequest {
    amount_usd: f64,
    #[serde(default = "default_success_url")]
    success_url: String,
    #[serde(default = "default_cancel_url")]
    cancel_url: String,
}

fn default_success_url() -> String {
    "https://router.zmail.bot/billing?topup=ok".into()
}

fn default_cancel_url() -> String {
    "https://router.zmail.bot/billing?topup=cancel".into()
}

#[derive(Serialize)]
struct CheckoutResponse {
    url: String,
}

/// POST /v1/billing/checkout — create a Stripe checkout session for top-up.
pub async fn checkout(
    State(state): State<AppState>,
    request_ctx: RequestContext,
    Json(body): Json<CheckoutRequest>,
) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    match state
        .billing()
        .create_checkout_session(
            &api_key.key,
            body.amount_usd,
            &body.success_url,
            &body.cancel_url,
        )
        .await
    {
        Ok(url) => Json(CheckoutResponse { url }).into_response(),
        Err(e) => (
            axum::http::StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": { "message": e.to_string(), "code": "stripe_error" }
            })),
        )
            .into_response(),
    }
}

/// POST /v1/billing/webhook — Stripe webhook endpoint (raw body).
///
/// The body is read as raw bytes and passed to the billing provider for
/// signature verification and processing.
pub async fn webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let signature = headers
        .get("stripe-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    match state
        .billing()
        .handle_stripe_webhook(&body, signature)
        .await
    {
        Ok(()) => Json(serde_json::json!({ "received": true })).into_response(),
        Err(e) => (
            axum::http::StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": { "message": e.to_string(), "code": "webhook_error" }
            })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
pub(crate) struct VoucherRedeemRequest {
    code: String,
}

#[derive(Serialize)]
struct VoucherRedeemResponse {
    data: VoucherRedeemData,
}

#[derive(Serialize)]
struct VoucherRedeemData {
    amount_usd: String,
    balance_after_usd: String,
}

/// POST /v1/billing/voucher/redeem — redeem a voucher code for credits.
pub async fn redeem_voucher(
    State(state): State<AppState>,
    request_ctx: RequestContext,
    Json(body): Json<VoucherRedeemRequest>,
) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    match state
        .billing()
        .redeem_voucher(&api_key.key, &body.code)
        .await
    {
        Ok(tx) => Json(VoucherRedeemResponse {
            data: VoucherRedeemData {
                amount_usd: format!("${:.2}", tx.amount.to_dollars()),
                balance_after_usd: format!("${:.2}", tx.balance_after.to_dollars()),
            },
        })
        .into_response(),
        Err(e) => (
            axum::http::StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": { "message": e.to_string(), "code": "voucher_error" }
            })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
pub(crate) struct VoucherCreateRequest {
    amount_usd: f64,
    #[serde(default)]
    max_redemptions: u32,
    #[serde(default)]
    expires_at_ms: i64,
}

/// POST /v1/billing/voucher/create — create a new voucher (admin operation).
pub async fn create_voucher(
    State(state): State<AppState>,
    Json(body): Json<VoucherCreateRequest>,
) -> Response {
    let amount = crate::billing_types::MicroDollars::from_dollars(body.amount_usd);

    match state
        .billing()
        .create_voucher(amount, body.max_redemptions, body.expires_at_ms)
        .await
    {
        Ok(voucher) => Json(serde_json::json!({
            "data": {
                "code": voucher.code,
                "amount_usd": format!("${:.2}", voucher.amount.to_dollars()),
                "max_redemptions": voucher.max_redemptions,
                "expires_at_ms": voucher.expires_at_ms,
            }
        }))
        .into_response(),
        Err(e) => (
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": { "message": e.to_string(), "code": "voucher_create_error" }
            })),
        )
            .into_response(),
    }
}
