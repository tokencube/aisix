CREATE TABLE IF NOT EXISTS message_history (
    response_id TEXT PRIMARY KEY,
    previous_response_id TEXT,
    upstream_response_id TEXT,
    cumulative_messages JSONB NOT NULL DEFAULT '[]',
    model TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    finished_at BIGINT,
    usage JSONB,
    status TEXT NOT NULL DEFAULT 'completed',
    metadata JSONB NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_message_history_created_at
    ON message_history (created_at DESC);
