import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/lib/model-registry.js', () => ({
  getModelRegistry: vi.fn().mockReturnValue({}),
  getModel: vi.fn().mockReturnValue(undefined),
  getModelProvider: vi.fn().mockReturnValue(null),
  calcModelCost: vi.fn().mockReturnValue(0),
}));

vi.mock('../../src/providers/registry.js', () => ({
  getProvider: vi.fn().mockReturnValue(undefined),
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../../src/lib/redis.js', () => ({
  getRedis: vi.fn().mockReturnValue(undefined),
}));

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/routes/logs.js', () => ({
  insertLlmLog: vi.fn().mockResolvedValue(undefined),
}));

const mockGetAuth = vi.fn().mockReturnValue({
  agent_id: 'test-agent-id',
  email: 'test@test.com',
  auth_method: 'api_key',
  scopes: [],
});
vi.mock('../../src/middleware/auth.js', () => ({
  getAuth: mockGetAuth,
  hasScope: vi.fn().mockReturnValue(true),
}));

import { Hono } from 'hono';
import type { getModelRegistry as GMR, getModel as GM, getModelProvider as GMP, calcModelCost as CMC } from '../../src/lib/model-registry.js';
import type { getProvider as GP } from '../../src/providers/registry.js';
import type { getRedis as GR } from '../../src/lib/redis.js';

let embeddingRoutes: ReturnType<typeof import('../../src/routes/embeddings.js')['embeddingRoutes']>;
let mockGetModelRegistry: ReturnType<typeof vi.fn>;
let mockGetModel: ReturnType<typeof vi.fn>;
let mockGetModelProvider: ReturnType<typeof vi.fn>;
let mockGetProvider: ReturnType<typeof vi.fn>;
let mockCalcModelCost: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();

  const registry = await import('../../src/lib/model-registry.js');
  mockGetModelRegistry = registry.getModelRegistry as ReturnType<typeof vi.fn>;
  mockGetModel = registry.getModel as ReturnType<typeof vi.fn>;
  mockGetModelProvider = registry.getModelProvider as ReturnType<typeof vi.fn>;
  mockCalcModelCost = registry.calcModelCost as ReturnType<typeof vi.fn>;

  const prov = await import('../../src/providers/registry.js');
  mockGetProvider = prov.getProvider as ReturnType<typeof vi.fn>;

  const red = await import('../../src/lib/redis.js');
  const mockGetRedis = red.getRedis as ReturnType<typeof vi.fn>;
  mockGetRedis.mockReturnValue(undefined);

  const routes = await import('../../src/routes/embeddings.js');
  embeddingRoutes = routes.embeddingRoutes;

  mockGetModelRegistry.mockReturnValue({});
  mockGetModel.mockReturnValue(undefined);
  mockGetModelProvider.mockReturnValue(null);
  mockCalcModelCost.mockReturnValue(0);
  mockGetProvider.mockReturnValue(undefined);
});

function createTestApp() {
  const app = new Hono();
  app.route('/', embeddingRoutes);
  return app;
}

describe('POST /embeddings', () => {
  test('returns 401 when getAuth returns null', async () => {
    mockGetAuth.mockReturnValueOnce(null);
    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'test-embed', input: 'hello' }),
    });
    expect(res.status).toBe(401);
  });

  test('returns 400 for missing model', async () => {
    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ input: 'hello' }),
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for missing input', async () => {
    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'test-embed' }),
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for invalid JSON body', async () => {
    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: 'not json',
    });
    expect(res.status).toBe(400);
  });

  test('returns successful embedding result', async () => {
    const mockEmbedData = {
      data: [
        { object: 'embedding', index: 0, embedding: [0.1, 0.2, 0.3] },
      ],
      usage: { prompt_tokens: 5, total_tokens: 5 },
    };

    const mockProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: true,
        data: mockEmbedData,
        latency_ms: 50,
      }),
    };

    mockGetModel.mockReturnValue({
      name: 'qwen3-embedding',
      provider: 'ollama',
      mode: 'embedding' as const,
      max_tokens: 8192,
      max_input_tokens: 8192,
      max_output_tokens: 0,
      input_cost_per_token: 0,
      output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false,
      supports_streaming: false,
      supports_tools: false,
      supports_json_mode: false,
    });

    mockGetModelProvider.mockReturnValue('ollama');
    mockGetProvider.mockImplementation((name: string) =>
      name === 'ollama' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'qwen3-embedding', input: 'hello world' }),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.object).toBe('list');
    expect(body.model).toBe('qwen3-embedding');
    expect(body.data).toHaveLength(1);
    expect(body.usage.prompt_tokens).toBe(5);
  });

  test('resolves embedding model when requested model is chat-only', async () => {
    // First call to getModel returns a chat model (not embedding)
    // Second call (via resolveEmbedModel) finds an embedding model in registry
    mockGetModel.mockImplementation((id: string) => {
      if (id === 'chat-model') return undefined;
      if (id === 'ollama/qwen3-embedding') return {
        name: 'qwen3-embedding',
        provider: 'ollama',
        mode: 'embedding' as const,
        max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
        input_cost_per_token: 0, output_cost_per_token: 0,
        created: 1700000000,
        supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
      };
      return undefined;
    });

    mockGetModelRegistry.mockReturnValue({
      'ollama/qwen3-embedding': {
        name: 'qwen3-embedding',
        provider: 'ollama',
        mode: 'embedding' as const,
        max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
        input_cost_per_token: 0, output_cost_per_token: 0,
        created: 1700000000,
        supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
      },
    });

    const mockProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: true,
        data: {
          data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2] }],
          usage: { prompt_tokens: 3, total_tokens: 3 },
        },
        latency_ms: 30,
      }),
    };

    mockGetModelProvider.mockReturnValue('ollama');
    mockGetProvider.mockImplementation((name: string) =>
      name === 'ollama' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'chat-model', input: 'hello' }),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.model).toBe('chat-model'); // Original requested model is returned in response
  });

  test('returns 502 when all embedding providers fail', async () => {
    mockGetModel.mockReturnValue({
      name: 'qwen3-embedding', provider: 'ollama', mode: 'embedding' as const,
      max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
      input_cost_per_token: 0, output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
    });
    mockGetModelProvider.mockReturnValue('ollama');

    const mockProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: false,
        error: 'Embedding model not available',
        retryable: false,
        latency_ms: 10,
      }),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'ollama' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'qwen3-embedding', input: 'hello' }),
    });
    expect(res.status).toBe(502);
  });

  test('tries next provider when first fails non-retryable', async () => {
    mockGetModel.mockReturnValue({
      name: 'qwen3-embedding', provider: 'ollama', mode: 'embedding' as const,
      max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
      input_cost_per_token: 0, output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
    });
    mockGetModelProvider.mockReturnValue('ollama');

    const ollamaProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: false, error: 'Not available', retryable: false, latency_ms: 5,
      }),
    };
    const openrouterProvider = {
      name: 'openrouter',
      embed: vi.fn().mockResolvedValue({
        success: true,
        data: {
          data: [{ object: 'embedding', index: 0, embedding: [0.5, 0.6] }],
          usage: { prompt_tokens: 4, total_tokens: 4 },
        },
        latency_ms: 80,
      }),
    };
    mockGetProvider.mockImplementation((name: string) => {
      if (name === 'ollama') return ollamaProvider;
      if (name === 'openrouter') return openrouterProvider;
      return undefined;
    });

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'qwen3-embedding', input: 'test' }),
    });
    expect(res.status).toBe(200);

    // Verify both providers were tried
    expect(ollamaProvider.embed).toHaveBeenCalledTimes(1);
    expect(openrouterProvider.embed).toHaveBeenCalledTimes(1);
  });

  test('handles array input', async () => {
    mockGetModel.mockReturnValue({
      name: 'qwen3-embedding', provider: 'ollama', mode: 'embedding' as const,
      max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
      input_cost_per_token: 0, output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
    });
    mockGetModelProvider.mockReturnValue('ollama');

    const mockProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: true,
        data: {
          data: [
            { object: 'embedding', index: 0, embedding: [0.1, 0.2] },
            { object: 'embedding', index: 1, embedding: [0.3, 0.4] },
          ],
          usage: { prompt_tokens: 6, total_tokens: 6 },
        },
        latency_ms: 40,
      }),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'ollama' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'qwen3-embedding', input: ['text1', 'text2'] }),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toHaveLength(2);
  });

  test('supports encoding_format parameter', async () => {
    mockGetModel.mockReturnValue({
      name: 'qwen3-embedding', provider: 'ollama', mode: 'embedding' as const,
      max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
      input_cost_per_token: 0, output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
    });
    mockGetModelProvider.mockReturnValue('ollama');

    const mockProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: true,
        data: {
          data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2] }],
          usage: { prompt_tokens: 3, total_tokens: 3 },
        },
        latency_ms: 20,
      }),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'ollama' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'qwen3-embedding', input: 'hello', encoding_format: 'base64' }),
    });
    expect(res.status).toBe(200);

    // Verify encoding_format was passed to provider
    const callArg = mockProvider.embed.mock.calls[0][0];
    expect(callArg.encoding_format).toBe('base64');
  });

  test('returns 429 when rate limit exceeded', async () => {
    mockGetModel.mockReturnValue({
      name: 'qwen3-embedding', provider: 'ollama', mode: 'embedding' as const,
      max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
      input_cost_per_token: 0, output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
    });
    mockGetModelProvider.mockReturnValue('ollama');

    // Setup Redis mock to return > 1000 (rate limited)
    const red = await import('../../src/lib/redis.js');
    const mockGetRedis = red.getRedis as ReturnType<typeof vi.fn>;
    const mockRedis = {
      incr: vi.fn().mockResolvedValue(1001),
      expire: vi.fn().mockResolvedValue(true),
    };
    mockGetRedis.mockReturnValue(mockRedis);

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'qwen3-embedding', input: 'hello' }),
    });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error.code).toBe(429);
  });

  test('falls back to requested model when no embedding model in registry', async () => {
    // getModel returns undefined (no embedding model found)
    // getModelRegistry returns empty — so resolveEmbedModel falls through to return requestedModel
    mockGetModel.mockReturnValue(undefined);
    mockGetModelRegistry.mockReturnValue({});

    // Provider will try to embed but fail since no valid model
    const mockProvider = {
      name: 'ollama',
      embed: vi.fn().mockResolvedValue({
        success: false,
        error: 'Model not supported for embeddings',
        retryable: false,
        latency_ms: 5,
      }),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'ollama' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'chat-only-model', input: 'hello' }),
    });
    // Falls to provider chain, all fail → 502
    expect(res.status).toBe(502);
  });

  test('bills user when cost > 0 and auth is not router_token', async () => {
    mockGetModel.mockReturnValue({
      name: 'text-embedding-3', provider: 'openrouter', mode: 'embedding' as const,
      max_tokens: 8192, max_input_tokens: 8192, max_output_tokens: 0,
      input_cost_per_token: 1e-6, output_cost_per_token: 0,
      created: 1700000000,
      supports_reasoning: false, supports_streaming: false, supports_tools: false, supports_json_mode: false,
    });
    mockGetModelProvider.mockReturnValue('openrouter');
    mockCalcModelCost.mockReturnValue(0.001);

    const mockProvider = {
      name: 'openrouter',
      embed: vi.fn().mockResolvedValue({
        success: true,
        data: {
          data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2] }],
          usage: { prompt_tokens: 1000, total_tokens: 1000 },
        },
        latency_ms: 100,
      }),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'openrouter' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer sk-test' },
      body: JSON.stringify({ model: 'text-embedding-3', input: 'hello' }),
    });
    expect(res.status).toBe(200);

    // Verify billing query was attempted
    const { pgPool } = await import('../../src/db/pool.js');
    expect(pgPool.query).toHaveBeenCalled();
  });
});
