use std::time::SystemTime;

use axum::{
    Json,
    extract::{Path, State},
    response::{IntoResponse, Response},
};
use http::StatusCode;
use serde::Serialize;
use thiserror::Error;

use crate::{
    config::entities::{ApiKey, ResourceEntry},
    proxy::{AppState, hooks::RequestContext},
};

// Model structure representing a single model
#[derive(Serialize)]
pub struct Model {
    // [The model identifier, which can be referenced in the API endpoints.](https://platform.openai.com/docs/api-reference/models/object#models-object-id)
    pub id: String,
    // [The object type, which is always "model".](https://platform.openai.com/docs/api-reference/models/object#models-object-object)
    pub object: &'static str,
    // [The Unix timestamp (in seconds) when the model was created.](https://platform.openai.com/docs/api-reference/models/object#models-object-created)
    pub created: u64,
    // [The organization that owns the model.](https://platform.openai.com/docs/api-reference/models/object#models-object-owned_by)
    pub owned_by: &'static str,
}

// Response structure for listing models
#[derive(Serialize)]
pub struct ModelList {
    // [The object type, which is always "list".](https://platform.openai.com/docs/api-reference/models/list)
    object: &'static str,
    // [The list of models.](https://platform.openai.com/docs/api-reference/models/list)
    data: Vec<Model>,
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

    let created = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_else(|_| std::time::Duration::new(0, 0))
        .as_secs();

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
                    Some(Model {
                        id: entry.id.clone(),
                        object: "model",
                        created,
                        owned_by: "apisix",
                    })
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

    // Check if API key has access to this specific model
    if !api_key
        .allowed_models
        .iter()
        .any(|m| m == "*" || m == &entry.name || m == &entry.model)
    {
        return Err(ModelError::NotFound(model_id));
    }

    let created = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_else(|_| std::time::Duration::new(0, 0))
        .as_secs();

    Ok(Json(Model {
        id: entry.id.clone(),
        object: "model",
        created,
        owned_by: "apisix",
    })
    .into_response())
}
