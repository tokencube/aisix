use axum::{
    Json,
    extract::{Query, State},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    proxy::{AppState, hooks::RequestContext},
};

#[derive(Serialize)]
struct CreditsResponse {
    data: CreditsData,
}

#[derive(Serialize)]
struct CreditsData {
    total_credits: f64,
    total_usage: f64,
}

/// GET /v1/credits — return the authenticated agent's credit balance and usage.
///
/// Total credits is the all-time sum of credits added (top-ups, vouchers,
/// refunds, promotions).  Total usage is the absolute sum of all debits
/// (LLM call charges).  Both are computed from the billing ledger capped at
/// the most recent 2000 transactions.
pub async fn credits(State(state): State<AppState>, request_ctx: RequestContext) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let ledger = state
        .billing()
        .get_ledger(&api_key.key, 2000, 0)
        .await
        .unwrap_or_default();

    let (total_credits, total_usage) = ledger.iter().fold((0f64, 0f64), |(credits, usage), tx| {
        if tx.amount.0 > 0 {
            (credits + tx.amount.to_dollars(), usage)
        } else {
            (credits, usage + (-tx.amount.to_dollars()))
        }
    });

    Json(CreditsResponse {
        data: CreditsData {
            total_credits: (total_credits * 100.0).round() / 100.0,
            total_usage: (total_usage * 1e9).round() / 1e9,
        },
    })
    .into_response()
}

#[derive(Deserialize)]
pub(crate) struct CreditsHistoryQuery {
    #[serde(default = "default_limit")]
    limit: u32,
}

fn default_limit() -> u32 {
    50
}

#[derive(Serialize)]
struct CreditsHistoryResponse {
    data: CreditsHistoryData,
}

#[derive(Serialize)]
struct CreditsHistoryData {
    entries: Vec<HistoryEntry>,
    total_credits_cents: i64,
}

#[derive(Serialize)]
struct HistoryEntry {
    id: String,
    amount_cents: i64,
    amount_usd: String,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    r#ref: Option<String>,
    balance_after_cents: i64,
    created_at: String,
}

/// GET /v1/credits/history — return paginated transaction history for the
/// authenticated agent, newest first.
pub async fn credits_history(
    State(state): State<AppState>,
    Query(query): Query<CreditsHistoryQuery>,
    request_ctx: RequestContext,
) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let limit = query.limit.clamp(1, 200);

    let ledger = state
        .billing()
        .get_ledger(&api_key.key, limit, 0)
        .await
        .unwrap_or_default();

    let total_credits_cents: i64 = ledger
        .iter()
        .filter(|tx| tx.amount.0 > 0)
        .map(|tx| tx.amount.0 / 10)
        .sum();

    let entries: Vec<HistoryEntry> = ledger
        .into_iter()
        .map(|tx| {
            let amount_cents = tx.amount.0 / 10;
            HistoryEntry {
                id: tx.id,
                amount_cents,
                amount_usd: format!("{:.2}", tx.amount.to_dollars()),
                kind: transaction_kind_str(&tx.kind),
                r#ref: tx.trace_id,
                balance_after_cents: tx.balance_after.0 / 10,
                created_at: tx.created_at_ms.to_string(),
            }
        })
        .collect();

    Json(CreditsHistoryResponse {
        data: CreditsHistoryData {
            entries,
            total_credits_cents,
        },
    })
    .into_response()
}

fn transaction_kind_str(kind: &crate::billing_types::TransactionKind) -> String {
    match kind {
        crate::billing_types::TransactionKind::TopUp => "topup".into(),
        crate::billing_types::TransactionKind::Voucher => "voucher".into(),
        crate::billing_types::TransactionKind::LlmCall => "llm_call".into(),
        crate::billing_types::TransactionKind::Refund => "refund".into(),
        crate::billing_types::TransactionKind::Adjustment => "adjustment".into(),
        crate::billing_types::TransactionKind::Promotional => "promotional".into(),
    }
}
