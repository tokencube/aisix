pub(crate) mod circuit_breaker;
mod guardrails;
mod handlers;
mod hooks;
pub(crate) mod message_history;
mod middlewares;
mod policies;
mod provider;
mod retry;
mod utils;

use std::sync::Arc;

use anyhow::Result;
use axum::{
    Router,
    extract::DefaultBodyLimit,
    middleware::{from_fn, from_fn_with_state},
    response::Redirect,
    routing::{get, post},
};
use metrics_exporter_prometheus::PrometheusHandle;

use self::{circuit_breaker::CircuitBreaker, message_history::MessageHistoryStorage};

pub(crate) use self::hooks::rate_limit::ratelimit::{self as ratelimit, RedisRateLimiter};
use crate::billing_types::BillingProvider;
use crate::{
    config::{Config, ConfigProvider, entities::ResourceRegistry},
    gateway::Gateway,
};

#[derive(Clone)]
pub struct AppState {
    #[allow(dead_code)]
    config: Arc<Config>,
    config_provider: Arc<dyn ConfigProvider>,
    resources: Arc<ResourceRegistry>,
    gateway: Arc<Gateway>,
    message_history_storage: Arc<dyn MessageHistoryStorage>,
    billing: Arc<dyn BillingProvider>,
    circuit_breaker: Arc<CircuitBreaker>,
    metrics_handle: PrometheusHandle,
}

impl AppState {
    pub fn new(
        config: Arc<Config>,
        config_provider: Arc<dyn ConfigProvider>,
        resources: Arc<ResourceRegistry>,
        gateway: Arc<Gateway>,
        message_history_storage: Arc<dyn MessageHistoryStorage>,
        billing: Arc<dyn BillingProvider>,
        circuit_breaker: Arc<CircuitBreaker>,
        metrics_handle: PrometheusHandle,
    ) -> Self {
        Self {
            config,
            config_provider,
            resources,
            gateway,
            message_history_storage,
            billing,
            circuit_breaker,
            metrics_handle,
        }
    }

    pub fn config_provider(&self) -> Arc<dyn ConfigProvider> {
        self.config_provider.clone()
    }

    pub fn resources(&self) -> Arc<ResourceRegistry> {
        self.resources.clone()
    }

    pub fn gateway(&self) -> Arc<Gateway> {
        self.gateway.clone()
    }

    pub fn message_history_storage(&self) -> Arc<dyn MessageHistoryStorage> {
        self.message_history_storage.clone()
    }

    pub fn billing(&self) -> Arc<dyn BillingProvider> {
        self.billing.clone()
    }

    pub fn circuit_breaker(&self) -> Arc<CircuitBreaker> {
        self.circuit_breaker.clone()
    }

    pub fn metrics_handle(&self) -> PrometheusHandle {
        self.metrics_handle.clone()
    }
}

pub fn create_router(state: AppState) -> Result<Router> {
    let api_router = Router::new()
        .route("/v1/models", get(handlers::models::list_models))
        .route("/v1/models/{model_id}", get(handlers::models::model_detail))
        .route(
            "/v1/chat/completions",
            post(handlers::format_handler::<handlers::chat_completions::ChatCompletionsAdapter>),
        )
        .route(
            "/v1/messages",
            post(handlers::format_handler::<handlers::messages::MessagesAdapter>)
                .layer(DefaultBodyLimit::max(32 * 1024 * 1024)),
        )
        .route(
            "/v1/responses",
            post(handlers::format_handler::<handlers::responses::ResponsesAdapter>),
        )
        .route("/v1/embeddings", post(handlers::embeddings::embeddings))
        .route(
            "/v1/images/generations",
            post(handlers::images::image_generation),
        )
        .route("/v1/audio/speech", post(handlers::audio::tts_speech))
        .route(
            "/v1/audio/transcriptions",
            post(handlers::audio::stt_transcription),
        )
        .route("/v1/completions", post(handlers::completions::completions))
        .route("/v1/moderations", post(handlers::moderations::moderations))
        .route("/v1/parameters", get(handlers::parameters::list_parameters))
        .route(
            "/v1/parameters/{model_id}",
            get(handlers::parameters::model_parameters),
        )
        .route("/v1/rankings", get(handlers::rankings::rankings))
        .route("/v1/auth/key", get(handlers::auth_key::auth_key))
        .route(
            "/v1/keys",
            get(handlers::keys::list_keys).post(handlers::keys::create_key),
        )
        .route(
            "/v1/keys/{key_id}",
            get(handlers::keys::get_key)
                .put(handlers::keys::update_key)
                .delete(handlers::keys::delete_key),
        )
        .route("/v1/usage", get(handlers::usage::usage))
        .route("/v1/credits", get(handlers::credits::credits))
        .route(
            "/v1/credits/history",
            get(handlers::credits::credits_history),
        )
        .route("/v1/billing/balance", get(handlers::billing::balance))
        .route("/v1/billing/ledger", get(handlers::billing::ledger))
        .route("/v1/billing/checkout", post(handlers::billing::checkout))
        .route("/v1/billing/webhook", post(handlers::billing::webhook))
        .route(
            "/v1/billing/voucher/redeem",
            post(handlers::billing::redeem_voucher),
        )
        .route(
            "/v1/billing/voucher/create",
            post(handlers::billing::create_voucher),
        )
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024))
        .layer(from_fn_with_state(state.clone(), middlewares::auth))
        .layer(from_fn(middlewares::trace));

    let mut router = Router::new()
        .route("/health", get(handlers::health::health))
        .route("/ready", get(handlers::health::ready))
        .route("/live", get(handlers::health::live))
        .route("/metrics", get(handlers::metrics::metrics))
        .route("/console", get(|| async { Redirect::to("/ui/") }))
        .route("/", get(|| async { Redirect::to("/ui/") }))
        .merge(api_router);

    let cors = &state.config.server.proxy.cors;
    if cors.enabled {
        router = router.layer(cors.to_cors_layer()?)
    };

    Ok(router.with_state(state))
}
