import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { getAuth } from '../middleware/auth.js';
import { sha256hex, sha256hexShort } from '../lib/sha256.js';
import { verifyPassword } from '../lib/password.js';
import { allCircuitStatuses, resetCircuit } from '../lib/circuit_breaker.js';
import {
  getDisabledState,
  disableModels,
  enableModels,
  disableProviders,
  enableProviders,
  isModelDisabled,
  isProviderDisabled,
  getModelRegistry,
  reloadModelRegistry,
} from '../lib/model-registry.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODELS_PATH = resolve(__dirname, '../data/models.json');
const CUSTOM_PATH = resolve(__dirname, '../data/models-custom.json');
const DISABLED_PATH = resolve(__dirname, '../data/models-disabled.json');

function readModelsJson(): Record<string, unknown> {
  return JSON.parse(readFileSync(MODELS_PATH, 'utf-8'));
}

function writeModelsJson(data: Record<string, unknown>): void {
  writeFileSync(MODELS_PATH, JSON.stringify(data, null, 2) + '\n');
  reloadModelRegistry();
}

export function generateVoucherCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 12; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export const adminRoutes = new Hono();
export const adminAuthRoutes = new Hono();

function isAdmin(c: any): boolean {
  const authUser = getAuth(c);
  if (authUser?.auth_method === 'router_token') return true;
  if (authUser?.auth_method === 'session' && authUser.email === config.admin.email) return true;
  return false;
}

export function issueSessionToken(agentId: string): string {
  const ts = Date.now().toString();
  const sig = sha256hex(`${config.sessionHmacSecret}:${agentId}:${ts}`).slice(0, 32);
  return `${agentId}.${ts}.${sig}`;
}

// POST /v1/auth/admin/login — admin email+password login (NO auth middleware)
adminAuthRoutes.post('/auth/admin/login', async (c) => {
  let body: { email?: string; password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  const password = (body.password || '').trim();

  if (!email || !password) {
    return c.json({ error: { message: 'email and password are required', code: 400 } }, 400);
  }

  if (email !== config.admin.email || password !== config.admin.password) {
    logger.warn(`Admin login failed for: ${email}`);
    return c.json({ error: { message: 'Invalid credentials', code: 401 } }, 401);
  }

  const agentId = `u_${sha256hexShort(`email:${email}`)}`;
  const token = issueSessionToken(agentId);

  logger.info(`Admin logged in: ${email}`);

  return c.json({
    success: true,
    data: { agent_id: agentId, email, token },
  });
});

// GET /v1/admin/stats — quick dashboard stats
adminRoutes.get('/admin/stats', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  try {
    const [{ rows: users }, { rows: keys }, { rows: logs }] = await Promise.all([
      pgPool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE activated = TRUE)::int AS active, COUNT(*) FILTER (WHERE activated = FALSE AND password_hash IS NOT NULL)::int AS pending FROM users'),
      pgPool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE revoked_at IS NULL)::int AS active FROM api_keys'),
      pgPool.query("SELECT COUNT(*)::int AS total_24h, COALESCE(SUM(cost_usd),0)::real AS cost_24h FROM llm_logs WHERE created_at > NOW() - INTERVAL '24 hours'"),
    ]);
    return c.json({
      success: true,
      data: {
        users: users[0] || { total: 0, active: 0, pending: 0 },
        api_keys: keys[0] || { total: 0, active: 0 },
        calls_24h: logs[0] || { total_24h: 0, cost_24h: 0 },
      },
    });
  } catch (err) {
    logger.error(`admin stats failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to load stats', code: 500 } }, 500);
  }
});

// GET /v1/admin/health — full health check
adminRoutes.get('/admin/health', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  const checks: Record<string, { ok: boolean; latency_ms?: number; error?: string }> = {};

  // ParadeDB check
  const dbStart = Date.now();
  try {
    await pgPool.query('SELECT 1');
    checks.paradedb = { ok: true, latency_ms: Date.now() - dbStart };
  } catch (err) {
    checks.paradedb = { ok: false, error: String(err) };
  }

  // Redis check
  const redisStart = Date.now();
  try {
    const redis = getRedis();
    if (redis) {
      await redis.ping();
      checks.redis = { ok: true, latency_ms: Date.now() - redisStart };
    } else {
      checks.redis = { ok: false, error: 'not connected' };
    }
  } catch (err) {
    checks.redis = { ok: false, error: String(err) };
  }

  // Provider health from DB
  try {
    const { rows } = await pgPool.query<{ provider: string; enabled: boolean; last_error: string | null }>(
      'SELECT provider, enabled, last_error FROM provider_state',
    );
    for (const row of rows) {
      checks[`provider:${row.provider}`] = {
        ok: row.enabled,
        error: row.last_error || undefined,
      };
    }
  } catch {
    // provider_state table may not have rows yet
  }

  const allOk = Object.values(checks).every((c) => c.ok);

  return c.json({
    status: allOk ? 'healthy' : 'degraded',
    mode: config.mode,
    ts: Date.now(),
    checks,
  });
});

// POST /v1/admin/failover/:provider — toggle provider enabled state
adminRoutes.post('/admin/failover/:provider', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  const provider = c.req.param('provider');
  if (!provider) {
    return c.json({ error: { message: 'provider param required', code: 400 } }, 400);
  }

  let body: { enabled?: boolean; error?: string };
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }

  try {
    const enabled = body.enabled !== false;

    await pgPool.query(
      `INSERT INTO provider_state (provider, enabled, last_error, last_error_at, updated_at)
       VALUES ($1, $2, $3, CASE WHEN $3 IS NOT NULL THEN NOW() ELSE NULL END, NOW())
       ON CONFLICT (provider)
       DO UPDATE SET enabled = $2, last_error = $3,
                     last_error_at = CASE WHEN $3 IS NOT NULL THEN NOW() ELSE provider_state.last_error_at END,
                     updated_at = NOW()`,
      [provider, enabled, body.error || null],
    );

    logger.info(`failover ${provider}: enabled=${enabled}${body.error ? ` error="${body.error}"` : ''}`);

    return c.json({ success: true, provider, enabled, error: body.error || null });
  } catch (err) {
    logger.error(`failover update failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to update provider state', code: 500 } }, 500);
  }
});

// ── Model disable/enable (persisted to JSON) ──────────────────

// GET /v1/admin/models/disabled — list all disabled models and providers
adminRoutes.get('/admin/models/disabled', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  const state = getDisabledState();
  return c.json({ success: true, data: state });
});

// POST /v1/admin/models/disable — disable specific models
adminRoutes.post('/admin/models/disable', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { models?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.models?.length) {
    return c.json({ error: { message: 'models array is required', code: 400 } }, 400);
  }
  const result = disableModels(body.models);
  logger.info(`admin: disabled ${result.disabled.length} models: ${result.disabled.join(', ')}${result.already.length ? ` (${result.already.length} already disabled)` : ''}`);
  return c.json({ success: true, data: result });
});

// POST /v1/admin/models/enable — re-enable specific models
adminRoutes.post('/admin/models/enable', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { models?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.models?.length) {
    return c.json({ error: { message: 'models array is required', code: 400 } }, 400);
  }
  const result = enableModels(body.models);
  logger.info(`admin: enabled ${result.enabled.length} models: ${result.enabled.join(', ')}${result.wasNotDisabled.length ? ` (${result.wasNotDisabled.length} were not disabled)` : ''}`);
  return c.json({ success: true, data: result });
});

// POST /v1/admin/providers/disable — disable entire providers (all their models hidden)
adminRoutes.post('/admin/providers/disable', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { providers?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.providers?.length) {
    return c.json({ error: { message: 'providers array is required', code: 400 } }, 400);
  }
  const result = disableProviders(body.providers);
  logger.info(`admin: disabled ${result.disabled.length} providers: ${result.disabled.join(', ')}${result.already.length ? ` (${result.already.length} already disabled)` : ''}`);
  return c.json({ success: true, data: result });
});

// POST /v1/admin/providers/enable — re-enable entire providers
adminRoutes.post('/admin/providers/enable', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { providers?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.providers?.length) {
    return c.json({ error: { message: 'providers array is required', code: 400 } }, 400);
  }
  const result = enableProviders(body.providers);
  logger.info(`admin: enabled ${result.enabled.length} providers: ${result.enabled.join(', ')}${result.wasNotDisabled.length ? ` (${result.wasNotDisabled.length} were not disabled)` : ''}`);
  return c.json({ success: true, data: result });
});

// GET /v1/admin/providers — list all provider states
adminRoutes.get('/admin/providers', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  try {
    const { rows } = await pgPool.query(
      'SELECT provider, enabled, last_error, last_error_at, updated_at FROM provider_state ORDER BY provider',
    );
    return c.json({ success: true, data: rows });
  } catch (err) {
    logger.error(`providers list failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to list providers', code: 500 } }, 500);
  }
});

// GET /v1/admin/circuits — real-time circuit breaker status
adminRoutes.get('/admin/circuits', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  return c.json({ success: true, data: allCircuitStatuses() });
});

// POST /v1/admin/circuits/:provider/reset — reset a circuit breaker
adminRoutes.post('/admin/circuits/:provider/reset', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  const provider = c.req.param('provider');
  resetCircuit(provider);
  logger.info(`circuit reset: ${provider}`);
  return c.json({ success: true, provider, message: 'Circuit reset to closed' });
});

// ── User activation management ─────────────────────────────

// GET /v1/admin/users/pending — list non-activated users
adminRoutes.get('/admin/users/pending', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  try {
    const { rows } = await pgPool.query<{
      agent_id: string; email: string; created_at: string; balance_cents: string;
    }>(
      'SELECT agent_id, email, created_at, balance_cents FROM users WHERE activated = FALSE AND password_hash IS NOT NULL ORDER BY created_at DESC',
    );
    return c.json({ success: true, data: rows });
  } catch (err) {
    logger.error(`pending users list failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to list pending users', code: 500 } }, 500);
  }
});

// POST /v1/admin/users/activate — activate users by agent_id
adminRoutes.post('/admin/users/activate', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  let body: { agent_ids?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.agent_ids?.length) {
    return c.json({ error: { message: 'agent_ids array is required', code: 400 } }, 400);
  }

  try {
    const activated: string[] = [];
    const notFound: string[] = [];
    for (const id of body.agent_ids) {
      const { rowCount } = await pgPool.query(
        'UPDATE users SET activated = TRUE WHERE agent_id = $1 AND activated = FALSE',
        [id],
      );
      if (rowCount && rowCount > 0) {
        activated.push(id);
      } else {
        notFound.push(id);
      }
    }
    logger.info(`admin: activated ${activated.length} users: ${activated.join(', ')}${notFound.length ? ` (${notFound.length} not found/already active)` : ''}`);
    return c.json({ success: true, data: { activated, notFound } });
  } catch (err) {
    logger.error(`user activation failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to activate users', code: 500 } }, 500);
  }
});

// POST /v1/admin/users/reject — delete non-activated users
adminRoutes.post('/admin/users/reject', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  let body: { agent_ids?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.agent_ids?.length) {
    return c.json({ error: { message: 'agent_ids array is required', code: 400 } }, 400);
  }

  try {
    const rejected: string[] = [];
    const notFound: string[] = [];
    for (const id of body.agent_ids) {
      const { rowCount } = await pgPool.query(
        'DELETE FROM users WHERE agent_id = $1 AND activated = FALSE',
        [id],
      );
      if (rowCount && rowCount > 0) {
        rejected.push(id);
      } else {
        notFound.push(id);
      }
    }
    logger.info(`admin: rejected ${rejected.length} users: ${rejected.join(', ')}${notFound.length ? ` (${notFound.length} not found/already active)` : ''}`);
    return c.json({ success: true, data: { rejected, notFound } });
  } catch (err) {
    logger.error(`user rejection failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to reject users', code: 500 } }, 500);
  }
});

// ── User ban/unban ──────────────────────────────────────────

// POST /v1/admin/users/ban — ban users by agent_id
adminRoutes.post('/admin/users/ban', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { agent_ids?: string[] };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.agent_ids?.length) {
    return c.json({ error: { message: 'agent_ids array is required', code: 400 } }, 400);
  }
  try {
    const banned: string[] = [];
    const notFound: string[] = [];
    for (const id of body.agent_ids) {
      const { rowCount } = await pgPool.query(
        'UPDATE users SET banned = TRUE WHERE agent_id = $1 AND banned = FALSE', [id],
      );
      if (rowCount && rowCount > 0) banned.push(id);
      else notFound.push(id);
    }
    logger.info(`admin: banned ${banned.length} users: ${banned.join(', ')}`);
    return c.json({ success: true, data: { banned, notFound } });
  } catch (err) {
    logger.error(`user ban failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to ban users', code: 500 } }, 500);
  }
});

// POST /v1/admin/users/unban — unban users by agent_id
adminRoutes.post('/admin/users/unban', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { agent_ids?: string[] };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.agent_ids?.length) {
    return c.json({ error: { message: 'agent_ids array is required', code: 400 } }, 400);
  }
  try {
    const unbanned: string[] = [];
    const notFound: string[] = [];
    for (const id of body.agent_ids) {
      const { rowCount } = await pgPool.query(
        'UPDATE users SET banned = FALSE WHERE agent_id = $1 AND banned = TRUE', [id],
      );
      if (rowCount && rowCount > 0) unbanned.push(id);
      else notFound.push(id);
    }
    logger.info(`admin: unbanned ${unbanned.length} users: ${unbanned.join(', ')}`);
    return c.json({ success: true, data: { unbanned, notFound } });
  } catch (err) {
    logger.error(`user unban failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to unban users', code: 500 } }, 500);
  }
});

// GET /v1/admin/users/all — list all users
adminRoutes.get('/admin/users/all', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  try {
    const { rows } = await pgPool.query(
      'SELECT agent_id, email, display_name, balance_cents, activated, banned, created_at FROM users ORDER BY created_at DESC LIMIT 200',
    );
    return c.json({ success: true, data: rows });
  } catch (err) {
    logger.error(`all users list failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to list users', code: 500 } }, 500);
  }
});

// PUT /v1/admin/users/:agent_id — modify user info
adminRoutes.put('/admin/users/:agent_id', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  const agentId = c.req.param('agent_id');
  let body: { display_name?: string; email?: string };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.display_name && !body.email) {
    return c.json({ error: { message: 'display_name or email required', code: 400 } }, 400);
  }
  try {
    const sets: string[] = [];
    const vals: string[] = [];
    let idx = 1;
    if (body.display_name !== undefined) {
      sets.push(`display_name = $${idx++}`);
      vals.push(body.display_name);
    }
    if (body.email !== undefined) {
      sets.push(`email = $${idx++}`);
      vals.push(body.email.toLowerCase().trim());
    }
    vals.push(agentId);
    const { rowCount } = await pgPool.query(
      `UPDATE users SET ${sets.join(', ')} WHERE agent_id = $${idx}`, vals,
    );
    if (!rowCount || rowCount === 0) {
      return c.json({ error: { message: 'User not found', code: 404 } }, 404);
    }
    logger.info(`admin: updated user ${agentId}: ${sets.join(', ')}`);
    return c.json({ success: true, data: { agent_id: agentId } });
  } catch (err) {
    logger.error(`user update failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to update user', code: 500 } }, 500);
  }
});

// ── Recharge ─────────────────────────────────────────────────

// POST /v1/admin/recharge — manual recharge
adminRoutes.post('/admin/recharge', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { agent_id?: string; amount_cents?: number; note?: string };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.agent_id || !body.amount_cents || body.amount_cents <= 0) {
    return c.json({ error: { message: 'agent_id and positive amount_cents required', code: 400 } }, 400);
  }
  try {
    await pgPool.query('BEGIN');
    const { rows } = await pgPool.query(
      'UPDATE users SET balance_cents = balance_cents + $1 WHERE agent_id = $2 RETURNING balance_cents',
      [body.amount_cents, body.agent_id],
    );
    if (!rows.length) {
      await pgPool.query('ROLLBACK');
      return c.json({ error: { message: 'User not found', code: 404 } }, 404);
    }
    const newBalance = rows[0].balance_cents;
    await pgPool.query(
      `INSERT INTO transactions (agent_id, kind, amount_cents, balance_after_cents, ref, metadata)
       VALUES ($1, 'credit', $2, $3, $4, $5)`,
      [body.agent_id, body.amount_cents, newBalance, body.note || null, body.note ? JSON.stringify({ note: body.note }) : '{}'],
    );
    await pgPool.query('COMMIT');
    logger.info(`admin: recharged ${body.agent_id} +${body.amount_cents} cents (new balance: ${newBalance})`);
    return c.json({ success: true, data: { agent_id: body.agent_id, amount_cents: body.amount_cents, balance_after_cents: newBalance } });
  } catch (err) {
    await pgPool.query('ROLLBACK').catch(() => {});
    logger.error(`recharge failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to recharge', code: 500 } }, 500);
  }
});

// ── Vouchers ─────────────────────────────────────────────────

// GET /v1/admin/vouchers — list all vouchers
adminRoutes.get('/admin/vouchers', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  try {
    const { rows } = await pgPool.query(
      'SELECT code, amount_cents, max_uses, used_count, expires_at, created_by, created_at FROM vouchers ORDER BY created_at DESC LIMIT 100',
    );
    return c.json({ success: true, data: rows });
  } catch (err) {
    logger.error(`vouchers list failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to list vouchers', code: 500 } }, 500);
  }
});

// POST /v1/admin/vouchers/generate — generate voucher codes
adminRoutes.post('/admin/vouchers/generate', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { amount_cents?: number; count?: number; max_uses?: number; expires_at?: string };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  const amountCents = body.amount_cents || 1000;
  const count = body.count || 1;
  const maxUses = body.max_uses || null;
  const expiresAt = body.expires_at || null;

  if (amountCents <= 0 || count < 1 || count > 100) {
    return c.json({ error: { message: 'amount_cents > 0, count 1-100 required', code: 400 } }, 400);
  }

  try {
    const codes: string[] = [];
    for (let i = 0; i < count; i++) {
      const code = generateVoucherCode();
      await pgPool.query(
        `INSERT INTO vouchers (code, amount_cents, max_uses, expires_at, created_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [code, amountCents, maxUses, expiresAt ? new Date(expiresAt).toISOString() : null, 'admin'],
      );
      codes.push(code);
    }
    logger.info(`admin: generated ${codes.length} voucher(s): ${codes.join(', ')} (${amountCents} cents each)`);
    return c.json({ success: true, data: { codes, amount_cents: amountCents, count } });
  } catch (err) {
    logger.error(`voucher generation failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to generate vouchers', code: 500 } }, 500);
  }
});

// ── Log Aggregation Stats ────────────────────────────────────

// GET /v1/admin/logs/stats — aggregated log stats
adminRoutes.get('/admin/logs/stats', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  try {
    const [byModel, byDay, byUser, topErrors, totals] = await Promise.all([
      pgPool.query(
        `SELECT model, COUNT(*)::int AS calls, SUM(CASE WHEN status='success' THEN 1 ELSE 0 END)::int AS success,
                SUM(CASE WHEN status!='success' THEN 1 ELSE 0 END)::int AS errors,
                ROUND(AVG(latency_ms)::numeric,1) AS avg_latency_ms,
                ROUND(SUM(cost_usd)::numeric,6) AS total_cost_usd
         FROM llm_logs WHERE created_at > NOW() - INTERVAL '7 days'
         GROUP BY model ORDER BY calls DESC LIMIT 50`,
      ),
      pgPool.query(
        `SELECT DATE(created_at) AS day, COUNT(*)::int AS calls,
                SUM(CASE WHEN status='success' THEN 1 ELSE 0 END)::int AS success,
                SUM(CASE WHEN status!='success' THEN 1 ELSE 0 END)::int AS errors,
                ROUND(SUM(cost_usd)::numeric,6) AS total_cost_usd
         FROM llm_logs WHERE created_at > NOW() - INTERVAL '30 days'
         GROUP BY day ORDER BY day DESC LIMIT 30`,
      ),
      pgPool.query(
        `SELECT agent_id, COUNT(*)::int AS calls,
                SUM(CASE WHEN status='success' THEN 1 ELSE 0 END)::int AS success,
                ROUND(SUM(cost_usd)::numeric,6) AS total_cost_usd
         FROM llm_logs WHERE created_at > NOW() - INTERVAL '7 days'
         GROUP BY agent_id ORDER BY calls DESC LIMIT 50`,
      ),
      pgPool.query(
        `SELECT model, error_message, COUNT(*)::int AS count
         FROM llm_logs WHERE status != 'success' AND created_at > NOW() - INTERVAL '7 days'
           AND error_message IS NOT NULL
         GROUP BY model, error_message ORDER BY count DESC LIMIT 20`,
      ),
      pgPool.query(
        `SELECT COUNT(*)::int AS total_calls,
                COUNT(DISTINCT agent_id)::int AS unique_users,
                COUNT(DISTINCT model)::int AS unique_models,
                ROUND(SUM(cost_usd)::numeric,6) AS total_cost_usd,
                ROUND(AVG(latency_ms)::numeric,1) AS avg_latency_ms
         FROM llm_logs WHERE created_at > NOW() - INTERVAL '7 days'`,
      ),
    ]);
    return c.json({
      success: true,
      data: {
        totals: totals.rows[0] || {},
        by_model: byModel.rows,
        by_day: byDay.rows,
        by_user: byUser.rows,
        top_errors: topErrors.rows,
      },
    });
  } catch (err) {
    logger.error(`log stats failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to load log stats', code: 500 } }, 500);
  }
});

// ── Model rename / add custom ────────────────────────────────

// POST /v1/admin/models/custom — add a custom model
adminRoutes.post('/admin/models/custom', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { id?: string; provider?: string; upstream_model_id?: string; display_name?: string; input_cost_per_token?: number; output_cost_per_token?: number; max_input_tokens?: number; max_output_tokens?: number; supports_reasoning?: boolean; supports_vision?: boolean; supports_tools?: boolean; supports_json_mode?: boolean; description?: string };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.id || !body.provider) {
    return c.json({ error: { message: 'id and provider are required', code: 400 } }, 400);
  }
  try {
    // Read custom overlay
    let custom: Record<string, Record<string, unknown>> = {};
    if (existsSync(CUSTOM_PATH)) {
      custom = JSON.parse(readFileSync(CUSTOM_PATH, 'utf-8'));
    }
    // Build custom entry
    const entry: Record<string, unknown> = {
      provider: body.provider,
      upstream_model_id: body.upstream_model_id || body.id,
    };
    if (body.display_name) entry.display_name = body.display_name;
    if (body.input_cost_per_token !== undefined) entry.input_cost_per_token = body.input_cost_per_token;
    if (body.output_cost_per_token !== undefined) entry.output_cost_per_token = body.output_cost_per_token;
    if (body.max_input_tokens !== undefined) entry.max_input_tokens = body.max_input_tokens;
    if (body.max_output_tokens !== undefined) entry.max_output_tokens = body.max_output_tokens;
    if (body.supports_reasoning !== undefined) entry.supports_reasoning = body.supports_reasoning;
    if (body.supports_vision !== undefined) entry.supports_vision = body.supports_vision;
    if (body.supports_tools !== undefined) entry.supports_tools = body.supports_tools;
    if (body.supports_json_mode !== undefined) entry.supports_json_mode = body.supports_json_mode;
    if (body.description) entry.description = body.description;
    custom[body.id] = entry;
    writeFileSync(CUSTOM_PATH, JSON.stringify(custom, null, 2) + '\n');

    // Merge into models.json for immediate effect
    const models = readModelsJson() as Record<string, Record<string, unknown>>;
    const existing = models[body.id] || {};
    models[body.id] = {
      name: body.id,
      mode: 'chat',
      created: Math.floor(Date.now() / 1000),
      max_tokens: body.max_input_tokens || 4096,
      max_input_tokens: body.max_input_tokens || 4096,
      max_output_tokens: body.max_output_tokens || 4096,
      input_cost_per_token: body.input_cost_per_token ?? 0,
      output_cost_per_token: body.output_cost_per_token ?? 0,
      supports_reasoning: false,
      supports_streaming: true,
      supports_tools: false,
      supports_json_mode: false,
      ...existing,
      ...entry,
    };
    writeModelsJson(models);

    logger.info(`admin: custom model added: ${body.id} (provider=${body.provider})`);
    return c.json({ success: true, data: { id: body.id, provider: body.provider } });
  } catch (err) {
    logger.error(`custom model add failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to add custom model', code: 500 } }, 500);
  }
});

// POST /v1/admin/models/rename — rename a model (disable old, add new as alias)
adminRoutes.post('/admin/models/rename', async (c) => {
  if (!isAdmin(c)) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  let body: { old_id?: string; new_id?: string; display_name?: string; provider?: string };
  try { body = await c.req.json(); } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }
  if (!body.old_id || !body.new_id) {
    return c.json({ error: { message: 'old_id and new_id are required', code: 400 } }, 400);
  }
  try {
    const models = readModelsJson() as Record<string, Record<string, unknown>>;
    const oldModel = models[body.old_id];
    if (!oldModel) {
      return c.json({ error: { message: `Model not found: ${body.old_id}`, code: 404 } }, 404);
    }

    // Add new model entry with upstream_model_id pointing to old_id (alias pattern)
    const newEntry: Record<string, unknown> = {
      ...oldModel,
      name: body.new_id,
      upstream_model_id: oldModel.upstream_model_id || body.old_id,
    };
    if (body.display_name) newEntry.display_name = body.display_name;
    if (body.provider) newEntry.provider = body.provider;
    models[body.new_id] = newEntry;

    // Remove old entry from models.json
    delete models[body.old_id];

    // Disable old model ID
    disableModels([body.old_id]);

    writeModelsJson(models);

    // Also update models-custom.json for persistence across syncs
    let custom: Record<string, Record<string, unknown>> = {};
    if (existsSync(CUSTOM_PATH)) {
      custom = JSON.parse(readFileSync(CUSTOM_PATH, 'utf-8'));
    }
    const customEntry: Record<string, unknown> = {
      provider: (body.provider || oldModel.provider || 'cf-aigw') as string,
      upstream_model_id: (oldModel.upstream_model_id || body.old_id) as string,
    };
    if (body.display_name) customEntry.display_name = body.display_name;
    custom[body.new_id] = customEntry;
    writeFileSync(CUSTOM_PATH, JSON.stringify(custom, null, 2) + '\n');

    logger.info(`admin: model renamed: ${body.old_id} → ${body.new_id}`);
    return c.json({ success: true, data: { old_id: body.old_id, new_id: body.new_id } });
  } catch (err) {
    logger.error(`model rename failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to rename model', code: 500 } }, 500);
  }
});
