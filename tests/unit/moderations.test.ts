import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/lib/moderation.js', () => ({
  moderate: vi.fn((req) => ({
    id: 'modr-test',
    model: req.model || 'text-moderation-local',
    results: req.input === 'flag me' ? [{ flagged: true, categories: { hate: true }, category_scores: { hate: 0.5 } }] : [{ flagged: false, categories: {}, category_scores: {} }],
  })),
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { Hono } from 'hono';
import { moderationRoutes } from '../../src/routes/moderations.js';
import { moderate } from '../../src/lib/moderation.js';

const mockModerate = moderate as ReturnType<typeof vi.fn>;

function buildApp() {
  const app = new Hono();
  app.route('/', moderationRoutes);
  return app;
}

describe('POST /moderations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('returns moderation result for valid string input', async () => {
    const app = buildApp();
    const res = await app.request('/moderations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'hello world' }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.id).toBeDefined();
    expect(json.model).toBeDefined();
    expect(json.results).toBeInstanceOf(Array);
  });

  test('returns 400 for missing body', async () => {
    const app = buildApp();
    const res = await app.request('/moderations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing input field', async () => {
    const app = buildApp();
    const res = await app.request('/moderations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'test' }),
    });
    expect(res.status).toBe(400);
  });

  test('handles array input', async () => {
    const app = buildApp();
    const res = await app.request('/moderations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: ['hello', 'world'] }),
    });
    expect(res.status).toBe(200);
  });

  test('accepts custom model name', async () => {
    const app = buildApp();
    const res = await app.request('/moderations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'test', model: 'custom-model' }),
    });
    expect(res.status).toBe(200);
  });
});
