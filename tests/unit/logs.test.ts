import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

// Mock getAuth - tests control it per-test via vi.mocked
vi.mock('../../src/middleware/auth.js', () => ({
  getAuth: vi.fn().mockReturnValue(null),
}));

import { Hono } from 'hono';
import { logRoutes } from '../../src/routes/logs.js';
import { pgPool } from '../../src/db/pool.js';
import { getAuth } from '../../src/middleware/auth.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;
const mockGetAuth = getAuth as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', logRoutes);
  return app;
}

const sampleRow = {
  id: 1,
  agent_id: 'u_abc123',
  model: 'deepseek-v4-pro',
  provider: 'cf-aigw',
  prompt_tokens: 100,
  completion_tokens: 200,
  total_tokens: 300,
  cost_usd: 0.0003,
  latency_ms: 450,
  status: 'success',
  error_message: null,
  created_at: '2026-05-17T00:00:00Z',
};

describe('GET /logs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue(null);
  });

  test('returns all logs when no auth user', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [sampleRow] });

    const app = createTestApp();
    const res = await app.request('/logs');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.meta.limit).toBe(50);
  });

  test('returns user-scoped logs when authenticated', async () => {
    mockGetAuth.mockReturnValue({ agent_id: 'u_abc123', email: '', auth_method: 'session' });
    mockPgQuery.mockResolvedValueOnce({ rows: [sampleRow] });

    const app = createTestApp();
    const res = await app.request('/logs');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('respects limit query parameter', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [sampleRow, sampleRow, sampleRow] });

    const app = createTestApp();
    const res = await app.request('/logs?limit=3');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.meta.limit).toBe(3);
  });

  test('caps limit at 200', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/logs?limit=1000');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.meta.limit).toBe(200);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('connection lost'));

    const app = createTestApp();
    const res = await app.request('/logs');
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.error.code).toBe(500);
  });

  test('returns empty array when no logs exist', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await app.request('/logs');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toEqual([]);
  });
});
