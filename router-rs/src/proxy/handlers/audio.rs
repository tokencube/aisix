mod types;

use std::time::Duration;

use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::HeaderMap,
    response::{IntoResponse, Response},
};
use fastrace::prelude::*;
use log::error;
use serde_json::Value;
pub use types::AudioError;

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

fn extract_model_from_multipart(body: &[u8]) -> Option<String> {
    let body_str = std::str::from_utf8(body).ok()?;
    let marker = "name=\"model\"";
    let pos = body_str.find(marker)?;
    let after = &body_str[pos + marker.len()..];
    let after_headers = after.find("\r\n\r\n")?;
    let value_start = pos + marker.len() + after_headers + 4;
    let value_end = body_str[value_start..].find('\r')?;
    Some(
        body_str[value_start..value_start + value_end]
            .trim()
            .to_string(),
    )
}

pub async fn tts_speech(
    State(state): State<AppState>,
    mut request_ctx: RequestContext,
    Json(mut request_data): Json<Value>,
) -> Result<Response, AudioError> {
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
        .ok_or(AudioError::MissingModelInContext)?;

    let gateway = state.gateway();
    let resources = state.resources();
    let provider = model.provider(resources.as_ref()).ok_or_else(|| {
        GatewayError::Internal(format!("provider {} not found", model.provider_id))
    })?;
    let provider_instance = create_provider_instance(gateway.as_ref(), &provider)?;
    let timeout = model.timeout.map(Duration::from_millis);

    request_data["model"] = Value::String(model.model.clone());

    let span = Span::enter_with_local_parent("aisix.llm.tts_speech");

    let (response, span) = (WithSpan {
        inner: maybe_timeout(
            timeout,
            gateway.tts_speech(&request_data, &provider_instance),
        ),
        span: Some(span),
    })
    .await;

    match response {
        Ok(Ok((audio_bytes, content_type))) => {
            let usage = Usage {
                total_tokens: Some(0),
                ..Default::default()
            };
            let mut resp = Response::builder()
                .header("Content-Type", &content_type)
                .body(axum::body::Body::from(audio_bytes))
                .map_err(|err| {
                    AudioError::GatewayError(GatewayError::Internal(format!(
                        "failed to build TTS response: {err}"
                    )))
                })?;
            if let Err(err) = hooks::rate_limit::post_check(&mut request_ctx, &usage).await {
                error!("Rate limit post_check error: {}", err);
            }
            hooks::observability::record_usage(&mut request_ctx, &usage).await;
            hooks::rate_limit::inject_response_headers(&mut request_ctx, resp.headers_mut()).await;

            Ok(resp)
        }
        Ok(Err(err)) => {
            span.add_property(|| ("error.type", "gateway_error"));
            error!("Error generating TTS speech: {}", err);
            Err(AudioError::GatewayError(err))
        }
        Err(err) => {
            span.add_property(|| ("error.type", "timeout"));
            Err(AudioError::Timeout(err))
        }
    }
}

pub async fn stt_transcription(
    State(state): State<AppState>,
    mut request_ctx: RequestContext,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, AudioError> {
    hooks::observability::record_start_time(&mut request_ctx).await;

    let model_name = extract_model_from_multipart(&body).unwrap_or_else(|| "whisper-1".to_string());
    hooks::authorization::check(&mut request_ctx, model_name).await?;
    hooks::rate_limit::pre_check(&mut request_ctx).await?;

    let model = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<Model>>()
        .cloned()
        .ok_or(AudioError::MissingModelInContext)?;

    let gateway = state.gateway();
    let resources = state.resources();
    let provider = model.provider(resources.as_ref()).ok_or_else(|| {
        GatewayError::Internal(format!("provider {} not found", model.provider_id))
    })?;
    let provider_instance = create_provider_instance(gateway.as_ref(), &provider)?;
    let timeout = model.timeout.map(Duration::from_millis);

    let content_type = headers
        .get(http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("multipart/form-data");

    let span = Span::enter_with_local_parent("aisix.llm.stt_transcription");

    let (response, span) = (WithSpan {
        inner: maybe_timeout(
            timeout,
            gateway.stt_transcription(body, content_type, &provider_instance),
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
            error!("Error transcribing speech: {}", err);
            Err(AudioError::GatewayError(err))
        }
        Err(err) => {
            span.add_property(|| ("error.type", "timeout"));
            Err(AudioError::Timeout(err))
        }
    }
}
