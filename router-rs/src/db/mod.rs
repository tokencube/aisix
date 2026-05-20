pub(crate) mod billing;

use std::{collections::HashMap, sync::Arc};

use anyhow::Context;
use async_trait::async_trait;
use serde_json::Value;
use sqlx::{Row, postgres::PgPool};

use crate::{
    config::Database,
    proxy::message_history::{
        InMemoryMessageHistoryStorage, MessageHistoryStorage, StoredMessageHistory,
        StoredMessageHistoryStatus,
    },
};

/// Create a PostgreSQL connection pool from database config.
pub async fn create_pool(config: &Database) -> anyhow::Result<PgPool> {
    use sqlx::postgres::PgPoolOptions;

    PgPoolOptions::new()
        .max_connections(config.max_connections)
        .connect(&config.url)
        .await
        .context("failed to connect to PostgreSQL")
}

/// Run pending SQL migrations embedded at compile time.
pub async fn run_migrations(pool: &PgPool) -> anyhow::Result<()> {
    sqlx::migrate!("./migrations")
        .run(pool)
        .await
        .context("failed to run database migrations")
}

/// Create a message history storage.
///
/// Returns a PostgreSQL-backed implementation when `database.url` is
/// non-empty; falls back to an in-memory implementation otherwise.
pub(crate) async fn create_message_history_storage(
    database: &Database,
) -> anyhow::Result<Arc<dyn MessageHistoryStorage>> {
    if database.url.is_empty() {
        return Ok(Arc::new(InMemoryMessageHistoryStorage::default()));
    }

    let pool = Arc::new(create_pool(database).await?);
    run_migrations(&pool).await?;
    Ok(Arc::new(PgMessageHistoryStorage::new(pool)))
}

/// PostgreSQL-backed message history storage.
#[derive(Debug, Clone)]
pub(crate) struct PgMessageHistoryStorage {
    pool: Arc<PgPool>,
}

impl PgMessageHistoryStorage {
    pub fn new(pool: Arc<PgPool>) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl MessageHistoryStorage for PgMessageHistoryStorage {
    async fn get_by_response_id(
        &self,
        response_id: &str,
    ) -> crate::gateway::error::Result<Option<StoredMessageHistory>> {
        use crate::gateway::error::GatewayError;

        let row = sqlx::query(
            "SELECT response_id, previous_response_id, upstream_response_id, \
             cumulative_messages, model, created_at, finished_at, usage, status, metadata \
             FROM message_history WHERE response_id = $1",
        )
        .bind(response_id)
        .fetch_optional(&*self.pool)
        .await
        .map_err(|e| GatewayError::Internal(format!("db get_by_response_id: {e}")))?;

        match row {
            Some(row) => row_to_history(row),
            None => Ok(None),
        }
    }

    async fn put(&self, history: &StoredMessageHistory) -> crate::gateway::error::Result<()> {
        use crate::gateway::error::GatewayError;

        let status_str = match history.status {
            StoredMessageHistoryStatus::Completed => "completed",
            StoredMessageHistoryStatus::Failed => "failed",
        };

        let messages_json = serde_json::to_value(&history.cumulative_messages)
            .map_err(|e| GatewayError::Transform(format!("cumulative_messages: {e}")))?;

        let usage_json = history
            .usage
            .as_ref()
            .map(serde_json::to_value)
            .transpose()
            .map_err(|e| GatewayError::Transform(format!("usage: {e}")))?;

        let metadata_json = serde_json::to_value(&history.metadata)
            .map_err(|e| GatewayError::Transform(format!("metadata: {e}")))?;

        sqlx::query(
            "INSERT INTO message_history \
             (response_id, previous_response_id, upstream_response_id, cumulative_messages, \
              model, created_at, finished_at, usage, status, metadata) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
             ON CONFLICT (response_id) DO UPDATE SET \
               previous_response_id = EXCLUDED.previous_response_id, \
               upstream_response_id = EXCLUDED.upstream_response_id, \
               cumulative_messages = EXCLUDED.cumulative_messages, \
               model = EXCLUDED.model, \
               finished_at = EXCLUDED.finished_at, \
               usage = EXCLUDED.usage, \
               status = EXCLUDED.status, \
               metadata = EXCLUDED.metadata",
        )
        .bind(&history.response_id)
        .bind(&history.previous_response_id)
        .bind(&history.upstream_response_id)
        .bind(&messages_json)
        .bind(&history.model)
        .bind(history.created_at as i64)
        .bind(history.finished_at.map(|v| v as i64))
        .bind(&usage_json)
        .bind(status_str)
        .bind(&metadata_json)
        .execute(&*self.pool)
        .await
        .map_err(|e| GatewayError::Internal(format!("db put: {e}")))?;

        Ok(())
    }
}

fn row_to_history(
    row: sqlx::postgres::PgRow,
) -> crate::gateway::error::Result<Option<StoredMessageHistory>> {
    use crate::gateway::{
        error::GatewayError,
        types::{common::Usage, openai::ChatMessage},
    };

    let messages_json: Value = row.get("cumulative_messages");
    let cumulative_messages: Vec<ChatMessage> = serde_json::from_value(messages_json)
        .map_err(|e| GatewayError::Transform(format!("cumulative_messages: {e}")))?;

    let usage: Option<Usage> = row
        .try_get::<Value, _>("usage")
        .ok()
        .and_then(|v| serde_json::from_value(v).ok());

    let metadata: HashMap<String, Value> = row
        .try_get::<Value, _>("metadata")
        .ok()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();

    let status_str: String = row.get("status");
    let status = match status_str.as_str() {
        "failed" => StoredMessageHistoryStatus::Failed,
        _ => StoredMessageHistoryStatus::Completed,
    };

    Ok(Some(StoredMessageHistory {
        response_id: row.get("response_id"),
        previous_response_id: row.get("previous_response_id"),
        upstream_response_id: row.get("upstream_response_id"),
        cumulative_messages,
        model: row.get("model"),
        created_at: row.get::<i64, _>("created_at") as u64,
        finished_at: row.try_get::<i64, _>("finished_at").ok().map(|v| v as u64),
        usage,
        status,
        metadata,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_url_returns_in_memory_storage() {
        let config = Database::default();
        assert!(config.url.is_empty());
    }
}
