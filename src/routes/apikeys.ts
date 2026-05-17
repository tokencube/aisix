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
  last_used_at: string | null;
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
