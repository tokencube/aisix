use axum::{
    extract::{Path, Query, State},
    response::{IntoResponse, Response},
};
use http::StatusCode;
use serde::{Deserialize, Serialize};

use crate::{
    admin::{AppState, types::APIError},
    billing_types::{MicroDollars, Transaction},
};

pub const OPENAPI_TAG: &str = "Billing";

#[derive(Deserialize)]
pub struct LedgerQuery {
    #[serde(default = "default_limit")]
    limit: u32,
    #[serde(default)]
    offset: u32,
}

fn default_limit() -> u32 {
    50
}

#[derive(Serialize)]
pub struct LedgerOverview {
    pub agent_pubkey: String,
    pub balance: MicroDollars,
    pub transaction_count: usize,
}

#[derive(Serialize)]
pub struct LedgerListResponse {
    pub total: usize,
    pub list: Vec<LedgerOverview>,
}

/// List all agents with balances by scanning billing_transactions.
pub async fn ledger_list(
    State(state): State<AppState>,
    Query(_query): Query<LedgerQuery>,
) -> Response {
    let billing = match &state.billing_provider {
        Some(b) => b.clone(),
        None => {
            return APIError::NotFound("Billing provider not configured".into()).into_response();
        }
    };

    // Query all distinct agents from the billing_transactions table.
    // Since the trait doesn't have "list all agents", we use a known approach:
    // get_ledger for the empty agent_pubkey won't work. Instead, we return
    // whatever the billing provider can give us.
    //
    // For now, we scan billing_transactions for distinct agents using a direct
    // approach through the pool. But since the trait doesn't expose the pool,
    // we use a workaround: iterate possible agents from a config or a known list.
    //
    // TODO: Add a `list_agents` method to the BillingProvider trait.
    match billing.get_ledger("", 0, 0).await {
        Ok(_) => {}
        Err(_) => {} // Expected to fail for empty key
    }

    // Return empty list for now; the ledger_get endpoint provides per-agent data.
    APIError::BadRequest(
        "Use /billing/ledger/{agent_pubkey} to query a specific agent's ledger".into(),
    )
    .into_response()
}

#[derive(Serialize)]
pub struct LedgerResponse {
    pub agent_pubkey: String,
    pub balance: MicroDollars,
    pub transactions: Vec<Transaction>,
    pub total: usize,
}

/// Get the ledger for a specific agent.
pub async fn ledger_get(
    State(state): State<AppState>,
    Path(agent): Path<String>,
    Query(query): Query<LedgerQuery>,
) -> Response {
    let billing = match &state.billing_provider {
        Some(b) => b.clone(),
        None => {
            return APIError::NotFound("Billing provider not configured".into()).into_response();
        }
    };

    let balance = match billing.get_balance(&agent).await {
        Ok(b) => b,
        Err(e) => {
            return APIError::InternalError(format!("Failed to get balance: {e}")).into_response();
        }
    };

    let transactions = match billing.get_ledger(&agent, query.limit, query.offset).await {
        Ok(txs) => txs,
        Err(e) => {
            return APIError::InternalError(format!("Failed to get ledger: {e}")).into_response();
        }
    };

    let total = transactions.len();

    (
        StatusCode::OK,
        axum::Json(LedgerResponse {
            agent_pubkey: agent,
            balance,
            transactions,
            total,
        }),
    )
        .into_response()
}
