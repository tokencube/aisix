import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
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
import { usageRoutes } from '../../src/routes/usage.js';
import { pgPool } from '../../src/db/pool.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', usageRoutes);
  return app;
}

describe('GET /usage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue({
      agent_id: 'test-agent-id',
      email: 'test@test.com',
      auth_method: 'api_key',
      scopes: [],
    });
  });

  test('returns per-model breakdown and totals', async () => {
    mockPgQuery.mockResolvedValueOnce({
      rows: [
        { model: 'deepseek-v4-pro', requests: '50', prompt_tokens: '100000', completion_tokens: '50000', total_tokens: '150000', cost_usd: '0.15' },
        { model: 'deepseek-v4-flash', requests: '30', prompt_tokens: '60000', completion_tokens: '30000', total_tokens: '90000', cost_usd: '0.009' },
      ],
    });
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ total_requests: '80', total_prompt_tokens: '160000', total_completion_tokens: '80000', total_tokens: '240000', total_cost_usd: '0.159' }],
    });

    const app = createTestApp();
    const res = await app.request('/usage');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.agent_id).toBe('test-agent-id');
    expect(body.data.total_requests).toBe(80);
    expect(body.data.total_tokens).toBe(240000);
    expect(body.data.total_cost_usd).toBe(0.159);
    expect(Object.keys(body.data.models)).toHaveLength(2);
    expect(body.data.models['deepseek-v4-pro'].requests).toBe(50);
    expect(body.data.models['deepseek-v4-pro'].cost_usd).toBe(0.15);
  });

  test('returns empty results when no usage data', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({ rows: [
      { total_requests: '0', total_prompt_tokens: '0', total_completion_tokens: '0', total_tokens: '0', total_cost_usd: '0' },
    ]});

    const app = createTestApp();
    const res = await app.request('/usage');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.total_requests).toBe(0);
    expect(body.data.total_tokens).toBe(0);
    expect(Object.keys(body.data.models)).toHaveLength(0);
  });

  test('filters by start_date', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ total_requests: '0', total_prompt_tokens: '0', total_completion_tokens: '0', total_tokens: '0', total_cost_usd: '0' }],
    });

    const app = createTestApp();
    const res = await app.request('/usage?start_date=2025-01-01');
    expect(res.status).toBe(200);

    const modelCall = mockPgQuery.mock.calls[0];
    const sql = modelCall[0] as string;
    expect(sql).toContain('created_at >=');
    expect(modelCall[1]).toContain('2025-01-01');
  });

  test('filters by end_date', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ total_requests: '0', total_prompt_tokens: '0', total_completion_tokens: '0', total_tokens: '0', total_cost_usd: '0' }],
    });

    const app = createTestApp();
    const res = await app.request('/usage?end_date=2025-01-31');
    expect(res.status).toBe(200);

    const modelCall = mockPgQuery.mock.calls[0];
    const sql = modelCall[0] as string;
    expect(sql).toContain('created_at <');
    expect(sql).toContain("INTERVAL '1 day'");
    expect(modelCall[1]).toContain('2025-01-31');
  });

  test('filters by both start_date and end_date', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ total_requests: '0', total_prompt_tokens: '0', total_completion_tokens: '0', total_tokens: '0', total_cost_usd: '0' }],
    });

    const app = createTestApp();
    const res = await app.request('/usage?start_date=2025-01-01&end_date=2025-01-31');
    expect(res.status).toBe(200);

    const modelCall = mockPgQuery.mock.calls[0];
    const params = modelCall[1] as string[];
    expect(params).toContain('2025-01-01');
    expect(params).toContain('2025-01-31');
  });

  test('returns zero totals when totalRows is empty', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] }); // model breakdown empty
    mockPgQuery.mockResolvedValueOnce({ rows: [] }); // totals empty

    const app = createTestApp();
    const res = await app.request('/usage');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.total_requests).toBe(0);
    expect(body.data.total_tokens).toBe(0);
    expect(body.data.total_cost_usd).toBe(0);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('connection refused'));

    const app = createTestApp();
    const res = await app.request('/usage');
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.error.code).toBe(500);
  });
});
