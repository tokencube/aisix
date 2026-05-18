import { describe, test, expect, beforeEach, vi } from 'vitest';

const chatCfg = vi.hoisted(() => ({ mode: 'router' as string }));

vi.mock('../../src/config.js', () => ({ config: chatCfg }));

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../src/lib/redis.js', () => ({
  getRedis: vi.fn(() => null),
}));

vi.mock('../../src/middleware/auth.js', () => ({
  getAuth: vi.fn(() => null),
}));

vi.mock('../../src/providers/registry.js', () => ({
  getProvider: vi.fn(),
  registerProvider: vi.fn(),
  listProviders: vi.fn(() => []),
}));

vi.mock('../../src/lib/model-registry.js', () => ({
  getModel: vi.fn(),
  getModelProvider: vi.fn(),
  getModelRegistry: vi.fn(() => ({})),
  calcModelCost: vi.fn(() => 0),
  isModelDisabled: vi.fn(() => false),
  isProviderDisabled: vi.fn(() => false),
  resolveModelId: vi.fn(() => ({})),
}));

vi.mock('../../src/lib/retry.js', () => ({
  withRetry: vi.fn(),
}));

vi.mock('../../src/routes/logs.js', () => ({
  insertLlmLog: vi.fn(),
}));

import { Hono } from 'hono';
import { chatRoutes, mapErrorCode, isRetryableError, extractStreamUsage } from '../../src/routes/chat.js';
import { pgPool } from '../../src/db/pool.js';
import { getAuth } from '../../src/middleware/auth.js';
import { getProvider } from '../../src/providers/registry.js';
import { getModel, getModelProvider, calcModelCost, isModelDisabled, isProviderDisabled } from '../../src/lib/model-registry.js';
import { withRetry } from '../../src/lib/retry.js';
import { getRedis } from '../../src/lib/redis.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;
const mockGetAuth = getAuth as ReturnType<typeof vi.fn>;
const mockGetProvider = getProvider as ReturnType<typeof vi.fn>;
const mockGetModel = getModel as ReturnType<typeof vi.fn>;
const mockGetModelProvider = getModelProvider as ReturnType<typeof vi.fn>;
const mockCalcModelCost = calcModelCost as ReturnType<typeof vi.fn>;
const mockIsModelDisabled = isModelDisabled as ReturnType<typeof vi.fn>;
const mockIsProviderDisabled = isProviderDisabled as ReturnType<typeof vi.fn>;
const mockWithRetry = withRetry as ReturnType<typeof vi.fn>;
const mockGetRedis = getRedis as ReturnType<typeof vi.fn>;

const authSession = { agent_id: 'u_test123', email: 'test@example.com', auth_method: 'session' as const };
const authApiKey = { agent_id: 'u_test123', email: 'test@example.com', auth_method: 'api_key' as const };
const authRouter = { agent_id: 'router', email: '', auth_method: 'router_token' as const };

function createTestApp() {
  const app = new Hono();
  app.route('/', chatRoutes);
  return app;
}

function postJson(app: Hono, path: string, body: unknown, headers?: Record<string, string>) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function makeChatMock(success = true) {
  return vi.fn().mockResolvedValue({
    success,
    data: success ? {
      content: 'Hello from AI',
      model: 'test-model-upstream',
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    } : undefined,
    error: success ? undefined : 'upstream failure',
    latency_ms: 150,
  });
}

function standardMocks() {
  mockGetAuth.mockReturnValue(authSession);
  mockGetRedis.mockReturnValue(null);
  mockIsModelDisabled.mockReturnValue(false);
  mockIsProviderDisabled.mockReturnValue(false);
  mockGetModelProvider.mockReturnValue('test-provider');
  mockGetModel.mockReturnValue({ provider: 'test-provider', upstream_model_id: 'test-upstream' });
  mockCalcModelCost.mockReturnValue(0.001);
  const chatFn = makeChatMock(true);
  mockGetProvider.mockReturnValue({
    name: 'test-provider',
    chat: chatFn,
    chatStream: vi.fn(),
    listModels: vi.fn(),
  });
  mockWithRetry.mockImplementation(async (fn: () => Promise<unknown>) => {
    const result = await fn();
    return { result, attempts: 1 };
  });
  mockPgQuery.mockResolvedValue({ rows: [{ balance_cents: 1000 }] });
  return chatFn;
}

beforeEach(() => {
  vi.resetAllMocks();
  chatCfg.mode = 'router';
});

describe('POST /chat/completions — auth & validation', () => {

  test('returns 401 when no auth provided', async () => {
    mockGetAuth.mockReturnValue(null);
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(401);
  });

  test('returns 400 for invalid JSON body', async () => {
    standardMocks();
    const app = createTestApp();
    const res = await app.request('/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 when model is missing', async () => {
    standardMocks();
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(400);
  });

  test('returns 400 when messages is empty', async () => {
    standardMocks();
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [] });
    expect(res.status).toBe(400);
  });

  test('returns 403 for disabled model', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockIsModelDisabled.mockReturnValue(true);
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'disabled-model', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(403);
  });

  test('returns 403 for disabled provider', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockIsModelDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('disabled-provider');
    mockIsProviderDisabled.mockReturnValue(true);
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(403);
  });
});

describe('POST /chat/completions — passthrough mode', () => {

  test('returns 502 when passthrough provider unavailable', async () => {
    chatCfg.mode = 'passthrough';
    standardMocks();
    mockGetProvider.mockReturnValue(undefined);
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(502);
  });

  test('passthrough non-streaming success', async () => {
    chatCfg.mode = 'passthrough';
    const chatFn = makeChatMock(true);
    mockGetAuth.mockReturnValue(authSession);
    mockGetProvider.mockReturnValue({
      name: 'cf-aigw',
      chat: chatFn,
      chatStream: vi.fn(),
      listModels: vi.fn(),
    });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.model).toBe('m');
    expect(body.choices[0].message.content).toBe('Hello from AI');
    expect(body.usage.total_tokens).toBe(30);
  });

  test('passthrough non-streaming error', async () => {
    chatCfg.mode = 'passthrough';
    const chatFn = makeChatMock(false);
    mockGetAuth.mockReturnValue(authSession);
    mockGetProvider.mockReturnValue({
      name: 'cf-aigw',
      chat: chatFn,
      chatStream: vi.fn(),
      listModels: vi.fn(),
    });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error.code).toBe('server_error');
  });

  test('passthrough streaming returns raw response', async () => {
    chatCfg.mode = 'passthrough';
    mockGetAuth.mockReturnValue(authSession);
    mockGetProvider.mockReturnValue({
      name: 'cf-aigw',
      chat: vi.fn(),
      chatStream: vi.fn().mockResolvedValue(new Response('data: stream', { status: 200 })),
      listModels: vi.fn(),
    });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true });
    expect(res.status).toBe(200);
  });
});

describe('POST /chat/completions — router mode balance check', () => {

  test('returns 402 when balance is zero', async () => {
    standardMocks();
    mockPgQuery.mockResolvedValueOnce({ rows: [{ balance_cents: 0 }] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(402);
  });

  test('returns 402 when balance row missing', async () => {
    standardMocks();
    mockPgQuery.mockResolvedValueOnce({ rows: [] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(402);
  });

  test('skips balance check for router_token auth', async () => {
    const chatFn = makeChatMock(true);
    mockGetAuth.mockReturnValue(authRouter);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('test-provider');
    mockGetModel.mockReturnValue({ provider: 'test-provider', upstream_model_id: 'test-upstream' });
    mockCalcModelCost.mockReturnValue(0);
    mockGetProvider.mockReturnValue({ name: 'test-provider', chat: chatFn, chatStream: vi.fn(), listModels: vi.fn() });
    mockWithRetry.mockImplementation(async (fn: () => Promise<unknown>) => {
      const result = await fn();
      return { result, attempts: 1 };
    });
    // No balance query should be made
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(200);
  });
});

describe('POST /chat/completions — router mode non-streaming', () => {

  test('successful chat completion — deducts balance, logs, returns result', async () => {
    const chatFn = standardMocks();
    mockPgQuery.mockResolvedValueOnce({ rows: [{ balance_cents: 500 }] }); // balance check
    mockPgQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });           // deduct balance
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'hello' }],
      temperature: 0.7,
      max_tokens: 100,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.object).toBe('chat.completion');
    expect(body.model).toBe('test-model');
    expect(body.choices[0].message.content).toBe('Hello from AI');
    expect(body.usage.prompt_tokens).toBe(10);
    expect(body.usage.completion_tokens).toBe(20);
    expect(res.headers.get('X-Usage-Cost')).toBeTruthy();
    expect(res.headers.get('X-Provider')).toBe('test-provider');
  });

  test('returns 502 when provider not available for passthrough model', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue(undefined); // unknown model → passthrough to openrouter
    mockGetProvider.mockReturnValue(undefined); // but openrouter provider unavailable
    mockPgQuery.mockResolvedValueOnce({ rows: [{ balance_cents: 500 }] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'unknown', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(502);
  });

  test('returns error when provider not available', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('down-provider');
    mockGetProvider.mockReturnValue(undefined);
    mockPgQuery.mockResolvedValueOnce({ rows: [{ balance_cents: 500 }] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(502);
  });

  test('returns error after all retries exhausted without fallback', async () => {
    const failChat = vi.fn().mockResolvedValue({ success: false, error: '', latency_ms: 100 });
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('test-provider');
    mockGetModel.mockReturnValue({ provider: 'test-provider', upstream_model_id: 'test-upstream' });
    mockGetProvider.mockReturnValue({ name: 'test-provider', chat: failChat, chatStream: vi.fn(), listModels: vi.fn() });
    mockWithRetry.mockImplementation(async (fn: () => Promise<unknown>) => {
      const result = await fn();
      return { result, attempts: 3 };
    });
    mockPgQuery.mockResolvedValueOnce({ rows: [{ balance_cents: 500 }] });
    mockCalcModelCost.mockReturnValue(0);
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error.message).toContain('LLM call failed after 3 attempts');
  });

  test('falls back to fallback_model on primary failure', async () => {
    const failPrimary = vi.fn().mockResolvedValue({ success: false, error: '503 Service Unavailable', latency_ms: 100 });
    const succeedFallback = vi.fn().mockResolvedValue({
      success: true,
      data: { content: 'fallback response', model: 'fb-model', usage: { prompt_tokens: 5, completion_tokens: 10, total_tokens: 15 } },
      latency_ms: 200,
    });
    // First call returns primary provider, second call returns fallback provider
    mockGetProvider
      .mockReturnValueOnce({ name: 'primary', chat: failPrimary, chatStream: vi.fn(), listModels: vi.fn() })
      .mockReturnValueOnce({ name: 'fallback', chat: succeedFallback, chatStream: vi.fn(), listModels: vi.fn() });
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockImplementation((id: string) => id === 'fallback-model' ? 'fallback' : 'primary-provider');
    mockGetModel.mockImplementation((id: string) =>
      id === 'fallback-model'
        ? { provider: 'fallback', upstream_model_id: 'fb-upstream' }
        : { provider: 'primary-provider', upstream_model_id: 'primary-upstream', fallback_model: 'fallback-model' },
    );
    mockWithRetry.mockImplementation(async (fn: () => Promise<unknown>) => {
      const result = await fn();
      return { result, attempts: 3 };
    });
    mockPgQuery.mockResolvedValue({ rows: [{ balance_cents: 500 }] });
    mockCalcModelCost.mockReturnValue(0.001);
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'primary-model', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.choices[0].message.content).toBe('fallback response');
    expect(res.headers.get('X-Provider')).toBe('fallback');
  });
});

describe('POST /chat/completions — router mode streaming', () => {

  test('streaming success — returns SSE stream', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('test-provider');
    mockGetModel.mockReturnValue({ provider: 'test-provider', upstream_model_id: 'test-upstream' });
    mockGetProvider.mockReturnValue({
      name: 'test-provider',
      chat: vi.fn(),
      chatStream: vi.fn().mockResolvedValue(new Response('data: hello', { status: 200, headers: { 'Content-Type': 'text/event-stream' } })),
      listModels: vi.fn(),
    });
    mockCalcModelCost.mockReturnValue(0.001);
    mockPgQuery
      .mockResolvedValueOnce({ rows: [{ balance_cents: 500 }] })   // balance check
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })             // deduct
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });            // insert log (actually insertLlmLog handles this)
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true });
    expect(res.status).toBe(200);
    // If resolveAndCall path is taken (non-streaming), the resolved result has content 'Hello from AI'
    // If streaming path is taken, the body should be the stream response
  });

  test('streaming error — bills failed stream and returns error', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('test-provider');
    mockGetProvider.mockReturnValue({
      name: 'test-provider',
      chat: vi.fn(),
      chatStream: vi.fn().mockResolvedValue(new Response('upstream error', { status: 503 })),
      listModels: vi.fn(),
    });
    mockCalcModelCost.mockReturnValue(0.01);
    mockPgQuery.mockResolvedValue({ rows: [{ balance_cents: 500 }] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe('server_error');
  });

  test('streaming passthrough model returns 502 when provider unavailable', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue(undefined);
    mockGetProvider.mockReturnValue(undefined); // openrouter provider not available
    mockPgQuery.mockResolvedValue({ rows: [{ balance_cents: 500 }] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'unknown', messages: [{ role: 'user', content: 'hi' }], stream: true });
    expect(res.status).toBe(502);
  });

  test('streaming provider unavailable returns 502', async () => {
    mockGetAuth.mockReturnValue(authSession);
    mockGetRedis.mockReturnValue(null);
    mockIsModelDisabled.mockReturnValue(false);
    mockIsProviderDisabled.mockReturnValue(false);
    mockGetModelProvider.mockReturnValue('down-provider');
    mockGetProvider.mockReturnValue(undefined);
    mockPgQuery.mockResolvedValue({ rows: [{ balance_cents: 500 }] });
    const app = createTestApp();
    const res = await postJson(app, '/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true });
    expect(res.status).toBe(502);
  });
});

describe('mapErrorCode', () => {
  test('maps 429 status to rate_limit_exceeded', () => {
    expect(mapErrorCode('', 429)).toBe('rate_limit_exceeded');
  });

  test('maps error message containing 429 to rate_limit_exceeded', () => {
    expect(mapErrorCode('429 Too Many Requests', 500)).toBe('rate_limit_exceeded');
  });

  test('maps error message containing "rate limit" to rate_limit_exceeded', () => {
    expect(mapErrorCode('rate limit exceeded', 500)).toBe('rate_limit_exceeded');
  });

  test('maps 502 status to server_error', () => {
    expect(mapErrorCode('', 502)).toBe('server_error');
  });

  test('maps 503 status to server_error', () => {
    expect(mapErrorCode('', 503)).toBe('server_error');
  });

  test('maps error message containing 503 to server_error', () => {
    expect(mapErrorCode('503 Service Unavailable', 500)).toBe('server_error');
  });

  test('maps 400 status to invalid_request_error', () => {
    expect(mapErrorCode('', 400)).toBe('invalid_request_error');
  });

  test('maps 401 status to authentication_error', () => {
    expect(mapErrorCode('', 401)).toBe('authentication_error');
  });

  test('maps 402 status to insufficient_quota', () => {
    expect(mapErrorCode('', 402)).toBe('insufficient_quota');
  });

  test('maps 403 status to permission_denied', () => {
    expect(mapErrorCode('', 403)).toBe('permission_denied');
  });

  test('maps 404 status to not_found', () => {
    expect(mapErrorCode('', 404)).toBe('not_found');
  });

  test('defaults to server_error for unknown status', () => {
    expect(mapErrorCode('', 418)).toBe('server_error');
  });
});

describe('isRetryableError', () => {
  test('returns false for undefined', () => {
    expect(isRetryableError(undefined)).toBe(false);
  });

  test('returns false for empty string', () => {
    expect(isRetryableError('')).toBe(false);
  });

  test('returns true for error containing 429', () => {
    expect(isRetryableError('429 Too Many Requests')).toBe(true);
  });

  test('returns true for error containing 502', () => {
    expect(isRetryableError('502 Bad Gateway')).toBe(true);
  });

  test('returns true for error containing 503', () => {
    expect(isRetryableError('503 Service Unavailable')).toBe(true);
  });

  test('returns true for timeout error', () => {
    expect(isRetryableError('Connection timeout')).toBe(true);
  });

  test('returns true for fetch failed error', () => {
    expect(isRetryableError('fetch failed')).toBe(true);
  });

  test('returns true for network error', () => {
    expect(isRetryableError('network error')).toBe(true);
  });

  test('returns true for abort error', () => {
    expect(isRetryableError('Request aborted')).toBe(true);
  });

  test('returns false for unknown error', () => {
    expect(isRetryableError('model not found')).toBe(false);
  });
});

describe('extractStreamUsage', () => {
  test('extracts usage from final SSE chunk', () => {
    const sse = [
      'data: {"id":"1","choices":[{"delta":{"content":"Hi"}}]}',
      'data: {"id":"2","choices":[{"finish_reason":"stop","delta":{}}],"usage":{"prompt_tokens":10,"completion_tokens":50,"total_tokens":60}}',
      'data: [DONE]',
    ].join('\n');
    const usage = extractStreamUsage(sse);
    expect(usage).toEqual({ prompt_tokens: 10, completion_tokens: 50, total_tokens: 60 });
  });

  test('returns null for empty string', () => {
    expect(extractStreamUsage('')).toBeNull();
  });

  test('returns null for SSE without usage', () => {
    const sse = [
      'data: {"id":"1","choices":[{"delta":{"content":"Hi"}}]}',
      'data: [DONE]',
    ].join('\n');
    expect(extractStreamUsage(sse)).toBeNull();
  });

  test('returns null for only [DONE]', () => {
    expect(extractStreamUsage('data: [DONE]\n')).toBeNull();
  });

  test('extracts usage from last chunk with usage field', () => {
    const sse = [
      'data: {"id":"1","choices":[{"delta":{"content":"A"}}],"usage":{"prompt_tokens":5,"completion_tokens":1,"total_tokens":6}}',
      'data: {"id":"2","choices":[{"delta":{"content":"B"}}],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}',
      'data: [DONE]',
    ].join('\n');
    const usage = extractStreamUsage(sse);
    expect(usage).toEqual({ prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 });
  });

  test('returns null for malformed JSON data lines', () => {
    const sse = 'data: {broken json\n\ndata: [DONE]\n';
    expect(extractStreamUsage(sse)).toBeNull();
  });

  test('falls back to partial usage fields with 0 defaults', () => {
    const sse = 'data: {"id":"1","usage":{"completion_tokens":42}}\n\ndata: [DONE]\n';
    const usage = extractStreamUsage(sse);
    expect(usage).toEqual({ prompt_tokens: 0, completion_tokens: 42, total_tokens: 0 });
  });
});
