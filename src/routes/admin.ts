import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { getAuth } from '../middleware/auth.js';
import {
  getDisabledState,
  disableModels,
  enableModels,
  disableProviders,
  enableProviders,
  isModelDisabled,
  isProviderDisabled,
} from '../lib/model-registry.js';

export const adminRoutes = new Hono();

function isAdmin(c: any): boolean {
  const authUser = getAuth(c);
  return authUser?.auth_method === 'router_token';
}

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
