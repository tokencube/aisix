import { Hono } from 'hono';
import { randomBytes } from 'node:crypto';
import { pgPool } from '../db/pool.js';
import { sha256hex } from '../lib/sha256.js';
import { logger } from '../lib/logger.js';
import { getAuth } from '../middleware/auth.js';

export const apiKeyRoutes = new Hono();

interface ApiKeyRow {
  key_hash: string;
  key_prefix: string;
  agent_id: string;
  label: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null; spend_limit_usd: number;
  revoked_at: string | null;
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

function getCallerAgentId(c: any): string {
  const authUser = getAuth(c);
  return authUser?.agent_id || '';
}

// POST /v1/apikeys — create a new API key
apiKeyRoutes.post('/apikeys', async (c) => {
  const agentId = getCallerAgentId(c);
  if (!agentId) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  let body: { label?: string; scopes?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  const label = (body.label || 'default').slice(0, 128);
  const scopes = body.scopes?.length ? body.scopes : ['chat:completions'];

  const secret = randomBytes(32);
  const apikey = `zb_${bytesToHex(secret)}`;
  const keyHash = sha256hex(apikey);
  const keyPrefix = apikey.slice(0, 10);

  try {
    await pgPool.query(
      `INSERT INTO api_keys (key_hash, key_prefix, agent_id, label, scopes)
       VALUES ($1, $2, $3, $4, $5)`,
      [keyHash, keyPrefix, agentId, label, scopes],
    );

    return c.json({
      success: true,
      data: {
        apikey, // Returned exactly once
        key_id: keyHash.slice(0, 16),
        key_prefix: keyPrefix,
        label,
        scopes,
        created_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    logger.error(`apikey create failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to create API key', code: 500 } }, 500);
  }
});

// GET /v1/apikeys — list keys (without the secret)
apiKeyRoutes.get('/apikeys', async (c) => {
  const agentId = getCallerAgentId(c);
  if (!agentId) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  try {
    const { rows } = await pgPool.query<ApiKeyRow>(
      `SELECT key_hash, key_prefix, agent_id, label, scopes, created_at, last_used_at, revoked_at
       FROM api_keys WHERE agent_id = $1 AND revoked_at IS NULL
       ORDER BY created_at DESC`,
      [agentId],
    );

    return c.json({
      success: true,
      data: rows.map((r) => ({
        key_id: r.key_hash.slice(0, 16),
        key_prefix: r.key_prefix,
        label: r.label,
        scopes: r.scopes,
        created_at: r.created_at,
        last_used_at: r.last_used_at,
      })),
    });
  } catch (err) {
    logger.error(`apikeys list failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to list API keys', code: 500 } }, 500);
  }
});

// GET /v1/auth/key — return API key info (OpenRouter parity)
apiKeyRoutes.get('/auth/key', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  if (authUser.auth_method === 'session' || authUser.auth_method === 'router_token') {
    try {
      const { rows: usageRows } = await pgPool.query<{ calls: number; tokens: number }>(
        `SELECT COUNT(*)::int AS calls,
                COALESCE(SUM(total_tokens), 0)::int AS tokens
         FROM llm_logs WHERE agent_id = $1
         AND created_at >= CURRENT_DATE`,
        [authUser.agent_id],
      );
      const usage = usageRows[0] || { calls: 0, tokens: 0 };
      return c.json({
        data: {
          label: 'Session',
          limit: 1000,
          limit_remaining: Math.max(0, 1000 - usage.calls),
          usage: usage.calls,
          token_usage: usage.tokens,
          is_free_tier: false,
          is_provisioning_key: false,
          scopes: authUser.scopes,
          created_at: new Date().toISOString(),
          rate_limit: { requests: 1000, interval: '1d' },
        },
      });
    } catch {
      return c.json({
        data: {
          label: 'Session',
          limit: 1000,
          limit_remaining: 1000,
          usage: 0,
          token_usage: 0,
          is_free_tier: false,
          is_provisioning_key: false,
          scopes: ['chat:completions'],
          created_at: new Date().toISOString(),
          rate_limit: { requests: 1000, interval: '1d' },
        },
      });
    }
  }

  // API key auth — return key metadata from DB
  const xApiKey = c.req.header('x-api-key') || '';
  const bearerMatch = (c.req.header('Authorization') || '').match(/^Bearer (.+)$/);
  const apiKeyRaw = xApiKey || (bearerMatch ? bearerMatch[1] : '');
  if (!apiKeyRaw) {
    return c.json({ error: { message: 'No API key found', code: 400 } }, 400);
  }

  try {
    const { sha256hex } = await import('../lib/sha256.js');
    const keyHash = sha256hex(apiKeyRaw);
    const { rows } = await pgPool.query<{ label: string; scopes: string[]; created_at: string; last_used_at: string | null; spend_limit_usd: number }>(
      'SELECT label, scopes, created_at, last_used_at, spend_limit_usd FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL',
      [keyHash],
    );
    if (!rows[0]) {
      return c.json({ error: { message: 'API key not found', code: 404 } }, 404);
    }

    const { rows: usageRows } = await pgPool.query<{ calls: number; tokens: number; cost: number }>(
      `SELECT COUNT(*)::int AS calls,
              COALESCE(SUM(total_tokens), 0)::int AS tokens,
              COALESCE(SUM(cost_usd), 0)::float AS cost
       FROM llm_logs WHERE key_hash = $1
       AND created_at >= CURRENT_DATE`,
      [keyHash],
    );
    const usage = usageRows[0] || { calls: 0, tokens: 0, cost: 0 };

    return c.json({
      data: {
        label: rows[0].label,
        scopes: rows[0].scopes,
        created_at: rows[0].created_at,
        last_used_at: rows[0].last_used_at,
        limit: 1000,
        limit_remaining: Math.max(0, 1000 - usage.calls),
        usage: usage.calls,
        token_usage: usage.tokens,
        cost_usd: usage.cost,
        spend_limit_usd: rows[0].spend_limit_usd || 0,
        is_free_tier: false,
        is_provisioning_key: false,
        rate_limit: { requests: 1000, interval: '1d' },
      },
    });
  } catch (err) {
    logger.error(`auth/key lookup failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch key info', code: 500 } }, 500);
  }
});

// DELETE /v1/apikeys/:hash — revoke a key
apiKeyRoutes.delete('/apikeys/:hash', async (c) => {
  const hash = c.req.param('hash');
  const agentId = getCallerAgentId(c);
  if (!agentId) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }

  try {
    const { rowCount } = await pgPool.query(
      `UPDATE api_keys SET revoked_at = NOW()
       WHERE key_hash LIKE $1 AND agent_id = $2 AND revoked_at IS NULL`,
      [`${hash}%`, agentId],
    );

    if ((rowCount ?? 0) === 0) {
      return c.json({ error: { message: 'Key not found or already revoked', code: 404 } }, 404);
    }

    return c.json({ success: true, message: 'API key revoked' });
  } catch (err) {
    logger.error(`apikey revoke failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to revoke API key', code: 500 } }, 500);
  }
});
