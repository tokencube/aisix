use std::sync::Arc;

use crate::billing_types::{
    BillingError, BillingProvider, MicroDollars, RankingEntry, Transaction, TransactionKind,
    Voucher,
};
use async_trait::async_trait;
use hmac::{Hmac, Mac};
use sha2::Sha256;
use sqlx::{Row, postgres::PgPool};
use uuid::Uuid;

use crate::config::{Database, StripeConfig};

type HmacSha256 = Hmac<Sha256>;

/// Create a billing provider.
///
/// Returns a PostgreSQL-backed implementation when `database.url` is
/// non-empty; falls back to an in-memory implementation otherwise.
pub(crate) async fn create_billing_provider(
    database: &Database,
    stripe: &StripeConfig,
) -> anyhow::Result<Arc<dyn BillingProvider>> {
    if database.url.is_empty() {
        return Ok(Arc::new(InMemoryBillingProvider::default()));
    }

    let pool = Arc::new(super::create_pool(database).await?);
    super::run_migrations(&pool).await?;
    Ok(Arc::new(PgBillingProvider::new(pool, stripe.clone())))
}

/// PostgreSQL-backed billing provider.
#[derive(Debug, Clone)]
pub(crate) struct PgBillingProvider {
    pool: Arc<PgPool>,
    stripe: StripeConfig,
}

impl PgBillingProvider {
    pub fn new(pool: Arc<PgPool>, stripe: StripeConfig) -> Self {
        Self { pool, stripe }
    }
}

#[async_trait]
impl BillingProvider for PgBillingProvider {
    async fn get_balance(&self, agent_pubkey: &str) -> Result<MicroDollars, BillingError> {
        let row = sqlx::query(
            "SELECT COALESCE(SUM(amount), 0)::bigint AS balance \
             FROM billing_transactions WHERE agent_pubkey = $1",
        )
        .bind(agent_pubkey)
        .fetch_one(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("get_balance: {e}")))?;

        let balance: i64 = row.get("balance");
        Ok(MicroDollars(balance))
    }

    async fn deduct(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        description: &str,
    ) -> Result<Transaction, BillingError> {
        let balance = self.get_balance(agent_pubkey).await?;
        if balance < amount {
            return Err(BillingError::InsufficientBalance {
                needed: amount,
                have: balance,
            });
        }

        let balance_after = MicroDollars(balance.0 - amount.0);
        let now_ms = current_time_ms();

        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO billing_transactions \
             (id, agent_pubkey, kind, amount, balance_after, trace_id, created_at_ms, description) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        )
        .bind(id)
        .bind(agent_pubkey)
        .bind("llm_call")
        .bind(-amount.0)
        .bind(balance_after.0)
        .bind(trace_id)
        .bind(now_ms)
        .bind(description)
        .execute(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("deduct: {e}")))?;

        Ok(Transaction {
            id: id.to_string(),
            agent_pubkey: agent_pubkey.into(),
            kind: TransactionKind::LlmCall,
            amount: MicroDollars(-amount.0),
            balance_after,
            trace_id: Some(trace_id.into()),
            created_at_ms: now_ms,
            description: description.into(),
        })
    }

    async fn refund(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        reason: &str,
    ) -> Result<Transaction, BillingError> {
        let balance = self.get_balance(agent_pubkey).await?;
        let balance_after = MicroDollars(balance.0 + amount.0);
        let now_ms = current_time_ms();

        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO billing_transactions \
             (id, agent_pubkey, kind, amount, balance_after, trace_id, created_at_ms, description) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        )
        .bind(id)
        .bind(agent_pubkey)
        .bind("refund")
        .bind(amount.0)
        .bind(balance_after.0)
        .bind(trace_id)
        .bind(now_ms)
        .bind(reason)
        .execute(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("refund: {e}")))?;

        Ok(Transaction {
            id: id.to_string(),
            agent_pubkey: agent_pubkey.into(),
            kind: TransactionKind::Refund,
            amount,
            balance_after,
            trace_id: Some(trace_id.into()),
            created_at_ms: now_ms,
            description: reason.into(),
        })
    }

    async fn get_ledger(
        &self,
        agent_pubkey: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<Transaction>, BillingError> {
        let rows = sqlx::query(
            "SELECT id, agent_pubkey, kind, amount, balance_after, trace_id, created_at_ms, description \
             FROM billing_transactions WHERE agent_pubkey = $1 \
             ORDER BY created_at_ms DESC LIMIT $2 OFFSET $3",
        )
        .bind(agent_pubkey)
        .bind(limit as i64)
        .bind(offset as i64)
        .fetch_all(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("get_ledger: {e}")))?;

        rows.iter()
            .map(|row| {
                let kind_str: String = row.get("kind");
                let kind = match kind_str.as_str() {
                    "top_up" => TransactionKind::TopUp,
                    "voucher" => TransactionKind::Voucher,
                    "llm_call" => TransactionKind::LlmCall,
                    "refund" => TransactionKind::Refund,
                    "adjustment" => TransactionKind::Adjustment,
                    "promotional" => TransactionKind::Promotional,
                    _ => TransactionKind::LlmCall,
                };
                let amount: i64 = row.get("amount");
                let balance_after: i64 = row.get("balance_after");
                let id: Uuid = row.get("id");
                Ok(Transaction {
                    id: id.to_string(),
                    agent_pubkey: row.get("agent_pubkey"),
                    kind,
                    amount: MicroDollars(amount),
                    balance_after: MicroDollars(balance_after),
                    trace_id: row.get("trace_id"),
                    created_at_ms: row.get("created_at_ms"),
                    description: row.get("description"),
                })
            })
            .collect()
    }

    async fn redeem_voucher(
        &self,
        agent_pubkey: &str,
        code: &str,
    ) -> Result<Transaction, BillingError> {
        let row = sqlx::query(
            "SELECT amount, redeemed, max_redemptions, redemption_count, expires_at_ms \
             FROM billing_vouchers WHERE code = $1",
        )
        .bind(code)
        .fetch_optional(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("redeem_voucher: {e}")))?;

        let row = row.ok_or_else(|| BillingError::VoucherError {
            code: code.into(),
            reason: "not found".into(),
        })?;

        let redeemed: bool = row.get("redeemed");
        if redeemed {
            return Err(BillingError::VoucherError {
                code: code.into(),
                reason: "already redeemed".into(),
            });
        }

        let max_redemptions: i32 = row.get("max_redemptions");
        let redemption_count: i32 = row.get("redemption_count");
        if max_redemptions > 0 && redemption_count >= max_redemptions {
            return Err(BillingError::VoucherError {
                code: code.into(),
                reason: "max redemptions reached".into(),
            });
        }

        let expires_at_ms: i64 = row.get("expires_at_ms");
        let now_ms = current_time_ms();
        if expires_at_ms > 0 && now_ms > expires_at_ms {
            return Err(BillingError::VoucherError {
                code: code.into(),
                reason: "expired".into(),
            });
        }

        let amount: i64 = row.get("amount");
        let amount = MicroDollars(amount);

        sqlx::query(
            "UPDATE billing_vouchers SET redeemed = TRUE, redeemed_by = $1, \
             redemption_count = redemption_count + 1 WHERE code = $2",
        )
        .bind(agent_pubkey)
        .bind(code)
        .execute(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("redeem_voucher update: {e}")))?;

        let balance = self.get_balance(agent_pubkey).await?;
        let balance_after = MicroDollars(balance.0 + amount.0);

        let id = Uuid::new_v4();
        let description = format!("Redeemed voucher {code}");
        sqlx::query(
            "INSERT INTO billing_transactions \
             (id, agent_pubkey, kind, amount, balance_after, trace_id, created_at_ms, description) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        )
        .bind(id)
        .bind(agent_pubkey)
        .bind("voucher")
        .bind(amount.0)
        .bind(balance_after.0)
        .bind::<Option<String>>(None)
        .bind(now_ms)
        .bind(&description)
        .execute(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("redeem_voucher insert: {e}")))?;

        Ok(Transaction {
            id: id.to_string(),
            agent_pubkey: agent_pubkey.into(),
            kind: TransactionKind::Voucher,
            amount,
            balance_after,
            trace_id: None,
            created_at_ms: now_ms,
            description,
        })
    }

    async fn create_voucher(
        &self,
        amount: MicroDollars,
        max_redemptions: u32,
        expires_at_ms: i64,
    ) -> Result<Voucher, BillingError> {
        let code = format!(
            "VOUCH-{}",
            Uuid::new_v4()
                .to_string()
                .split('-')
                .next()
                .unwrap_or("0000")
                .to_uppercase()
        );

        sqlx::query(
            "INSERT INTO billing_vouchers \
             (code, amount, max_redemptions, expires_at_ms) \
             VALUES ($1, $2, $3, $4)",
        )
        .bind(&code)
        .bind(amount.0)
        .bind(max_redemptions as i32)
        .bind(expires_at_ms)
        .execute(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("create_voucher: {e}")))?;

        Ok(Voucher {
            code,
            amount,
            redeemed: false,
            redeemed_by: None,
            expires_at_ms,
            max_redemptions,
            redemption_count: 0,
        })
    }

    async fn create_checkout_session(
        &self,
        agent_pubkey: &str,
        amount_usd: f64,
        success_url: &str,
        cancel_url: &str,
    ) -> Result<String, BillingError> {
        let secret = &self.stripe.secret_key;
        if secret.is_empty() {
            return Err(BillingError::Stripe("Stripe not configured".into()));
        }

        let amount_cents = (amount_usd * 100.0).round() as i64;
        if amount_cents < 100 {
            return Err(BillingError::Stripe(
                "amount_usd must be at least 1.00".into(),
            ));
        }

        let description = format!("ZeroRouter credits — ${amount_usd:.2}");

        // Build form-encoded body matching our TS 2.0 pattern
        let body = format!(
            "mode=payment&\
             success_url={success_url}?topup=ok&session={{CHECKOUT_SESSION_ID}}&\
             cancel_url={cancel_url}?topup=cancel&\
             line_items[0][quantity]=1&\
             line_items[0][price_data][currency]=usd&\
             line_items[0][price_data][unit_amount]={amount_cents}&\
             line_items[0][price_data][product_data][name]={description}&\
             metadata[agent_id]={agent_pubkey}&\
             metadata[amount_usd]={amount_usd}"
        );

        let client = reqwest::Client::new();
        let resp = client
            .post("https://api.stripe.com/v1/checkout/sessions")
            .header("Authorization", format!("Bearer {secret}"))
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|e| BillingError::Stripe(format!("checkout request failed: {e}")))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let detail = resp.text().await.unwrap_or_default();
            return Err(BillingError::Stripe(format!("Stripe {status}: {detail}")));
        }

        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| BillingError::Stripe(format!("parse response: {e}")))?;

        let url = json["url"]
            .as_str()
            .ok_or_else(|| BillingError::Stripe("response missing url".into()))?
            .to_string();

        Ok(url)
    }

    async fn handle_stripe_webhook(
        &self,
        payload: &[u8],
        signature: &str,
    ) -> Result<(), BillingError> {
        // Verify signature against live secret first, then test secret
        let live_ok = !self.stripe.webhook_secret.is_empty()
            && verify_stripe_signature(payload, signature, &self.stripe.webhook_secret);
        let test_ok = !self.stripe.test_webhook_secret.is_empty()
            && verify_stripe_signature(payload, signature, &self.stripe.test_webhook_secret);

        if !live_ok && !test_ok {
            return Err(BillingError::Stripe("invalid signature".into()));
        }

        let event: serde_json::Value = serde_json::from_slice(payload)
            .map_err(|e| BillingError::Stripe(format!("invalid JSON: {e}")))?;

        let event_type = event["type"].as_str().unwrap_or("");
        if event_type != "checkout.session.completed" {
            return Ok(());
        }

        let session = &event["data"]["object"];
        let metadata = &session["metadata"];
        let agent_id = metadata["agent_id"].as_str().unwrap_or("");
        let amount_usd: f64 = metadata["amount_usd"]
            .as_str()
            .and_then(|s| s.parse().ok())
            .unwrap_or(0.0);
        let session_id = session["id"].as_str().unwrap_or("");

        if agent_id.is_empty() || amount_usd <= 0.0 || session_id.is_empty() {
            return Err(BillingError::Stripe(
                "missing agent_id/amount_usd/session_id in webhook".into(),
            ));
        }

        // Idempotency: check if we already processed this session
        let ref_id = format!("stripe:{session_id}");
        let existing: Option<Uuid> = sqlx::query_scalar(
            "SELECT id FROM billing_transactions \
             WHERE agent_pubkey = $1 AND kind = 'top_up' AND trace_id = $2 LIMIT 1",
        )
        .bind(agent_id)
        .bind(&ref_id)
        .fetch_optional(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("webhook dedup check: {e}")))?;

        if existing.is_some() {
            return Ok(()); // Already processed
        }

        let amount = MicroDollars::from_dollars(amount_usd);
        let balance = self.get_balance(agent_id).await?;
        let balance_after = MicroDollars(balance.0 + amount.0);
        let now_ms = current_time_ms();
        let id = Uuid::new_v4();

        sqlx::query(
            "INSERT INTO billing_transactions \
             (id, agent_pubkey, kind, amount, balance_after, trace_id, created_at_ms, description) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        )
        .bind(id)
        .bind(agent_id)
        .bind("top_up")
        .bind(amount.0)
        .bind(balance_after.0)
        .bind(&ref_id)
        .bind(now_ms)
        .bind(format!("Stripe top-up ${amount_usd:.2} ({session_id})"))
        .execute(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("webhook credit: {e}")))?;

        Ok(())
    }

    async fn get_model_rankings(&self, days: i32) -> Result<Vec<RankingEntry>, BillingError> {
        let cutoff_ms = current_time_ms() - days as i64 * 86_400_000;

        let rows = sqlx::query(
            "SELECT description, COUNT(*)::bigint AS total_calls, \
             SUM(ABS(amount))::bigint AS total_cost \
             FROM billing_transactions \
             WHERE kind = 'llm_call' AND created_at_ms > $1 \
             GROUP BY description ORDER BY total_calls DESC",
        )
        .bind(cutoff_ms)
        .fetch_all(&*self.pool)
        .await
        .map_err(|e| BillingError::Ledger(format!("get_model_rankings: {e}")))?;

        Ok(rows
            .iter()
            .map(|row| {
                let desc: String = row.get("description");
                let (model, provider) = parse_model_from_desc(&desc);
                let total_calls: i64 = row.get("total_calls");
                let total_cost_micro: i64 = row.get("total_cost");
                RankingEntry {
                    model,
                    provider,
                    total_calls,
                    success_rate: 100.0,
                    avg_latency_ms: 0,
                    total_cost_usd: total_cost_micro as f64 / 1_000_000.0,
                    avg_tokens_per_call: 0,
                }
            })
            .collect())
    }
}

/// Parse model name and provider from billing description.
/// Expected formats: "chat_completion:{model}" or "chat_completion_stream:{model}"
fn parse_model_from_desc(desc: &str) -> (String, String) {
    if let Some(model) = desc.strip_prefix("chat_completion:") {
        (model.to_string(), String::new())
    } else if let Some(model) = desc.strip_prefix("chat_completion_stream:") {
        (model.to_string(), String::new())
    } else {
        (desc.to_string(), String::new())
    }
}

/// Verify a Stripe webhook signature using HMAC-SHA256.
fn verify_stripe_signature(payload: &[u8], header: &str, secret: &str) -> bool {
    // Parse t and v1 from the Stripe-Signature header
    let (t, v1_sigs) = match parse_stripe_sig_header(header) {
        Some(v) => v,
        None => return false,
    };

    // Reject old events (tolerance: 5 minutes)
    let now_sec = current_time_ms() / 1000;
    if (now_sec - t).abs() > 300 {
        return false;
    }

    let signed_payload = format!("{t}.{}", std::str::from_utf8(payload).unwrap_or(""));
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(signed_payload.as_bytes());
    let expected = hex::encode(mac.finalize().into_bytes());

    // Constant-time comparison
    for candidate in &v1_sigs {
        if constant_time_eq(candidate.as_bytes(), expected.as_bytes()) {
            return true;
        }
    }
    false
}

fn parse_stripe_sig_header(header: &str) -> Option<(i64, Vec<String>)> {
    let mut t: Option<i64> = None;
    let mut v1: Vec<String> = Vec::new();

    for part in header.split(',') {
        let (k, v) = part.split_once('=')?;
        match k.trim() {
            "t" => t = v.trim().parse().ok(),
            "v1" => v1.push(v.trim().to_string()),
            _ => {}
        }
    }

    Some((t?, v1))
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b.iter()).fold(0, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// In-memory billing provider for tests and local runs without a database.
#[derive(Debug, Default)]
pub(crate) struct InMemoryBillingProvider {
    transactions: tokio::sync::RwLock<Vec<Transaction>>,
    vouchers: tokio::sync::RwLock<Vec<Voucher>>,
}

#[async_trait]
impl BillingProvider for InMemoryBillingProvider {
    async fn get_balance(&self, agent_pubkey: &str) -> Result<MicroDollars, BillingError> {
        let txs = self.transactions.read().await;
        let balance: i64 = txs
            .iter()
            .filter(|t| t.agent_pubkey == agent_pubkey)
            .map(|t| t.amount.0)
            .sum();
        Ok(MicroDollars(balance))
    }

    async fn deduct(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        description: &str,
    ) -> Result<Transaction, BillingError> {
        let balance = self.get_balance(agent_pubkey).await?;
        if balance < amount {
            return Err(BillingError::InsufficientBalance {
                needed: amount,
                have: balance,
            });
        }
        let balance_after = MicroDollars(balance.0 - amount.0);
        let tx = Transaction {
            id: Uuid::new_v4().to_string(),
            agent_pubkey: agent_pubkey.into(),
            kind: TransactionKind::LlmCall,
            amount: MicroDollars(-amount.0),
            balance_after,
            trace_id: Some(trace_id.into()),
            created_at_ms: current_time_ms(),
            description: description.into(),
        };
        self.transactions.write().await.push(tx.clone());
        Ok(tx)
    }

    async fn refund(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        reason: &str,
    ) -> Result<Transaction, BillingError> {
        let balance = self.get_balance(agent_pubkey).await?;
        let balance_after = MicroDollars(balance.0 + amount.0);
        let tx = Transaction {
            id: Uuid::new_v4().to_string(),
            agent_pubkey: agent_pubkey.into(),
            kind: TransactionKind::Refund,
            amount,
            balance_after,
            trace_id: Some(trace_id.into()),
            created_at_ms: current_time_ms(),
            description: reason.into(),
        };
        self.transactions.write().await.push(tx.clone());
        Ok(tx)
    }

    async fn get_ledger(
        &self,
        agent_pubkey: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<Transaction>, BillingError> {
        let txs = self.transactions.read().await;
        let mut filtered: Vec<Transaction> = txs
            .iter()
            .filter(|t| t.agent_pubkey == agent_pubkey)
            .cloned()
            .collect();
        filtered.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
        Ok(filtered
            .into_iter()
            .skip(offset as usize)
            .take(limit as usize)
            .collect())
    }

    async fn redeem_voucher(
        &self,
        agent_pubkey: &str,
        code: &str,
    ) -> Result<Transaction, BillingError> {
        let mut vouchers = self.vouchers.write().await;
        let v = vouchers
            .iter_mut()
            .find(|v| v.code == code)
            .ok_or_else(|| BillingError::VoucherError {
                code: code.into(),
                reason: "not found".into(),
            })?;
        if v.redeemed {
            return Err(BillingError::VoucherError {
                code: code.into(),
                reason: "already redeemed".into(),
            });
        }
        let now = current_time_ms();
        if v.expires_at_ms > 0 && now > v.expires_at_ms {
            return Err(BillingError::VoucherError {
                code: code.into(),
                reason: "expired".into(),
            });
        }
        v.redeemed = true;
        v.redeemed_by = Some(agent_pubkey.into());
        v.redemption_count += 1;

        let balance = self.get_balance(agent_pubkey).await?;
        let balance_after = MicroDollars(balance.0 + v.amount.0);
        let tx = Transaction {
            id: Uuid::new_v4().to_string(),
            agent_pubkey: agent_pubkey.into(),
            kind: TransactionKind::Voucher,
            amount: v.amount,
            balance_after,
            trace_id: None,
            created_at_ms: now,
            description: format!("Redeemed voucher {code}"),
        };
        self.transactions.write().await.push(tx.clone());
        Ok(tx)
    }

    async fn create_voucher(
        &self,
        amount: MicroDollars,
        max_redemptions: u32,
        expires_at_ms: i64,
    ) -> Result<Voucher, BillingError> {
        let code = format!(
            "VOUCH-{}",
            Uuid::new_v4()
                .to_string()
                .split('-')
                .next()
                .unwrap_or("0000")
                .to_uppercase()
        );
        let v = Voucher {
            code,
            amount,
            redeemed: false,
            redeemed_by: None,
            expires_at_ms,
            max_redemptions,
            redemption_count: 0,
        };
        self.vouchers.write().await.push(v.clone());
        Ok(v)
    }

    async fn create_checkout_session(
        &self,
        _agent_pubkey: &str,
        _amount_usd: f64,
        _success_url: &str,
        _cancel_url: &str,
    ) -> Result<String, BillingError> {
        Err(BillingError::Stripe(
            "Stripe not yet wired for router-rs".into(),
        ))
    }

    async fn handle_stripe_webhook(
        &self,
        _payload: &[u8],
        _signature: &str,
    ) -> Result<(), BillingError> {
        Err(BillingError::Stripe(
            "Stripe not yet wired for router-rs".into(),
        ))
    }

    async fn get_model_rankings(&self, days: i32) -> Result<Vec<RankingEntry>, BillingError> {
        let cutoff_ms = current_time_ms() - days as i64 * 86_400_000;
        let txs = self.transactions.read().await;
        let mut by_desc: std::collections::BTreeMap<String, (i64, i64)> =
            std::collections::BTreeMap::new();
        for t in txs.iter() {
            if t.kind == TransactionKind::LlmCall && t.created_at_ms > cutoff_ms {
                let entry = by_desc.entry(t.description.clone()).or_insert((0, 0));
                entry.0 += 1;
                entry.1 += t.amount.0.abs();
            }
        }
        let mut ranks: Vec<(String, (i64, i64))> = by_desc.into_iter().collect();
        ranks.sort_by(|a, b| b.1.0.cmp(&a.1.0));
        Ok(ranks
            .into_iter()
            .map(|(desc, (count, cost))| {
                let (model, _provider) = parse_model_from_desc(&desc);
                RankingEntry {
                    model,
                    provider: String::new(),
                    total_calls: count,
                    success_rate: 100.0,
                    avg_latency_ms: 0,
                    total_cost_usd: cost as f64 / 1_000_000.0,
                    avg_tokens_per_call: 0,
                }
            })
            .collect())
    }
}

fn current_time_ms() -> i64 {
    use std::time::SystemTime;
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn in_memory_deduct_and_balance() {
        let provider = InMemoryBillingProvider::default();
        let tx = provider
            .deduct(
                "agent_1",
                MicroDollars::from_dollars(0.50),
                "trace_1",
                "test call",
            )
            .await;
        assert!(tx.is_err()); // No balance

        // Top up
        provider.transactions.write().await.push(Transaction {
            id: "topup_1".into(),
            agent_pubkey: "agent_1".into(),
            kind: TransactionKind::TopUp,
            amount: MicroDollars::from_dollars(10.0),
            balance_after: MicroDollars::from_dollars(10.0),
            trace_id: None,
            created_at_ms: 1,
            description: "initial top-up".into(),
        });

        let balance = provider.get_balance("agent_1").await.unwrap();
        assert_eq!(balance, MicroDollars::from_dollars(10.0));

        let tx = provider
            .deduct(
                "agent_1",
                MicroDollars::from_dollars(0.50),
                "trace_1",
                "test call",
            )
            .await
            .unwrap();
        assert_eq!(tx.kind, TransactionKind::LlmCall);
        assert_eq!(tx.balance_after, MicroDollars::from_dollars(9.50));

        let balance = provider.get_balance("agent_1").await.unwrap();
        assert_eq!(balance, MicroDollars::from_dollars(9.50));
    }

    #[tokio::test]
    async fn in_memory_insufficient_balance() {
        let provider = InMemoryBillingProvider::default();
        let result = provider
            .deduct(
                "agent_x",
                MicroDollars::from_dollars(5.0),
                "trace_x",
                "call",
            )
            .await;
        assert!(result.is_err());
        match result.unwrap_err() {
            BillingError::InsufficientBalance { needed, have } => {
                assert_eq!(needed, MicroDollars::from_dollars(5.0));
                assert_eq!(have, MicroDollars::ZERO);
            }
            _ => panic!("expected InsufficientBalance"),
        }
    }

    #[tokio::test]
    async fn in_memory_refund() {
        let provider = InMemoryBillingProvider::default();
        provider.transactions.write().await.push(Transaction {
            id: "topup".into(),
            agent_pubkey: "agent_1".into(),
            kind: TransactionKind::TopUp,
            amount: MicroDollars::from_dollars(5.0),
            balance_after: MicroDollars::from_dollars(5.0),
            trace_id: None,
            created_at_ms: 1,
            description: "top-up".into(),
        });

        let tx = provider
            .refund(
                "agent_1",
                MicroDollars::from_dollars(1.0),
                "trace_x",
                "failed call",
            )
            .await
            .unwrap();
        assert_eq!(tx.kind, TransactionKind::Refund);
        assert_eq!(tx.balance_after, MicroDollars::from_dollars(6.0));
    }

    #[tokio::test]
    async fn in_memory_create_and_redeem_voucher() {
        let provider = InMemoryBillingProvider::default();
        let v = provider
            .create_voucher(MicroDollars::from_dollars(5.0), 1, 0)
            .await
            .unwrap();
        assert!(!v.redeemed);

        let tx = provider.redeem_voucher("agent_1", &v.code).await.unwrap();
        assert_eq!(tx.kind, TransactionKind::Voucher);
        assert_eq!(tx.amount, MicroDollars::from_dollars(5.0));

        // Second redeem fails
        let result = provider.redeem_voucher("agent_2", &v.code).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn in_memory_get_ledger() {
        let provider = InMemoryBillingProvider::default();
        for i in 0..5 {
            provider.transactions.write().await.push(Transaction {
                id: format!("tx_{i}"),
                agent_pubkey: "agent_1".into(),
                kind: TransactionKind::LlmCall,
                amount: MicroDollars(-1),
                balance_after: MicroDollars(0),
                trace_id: Some(format!("trace_{i}")),
                created_at_ms: i,
                description: format!("call {i}"),
            });
        }

        let ledger = provider.get_ledger("agent_1", 3, 0).await.unwrap();
        assert_eq!(ledger.len(), 3);
        assert_eq!(ledger[0].id, "tx_4"); // Newest first
    }
}
