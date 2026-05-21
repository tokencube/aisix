//! Zero balance management — deduction, Stripe, voucher, transaction ledger.
//!
//! This crate defines the `BillingProvider` trait that plugs into the upstream
//! `FormatHandlerAdapter` lifecycle hooks:
//! - `prepare_lifecycle`: check balance before dispatching
//! - `handle_complete_response`: deduct credits after a successful call
//! - `handle_stream_success`: deduct credits after a streaming call
//!
//! The billing system is the economic foundation of the Zero agent mesh:
//! agents pay for LLM calls from their balance, humans top up via Stripe,
//! and vouchers provide promotional or internal access.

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
    /// Unique transaction ID (UUID v4).
    pub id: String,
    /// Agent pubkey that incurred this charge.
    pub agent_pubkey: String,
    /// Transaction kind.
    pub kind: TransactionKind,
    /// Amount in micro-dollars (positive = credit, negative = debit).
    pub amount: MicroDollars,
    /// Balance after this transaction.
    pub balance_after: MicroDollars,
    /// Optional trace ID linking back to the LLM call.
    pub trace_id: Option<String>,
    /// Unix timestamp in milliseconds.
    pub created_at_ms: i64,
    /// Human-readable description.
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransactionKind {
    /// Credit added via Stripe payment.
    TopUp,
    /// Credit from a voucher redemption.
    Voucher,
    /// Debit from an LLM call.
    LlmCall,
    /// Refund for a failed or unsatisfactory call.
    Refund,
    /// Manual adjustment by admin.
    Adjustment,
    /// Promotional or system-granted credit.
    Promotional,
}

/// A prepaid voucher that can be redeemed for credits.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Voucher {
    /// Unique voucher code.
    pub code: String,
    /// Face value in micro-dollars.
    pub amount: MicroDollars,
    /// Whether this voucher has been redeemed.
    pub redeemed: bool,
    /// Agent that redeemed it (if redeemed).
    pub redeemed_by: Option<String>,
    /// Expiration timestamp (Unix ms, 0 = no expiry).
    pub expires_at_ms: i64,
    /// Maximum number of redemptions (0 = unlimited).
    pub max_redemptions: u32,
    /// Current redemption count.
    pub redemption_count: u32,
}

/// Errors from the billing layer.
#[derive(Debug, Error)]
pub enum BillingError {
    #[error("insufficient balance: need {needed}, have {have}")]
    InsufficientBalance { needed: MicroDollars, have: MicroDollars },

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
///
/// Called from `FormatHandlerAdapter` hooks:
/// - `prepare_lifecycle`: check if agent can afford the call
/// - `handle_complete_response` / `handle_stream_success`: deduct after success
#[async_trait]
pub trait BillingProvider: Send + Sync + 'static {
    /// Get the current balance for an agent.
    async fn get_balance(&self, agent_pubkey: &str) -> Result<MicroDollars, BillingError>;

    /// Check whether an agent can afford an estimated cost.
    async fn can_afford(
        &self,
        agent_pubkey: &str,
        estimated_cost: MicroDollars,
    ) -> Result<bool, BillingError> {
        let balance = self.get_balance(agent_pubkey).await?;
        Ok(balance >= estimated_cost)
    }

    /// Deduct credits after a successful LLM call.
    ///
    /// Returns the transaction record. Must be idempotent (dedup by trace_id).
    async fn deduct(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        description: &str,
    ) -> Result<Transaction, BillingError>;

    /// Refund credits for a failed or unsatisfactory call.
    async fn refund(
        &self,
        agent_pubkey: &str,
        amount: MicroDollars,
        trace_id: &str,
        reason: &str,
    ) -> Result<Transaction, BillingError>;

    /// Get transaction history for an agent (newest first).
    async fn get_ledger(
        &self,
        agent_pubkey: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<Transaction>, BillingError>;

    /// Redeem a voucher, crediting the agent's balance.
    async fn redeem_voucher(
        &self,
        agent_pubkey: &str,
        code: &str,
    ) -> Result<Transaction, BillingError>;

    /// Create a new voucher (admin operation).
    async fn create_voucher(
        &self,
        amount: MicroDollars,
        max_redemptions: u32,
        expires_at_ms: i64,
    ) -> Result<Voucher, BillingError>;

    /// Create a Stripe checkout session for the agent to top up.
    async fn create_checkout_session(
        &self,
        agent_pubkey: &str,
        amount_usd: f64,
        success_url: &str,
        cancel_url: &str,
    ) -> Result<String, BillingError>;

    /// Handle a Stripe webhook event (checkout.session.completed, etc.).
    async fn handle_stripe_webhook(
        &self,
        payload: &[u8],
        signature: &str,
    ) -> Result<(), BillingError>;
}

/// Cost estimation for an LLM call before it happens.
#[derive(Debug, Clone)]
pub struct CostEstimate {
    /// Estimated input token count.
    pub input_tokens: u32,
    /// Estimated or capped output token count.
    pub output_tokens: u32,
    /// Cost per 1M input tokens in micro-dollars.
    pub input_price_per_million: MicroDollars,
    /// Cost per 1M output tokens in micro-dollars.
    pub output_price_per_million: MicroDollars,
}

impl CostEstimate {
    /// Compute the total estimated cost in micro-dollars.
    pub fn total(&self) -> MicroDollars {
        let input_cost =
            self.input_tokens as i64 * self.input_price_per_million.0 / 1_000_000;
        let output_cost =
            self.output_tokens as i64 * self.output_price_per_million.0 / 1_000_000;
        MicroDollars(input_cost + output_cost)
    }
}
