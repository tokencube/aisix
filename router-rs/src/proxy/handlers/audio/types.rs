use axum::response::{IntoResponse, Response};
use http::StatusCode;
use thiserror::Error;
use tokio::time::error::Elapsed;

use crate::{
    gateway::error::GatewayError,
    proxy::{
        handlers::openai_error::{
            gateway_error_response, missing_model_response, timeout_response,
        },
        hooks::{authorization::AuthorizationError, rate_limit::RateLimitError},
    },
};

#[derive(Debug, Error)]
pub enum AudioError {
    #[error("Authorization error: {0}")]
    AuthorizationError(#[from] AuthorizationError),
    #[error("Rate limit error: {0}")]
    RateLimitError(#[from] RateLimitError),
    #[error("Gateway error: {0}")]
    GatewayError(#[from] GatewayError),
    #[error("Request timed out")]
    Timeout(#[from] Elapsed),
    #[error("Model was not inserted into request context after authorization check")]
    MissingModelInContext,
}

impl IntoResponse for AudioError {
    fn into_response(self) -> Response {
        match self {
            AudioError::AuthorizationError(err) => err.into_response(),
            AudioError::RateLimitError(RateLimitError::Raw(resp)) => resp,
            AudioError::GatewayError(err) => {
                let status = match &err {
                    GatewayError::Provider { .. }
                    | GatewayError::Http(_)
                    | GatewayError::Stream(_) => StatusCode::BAD_GATEWAY,
                    GatewayError::TtsNotSupported { .. } | GatewayError::SttNotSupported { .. } => {
                        StatusCode::NOT_IMPLEMENTED
                    }
                    _ => err.status_code(),
                };
                gateway_error_response("Audio", &err, status)
            }
            AudioError::Timeout(_) => timeout_response("Audio"),
            AudioError::MissingModelInContext => missing_model_response("Audio"),
        }
    }
}
