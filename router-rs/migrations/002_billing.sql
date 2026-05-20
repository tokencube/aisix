CREATE TABLE IF NOT EXISTS billing_transactions (
    id UUID PRIMARY KEY,
    agent_pubkey TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount BIGINT NOT NULL,
    balance_after BIGINT NOT NULL,
    trace_id TEXT,
    created_at_ms BIGINT NOT NULL,
    description TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_billing_transactions_agent
    ON billing_transactions (agent_pubkey, created_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_billing_transactions_trace
    ON billing_transactions (trace_id) WHERE trace_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS billing_vouchers (
    code TEXT PRIMARY KEY,
    amount BIGINT NOT NULL,
    redeemed BOOLEAN NOT NULL DEFAULT FALSE,
    redeemed_by TEXT,
    expires_at_ms BIGINT NOT NULL DEFAULT 0,
    max_redemptions INTEGER NOT NULL DEFAULT 1,
    redemption_count INTEGER NOT NULL DEFAULT 0
);
