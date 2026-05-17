import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../../src/middleware/auth.js', () => ({
  getAuth: vi.fn().mockReturnValue(null),
}));

import { Hono } from 'hono';
import { meRoutes } from '../../src/routes/me.js';
import { pgPool } from '../../src/db/pool.js';
import { getAuth } from '../../src/middleware/auth.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;
const mockGetAuth = getAuth as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', meRoutes);
  return app;
}

const sampleUser = {
  agent_id: 'u_abc123',
  email: 'test@example.com',
  balance_usd: '5.00',
  created_at: '2026-05-01T00:00:00Z',
};

describe('GET /me', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue(null);
  });

  test('returns 401 when not authenticated', async () => {
    const app = createTestApp();
    const res = await app.request('/me');
    expect(res.status).toBe(401);

    const body = await res.json();
    expect(body.error.code).toBe(401);
  });

  test('returns user profile with usage stats when authenticated', async () => {
    mockGetAuth.mockReturnValue({ agent_id: 'u_abc123', email: 'test@example.com', auth_method: 'session' });

    mockPgQuery
      .mockResolvedValueOnce({ rows: [sampleUser] })           // user lookup
      .mockResolvedValueOnce({ rows: [{ total_calls: '42', total_cost: '0.123', total_tokens: '50000' }] }) // usage
      .mockResolvedValueOnce({ rows: [{ count: '3' }] });       // api keys count

    const app = createTestApp();
    const res = await app.request('/me');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.agent_id).toBe('u_abc123');
    expect(body.data.email).toBe('test@example.com');
    expect(body.data.balance_usd).toBe('5.00');
    expect(body.data.usage_30d.total_calls).toBe(42);
    expect(body.data.usage_30d.total_cost_usd).toBe(0.123);
    expect(body.data.usage_30d.total_tokens).toBe(50000);
    expect(body.data.active_api_keys).toBe(3);
  });

  test('returns 404 when user not found', async () => {
    mockGetAuth.mockReturnValue({ agent_id: 'u_ghost', email: '', auth_method: 'session' });
    mockPgQuery.mockResolvedValueOnce({ rows: [] }); // user lookup empty

    const app = createTestApp();
    const res = await app.request('/me');
    expect(res.status).toBe(404);

    const body = await res.json();
    expect(body.error.code).toBe(404);
  });

  test('handles null usage rows gracefully', async () => {
    mockGetAuth.mockReturnValue({ agent_id: 'u_abc123', email: '', auth_method: 'session' });

    mockPgQuery
      .mockResolvedValueOnce({ rows: [sampleUser] })
      .mockResolvedValueOnce({ rows: [] })  // no usage rows
      .mockResolvedValueOnce({ rows: [] }); // no api key rows

    const app = createTestApp();
    const res = await app.request('/me');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.usage_30d.total_calls).toBe(0);
    expect(body.data.usage_30d.total_cost_usd).toBe(0);
    expect(body.data.active_api_keys).toBe(0);
  });

  test('returns 500 on database error', async () => {
    mockGetAuth.mockReturnValue({ agent_id: 'u_abc123', email: '', auth_method: 'session' });
    mockPgQuery.mockRejectedValueOnce(new Error('connection lost'));

    const app = createTestApp();
    const res = await app.request('/me');
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.error.code).toBe(500);
  });
});
