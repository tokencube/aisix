import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { getAuth } from '../middleware/auth.js';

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
