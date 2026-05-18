import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { Hono } from 'hono';
import { rankingRoutes } from '../../src/routes/rankings.js';
import { pgPool } from '../../src/db/pool.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', rankingRoutes);
  return app;
}

describe('GET /rankings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('returns model rankings from database', async () => {
    const mockRows = [
      {
        model: 'deepseek-v4-pro',
        provider: 'cf-aigw',
        total_calls: 100,
        success_rate: 98.5,
        avg_latency_ms: 250,
        total_cost_usd: 0.05,
        avg_tokens_per_call: 5000,
      },
      {
        model: 'deepseek-v4-flash',
        provider: 'cf-aigw',
        total_calls: 50,
        success_rate: 99.0,
        avg_latency_ms: 120,
        total_cost_usd: 0.02,
        avg_tokens_per_call: 3000,
      },
    ];
    mockPgQuery.mockResolvedValueOnce({ rows: mockRows });

    const app = createTestApp();
    const res = await app.request('/rankings');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.object).toBe('list');
    expect(body.data).toHaveLength(2);
    expect(body.data[0].model).toBe('deepseek-v4-pro');
  });

  test('returns empty data when no logs exist', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/rankings');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.object).toBe('list');
    expect(body.data).toEqual([]);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('connection refused'));

    const app = createTestApp();
    const res = await app.request('/rankings');
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.error.code).toBe(500);
  });
});
