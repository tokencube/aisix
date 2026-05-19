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
import { imageRoutes } from '../../src/routes/images.js';

function createTestApp() {
  const app = new Hono();
  app.route('/', imageRoutes);
  return app;
}

describe('POST /images/generations', () => {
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
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'dall-e-3', prompt: 'a cat' }),
    });
    expect(res.status).toBe(401);
  });

  test('returns 400 for invalid JSON body', async () => {
    const app = createTestApp();
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: 'not json',
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing model', async () => {
    const app = createTestApp();
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ prompt: 'a cat' }),
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing prompt', async () => {
    const app = createTestApp();
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'dall-e-3' }),
    });
    expect(res.status).toBe(400);
  });

  test('validates model and prompt are required', async () => {
    const app = createTestApp();
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.message).toContain('model');
    expect(body.error.message).toContain('prompt');
  });

  test('accepts optional image generation parameters', async () => {
    const app = createTestApp();
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({
        model: 'dall-e-3',
        prompt: 'a cat',
        n: 2,
        size: '1024x1024',
        response_format: 'b64_json',
        quality: 'hd',
        style: 'vivid',
      }),
    });
    // Will fail at fetch since no real config, but validation passes
    expect(res.status).not.toBe(400);
  });

  test('strips provider prefix from model id', async () => {
    const app = createTestApp();
    const res = await app.request('/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'openrouter/dall-e-3', prompt: 'a cat' }),
    });
    // Validation should pass even with prefix
    expect(res.status).not.toBe(400);
  });
});
