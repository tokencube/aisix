use axum::{
    Json,
    extract::{Query, State},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    proxy::{AppState, hooks::RequestContext},
};

#[derive(Serialize)]
struct UsageResponse {
    data: UsageData,
}

#[derive(Serialize)]
struct UsageData {
    total_cost: f64,
    total_requests: u64,
    daily: Vec<DailyUsage>,
}

#[derive(Serialize)]
struct DailyUsage {
    date: String,
    cost: f64,
    requests: u64,
}

#[derive(Deserialize)]
pub(crate) struct UsageQuery {
    #[serde(default = "default_days")]
    days: u32,
}

fn default_days() -> u32 {
    30
}

/// GET /v1/usage — return the authenticated agent's usage (cost + requests)
/// broken down by day.
///
/// Aggregates LLM call debits from the billing ledger, grouped by date.
/// Non-LLM-call transactions (top-ups, vouchers, refunds, etc.) are excluded.
pub async fn usage(
    State(state): State<AppState>,
    Query(query): Query<UsageQuery>,
    request_ctx: RequestContext,
) -> Response {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let days = query.days.clamp(1, 365);

    let ledger = state
        .billing()
        .get_ledger(&api_key.key, 2000, 0)
        .await
        .unwrap_or_default();

    // Group LLM call debits by date (YYYY-MM-DD).
    let mut daily_map: BTreeMap<String, (f64, u64)> = BTreeMap::new();
    let mut total_cost = 0f64;
    let mut total_requests: u64 = 0;

    for tx in &ledger {
        if tx.amount.0 >= 0 {
            continue; // skip credits
        }
        // Only count LLM call debits (exclude adjustments, etc.)
        if !matches!(tx.kind, crate::billing_types::TransactionKind::LlmCall) {
            continue;
        }
        let cost = -tx.amount.to_dollars();
        total_cost += cost;
        total_requests += 1;

        // Convert Unix ms timestamp to date string.
        let secs = tx.created_at_ms / 1000;
        let days_since_epoch = secs / 86400;
        let date = epoch_days_to_date(days_since_epoch);

        let entry = daily_map.entry(date).or_insert((0.0, 0));
        entry.0 += cost;
        entry.1 += 1;
    }

    // Trim to the requested number of days (newest first from BTreeMap).
    let daily: Vec<DailyUsage> = daily_map
        .into_iter()
        .rev()
        .take(days as usize)
        .map(|(date, (cost, requests))| DailyUsage {
            date,
            cost: (cost * 1e9).round() / 1e9,
            requests,
        })
        .collect();

    Json(UsageResponse {
        data: UsageData {
            total_cost: (total_cost * 1e9).round() / 1e9,
            total_requests,
            daily,
        },
    })
    .into_response()
}

/// Convert epoch days (days since 1970-01-01) to "YYYY-MM-DD".
fn epoch_days_to_date(days: i64) -> String {
    // Algorithm from Howard Hinnant — valid for civil dates.
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u32;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn epoch_days_sanity() {
        // 1970-01-01 is day 0.
        assert_eq!(epoch_days_to_date(0), "1970-01-01");
        // 2026-01-01 = day 20454.
        assert_eq!(epoch_days_to_date(20454), "2026-01-01");
        // 2026-05-21 = day 20594.
        assert_eq!(epoch_days_to_date(20594), "2026-05-21");
    }
}
