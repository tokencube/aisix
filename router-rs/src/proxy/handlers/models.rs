use std::time::SystemTime;

use axum::{
    Json,
    extract::{Path, State},
    response::{IntoResponse, Response},
};
use http::StatusCode;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    proxy::{AppState, hooks::RequestContext},
};

// ── Response types (OpenRouter-compatible) ──────────────────────────────────

#[derive(Serialize)]
pub struct ModelResponse {
    pub id: String,
    pub object: &'static str,
    pub created: u64,
    pub owned_by: String,
    pub provider: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub canonical_slug: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_length: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub architecture: Architecture,
    pub capabilities: Capabilities,
    pub pricing: Pricing,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top_provider: Option<TopProvider>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub per_request_limits: Option<()>,
    pub supported_parameters: Vec<String>,
    pub default_parameters: DefaultParameters,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knowledge_cutoff: Option<()>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supported_voices: Option<()>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expiration_date: Option<()>,
    pub links: Links,
}

#[derive(Serialize)]
pub struct Architecture {
    pub modality: String,
    pub input_modalities: Vec<String>,
    pub output_modalities: Vec<String>,
}

#[derive(Serialize)]
pub struct Capabilities {
    pub supports_reasoning: bool,
    pub supports_streaming: bool,
    pub supports_function_calling: bool,
    pub supports_json_mode: bool,
    pub supports_vision: bool,
}

#[derive(Serialize)]
pub struct Pricing {
    pub prompt: String,
    pub completion: String,
    pub image: String,
    pub per_call: String,
}

#[derive(Serialize)]
pub struct TopProvider {
    pub context_length: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_completion_tokens: Option<u64>,
    pub is_moderated: bool,
}

#[derive(Serialize)]
pub struct DefaultParameters {
    pub temperature: Option<()>,
    pub top_p: Option<()>,
    pub top_k: Option<()>,
    pub frequency_penalty: Option<()>,
    pub presence_penalty: Option<()>,
    pub repetition_penalty: Option<()>,
}

#[derive(Serialize)]
pub struct Links {
    pub details: String,
}

#[derive(Serialize)]
pub struct ModelList {
    object: &'static str,
    data: Vec<ModelResponse>,
}

// ── Detail response types (OpenAI-compatible) ───────────────────────────────

#[derive(Serialize, Deserialize)]
pub struct ModelDetail {
    pub id: String,
    pub object: &'static str,
    pub created: u64,
    pub owned_by: String,
}

#[derive(Debug, Error)]
pub enum ModelError {
    #[error("Model '{0}' not found")]
    NotFound(String),
}

impl IntoResponse for ModelError {
    fn into_response(self) -> Response {
        match self {
            ModelError::NotFound(model_id) => (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({
                    "error": {
                        "message": format!("The model '{}' does not exist", model_id),
                        "type": "invalid_request_error",
                        "code": "model_not_found"
                    }
                })),
            )
                .into_response(),
        }
    }
}

fn now_epoch() -> u64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn build_model_response(
    entry: &ResourceEntry<super::super::super::config::entities::Model>,
) -> ModelResponse {
    let created = entry.revision() as u64;
    let input_mods = entry
        .input_modalities
        .clone()
        .unwrap_or_else(|| vec!["text".into()]);
    let output_mods = entry
        .output_modalities
        .clone()
        .unwrap_or_else(|| vec!["text".into()]);
    let context_len = entry.context_length.unwrap_or(8192);

    let prompt_price = entry
        .input_price_per_million
        .map(|p| format!("{:.8}", p / 1_000_000.0))
        .unwrap_or_else(|| "0".to_string());
    let completion_price = entry
        .output_price_per_million
        .map(|p| format!("{:.8}", p / 1_000_000.0))
        .unwrap_or_else(|| "0".to_string());

    ModelResponse {
        id: entry.id.clone(),
        object: "model",
        created,
        owned_by: entry.provider_id.clone(),
        provider: entry.provider_id.clone(),
        name: entry
            .display_name
            .clone()
            .unwrap_or_else(|| entry.name.clone()),
        canonical_slug: Some(entry.name.clone()),
        context_length: Some(context_len),
        description: entry.description.clone(),
        architecture: Architecture {
            modality: format!(
                "{}->{}",
                input_mods.first().map(|s| s.as_str()).unwrap_or("text"),
                output_mods.first().map(|s| s.as_str()).unwrap_or("text")
            ),
            input_modalities: input_mods,
            output_modalities: output_mods,
        },
        capabilities: Capabilities {
            supports_reasoning: false,
            supports_streaming: entry.supports_streaming.unwrap_or(true),
            supports_function_calling: entry.supports_function_calling.unwrap_or(false),
            supports_json_mode: entry.supports_json_mode.unwrap_or(false),
            supports_vision: entry.supports_vision.unwrap_or(false),
        },
        pricing: Pricing {
            prompt: prompt_price,
            completion: completion_price,
            image: "0".into(),
            per_call: "0".into(),
        },
        top_provider: Some(TopProvider {
            context_length: context_len,
            max_completion_tokens: entry.max_completion_tokens,
            is_moderated: false,
        }),
        per_request_limits: None,
        supported_parameters: entry.supported_parameters.clone().unwrap_or_else(|| {
            vec![
                "max_tokens".into(),
                "temperature".into(),
                "stop".into(),
                "stream".into(),
            ]
        }),
        default_parameters: DefaultParameters {
            temperature: None,
            top_p: None,
            top_k: None,
            frequency_penalty: None,
            presence_penalty: None,
            repetition_penalty: None,
        },
        knowledge_cutoff: None,
        supported_voices: None,
        expiration_date: None,
        links: Links {
            details: format!("/v1/models/{}", entry.id),
        },
    }
}

#[fastrace::trace]
pub async fn list_models(
    State(state): State<AppState>,
    request_ctx: RequestContext,
) -> Result<Response, ModelError> {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    Ok(Json(ModelList {
        object: "list",
        data: state
            .resources()
            .models
            .list()
            .values()
            .filter_map(|entry| {
                if api_key
                    .allowed_models
                    .iter()
                    .any(|m| m == "*" || m == &entry.name || m == &entry.model)
                {
                    Some(build_model_response(entry))
                } else {
                    None
                }
            })
            .collect(),
    })
    .into_response())
}

#[fastrace::trace]
pub async fn model_detail(
    State(state): State<AppState>,
    request_ctx: RequestContext,
    Path(model_id): Path<String>,
) -> Result<Response, ModelError> {
    let api_key = request_ctx
        .extensions()
        .await
        .get::<ResourceEntry<ApiKey>>()
        .cloned()
        .expect("apikey should exist in context");

    let entry = state
        .resources()
        .models
        .list()
        .get(&model_id)
        .cloned()
        .ok_or_else(|| ModelError::NotFound(model_id.clone()))?;

    if !api_key
        .allowed_models
        .iter()
        .any(|m| m == "*" || m == &entry.name || m == &entry.model)
    {
        return Err(ModelError::NotFound(model_id));
    }

    Ok(Json(build_model_response(&entry)).into_response())
}
