mod span_attributes;
mod types;

use async_trait::async_trait;
use axum::response::sse::Event as SseEvent;
use fastrace::Span;
use opentelemetry_semantic_conventions::attribute::GEN_AI_RESPONSE_FINISH_REASONS;
use reqwest::Url;
use serde_json::json;
use span_attributes::{
    StreamOutputCollector, chunk_span_properties, request_span_properties, response_span_properties,
};
pub use types::ChatCompletionError;

use super::FormatHandlerAdapter;
use super::moderations::moderate_text;
use crate::billing_types::MicroDollars;
use crate::{
    config::entities::{ApiKey, Model, ResourceEntry},
    gateway::{
        error::GatewayError,
        formats::OpenAIChatFormat,
        traits::{ChatFormat, ProviderCapabilities},
        types::{
            common::Usage,
            openai::{
                ChatCompletionChunk, ChatCompletionRequest, ChatCompletionResponse, MessageContent,
            },
        },
    },
    proxy::{
        AppState,
        guardrails::{
            input_guardrail_payload_from_chat_messages, input_payload_from_check_payload,
            input_payload_to_chat_messages, output_guardrail_payload_from_chat_messages,
            output_payload_from_check_payload, output_payload_to_chat_messages,
        },
        hooks::RequestContext,
    },
};

fn compute_cost(
    usage: &Usage,
    input_price_per_million: f64,
    output_price_per_million: f64,
) -> MicroDollars {
    let input_tokens = usage.input_tokens.unwrap_or(0) as f64;
    let output_tokens = usage.output_tokens.unwrap_or(0) as f64;
    let dollars = (input_tokens * input_price_per_million
        + output_tokens * output_price_per_million)
        / 1_000_000.0;
    MicroDollars::from_dollars(dollars)
}

pub(crate) struct ChatCompletionsAdapter;

fn openai_error_sse_event(message: String) -> SseEvent {
    SseEvent::default().data(
        json!({
            "error": {
                "message": message,
                "type": "invalid_request_error",
                "code": "gateway_error",
            }
        })
        .to_string(),
    )
}

#[async_trait]
impl FormatHandlerAdapter for ChatCompletionsAdapter {
    type Format = OpenAIChatFormat;
    type Request = ChatCompletionRequest;
    type Response = ChatCompletionResponse;
    type StreamChunk = ChatCompletionChunk;
    type Error = ChatCompletionError;
    type Collector = StreamOutputCollector;
    type LifecycleState = ();

    fn span_name() -> &'static str {
        "aisix.llm.chat_completions"
    }

    fn missing_model_error() -> Self::Error {
        ChatCompletionError::MissingModelInContext
    }

    fn set_model(request: &mut Self::Request, model: String) {
        request.model = model;
    }

    fn request_span_properties(
        request: &Self::Request,
        provider: &dyn ProviderCapabilities,
        base_url: Option<&Url>,
    ) -> Vec<(String, String)> {
        request_span_properties(request, provider, base_url)
    }

    fn response_span_properties(response: &Self::Response, usage: &Usage) -> Vec<(String, String)> {
        response_span_properties(response, usage)
    }

    fn apply_chunk_span_properties(span: &Span, chunk: &Self::StreamChunk, is_first_item: bool) {
        if is_first_item {
            span.add_properties(|| chunk_span_properties(chunk));
            return;
        }

        let properties = chunk_span_properties(chunk);
        properties
            .iter()
            .filter(|(key, _)| {
                key == GEN_AI_RESPONSE_FINISH_REASONS
                    || key == "llm.finish_reason"
                    || key == "llm.token_count.completion_details.reasoning"
            })
            .for_each(|item| span.add_property(|| item.clone()));
    }

    fn starts_output(_chunk: &Self::StreamChunk) -> bool {
        true
    }

    fn record_stream_item(collector: &mut Self::Collector, chunk: &Self::StreamChunk) {
        collector.record_chunk(chunk);
    }

    fn output_message_span_properties(collector: &Self::Collector) -> Vec<(String, String)> {
        collector.output_message_span_properties()
    }

    fn guardrail_input_payload(
        _lifecycle_state: &Self::LifecycleState,
        request: &Self::Request,
    ) -> Result<Option<crate::guardrail::traits::GuardrailCheckPayload>, Self::Error> {
        let (hub_request, _) = OpenAIChatFormat::to_hub(request)?;
        let payload = input_guardrail_payload_from_chat_messages(&hub_request.messages)
            .map(crate::guardrail::traits::GuardrailCheckPayload::Input)
            .map_err(bridge_error)?;
        Ok(Some(payload))
    }

    fn apply_input_guardrail_rewrite(
        _lifecycle_state: &mut Self::LifecycleState,
        request: &mut Self::Request,
        rewrite: crate::guardrail::traits::GuardrailCheckPayload,
    ) -> Result<(), Self::Error> {
        request.messages = input_payload_to_chat_messages(
            &input_payload_from_check_payload(rewrite).map_err(bridge_error)?,
        )
        .map_err(bridge_error)?;
        Ok(())
    }

    fn guardrail_output_payload(
        _lifecycle_state: &Self::LifecycleState,
        response: &Self::Response,
    ) -> Result<Option<crate::guardrail::traits::GuardrailCheckPayload>, Self::Error> {
        let messages = response
            .choices
            .iter()
            .map(|choice| choice.message.clone())
            .collect::<Vec<_>>();
        let payload = output_guardrail_payload_from_chat_messages(&messages)
            .map(crate::guardrail::traits::GuardrailCheckPayload::Output)
            .map_err(bridge_error)?;
        Ok(Some(payload))
    }

    fn apply_output_guardrail_rewrite(
        _lifecycle_state: &mut Self::LifecycleState,
        response: &mut Self::Response,
        rewrite: crate::guardrail::traits::GuardrailCheckPayload,
    ) -> Result<(), Self::Error> {
        let messages = output_payload_to_chat_messages(
            &output_payload_from_check_payload(rewrite).map_err(bridge_error)?,
        )
        .map_err(bridge_error)?;

        if messages.len() != response.choices.len() {
            return Err(bridge_error(GatewayError::Bridge(format!(
                "chat completion output guardrail rewrite expected {} messages, got {}",
                response.choices.len(),
                messages.len()
            ))));
        }

        for (choice, message) in response.choices.iter_mut().zip(messages) {
            choice.message = message;
        }

        Ok(())
    }

    fn guardrail_stream_output_payload(
        _lifecycle_state: &Self::LifecycleState,
        collector: &Self::Collector,
    ) -> Result<Option<crate::guardrail::traits::GuardrailCheckPayload>, Self::Error> {
        let payload = output_guardrail_payload_from_chat_messages(&collector.output_messages())
            .map(crate::guardrail::traits::GuardrailCheckPayload::Output)
            .map_err(bridge_error)?;
        Ok(Some(payload))
    }

    fn lifecycle_error_event(error: &Self::Error) -> Option<SseEvent> {
        let message = match error {
            ChatCompletionError::GatewayError(err) => err.to_string(),
            _ => error.to_string(),
        };
        Some(openai_error_sse_event(message))
    }

    fn end_of_stream_event(saw_item: bool) -> Option<SseEvent> {
        saw_item.then(|| SseEvent::default().data("[DONE]"))
    }

    async fn prepare_lifecycle(
        _state: &AppState,
        _request_ctx: &mut RequestContext,
        request: &mut Self::Request,
    ) -> Result<Self::LifecycleState, Self::Error> {
        // Check user messages with local content moderation.
        let user_texts: Vec<String> = request
            .messages
            .iter()
            .filter(|m| m.role == "user")
            .filter_map(|m| match &m.content {
                Some(MessageContent::Text(t)) => Some(t.clone()),
                Some(MessageContent::Parts(parts)) => {
                    let texts: Vec<String> = parts
                        .iter()
                        .filter_map(|p| match p {
                            crate::gateway::types::openai::ContentPart::Text { text } => {
                                Some(text.clone())
                            }
                            _ => None,
                        })
                        .collect();
                    Some(texts.join(" "))
                }
                None => None,
            })
            .collect();

        let combined = user_texts.join("\n");
        if !combined.is_empty() {
            let result = moderate_text(&combined);
            if result.flagged {
                return Err(bridge_error(GatewayError::Validation(format!(
                    "content moderation flagged the request"
                ))));
            }
        }

        Ok(Self::LifecycleState::default())
    }

    async fn handle_complete_response(
        state: &AppState,
        request_ctx: &mut RequestContext,
        _lifecycle_state: &mut Self::LifecycleState,
        _response: &mut Self::Response,
        usage: &Usage,
    ) -> Result<(), Self::Error> {
        let (api_key_str, input_price, output_price, model_name) = {
            let extensions = request_ctx.extensions().await;
            let api_key = extensions.get::<ResourceEntry<ApiKey>>().ok_or_else(|| {
                bridge_error(GatewayError::Internal(
                    "missing api key in request extensions".into(),
                ))
            })?;
            let model = extensions.get::<ResourceEntry<Model>>().ok_or_else(|| {
                bridge_error(GatewayError::Internal(
                    "missing model in request extensions".into(),
                ))
            })?;
            (
                api_key.key.clone(),
                model.input_price_per_million,
                model.output_price_per_million,
                model.name.clone(),
            )
        };

        if let (Some(input_price), Some(output_price)) = (input_price, output_price) {
            let cost = compute_cost(usage, input_price, output_price);
            if cost > MicroDollars::ZERO {
                let trace_id = uuid::Uuid::new_v4().to_string();
                let desc = format!("chat_completion:{}", model_name);
                state
                    .billing()
                    .deduct(&api_key_str, cost, &trace_id, &desc)
                    .await
                    .map_err(ChatCompletionError::from)?;
            }
        }
        Ok(())
    }

    async fn handle_stream_success(
        state: &AppState,
        request_ctx: &mut RequestContext,
        _lifecycle_state: Self::LifecycleState,
        usage: Option<&Usage>,
    ) -> Result<(), Self::Error> {
        let usage = match usage {
            Some(u) => u,
            None => return Ok(()),
        };

        let (api_key_str, input_price, output_price, model_name) = {
            let extensions = request_ctx.extensions().await;
            let api_key = extensions.get::<ResourceEntry<ApiKey>>().ok_or_else(|| {
                bridge_error(GatewayError::Internal(
                    "missing api key in request extensions".into(),
                ))
            })?;
            let model = extensions.get::<ResourceEntry<Model>>().ok_or_else(|| {
                bridge_error(GatewayError::Internal(
                    "missing model in request extensions".into(),
                ))
            })?;
            (
                api_key.key.clone(),
                model.input_price_per_million,
                model.output_price_per_million,
                model.name.clone(),
            )
        };

        if let (Some(input_price), Some(output_price)) = (input_price, output_price) {
            let cost = compute_cost(usage, input_price, output_price);
            if cost > MicroDollars::ZERO {
                let trace_id = uuid::Uuid::new_v4().to_string();
                let desc = format!("chat_completion_stream:{}", model_name);
                state
                    .billing()
                    .deduct(&api_key_str, cost, &trace_id, &desc)
                    .await
                    .map_err(ChatCompletionError::from)?;
            }
        }
        Ok(())
    }

    async fn handle_stream_failure(
        _state: &AppState,
        _request_ctx: &mut RequestContext,
        _lifecycle_state: Self::LifecycleState,
    ) -> Result<(), Self::Error> {
        Ok(())
    }
}

fn bridge_error<E>(error: E) -> ChatCompletionError
where
    E: std::fmt::Display,
{
    ChatCompletionError::GatewayError(GatewayError::Bridge(error.to_string()))
}
