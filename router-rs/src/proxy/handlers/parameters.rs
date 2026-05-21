use axum::{
    Json,
    extract::{Path, State},
    response::{IntoResponse, Response},
};
use http::StatusCode;
use serde::Serialize;

use crate::proxy::{AppState, hooks::RequestContext};

#[derive(Serialize)]
struct ParametersList {
    object: &'static str,
    data: std::collections::BTreeMap<String, ModelParameters>,
}

#[derive(Serialize)]
struct SingleModelParameters {
    data: std::collections::BTreeMap<String, ModelParameters>,
}

#[derive(Serialize)]
struct ModelParameters {
    supported_parameters: Vec<String>,
    frequency_penalty_p10: f64,
    presence_penalty_p10: f64,
    repetition_penalty_p10: f64,
}

fn default_parameters() -> Vec<String> {
    vec![
        "max_tokens".into(),
        "temperature".into(),
        "stop".into(),
        "top_p".into(),
        "top_k".into(),
        "frequency_penalty".into(),
        "presence_penalty".into(),
        "repetition_penalty".into(),
        "logit_bias".into(),
        "seed".into(),
        "stream_options".into(),
    ]
}

fn extended_parameters(model: &crate::config::entities::Model) -> Vec<String> {
    let mut params = default_parameters();
    if model.supports_function_calling.unwrap_or(false) {
        params.push("tools".into());
        params.push("tool_choice".into());
        params.push("parallel_tool_calls".into());
    }
    if model.supports_json_mode.unwrap_or(false) {
        params.push("response_format".into());
    }
    if model.supports_streaming.unwrap_or(true) {
        params.push("stream".into());
    }
    params
}

fn build_model_parameters(
    entry: &crate::config::entities::ResourceEntry<crate::config::entities::Model>,
) -> ModelParameters {
    let supported = entry
        .supported_parameters
        .clone()
        .unwrap_or_else(|| extended_parameters(entry));
    ModelParameters {
        supported_parameters: supported,
        frequency_penalty_p10: 0.0,
        presence_penalty_p10: 0.0,
        repetition_penalty_p10: 1.0,
    }
}

/// GET /v1/parameters — supported parameters for all models.
#[fastrace::trace]
pub async fn list_parameters(
    State(state): State<AppState>,
    _request_ctx: RequestContext,
) -> Response {
    let mut data = std::collections::BTreeMap::new();
    for entry in state.resources().models.list().values() {
        data.insert(entry.name.clone(), build_model_parameters(entry));
    }

    Json(ParametersList {
        object: "list",
        data,
    })
    .into_response()
}

/// GET /v1/parameters/:modelId — supported parameters for a single model.
#[fastrace::trace]
pub async fn model_parameters(
    State(state): State<AppState>,
    Path(model_id): Path<String>,
    _request_ctx: RequestContext,
) -> Response {
    match state.resources().models.list().get(&model_id) {
        Some(entry) => {
            let mut data = std::collections::BTreeMap::new();
            data.insert(entry.name.clone(), build_model_parameters(entry));
            Json(SingleModelParameters { data }).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({
                "error": {
                    "message": format!("Model not found: {}", model_id),
                    "code": 404,
                }
            })),
        )
            .into_response(),
    }
}
