use axum::{
    Json,
    extract::State,
    response::{IntoResponse, Response},
};
use serde::Serialize;

use crate::proxy::AppState;

#[derive(Serialize)]
struct UsageResponse {
    data: UsageData,
}

#[derive(Serialize)]
struct UsageData {
    total_cost: f64,
    total_requests: u64,
    daily: Vec<DailyUsage>,
}

#[derive(Serialize)]
struct DailyUsage {
    date: String,
    cost: f64,
    requests: u64,
}

pub async fn usage(State(_state): State<AppState>) -> Response {
    Json(UsageResponse {
        data: UsageData {
            total_cost: 0.0,
            total_requests: 0,
            daily: vec![],
        },
    })
    .into_response()
}
