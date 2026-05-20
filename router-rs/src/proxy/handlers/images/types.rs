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
pub enum ImageError {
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

impl IntoResponse for ImageError {
    fn into_response(self) -> Response {
        match self {
            ImageError::AuthorizationError(err) => err.into_response(),
            ImageError::RateLimitError(RateLimitError::Raw(resp)) => resp,
            ImageError::GatewayError(err) => {
                let status = match &err {
                    GatewayError::Provider { .. }
                    | GatewayError::Http(_)
                    | GatewayError::Stream(_) => StatusCode::BAD_GATEWAY,
                    GatewayError::ImageGenerationNotSupported { .. } => StatusCode::NOT_IMPLEMENTED,
                    _ => err.status_code(),
                };
                gateway_error_response("ImageGeneration", &err, status)
            }
            ImageError::Timeout(_) => timeout_response("ImageGeneration"),
            ImageError::MissingModelInContext => missing_model_response("ImageGeneration"),
        }
    }
}
