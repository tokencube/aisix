//! Zero strand trace — per-LLM-call event emission, email notification, trace closure.
//!
//! A "strand" is the complete record of one LLM interaction: request, response,
//! cost, errors, and the email thread that triggered it (if any). Strands are
//! the atomic unit of the Zero observability and learning system.
//!
//! This crate defines the `StrandEmitter` trait that plugs into the upstream
//! `FormatHandlerAdapter` lifecycle hooks:
//! - `prepare_lifecycle`: emit a `call.started` event
//! - `handle_complete_response`: emit a `call.completed` event + close the span
//! - `handle_stream_success` / `handle_stream_failure`: emit final events
//!
//! Strands are identified by a UUID v4 `strand_id` and linked to the agent's
//! trace via `trace_id` (which maps to the email `Message-ID` that initiated
//! the chain, if any).

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Unique identifier for a strand event.
pub type StrandId = uuid::Uuid;

/// The kind of strand event — marks the lifecycle phase of an LLM call.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StrandEventKind {
    /// The LLM call was initiated.
    CallStarted,
    /// The first token arrived (streaming only).
    FirstToken,
    /// The call completed successfully (non-streaming or streaming finished).
    CallCompleted,
    /// The call failed with an error.
    CallFailed,
    /// The call timed out.
    CallTimeout,
    /// Credits were deducted for this call.
    CreditsDeducted,
    /// An email notification was sent about this strand.
    EmailNotified,
}

/// A single event in a strand — the atomic unit of the trace.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrandEvent {
    /// Unique event ID (UUID v4).
    pub id: StrandId,
    /// Parent strand ID (same for all events in one LLM call).
    pub strand_id: StrandId,
    /// What happened.
    pub kind: StrandEventKind,
    /// Agent that initiated the call.
    pub agent_pubkey: String,
    /// Model that was called.
    pub model: String,
    /// Provider that served the request.
    pub provider_id: String,
    /// Whether the request was streaming.
    pub is_stream: bool,
    /// Input token count (if known at this point).
    pub input_tokens: Option<u32>,
    /// Output token count (if known at this point).
    pub output_tokens: Option<u32>,
    /// Cost in micro-dollars (if known at this point).
    pub cost_micro_dollars: Option<i64>,
    /// Latency in milliseconds (if known at this point).
    pub latency_ms: Option<u64>,
    /// Error message (only for CallFailed).
    pub error: Option<String>,
    /// The email Message-ID that initiated this chain (if email-bridged).
    pub email_message_id: Option<String>,
    /// Arbitrary metadata for extensibility.
    pub metadata: serde_json::Map<String, serde_json::Value>,
    /// Unix timestamp in milliseconds.
    pub timestamp_ms: i64,
}

/// Errors from the strand layer.
#[derive(Debug, Error)]
pub enum StrandError {
    #[error("strand {0} not found")]
    NotFound(StrandId),

    #[error("strand emit failed: {0}")]
    EmitFailed(String),

    #[error("strand internal: {0}")]
    Internal(String),
}

/// The strand emitter trait — records every LLM call as a strand of events.
///
/// Implementations persist strands to a durable store (R2, ParadeDB, Redis
/// stream) and optionally emit real-time notifications (email, webhook).
///
/// Called from `FormatHandlerAdapter` lifecycle hooks.
#[async_trait]
pub trait StrandEmitter: Send + Sync + 'static {
    /// Open a new strand for an incoming LLM call.
    ///
    /// Returns the strand_id that all subsequent events for this call will use.
    /// This is called during `prepare_lifecycle`, before the upstream request.
    async fn open_strand(
        &self,
        agent_pubkey: &str,
        model: &str,
        provider_id: &str,
        is_stream: bool,
        email_message_id: Option<&str>,
    ) -> Result<StrandId, StrandError>;

    /// Emit a strand event.
    ///
    /// Events are ordered within a strand by their timestamp. Implementations
    /// should ensure durability (write to disk before returning).
    async fn emit(&self, event: StrandEvent) -> Result<(), StrandError>;

    /// Close a strand — marks it as complete and triggers downstream actions.
    ///
    /// After closing, no more events should be emitted for this strand.
    /// Implementations may trigger email notification, webhook delivery,
    /// or analytics aggregation at this point.
    async fn close_strand(&self, strand_id: StrandId) -> Result<(), StrandError>;

    /// Get all events for a strand, ordered by timestamp.
    async fn get_strand_events(
        &self,
        strand_id: StrandId,
    ) -> Result<Vec<StrandEvent>, StrandError>;

    /// Get recent strands for an agent (newest first), with their event counts.
    async fn get_agent_strands(
        &self,
        agent_pubkey: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<StrandSummary>, StrandError>;
}

/// A lightweight summary of a strand for listing.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrandSummary {
    pub strand_id: StrandId,
    pub agent_pubkey: String,
    pub model: String,
    pub provider_id: String,
    pub event_count: u32,
    pub total_tokens: Option<u64>,
    pub total_cost_micro_dollars: Option<i64>,
    pub total_latency_ms: Option<u64>,
    pub has_error: bool,
    pub email_message_id: Option<String>,
    pub created_at_ms: i64,
    pub closed_at_ms: Option<i64>,
}

/// Convenience: build and emit a strand event in one call.
///
/// This is the most common pattern — called from lifecycle hooks after
/// each phase of the LLM call.
pub async fn emit_strand_event(
    emitter: &dyn StrandEmitter,
    strand_id: StrandId,
    kind: StrandEventKind,
    agent_pubkey: &str,
    model: &str,
    provider_id: &str,
    is_stream: bool,
    input_tokens: Option<u32>,
    output_tokens: Option<u32>,
    cost_micro_dollars: Option<i64>,
    latency_ms: Option<u64>,
    error: Option<&str>,
    email_message_id: Option<&str>,
) -> Result<StrandEvent, StrandError> {
    let event = StrandEvent {
        id: uuid::Uuid::new_v4(),
        strand_id,
        kind,
        agent_pubkey: agent_pubkey.to_string(),
        model: model.to_string(),
        provider_id: provider_id.to_string(),
        is_stream,
        input_tokens,
        output_tokens,
        cost_micro_dollars,
        latency_ms,
        error: error.map(str::to_string),
        email_message_id: email_message_id.map(str::to_string),
        metadata: serde_json::Map::new(),
        timestamp_ms: chrono_now_ms(),
    };

    emitter.emit(event.clone()).await?;
    Ok(event)
}

/// Get current Unix timestamp in milliseconds.
///
/// Uses `std::time::SystemTime` — no external dependency needed.
fn chrono_now_ms() -> i64 {
    use std::time::SystemTime;
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
