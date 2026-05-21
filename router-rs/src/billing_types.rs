//! Billing types — balance, transactions, vouchers, Stripe integration.
//!
//! These types were originally in the `zero-billing` crate. They have been
//! inlined into the main crate to remove the Zero integration dependency.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// A monetary amount with currency, stored as integer micro-dollars to avoid float errors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct MicroDollars(pub i64);

impl MicroDollars {
    pub const ZERO: Self = Self(0);

    pub fn from_dollars(dollars: f64) -> Self {
        Self((dollars * 1_000_000.0).round() as i64)
    }

    pub fn to_dollars(self) -> f64 {
        self.0 as f64 / 1_000_000.0
    }
}

impl std::fmt::Display for MicroDollars {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "${:.6}", self.to_dollars())
    }
}

/// A single billing transaction recorded in the ledger.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transaction {
    pub id: String,
    pub agent_pubkey: String,
    pub kind: TransactionKind,
    pub amount: MicroDollars,
    pub balance_after: MicroDollars,
    pub trace_id: Option<String>,
    pub created_at_ms: i64,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransactionKind {
    TopUp,
    Voucher,
    LlmCall,
    Refund,
    Adjustment,
    Promotional,
}

/// A prepaid voucher that can be redeemed for credits.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Voucher {
    pub code: String,
    pub amount: MicroDollars,
    pub redeemed: bool,
    pub redeemed_by: Option<String>,
    pub expires_at_ms: i64,
    pub max_redemptions: u32,
    pub redemption_count: u32,
}

/// Errors from the billing layer.
#[derive(Debug, Error)]
pub enum BillingError {
    #[error("insufficient balance: need {needed}, have {have}")]
    InsufficientBalance {
        needed: MicroDollars,
        have: MicroDollars,
    },

    #[error("agent not found: {0}")]
    AgentNotFound(String),

    #[error("voucher {code}: {reason}")]
    VoucherError { code: String, reason: String },

    #[error("stripe error: {0}")]
    Stripe(String),

    #[error("ledger error: {0}")]
    Ledger(String),

    #[error("billing internal: {0}")]
    Internal(String),
}

/// The billing provider trait — plugs into the request lifecycle for cost tracking.
#[async_trait]
pub trait BillingProvider: Send + Sync + 'static {
    async fn get_balance(&self, agent_pubkey: &str) -> Result<MicroDollars, BillingError>;

    async fn can_afford(
        &self,
        agent_pubkey: &str,
        estimated_cost: MicroDollars,
    ) -> Result<bool, BillingError> {
        let balance = self.get_balance(agent_pubkey).await?;
        Ok(balance >= estimated_cost)
    }

    async fn deduct(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        description: &str,
    ) -> Result<Transaction, BillingError>;

    async fn refund(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        reason: &str,
    ) -> Result<Transaction, BillingError>;

    async fn get_ledger(
        &self,
        agent_pubkey: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<Transaction>, BillingError>;

    async fn redeem_voucher(
        &self,
        agent_pubkey: &str,
        code: &str,
    ) -> Result<Transaction, BillingError>;

    async fn create_voucher(
        &self,
        amount: MicroDollars,
        max_redemptions: u32,
        expires_at_ms: i64,
    ) -> Result<Voucher, BillingError>;

    async fn create_checkout_session(
        &self,
        agent_pubkey: &str,
        amount_usd: f64,
        success_url: &str,
        cancel_url: &str,
    ) -> Result<String, BillingError>;

    async fn handle_stripe_webhook(
        &self,
        payload: &[u8],
        signature: &str,
    ) -> Result<(), BillingError>;

    /// Aggregate LlmCall transactions across all agents, grouped by model.
    async fn get_model_rankings(&self, days: i32) -> Result<Vec<RankingEntry>, BillingError>;
}

/// A model usage ranking entry (aggregated across all API keys).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RankingEntry {
    pub model: String,
    pub provider: String,
    pub total_calls: i64,
    pub success_rate: f64,
    pub avg_latency_ms: i64,
    pub total_cost_usd: f64,
    pub avg_tokens_per_call: i64,
}

/// Cost estimation for an LLM call before it happens.
#[derive(Debug, Clone)]
pub struct CostEstimate {
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub input_price_per_million: MicroDollars,
    pub output_price_per_million: MicroDollars,
}

impl CostEstimate {
    pub fn total(&self) -> MicroDollars {
        let input_cost = self.input_tokens as i64 * self.input_price_per_million.0 / 1_000_000;
        let output_cost = self.output_tokens as i64 * self.output_price_per_million.0 / 1_000_000;
        MicroDollars(input_cost + output_cost)
    }
}
