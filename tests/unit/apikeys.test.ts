import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../../src/middleware/auth.js', () => ({
  getAuth: vi.fn().mockReturnValue(null),
}));

vi.mock('../../src/lib/sha256.js', () => ({
  sha256hex: vi.fn((s: string) => {
    // Deterministic hash for testing
    let hash = '';
    for (let i = 0; i < s.length; i++) {
      hash += ((s.charCodeAt(i) % 16).toString(16));
    }
    return hash.padEnd(64, '0');
  }),
  sha256hexShort: vi.fn((s: string) => s.slice(0, 16)),
}));

import { Hono } from 'hono';
import { apiKeyRoutes } from '../../src/routes/apikeys.js';
import { pgPool } from '../../src/db/pool.js';
import { getAuth } from '../../src/middleware/auth.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;
const mockGetAuth = getAuth as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', apiKeyRoutes);
  return app;
}

const authUser = { agent_id: 'u_abc123', email: 'test@example.com', auth_method: 'session' as const };

describe('POST /apikeys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue(null);
  });

  test('returns 401 when not authenticated', async () => {
    const app = createTestApp();
    const res = await app.request('/apikeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'my-key' }),
    });
    expect(res.status).toBe(401);
  });

  test('creates API key and returns it once', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const app = createTestApp();
    const res = await app.request('/apikeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'my-key', scopes: ['chat:completions'] }),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.apikey).toMatch(/^zb_[0-9a-f]{64}$/);
    expect(body.data.key_prefix).toBe(body.data.apikey.slice(0, 10));
    expect(body.data.label).toBe('my-key');
    expect(body.data.scopes).toEqual(['chat:completions']);
  });

  test('uses default label and scopes when not provided', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const app = createTestApp();
    const res = await app.request('/apikeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.label).toBe('default');
    expect(body.data.scopes).toEqual(['chat:completions']);
  });

  test('returns 400 for invalid JSON body', async () => {
    mockGetAuth.mockReturnValue(authUser);

    const app = createTestApp();
    const res = await app.request('/apikeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not json',
    });
    expect(res.status).toBe(400);
  });

  test('truncates label to 128 chars', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const app = createTestApp();
    const res = await app.request('/apikeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'a'.repeat(200) }),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.label.length).toBe(128);
  });

  test('returns 500 on database error', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockRejectedValueOnce(new Error('unique violation'));

    const app = createTestApp();
    const res = await app.request('/apikeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(500);
  });
});

describe('GET /apikeys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue(null);
  });

  test('returns 401 when not authenticated', async () => {
    const app = createTestApp();
    const res = await app.request('/apikeys');
    expect(res.status).toBe(401);
  });

  test('lists active API keys for user', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({
      rows: [
        {
          key_hash: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
          key_prefix: 'zb_a1b2c3',
          agent_id: 'u_abc123',
          label: 'my-key',
          scopes: ['chat:completions'],
          created_at: '2026-05-01T00:00:00Z',
          last_used_at: '2026-05-17T00:00:00Z',
          revoked_at: null,
        },
      ],
    });

    const app = createTestApp();
    const res = await app.request('/apikeys');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].key_id).toBe('abcdef1234567890');
    expect(body.data[0].key_prefix).toBe('zb_a1b2c3');
    expect(body.data[0].label).toBe('my-key');
    // Secret must NOT be returned
    expect(body.data[0].apikey).toBeUndefined();
  });

  test('returns empty list when no keys exist', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/apikeys');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toEqual([]);
  });

  test('returns 500 on database error', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockRejectedValueOnce(new Error('timeout'));

    const app = createTestApp();
    const res = await app.request('/apikeys');
    expect(res.status).toBe(500);
  });
});

describe('GET /v1/auth/key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue(null);
  });

  test('returns 401 when not authenticated', async () => {
    const app = createTestApp();
    const res = await app.request('/auth/key');
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe(401);
  });

  test('returns session key info with usage from DB', async () => {
    mockGetAuth.mockReturnValue({ ...authUser, auth_method: 'session' });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ calls: 42, tokens: 5000 }] });

    const app = createTestApp();
    const res = await app.request('/auth/key');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.label).toBe('Session');
    expect(body.data.usage).toBe(42);
    expect(body.data.token_usage).toBe(5000);
    expect(body.data.limit).toBe(1000);
  });

  test('returns session key info with fallback on DB error', async () => {
    mockGetAuth.mockReturnValue({ ...authUser, auth_method: 'router_token' });
    mockPgQuery.mockRejectedValueOnce(new Error('db down'));

    const app = createTestApp();
    const res = await app.request('/auth/key');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.usage).toBe(0);
    expect(body.data.token_usage).toBe(0);
  });

  test('returns 400 when API key auth but no key in request', async () => {
    mockGetAuth.mockReturnValue({ ...authUser, auth_method: 'api_key' });

    const app = createTestApp();
    const res = await app.request('/auth/key');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe(400);
  });

  test('returns key info for valid API key', async () => {
    mockGetAuth.mockReturnValue({ ...authUser, agent_id: 'u_abc123', auth_method: 'api_key' });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ label: 'My Key', scopes: ['chat:completions'], created_at: '2026-01-01T00:00:00Z', last_used_at: '2026-05-01T00:00:00Z' }] });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ calls: 100, tokens: 12000 }] });

    const app = createTestApp();
    const res = await app.request('/auth/key', {
      headers: { 'Authorization': 'Bearer zb_test1234567890abcdef1234567890abcdef1234567890abcdef1234567890' },
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.label).toBe('My Key');
    expect(body.data.usage).toBe(100);
    expect(body.data.token_usage).toBe(12000);
  });

  test('returns 404 when API key hash not found in DB', async () => {
    mockGetAuth.mockReturnValue({ ...authUser, agent_id: 'u_abc123', auth_method: 'api_key' });
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/auth/key', {
      headers: { 'x-api-key': 'zb_nonexistent' },
    });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe(404);
  });

  test('returns 500 on database error for API key lookup', async () => {
    mockGetAuth.mockReturnValue({ ...authUser, agent_id: 'u_abc123', auth_method: 'api_key' });
    mockPgQuery.mockRejectedValueOnce(new Error('timeout'));

    const app = createTestApp();
    const res = await app.request('/auth/key', {
      headers: { 'Authorization': 'Bearer zb_testkey' },
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe(500);
  });
});

describe('DELETE /apikeys/:hash', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue(null);
  });

  test('returns 401 when not authenticated', async () => {
    const app = createTestApp();
    const res = await app.request('/apikeys/abc123', { method: 'DELETE' });
    expect(res.status).toBe(401);
  });

  test('revokes a key successfully', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const app = createTestApp();
    const res = await app.request('/apikeys/abc123', { method: 'DELETE' });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.message).toBe('API key revoked');
  });

  test('returns 404 when key not found', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const app = createTestApp();
    const res = await app.request('/apikeys/nonexistent', { method: 'DELETE' });
    expect(res.status).toBe(404);
  });

  test('returns 500 on database error', async () => {
    mockGetAuth.mockReturnValue(authUser);
    mockPgQuery.mockRejectedValueOnce(new Error('deadlock'));

    const app = createTestApp();
    const res = await app.request('/apikeys/abc123', { method: 'DELETE' });
    expect(res.status).toBe(500);
  });
});
