mod types;

use std::time::Duration;

use axum::{
    Json,
    extract::State,
    response::{IntoResponse, Response},
};
use fastrace::prelude::*;
use log::error;
use serde_json::Value;
pub use types::ImageError;

use crate::{
    config::entities::{Model, ResourceEntry},
    gateway::{error::GatewayError, types::common::Usage},
    proxy::{
        AppState,
        hooks::{self, RequestContext},
        provider::create_provider_instance,
    },
    utils::future::{WithSpan, maybe_timeout},
};

pub async fn image_generation(
    State(state): State<AppState>,
    mut request_ctx: RequestContext,
    Json(mut request_data): Json<Value>,
) -> Result<Response, ImageError> {
    hooks::observability::record_start_time(&mut request_ctx).await;

    let model_name = request_data
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    hooks::authorization::check(&mut request_ctx, model_name).await?;
    hooks::rate_limit::pre_check(&mut request_ctx).await?;

    let model = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<Model>>()
        .cloned()
        .ok_or(ImageError::MissingModelInContext)?;

    let gateway = state.gateway();
    let resources = state.resources();
    let provider = model.provider(resources.as_ref()).ok_or_else(|| {
        GatewayError::Internal(format!("provider {} not found", model.provider_id))
    })?;
    let provider_instance = create_provider_instance(gateway.as_ref(), &provider)?;
    let timeout = model.timeout.map(Duration::from_millis);

    request_data["model"] = Value::String(model.model.clone());

    let span = Span::enter_with_local_parent("aisix.llm.image_generation");

    let (response, span) = (WithSpan {
        inner: maybe_timeout(
            timeout,
            gateway.image_generation(&request_data, &provider_instance),
        ),
        span: Some(span),
    })
    .await;

    match response {
        Ok(Ok(response)) => {
            let usage = Usage {
                total_tokens: Some(0),
                ..Default::default()
            };
            let mut resp = Json(response).into_response();
            if let Err(err) = hooks::rate_limit::post_check(&mut request_ctx, &usage).await {
                error!("Rate limit post_check error: {}", err);
            }
            hooks::observability::record_usage(&mut request_ctx, &usage).await;
            hooks::rate_limit::inject_response_headers(&mut request_ctx, resp.headers_mut()).await;

            Ok(resp)
        }
        Ok(Err(err)) => {
            span.add_property(|| ("error.type", "gateway_error"));
            error!("Error generating images: {}", err);
            Err(ImageError::GatewayError(err))
        }
        Err(err) => {
            span.add_property(|| ("error.type", "timeout"));
            Err(ImageError::Timeout(err))
        }
    }
}
