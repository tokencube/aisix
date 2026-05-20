import type { Context, Next } from 'hono';
import { pgPool } from '../db/pool.js';
import { sha256hex } from '../lib/sha256.js';
import { config } from '../config.js';

export interface AuthUser {
  agent_id: string;
  email: string;
  auth_method: 'router_token' | 'api_key' | 'session';
  scopes: string[];
  key_hash?: string;
}

/** Check whether authUser has one of the required scopes. Wildcard "*" grants everything. */
export function hasScope(authUser: AuthUser, ...required: string[]): boolean {
  if (authUser.scopes.includes('*')) return true;
  return required.some(s => authUser.scopes.includes(s));
}

export async function authMiddleware(c: Context, next: Next): Promise<Response | void> {
  const auth = c.req.header('Authorization') || '';

  // 1. Router token (internal service auth)
  if (config.routerToken && auth === `Bearer ${config.routerToken}`) {
    const agentId = c.req.header('X-Router-Caller-Agent-Id') || 'u_a4796a843f851912'; // default to admin
    c.set('auth', {
      agent_id: agentId,
      email: '',
      auth_method: 'router_token',
      scopes: ['*'],
    } satisfies AuthUser);
    return next();
  }

  // 2. x-api-key header (Anthropic-compatible auth)
  const xApiKey = c.req.header('x-api-key') || '';
  const apiKeyRaw = xApiKey || (auth.startsWith('Bearer ') ? auth.slice(7) : '');

  if (apiKeyRaw) {
    // Try API key lookup first
    const keyHash = sha256hex(apiKeyRaw);
    try {
      const { rows } = await pgPool.query<{ agent_id: string; revoked_at: string | null; scopes: string[] }>(
        'SELECT agent_id, revoked_at, scopes FROM api_keys WHERE key_hash = $1',
        [keyHash],
      );
      if (rows.length > 0) {
        const row = rows[0]!;
        if (!row.revoked_at) {
          if (!(await checkActivated(row.agent_id))) {
            return c.json({ error: { message: 'Account pending activation. Contact admin.', code: 403 } }, 403);
          }
          await pgPool.query(
            'UPDATE api_keys SET last_used_at = NOW() WHERE key_hash = $1',
            [keyHash],
          ).catch(() => {});

          // Auto-label API key on first use via X-Title header (OpenRouter compat)
          const xTitle = c.req.header('X-Title');
          if (xTitle) {
            const label = xTitle.trim().slice(0, 200);
            await pgPool.query(
              'UPDATE api_keys SET label = $2 WHERE key_hash = $1 AND (label IS NULL OR label = \'\' OR label = \'default\')',
              [keyHash, label],
            ).catch(() => {});
          }

          c.set('auth', {
            agent_id: row.agent_id,
            email: '',
            auth_method: 'api_key',
            scopes: row.scopes,
            key_hash: keyHash,
          } satisfies AuthUser);
          return next();
        }
      }
    } catch (e) { console.error('[auth] API key lookup error:', e) }

    // Try session token format (agentId.timestamp.signature) — used by homepage JS
    const parts = apiKeyRaw.split('.');
    if (parts.length === 3 && parts[0]!.startsWith('u_')) {
      const agentId = parts[0]!;
      const ts = parts[1]!;
      const sig = parts[2]!;
      const expected = sha256hex(`${config.sessionHmacSecret}:${agentId}:${ts}`).slice(0, 32);
      if (sig === expected) {
        const age = Date.now() - parseInt(ts, 10);
        if (age < 7 * 24 * 60 * 60 * 1000) {
          try {
            const { rows } = await pgPool.query<{ email: string; activated: boolean }>(
              'SELECT email, activated FROM users WHERE agent_id = $1',
              [agentId],
            );
            if (rows[0] && !rows[0].activated) {
              return c.json({ error: { message: 'Account pending activation. Contact admin.', code: 403 } }, 403);
            }
            c.set('auth', {
              agent_id: agentId,
              email: rows[0]?.email || '',
              auth_method: 'session',
              scopes: ['*'],
            } satisfies AuthUser);
            return next();
          } catch (e) { console.error('[auth] Session token activation check error:', e) }
        }
      }
    }
  }

  // 3. Session token (cookie-based auth)
  const cookies = parseCookies(c.req.header('Cookie') || '');
  const sessionToken = cookies['router_session'];
  if (sessionToken) {
    const parts = sessionToken.split('.');
    if (parts.length === 3) {
      // Simple HMAC session verification
      const agentId = parts[0]!;
      const ts = parts[1]!;
      const sig = parts[2]!;
      const expected = sha256hex(`${config.sessionHmacSecret}:${agentId}:${ts}`).slice(0, 32);
      if (sig === expected) {
        const age = Date.now() - parseInt(ts, 10);
        if (age < 7 * 24 * 60 * 60 * 1000) { // 7 day TTL
          try {
            const { rows } = await pgPool.query<{ email: string; activated: boolean }>(
              'SELECT email, activated FROM users WHERE agent_id = $1',
              [agentId],
            );
            if (rows[0] && !rows[0].activated) {
              return c.json({ error: { message: 'Account pending activation. Contact admin.', code: 403 } }, 403);
            }
            c.set('auth', {
              agent_id: agentId,
              email: rows[0]?.email || '',
              auth_method: 'session',
              scopes: ['*'],
            } satisfies AuthUser);
            return next();
          } catch (e) { console.error('[auth] Cookie session activation check error:', e) }
        }
      }
    }
  }

  return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
}

/** Middleware that returns 403 if authUser lacks all required scopes. */
export function requireScope(...required: string[]) {
  return async (c: Context, next: Next): Promise<Response | void> => {
    const authUser: AuthUser | undefined = c.get('auth');
    if (!authUser || !hasScope(authUser, ...required)) {
      return c.json({ error: { message: 'Insufficient permissions', code: 403 } }, 403);
    }
    return next();
  };
}

export function getAuth(c: Context): AuthUser | null {
  return c.get('auth') || null;
}

export async function checkActivated(agentId: string): Promise<boolean> {
  try {
    const { rows } = await pgPool.query<{ activated: boolean }>(
      'SELECT activated FROM users WHERE agent_id = $1',
      [agentId],
    );
    return rows[0]?.activated ?? true;
  } catch {
    return true;
  }
}

function parseCookies(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return out;
}
