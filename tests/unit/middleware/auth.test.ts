import { describe, test, expect, beforeEach, vi } from 'vitest';

// Mock pgPool and config BEFORE importing the module under test
vi.mock('../../../src/db/pool.js', () => ({
  pgPool: {
    query: vi.fn().mockResolvedValue({ rows: [] }),
  },
}));

vi.mock('../../../src/config.js', () => ({
  config: {
    routerToken: 'test-router-token-secret',
    sessionHmacSecret: 'test-session-hmac-secret',
    admin: { email: 'admin@example.com' },
  },
}));

import { sha256hex } from '../../../src/lib/sha256.js';
import { authMiddleware, getAuth, checkActivated, requireScope } from '../../../src/middleware/auth.js';
import type { Context } from 'hono';

// Re-import to get the mock reference
import { pgPool } from '../../../src/db/pool.js';
const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;

function makeContext(opts: {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  cookie?: string;
}): Context {
  const headers: Record<string, string> = {};
  if (opts.headers) Object.assign(headers, opts.headers);
  if (opts.cookie) headers['Cookie'] = opts.cookie;

  const store = new Map<string, unknown>();

  return {
    req: {
      header(name: string) {
        // Case-insensitive lookup
        const lc = name.toLowerCase();
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === lc) return v;
        }
        return undefined;
      },
    },
    set: (key: string, value: unknown) => {
      store.set(key, value);
    },
    get: (key: string) => store.get(key),
    json: vi.fn((body: unknown, status: number) => {
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
    executionCtx: { waitUntil: vi.fn() },
  } as unknown as Context;
}

describe('authMiddleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset default mock behavior
    mockPgQuery.mockResolvedValue({ rows: [] });
  });

  describe('router_token auth', () => {
    test('authenticates with valid router token', async () => {
      const c = makeContext({
        headers: {
          Authorization: 'Bearer test-router-token-secret',
          'X-Router-Caller-Agent-Id': 'agent-123',
        },
      });

      let nextCalled = false;
      const next = vi.fn().mockImplementation(() => {
        nextCalled = true;
        return Promise.resolve();
      });

      await authMiddleware(c, next);
      expect(nextCalled).toBe(true);

      const auth = getAuth(c);
      expect(auth).not.toBeNull();
      expect(auth!.agent_id).toBe('agent-123');
      expect(auth!.auth_method).toBe('router_token');
    });

    test('rejects when router token does not match', async () => {
      const c = makeContext({
        headers: { Authorization: 'Bearer wrong-token' },
      });

      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(401);
      }
    });
  });

  describe('api_key auth', () => {
    test('authenticates with valid API key', async () => {
      mockPgQuery
        .mockResolvedValueOnce({ rows: [{ agent_id: 'u_abc123', revoked_at: null }] })
        .mockResolvedValueOnce({ rows: [{ activated: true }] });

      const c = makeContext({
        headers: {
          Authorization: 'Bearer sk-some-api-key-value',
        },
      });

      const next = vi.fn().mockResolvedValue(undefined);
      const result = await authMiddleware(c, next);

      expect(mockPgQuery).toHaveBeenCalled();
      const auth = getAuth(c);
      expect(auth).not.toBeNull();
      if (auth) {
        expect(auth.agent_id).toBe('u_abc123');
        expect(auth.auth_method).toBe('api_key');
      }
    });

    test('rejects revoked API key', async () => {
      mockPgQuery.mockResolvedValueOnce({
        rows: [{ agent_id: 'u_abc123', revoked_at: '2024-01-01T00:00:00Z' }],
      });

      const c = makeContext({
        headers: { Authorization: 'Bearer sk-revoked-key' },
      });

      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(401);
      }
    });

    test('rejects API key for non-activated user', async () => {
      mockPgQuery
        .mockResolvedValueOnce({ rows: [{ agent_id: 'u_abc123', revoked_at: null }] })
        .mockResolvedValueOnce({ rows: [{ activated: false }] });

      const c = makeContext({
        headers: { Authorization: 'Bearer sk-api-key' },
      });

      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(403);
      }
    });

    test('supports x-api-key header', async () => {
      mockPgQuery
        .mockResolvedValueOnce({ rows: [{ agent_id: 'u_xyz', revoked_at: null }] })
        .mockResolvedValueOnce({ rows: [{ activated: true }] });

      const c = makeContext({
        headers: { 'x-api-key': 'sk-api-key-alt' },
      });

      const next = vi.fn().mockResolvedValue(undefined);
      await authMiddleware(c, next);

      const auth = getAuth(c);
      expect(auth).not.toBeNull();
      if (auth) {
        expect(auth.auth_method).toBe('api_key');
      }
    });
  });

  describe('session token auth (Bearer format)', () => {
    test('authenticates with valid session token', async () => {
      const agentId = 'u_test123';
      const ts = Date.now();
      const sig = sha256hex(`test-session-hmac-secret:${agentId}:${ts}`).slice(0, 32);
      const token = `${agentId}.${ts}.${sig}`;

      // First query: API key lookup returns empty → falls through to session token
      mockPgQuery.mockResolvedValueOnce({ rows: [] });
      // Second query: user lookup returns user data
      mockPgQuery.mockResolvedValueOnce({
        rows: [{ email: 'test@example.com', activated: true }],
      });

      const c = makeContext({
        headers: { Authorization: `Bearer ${token}` },
      });

      const next = vi.fn().mockResolvedValue(undefined);
      await authMiddleware(c, next);

      const auth = getAuth(c);
      expect(auth).not.toBeNull();
      if (auth) {
        expect(auth.agent_id).toBe(agentId);
        expect(auth.auth_method).toBe('session');
        expect(auth.email).toBe('test@example.com');
      }
    });

    test('rejects expired session token', async () => {
      const agentId = 'u_test123';
      const ts = Date.now() - 8 * 24 * 60 * 60 * 1000;
      const sig = sha256hex(`test-session-hmac-secret:${agentId}:${ts}`).slice(0, 32);
      const token = `${agentId}.${ts}.${sig}`;

      const c = makeContext({
        headers: { Authorization: `Bearer ${token}` },
      });

      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(401);
      }
    });

    test('rejects tampered session token', async () => {
      const agentId = 'u_test123';
      const ts = Date.now();
      const token = `${agentId}.${ts}.badsignature`;

      const c = makeContext({
        headers: { Authorization: `Bearer ${token}` },
      });

      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(401);
      }
    });

    test('rejects bearer session token for non-activated user', async () => {
      const agentId = 'u_pending';
      const ts = Date.now();
      const sig = sha256hex(`test-session-hmac-secret:${agentId}:${ts}`).slice(0, 32);
      const token = `${agentId}.${ts}.${sig}`;

      // First query: API key lookup returns empty
      mockPgQuery.mockResolvedValueOnce({ rows: [] });
      // Second query: user lookup returns non-activated
      mockPgQuery.mockResolvedValueOnce({
        rows: [{ email: 'pending@example.com', activated: false }],
      });

      const c = makeContext({
        headers: { Authorization: `Bearer ${token}` },
      });
      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(403);
      }
    });
  });

  describe('session token auth (cookie)', () => {
    test('authenticates with valid cookie session', async () => {
      const agentId = 'u_cookie';
      const ts = Date.now();
      const sig = sha256hex(`test-session-hmac-secret:${agentId}:${ts}`).slice(0, 32);
      const token = `${agentId}.${ts}.${sig}`;

      mockPgQuery.mockResolvedValue({
        rows: [{ email: 'cookie@example.com', activated: true }],
      });

      const c = makeContext({
        cookie: `router_session=${token}; other=value`,
      });

      const next = vi.fn().mockResolvedValue(undefined);
      await authMiddleware(c, next);

      const auth = getAuth(c);
      expect(auth).not.toBeNull();
      if (auth) {
        expect(auth.agent_id).toBe(agentId);
        expect(auth.auth_method).toBe('session');
      }
    });

    test('rejects cookie session for non-activated user', async () => {
      const agentId = 'u_pending';
      const ts = Date.now();
      const sig = sha256hex(`test-session-hmac-secret:${agentId}:${ts}`).slice(0, 32);
      const token = `${agentId}.${ts}.${sig}`;

      mockPgQuery.mockResolvedValue({
        rows: [{ email: 'pending@example.com', activated: false }],
      });

      const c = makeContext({ cookie: `router_session=${token}` });
      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(403);
      }
    });
  });

  describe('no auth', () => {
    test('returns 401 when no auth provided', async () => {
      const c = makeContext({});
      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(401);
      }
    });

    test('returns 401 for empty Authorization header', async () => {
      const c = makeContext({ headers: { Authorization: '' } });
      const next = vi.fn();
      const res = await authMiddleware(c, next);
      expect(res).toBeInstanceOf(Response);
      if (res instanceof Response) {
        expect(res.status).toBe(401);
      }
    });
  });

  describe('auth priority', () => {
    test('router_token takes priority over API key', async () => {
      mockPgQuery.mockResolvedValue({
        rows: [{ agent_id: 'u_apikey', revoked_at: null }],
      });

      const c = makeContext({
        headers: {
          Authorization: 'Bearer test-router-token-secret',
          'X-Router-Caller-Agent-Id': 'router-agent',
          'x-api-key': 'sk-some-api-key',
        },
      });

      const next = vi.fn().mockResolvedValue(undefined);
      await authMiddleware(c, next);

      const auth = getAuth(c);
      expect(auth).not.toBeNull();
      expect(auth!.auth_method).toBe('router_token');
      expect(auth!.agent_id).toBe('router-agent');
      // API key lookup should NOT have been called
      expect(mockPgQuery).not.toHaveBeenCalled();
    });
  });
});

describe('getAuth', () => {
  test('returns null when auth not set', () => {
    const c = makeContext({});
    expect(getAuth(c)).toBeNull();
  });
});

describe('requireScope', () => {
  test('allows access when authUser has required scope', async () => {
    const c = makeContext({});
    c.set('auth', { agent_id: 'u_test', email: '', auth_method: 'api_key', scopes: ['chat:completions'] });
    const next = vi.fn().mockResolvedValue(undefined);
    await requireScope('chat:completions')(c, next);
    expect(next).toHaveBeenCalled();
  });

  test('allows access with wildcard scope', async () => {
    const c = makeContext({});
    c.set('auth', { agent_id: 'u_test', email: '', auth_method: 'session', scopes: ['*'] });
    const next = vi.fn().mockResolvedValue(undefined);
    await requireScope('admin')(c, next);
    expect(next).toHaveBeenCalled();
  });

  test('allows access when user has one of multiple required scopes', async () => {
    const c = makeContext({});
    c.set('auth', { agent_id: 'u_test', email: '', auth_method: 'api_key', scopes: ['embeddings'] });
    const next = vi.fn().mockResolvedValue(undefined);
    await requireScope('chat:completions', 'embeddings')(c, next);
    expect(next).toHaveBeenCalled();
  });

  test('returns 403 when authUser lacks required scope', async () => {
    const c = makeContext({});
    c.set('auth', { agent_id: 'u_test', email: '', auth_method: 'api_key', scopes: ['credits:read'] });
    const next = vi.fn();
    const res = await requireScope('chat:completions')(c, next);
    expect(res).toBeInstanceOf(Response);
    if (res instanceof Response) {
      expect(res.status).toBe(403);
    }
  });

  test('returns 403 when no authUser set', async () => {
    const c = makeContext({});
    const next = vi.fn();
    const res = await requireScope('chat:completions')(c, next);
    expect(res).toBeInstanceOf(Response);
    if (res instanceof Response) {
      expect(res.status).toBe(403);
    }
  });

  test('returns 403 with empty scopes array', async () => {
    const c = makeContext({});
    c.set('auth', { agent_id: 'u_test', email: '', auth_method: 'api_key', scopes: [] });
    const next = vi.fn();
    const res = await requireScope('chat:completions')(c, next);
    expect(res).toBeInstanceOf(Response);
    if (res instanceof Response) {
      expect(res.status).toBe(403);
    }
  });
});

describe('checkActivated', () => {
  test('returns true when user is activated', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [{ activated: true }] });
    const result = await checkActivated('u_test');
    expect(result).toBe(true);
  });

  test('returns false when user is not activated', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [{ activated: false }] });
    const result = await checkActivated('u_test');
    expect(result).toBe(false);
  });

  test('returns true (safe default) when DB query fails', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('connection refused'));
    const result = await checkActivated('u_test');
    expect(result).toBe(true);
  });
});
