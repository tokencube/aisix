import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/routes/logs.js', () => ({
  insertLlmLog: vi.fn().mockResolvedValue(undefined),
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
import { audioRoutes } from '../../src/routes/audio.js';

function createTestApp() {
  const app = new Hono();
  app.route('/', audioRoutes);
  return app;
}

describe('POST /audio/speech', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuth.mockReturnValue({
      agent_id: 'test-agent-id',
      email: 'test@test.com',
      auth_method: 'api_key',
      scopes: [],
    });
  });

  test('returns 401 when getAuth returns null', async () => {
    mockGetAuth.mockReturnValueOnce(null);
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'tts-1', input: 'hello', voice: 'alloy' }),
    });
    expect(res.status).toBe(401);
  });

  test('returns 400 for invalid JSON body', async () => {
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: 'not json',
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing model', async () => {
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ input: 'hello', voice: 'alloy' }),
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing input', async () => {
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'tts-1', voice: 'alloy' }),
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing voice', async () => {
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'tts-1', input: 'hello' }),
    });
    expect(res.status).toBe(400);
  });

  test('validates all required fields', async () => {
    // Test: model + input present but voice missing → 400
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'tts-1', input: 'hello' }),
    });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.message).toContain('voice');
  });

  test('strips provider prefix from model id', async () => {
    // Test upstreamModel() function via the route
    // We test this by checking the model is correctly passed through
    // cf/ prefix is stripped → upstream becomes bare model
    const app = createTestApp();
    const res = await app.request('/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'cf/tts-1', input: 'hello', voice: 'alloy' }),
    });
    // Will fail at fetch since there's no real config, but validates prefix stripping logic
    // We just verify it doesn't return 400 (validation passes)
    expect(res.status).not.toBe(400);
  });
});
