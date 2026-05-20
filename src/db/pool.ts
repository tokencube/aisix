import pg from 'pg';

export const pgPool = new pg.Pool({
  host: process.env.PARADEDB_HOST || 'paradedb',
  port: parseInt(process.env.PARADEDB_PORT || '5432', 10),
  user: process.env.PARADEDB_USER || 'router',
  password: process.env.PARADEDB_PASSWORD || '',
  database: process.env.PARADEDB_DB || 'router',
  max: 20,
  connectionTimeoutMillis: 5000,
  query_timeout: 10000,
});

export async function runMigrations() {
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS users (
      agent_id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      balance_usd REAL NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pgPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT`);

  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS api_keys (
      key_hash TEXT PRIMARY KEY,
      key_prefix TEXT NOT NULL,
      agent_id TEXT NOT NULL REFERENCES users(agent_id),
      label TEXT,
      scopes TEXT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ
    )
  `);

  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS llm_logs (
      id SERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL,
      model TEXT NOT NULL,
      provider TEXT NOT NULL,
      prompt_tokens INT NOT NULL DEFAULT 0,
      completion_tokens INT NOT NULL DEFAULT 0,
      total_tokens INT NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      latency_ms INT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'success',
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pgPool.query(`
    CREATE INDEX IF NOT EXISTS idx_llm_logs_agent_id ON llm_logs(agent_id);
    CREATE INDEX IF NOT EXISTS idx_llm_logs_created_at ON llm_logs(created_at);
  `);

  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS otp_codes (
      email_hash TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      agent_id TEXT,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS provider_state (
      provider TEXT PRIMARY KEY,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      last_error TEXT,
      last_error_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS rate_limits (
      agent_id TEXT PRIMARY KEY,
      daily_calls INT NOT NULL DEFAULT 0,
      date DATE NOT NULL DEFAULT CURRENT_DATE,
      max_daily INT NOT NULL DEFAULT 1000
    )
  `);

  // ── Billing: cents-based balance ─────────────────────────
  await pgPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS balance_cents BIGINT NOT NULL DEFAULT 0`);
  // Migrate existing balance_usd → balance_cents (one-time)
  await pgPool.query(`
    UPDATE users SET balance_cents = ROUND(balance_usd * 100)::BIGINT
    WHERE balance_cents = 0 AND balance_usd > 0
  `).catch(() => {});

  // ── Admin activation gate ────────────────────────────────
  await pgPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS activated BOOLEAN NOT NULL DEFAULT FALSE`);
  // Existing users (before activation gate) are auto-activated
  await pgPool.query(`
    UPDATE users SET activated = TRUE
    WHERE activated = FALSE AND password_hash IS NOT NULL
  `).catch(() => {});

  // ── Transactions ledger (immutable, append-only audit trail) ──
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id BIGSERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('credit','debit','voucher_credit','refund','welcome_credit')),
      amount_cents BIGINT NOT NULL,
      balance_after_cents BIGINT NOT NULL,
      ref TEXT,
      metadata JSONB DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pgPool.query(`
    CREATE INDEX IF NOT EXISTS idx_tx_agent_id ON transactions(agent_id);
    CREATE INDEX IF NOT EXISTS idx_tx_created_at ON transactions(created_at);
  `);

  // ── Voucher / coupon codes ───────────────────────────────
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS vouchers (
      code TEXT PRIMARY KEY,
      amount_cents BIGINT NOT NULL,
      max_uses INT,
      used_count INT NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // ── User management columns ─────────────────────────────
  await pgPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT FALSE`);
  await pgPool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT`);

  // ── Per-key budget / spend limit ──────────────────────────
  await pgPool.query(`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS spend_limit_usd REAL NOT NULL DEFAULT 0`);

  console.log('[db] Migrations complete');
}

export async function seedAdminUser() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;

  const { hashPassword } = await import('../lib/password.js');
  const { sha256hexShort } = await import('../lib/sha256.js');
  const agentId = `u_${sha256hexShort(`email:${email.toLowerCase().trim()}`)}`;
  const passwordHash = await hashPassword(password);
  const initialBalance = parseFloat(process.env.ADMIN_INITIAL_BALANCE || '100');
  const welcomeCents = parseInt(process.env.WELCOME_CREDIT_CENTS || '0', 10);

  const { rows } = await pgPool.query('SELECT agent_id FROM users WHERE email = $1', [email]);
  if (rows.length > 0) {
    // User exists — always refresh password so admin can always log in
    await pgPool.query(
      `UPDATE users SET password_hash = $1, activated = TRUE WHERE agent_id = $2`,
      [passwordHash, rows[0]!.agent_id],
    );
    console.log(`[db] Admin password refreshed: ${email}`);
    return;
  }

  await pgPool.query(
    `INSERT INTO users (agent_id, email, password_hash, balance_usd, balance_cents, activated)
     VALUES ($1, $2, $3, $4, $5, TRUE) ON CONFLICT DO NOTHING`,
    [agentId, email, passwordHash, initialBalance, initialBalance * 100 + welcomeCents],
  );

  console.log(`[db] Admin user seeded: ${email} (agent_id=${agentId}, balance=$${initialBalance})`);
}
