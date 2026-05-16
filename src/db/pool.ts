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

  console.log('[db] Migrations complete');
}

export async function seedAdminUser() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;

  const { rows } = await pgPool.query('SELECT 1 FROM users WHERE email = $1', [email]);
  if (rows.length > 0) return;

  const agentId = `u_${email.slice(0, 8)}`;
  const { createHash } = await import('node:crypto');
  const passwordHash = createHash('sha256').update(password).digest('hex');
  const initialBalance = parseFloat(process.env.ADMIN_INITIAL_BALANCE || '100');

  await pgPool.query(
    'INSERT INTO users (agent_id, email, password_hash, balance_usd) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
    [agentId, email, passwordHash, initialBalance],
  );

  console.log(`[db] Admin user seeded: ${email} (agent_id=${agentId}, balance=$${initialBalance})`);
}
