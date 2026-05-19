import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

const { mockGetAuth } = vi.hoisted(() => ({
  mockGetAuth: vi.fn().mockReturnValue({
    agent_id: 'test-agent-id',
    email: 'test@test.com',
    auth_method: 'api_key',
    scopes: [],
  }),
}));
vi.mock('../../src/middleware/auth.js', () => ({
  getAuth: mockGetAuth,
  hasScope: vi.fn().mockReturnValue(true),
}));

import { Hono } from 'hono';
import { creditsRoutes } from '../../src/routes/credits.js';
import { pgPool } from '../../src/db/pool.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', creditsRoutes);
  return app;
}

describe('GET /credits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue({
      agent_id: 'test-agent-id',
      email: 'test@test.com',
      auth_method: 'api_key',
      scopes: [],
    });
  });

  test('returns total credits and usage', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [{ total: '5000' }] });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ total: '1.2345' }] });

    const app = createTestApp();
    const res = await app.request('/credits');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.total_credits).toBe(50);
    expect(body.data.total_usage).toBe(1.2345);
  });

  test('returns zero credits when no transactions exist', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/credits');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.total_credits).toBe(0);
    expect(body.data.total_usage).toBe(0);
  });

  test('returns 401 when getAuth returns null', async () => {
    mockGetAuth.mockReturnValueOnce(null);

    const app = createTestApp();
    const res = await app.request('/credits');
    expect(res.status).toBe(401);
  });
});

describe('GET /credits/history', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue({
      agent_id: 'test-agent-id',
      email: 'test@test.com',
      auth_method: 'api_key',
      scopes: [],
    });
  });

  test('returns transaction history', async () => {
    const mockRows = [
      {
        id: 1, amount_cents: 10000, kind: 'credit', ref: null,
        metadata: null, created_at: '2025-01-01T00:00:00Z', balance_after_cents: 10000,
      },
      {
        id: 2, amount_cents: -500, kind: 'usage', ref: 'call_123',
        metadata: { model: 'test' }, created_at: '2025-01-02T00:00:00Z', balance_after_cents: 9500,
      },
    ];
    mockPgQuery.mockResolvedValueOnce({ rows: mockRows });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ total: '10000' }] });

    const app = createTestApp();
    const res = await app.request('/credits/history');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.entries).toHaveLength(2);
    expect(body.data.entries[0].amount_usd).toBe('100.00');
    expect(body.data.entries[1].kind).toBe('usage');
    expect(body.data.total_credits_cents).toBe(10000);
  });

  test('respects limit query parameter', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });

    const app = createTestApp();
    const res = await app.request('/credits/history?limit=10');
    expect(res.status).toBe(200);

    // Verify limit was passed to query (10 is passed, not capped)
    const callArgs = mockPgQuery.mock.calls[0];
    expect(callArgs[1]).toContain(10);
  });

  test('caps limit at 200', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });

    const app = createTestApp();
    const res = await app.request('/credits/history?limit=500');
    expect(res.status).toBe(200);

    const callArgs = mockPgQuery.mock.calls[0];
    expect(callArgs[1]).toContain(200);
  });

  test('returns total_credits_cents 0 when creditSum rows empty', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/credits/history');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.total_credits_cents).toBe(0);
    expect(body.data.entries).toEqual([]);
  });

  test('returns 401 when getAuth returns null', async () => {
    mockGetAuth.mockReturnValueOnce(null);

    const app = createTestApp();
    const res = await app.request('/credits/history');
    expect(res.status).toBe(401);
  });
});
