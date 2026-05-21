//! Zero email-native agent relay — agent_id → model routing, scope check, email↔chat bridge.
//!
//! This crate defines the `AgentRouter` trait that plugs into the upstream
//! `FormatHandlerAdapter::prepare_lifecycle` hook. Before each LLM call, the router:
//! 1. Resolves the calling agent from the request context (API key → agent_id)
//! 2. Checks agent scope (allowed models, rate limits, budget ceiling)
//! 3. Routes to the correct model/provider based on agent config
//! 4. Bridges email-initiated requests into the chat pipeline

use std::collections::HashMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Agent identity — resolved from API key or session token before each LLM call.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentId {
    /// Hex-encoded Ed25519 public key (canonical identity).
    pub pubkey: String,
    /// Human-readable handle (e.g., "zero", "one", "mro").
    pub handle: Option<String>,
    /// Email address for this agent (e.g., "zero@zmail.bot").
    pub email: Option<String>,
}

/// What an agent is allowed to do — scope check before each call.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AgentScope {
    /// Models this agent may use (empty = all allowed).
    pub allowed_models: Vec<String>,
    /// Maximum tokens per request (0 = no limit).
    pub max_tokens_per_request: u32,
    /// Maximum concurrent requests (0 = no limit).
    pub max_concurrency: u32,
    /// Daily token budget (0 = no limit).
    pub daily_token_budget: u64,
    /// Whether this agent can spawn child agents.
    pub can_spawn: bool,
}

/// Routing decision produced by the agent router.
#[derive(Debug, Clone)]
pub struct RouteDecision {
    /// Final model name to use for the upstream call.
    pub model: String,
    /// Provider to route to (e.g., "deepseek", "openai").
    pub provider_id: String,
    /// Override parameters injected by agent config (temperature, max_tokens, etc.).
    pub param_overrides: HashMap<String, serde_json::Value>,
    /// Whether this request was initiated via email (affects response formatting).
    pub is_email_bridge: bool,
}

/// Errors from the agent relay layer.
#[derive(Debug, Error)]
pub enum RouterError {
    #[error("agent not found: {0}")]
    AgentNotFound(String),

    #[error("agent {agent}: model {model} not in allowed scope")]
    ModelNotAllowed { agent: String, model: String },

    #[error("agent {agent}: rate limit exceeded ({detail})")]
    RateLimited { agent: String, detail: String },

    #[error("agent {agent}: insufficient balance (need {needed}, have {have})")]
    InsufficientBalance {
        agent: String,
        needed: u64,
        have: u64,
    },

    #[error("email bridge error: {0}")]
    EmailBridge(String),

    #[error("router internal: {0}")]
    Internal(String),
}

/// The agent relay trait — plugs into the request lifecycle before upstream dispatch.
///
/// Implementations are typically backed by a config store (etcd, KV, ParadeDB)
/// and consulted during `FormatHandlerAdapter::prepare_lifecycle`.
#[async_trait]
pub trait AgentRouter: Send + Sync + 'static {
    /// Resolve an agent from a bearer token or API key.
    async fn resolve_agent(&self, credential: &str) -> Result<AgentId, RouterError>;

    /// Get the scope (capabilities, limits) for an agent.
    async fn get_scope(&self, agent: &AgentId) -> Result<AgentScope, RouterError>;

    /// Produce a routing decision for the given agent and requested model.
    ///
    /// This is the main chokepoint: all LLM calls flow through here.
    /// The router may override the model, inject parameters, or reject the request.
    async fn route(
        &self,
        agent: &AgentId,
        requested_model: &str,
        is_stream: bool,
    ) -> Result<RouteDecision, RouterError>;

    /// Check whether an agent has sufficient balance for a call.
    async fn check_balance(
        &self,
        agent: &AgentId,
        estimated_cost_usd: f64,
    ) -> Result<bool, RouterError>;

    /// Bridge an email message into the chat pipeline.
    ///
    /// Parses an RFC 5322 email, extracts the agent identity from `From`,
    /// resolves the `@skill` or model directive from the subject/body,
    /// and returns a `RouteDecision` for the chat gateway.
    async fn bridge_email(
        &self,
        from: &str,
        subject: &str,
        body_text: &str,
    ) -> Result<RouteDecision, RouterError>;
}
