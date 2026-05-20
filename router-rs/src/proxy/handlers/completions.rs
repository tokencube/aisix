use axum::{
    Json,
    extract::State,
    response::{IntoResponse, Response},
};
use log::error;
use serde::{Deserialize, Serialize};

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    gateway::{
        formats::OpenAIChatFormat,
        types::{
            common::Usage,
            openai::{ChatCompletionRequest, ChatCompletionResponse, ChatMessage, MessageContent},
            response::ChatResponse,
        },
    },
    proxy::{AppState, hooks::RequestContext, provider::create_provider_instance},
};

#[derive(Debug, Deserialize)]
pub struct CompletionRequest {
    pub model: String,
    pub prompt: Prompt,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    #[serde(default)]
    pub temperature: f64,
    #[serde(default)]
    pub top_p: f64,
    #[serde(default)]
    pub n: u32,
    #[serde(default)]
    pub stream: bool,
    #[serde(default)]
    pub stop: Option<StopTokens>,
    #[serde(default)]
    pub presence_penalty: f64,
    #[serde(default)]
    pub frequency_penalty: f64,
    #[serde(default)]
    pub user: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum Prompt {
    String(String),
    Array(Vec<String>),
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(untagged)]
pub enum StopTokens {
    String(String),
    Array(Vec<String>),
}

fn default_max_tokens() -> u32 {
    16
}

#[derive(Serialize)]
struct CompletionChoice {
    text: String,
    index: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    logprobs: Option<()>,
    finish_reason: String,
}

#[derive(Serialize)]
struct CompletionResponse {
    id: String,
    object: &'static str,
    created: u64,
    model: String,
    choices: Vec<CompletionChoice>,
    usage: CompletionUsage,
}

#[derive(Serialize)]
struct CompletionUsage {
    prompt_tokens: u32,
    completion_tokens: u32,
    total_tokens: u32,
}

fn prompt_to_string(prompt: &Prompt) -> String {
    match prompt {
        Prompt::String(s) => s.clone(),
        Prompt::Array(arr) => arr.join("\n"),
    }
}

#[fastrace::trace]
pub async fn completions(
    State(state): State<AppState>,
    request_ctx: RequestContext,
    Json(body): Json<CompletionRequest>,
) -> Response {
    let _api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let model_entry = match state.resources().models.list().get(&body.model) {
        Some(m) => m.clone(),
        None => {
            return (
                axum::http::StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "error": {
                        "message": format!("Model '{}' not found", body.model),
                        "type": "invalid_request_error",
                        "code": "model_not_found"
                    }
                })),
            )
                .into_response();
        }
    };

    let provider_entry = match model_entry.provider(&state.resources()) {
        Some(p) => p,
        None => {
            error!(
                "completions: provider '{}' not found for model '{}'",
                model_entry.provider_id, body.model
            );
            return (
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({
                    "error": {
                        "message": "Internal server error",
                        "type": "server_error",
                        "code": "internal_error"
                    }
                })),
            )
                .into_response();
        }
    };

    let provider_instance = match create_provider_instance(&state.gateway(), &provider_entry) {
        Ok(p) => p,
        Err(e) => {
            error!("completions: failed to create provider instance: {}", e);
            return (
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({
                    "error": {
                        "message": "Internal server error",
                        "type": "server_error",
                        "code": "internal_error"
                    }
                })),
            )
                .into_response();
        }
    };

    let chat_request = ChatCompletionRequest {
        model: body.model.clone(),
        messages: vec![ChatMessage {
            role: "user".to_string(),
            content: Some(MessageContent::Text(prompt_to_string(&body.prompt))),
            name: None,
            tool_calls: None,
            tool_call_id: None,
        }],
        max_tokens: Some(body.max_tokens),
        temperature: if body.temperature != 0.0 {
            Some(body.temperature)
        } else {
            None
        },
        top_p: if body.top_p != 0.0 {
            Some(body.top_p)
        } else {
            None
        },
        n: if body.n > 0 { Some(body.n) } else { None },
        stream: Some(body.stream),
        user: body.user.clone(),
        stop: match &body.stop {
            Some(StopTokens::String(s)) => Some(
                crate::gateway::types::openai::StopCondition::Single(s.clone()),
            ),
            Some(StopTokens::Array(a)) => Some(
                crate::gateway::types::openai::StopCondition::Multiple(a.clone()),
            ),
            None => None,
        },
        presence_penalty: if body.presence_penalty != 0.0 {
            Some(body.presence_penalty)
        } else {
            None
        },
        frequency_penalty: if body.frequency_penalty != 0.0 {
            Some(body.frequency_penalty)
        } else {
            None
        },
        ..Default::default()
    };

    match state
        .gateway()
        .chat::<OpenAIChatFormat>(&chat_request, &provider_instance)
        .await
    {
        Ok(ChatResponse::Complete { response, usage }) => {
            let completion = chat_response_to_completion(&body.model, &response, &usage);
            Json(completion).into_response()
        }
        Ok(ChatResponse::Stream { .. }) => (
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": {
                    "message": "Unexpected streaming response for non-stream request",
                    "type": "server_error",
                    "code": "internal_error"
                }
            })),
        )
            .into_response(),
        Err(e) => {
            error!("completions: gateway error: {}", e);
            (
                axum::http::StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({
                    "error": {
                        "message": format!("Provider error: {}", e),
                        "type": "server_error",
                        "code": "provider_error"
                    }
                })),
            )
                .into_response()
        }
    }
}

fn chat_response_to_completion(
    model: &str,
    resp: &ChatCompletionResponse,
    usage: &Usage,
) -> CompletionResponse {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    let prompt_tokens = usage.input_tokens.unwrap_or(0);
    let completion_tokens = usage.output_tokens.unwrap_or(0);
    let total_tokens = usage.resolved_total_tokens().unwrap_or(0);

    let choices = resp
        .choices
        .iter()
        .enumerate()
        .map(|(i, choice)| {
            let text = choice
                .message
                .content
                .as_ref()
                .and_then(|c| match c {
                    MessageContent::Text(s) => Some(s.clone()),
                    _ => None,
                })
                .unwrap_or_default();
            let finish = choice
                .finish_reason
                .clone()
                .unwrap_or_else(|| "stop".to_string());
            CompletionChoice {
                text,
                index: i as u32,
                logprobs: None,
                finish_reason: finish,
            }
        })
        .collect();

    CompletionResponse {
        id: resp.id.clone(),
        object: "text_completion",
        created: now,
        model: model.to_string(),
        choices,
        usage: CompletionUsage {
            prompt_tokens,
            completion_tokens,
            total_tokens,
        },
    }
}
