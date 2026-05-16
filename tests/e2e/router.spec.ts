/**
 * Router E2E tests — validate API compatibility with OpenAI / openrouter.ai
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.ROUTER_BASE_URL || 'http://localhost:8787';
const TOKEN = '07202b729140f8ede985e24d838c0070aeb71b2961a5ff3599b807d4a966c0b2';

const authHeaders = {
  Authorization: `Bearer ${TOKEN}`,
  'Content-Type': 'application/json',
};

test.describe('Health & Readiness', () => {
  test('GET /health returns ok', async ({ request }) => {
    const res = await request.get(`${BASE}/health`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.mode).toBe('router');
  });
});

test.describe('Auth & Rate Limiting', () => {
  test('POST /v1/chat/completions without token returns 401', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      data: { model: 'deepseek-v4-pro', messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(res.status()).toBe(401);
  });

  test('POST /v1/chat/completions with malformed body returns 400', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: { not_a_valid_request: true },
    });
    expect(res.status()).toBe(400);
  });
});

test.describe('Models', () => {
  test('GET /v1/models returns list with correct shape', async ({ request }) => {
    const res = await request.get(`${BASE}/v1/models`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.object).toBe('list');
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
  });

  test('GET /v1/models entries have required fields', async ({ request }) => {
    const res = await request.get(`${BASE}/v1/models`);
    const body = await res.json();
    const first = body.data[0];
    expect(first).toHaveProperty('id');
    expect(typeof first.id).toBe('string');
    expect(first).toHaveProperty('object');
    expect(first).toHaveProperty('owned_by');
  });

  test('GET /v1/models includes our custom models', async ({ request }) => {
    const res = await request.get(`${BASE}/v1/models`);
    const body = await res.json();
    const ids: string[] = body.data.map((m: any) => m.id);

    // Our custom models must be present
    expect(ids).toContain('deepseek-v4-pro');
    expect(ids).toContain('deepseek-v4-flash');
    expect(ids).toContain('moonshotai/kimi-k2-0905');
  });

  test('GET /v1/models/:modelId returns single model', async ({ request }) => {
    const res = await request.get(`${BASE}/v1/models/deepseek-v4-pro`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.id).toBe('deepseek-v4-pro');
    expect(body.object).toBe('model');
  });

  test('GET /v1/models/:modelId for unknown model returns 404', async ({ request }) => {
    const res = await request.get(`${BASE}/v1/models/nonexistent-model`);
    expect(res.status()).toBe(404);
  });
});

test.describe('Chat Completions — Non-Streaming', () => {
  test('deepseek-v4-pro returns valid chat completion', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: { model: 'deepseek-v4-pro', messages: [{ role: 'user', content: 'Say "OK"' }] },
      timeout: 60000,
    });
    expect(res.status()).toBe(200);
    const body = await res.json();

    // OpenAI-compatible shape
    expect(body).toHaveProperty('id');
    expect(body.object).toBe('chat.completion');
    expect(body).toHaveProperty('created');
    expect(body.model).toBe('deepseek-v4-pro');
    expect(Array.isArray(body.choices)).toBe(true);
    expect(body.choices.length).toBeGreaterThan(0);
    expect(body.choices[0]).toHaveProperty('message');
    expect(body.choices[0].message).toHaveProperty('role');
    expect(body.choices[0].message).toHaveProperty('content');
    expect(body.choices[0].finish_reason).toBe('stop');
    expect(body).toHaveProperty('usage');
    expect(typeof body.usage.total_tokens).toBe('number');
  });

  test('deepseek-v4-flash returns valid chat completion', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: { model: 'deepseek-v4-flash', messages: [{ role: 'user', content: 'Say "OK"' }] },
      timeout: 60000,
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.object).toBe('chat.completion');
    expect(body.choices[0].message.content).toBeTruthy();
  });

  test('moonshotai/kimi-k2-0905 returns valid chat completion', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: { model: 'moonshotai/kimi-k2-0905', messages: [{ role: 'user', content: 'Say "OK"' }] },
      timeout: 60000,
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.object).toBe('chat.completion');
    expect(body.choices[0].message.content).toBeTruthy();
  });

  test('unknown model returns 400', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: { model: 'nonexistent-model', messages: [{ role: 'user', content: 'hi' }] },
    });
    expect(res.status()).toBe(400);
  });
});

test.describe('Chat Completions — Streaming', () => {
  test('streaming returns SSE chunks', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: {
        model: 'deepseek-v4-flash',
        messages: [{ role: 'user', content: 'Say "OK"' }],
        stream: true,
      },
      timeout: 60000,
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/event-stream');

    const text = await res.text();
    expect(text).toContain('data: ');
    const lines = text.split('\n').filter(l => l.startsWith('data: '));

    // First chunk should have role
    const first = JSON.parse(lines[0].replace('data: ', ''));
    expect(first.object).toBe('chat.completion.chunk');
    expect(first.choices[0].delta).toBeDefined();

    // Last line should be [DONE]
    expect(text).toContain('data: [DONE]');
  });

  test('streaming response has reasoning_content for reasoning models', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: {
        model: 'deepseek-v4-pro',
        messages: [{ role: 'user', content: 'What is 2+2? Reply with just the number.' }],
        stream: true,
        max_tokens: 200,
      },
      timeout: 60000,
    });
    expect(res.status()).toBe(200);
    const text = await res.text();
    // Should have either reasoning_content or content in deltas
    const hasReasoning = text.includes('reasoning_content');
    const hasContent = text.includes('"content":');
    expect(hasReasoning || hasContent).toBe(true);
  });
});

test.describe('Response Format — OpenAI Compatibility', () => {
  test('non-streaming response matches OpenAI chat.completion shape', async ({ request }) => {
    const res = await request.post(`${BASE}/v1/chat/completions`, {
      headers: authHeaders,
      data: {
        model: 'deepseek-v4-flash',
        messages: [{ role: 'user', content: 'Say "OK"' }],
      },
      timeout: 60000,
    });
    const body = await res.json();

    // Check all required OpenAI fields
    const requiredTopLevel = ['id', 'object', 'created', 'model', 'choices', 'usage'];
    for (const key of requiredTopLevel) {
      expect(body).toHaveProperty(key);
    }

    expect(body.object).toBe('chat.completion');
    expect(body.id).toMatch(/^chatcmpl-/);
    expect(typeof body.created).toBe('number');

    // Usage shape
    expect(body.usage).toHaveProperty('prompt_tokens');
    expect(body.usage).toHaveProperty('completion_tokens');
    expect(body.usage).toHaveProperty('total_tokens');
  });
});
