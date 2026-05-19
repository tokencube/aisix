import { describe, test, expect, beforeEach, vi } from 'vitest';

const modelCfg = vi.hoisted(() => ({ mode: 'router' as string }));

vi.mock('../../src/lib/model-registry.js', () => ({
  getModelRegistry: vi.fn().mockReturnValue({}),
  getModel: vi.fn().mockReturnValue(undefined),
}));

vi.mock('../../src/providers/registry.js', () => ({
  getProvider: vi.fn().mockReturnValue(undefined),
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../../src/config.js', () => ({ config: modelCfg }));

import { Hono } from 'hono';
import type { getModelRegistry as GMR, getModel as GM } from '../../src/lib/model-registry.js';
import type { getProvider as GP } from '../../src/providers/registry.js';

let modelRoutes: ReturnType<typeof import('../../src/routes/models.js')['modelRoutes']>;
let mockGetModelRegistry: ReturnType<typeof vi.fn>;
let mockGetModel: ReturnType<typeof vi.fn>;
let mockGetProvider: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();

  const registry = await import('../../src/lib/model-registry.js');
  mockGetModelRegistry = registry.getModelRegistry as ReturnType<typeof vi.fn>;
  mockGetModel = registry.getModel as ReturnType<typeof vi.fn>;

  const prov = await import('../../src/providers/registry.js');
  mockGetProvider = prov.getProvider as ReturnType<typeof vi.fn>;

  const routes = await import('../../src/routes/models.js');
  modelRoutes = routes.modelRoutes;

  mockGetModelRegistry.mockReturnValue({});
  mockGetModel.mockReturnValue(undefined);
  mockGetProvider.mockReturnValue(undefined);
  modelCfg.mode = 'router';
});

function createTestApp() {
  const app = new Hono();
  app.route('/', modelRoutes);
  return app;
}

const sampleSpec = {
  name: 'Test Model',
  provider: 'cf-aigw',
  mode: 'chat' as const,
  max_tokens: 128000,
  max_input_tokens: 96000,
  max_output_tokens: 32000,
  input_cost_per_token: 1e-6,
  output_cost_per_token: 2e-6,
  supports_reasoning: true,
  supports_streaming: true,
  supports_tools: true,
  supports_json_mode: true,
  created: 1700000000,
  litellm_provider: 'deepseek',
  display_name: 'Test Model Display',
  input_modalities: ['text'],
  output_modalities: ['text'],
};

describe('GET /models', () => {
  test('returns model list from registry', async () => {
    mockGetModelRegistry.mockReturnValue({
      'test-model': sampleSpec,
      'test-model-2': { ...sampleSpec, name: 'Test Model 2', supports_reasoning: false },
    });

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.object).toBe('list');
    expect(body.data).toHaveLength(2);
    expect(body.data[0].id).toBe('test-model');
    expect(body.data[0].capabilities.supports_reasoning).toBe(true);
    expect(body.data[1].capabilities.supports_reasoning).toBe(false);
  });

  test('returns empty list when registry is empty and no live providers', async () => {
    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toEqual([]);
  });

  test('includes pricing with 8 decimal places', async () => {
    mockGetModelRegistry.mockReturnValue({ 'test-model': sampleSpec });

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data[0].pricing.prompt).toBe('0.00000100');
    expect(body.data[0].pricing.completion).toBe('0.00000200');
  });

  test('enriches with live models from providers', async () => {
    mockGetModelRegistry.mockReturnValue({});
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([
        {
          id: 'live-model-1',
          name: 'Live Model 1',
          created: 1700000000,
          owned_by: 'provider-x',
          description: 'A live model',
          context_length: 8192,
          capabilities: { supports_streaming: true },
          pricing: { prompt: '0.00000100', completion: '0.00000200' },
          top_provider: { context_length: 8192, max_completion_tokens: 4096 },
        },
        {
          id: 'live-model-2',
          name: 'Live Model 2',
          created: 1700000001,
          owned_by: 'provider-y',
          context_length: 16384,
          architecture: { modality: 'text+image->text', input_modalities: ['text', 'image'], output_modalities: ['text'] },
          capabilities: {},
          // No pricing and no top_provider — tests false branches
        },
      ]),
    };
    // Only return mock for cf-aigw; other providers return undefined (skipped)
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    const liveModels = body.data.filter((m: any) => m.id.startsWith('live-model-'));
    expect(liveModels).toHaveLength(2);
    const m2 = body.data.find((m: any) => m.id === 'live-model-2');
    expect(m2.architecture.modality).toBe('text+image->text');
    expect(m2.pricing.prompt).toBe('0');
    expect(m2.pricing.completion).toBe('0');
  });

  test('still returns registry models when provider.listModels fails', async () => {
    mockGetModelRegistry.mockReturnValue({ 'test-model': sampleSpec });
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockRejectedValue(new Error('upstream down')),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe('test-model');
  });

  test('caches model list and returns cached on second request', async () => {
    mockGetModelRegistry.mockReturnValue({ 'test-model': sampleSpec });

    const app = createTestApp();
    const res1 = await app.request('/models');
    expect(res1.status).toBe(200);

    const res2 = await app.request('/models');
    expect(res2.status).toBe(200);
    expect(mockGetModelRegistry).toHaveBeenCalledTimes(1);
  });

  test('uses || fallbacks for falsy model fields (price=0, no created, no litellm_provider, no display_name)', async () => {
    mockGetModelRegistry.mockReturnValue({
      'bare-model': {
        name: 'Bare Model',
        provider: 'cf-aigw',
        mode: 'chat' as const,
        max_tokens: 4096,
        max_input_tokens: 4096,
        max_output_tokens: 4096,
        input_cost_per_token: 0,
        output_cost_per_token: 0,
        created: 0,
        supports_reasoning: false,
        supports_streaming: false,
        supports_tools: false,
        supports_json_mode: false,
      },
    });

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    const m = body.data[0];
    expect(m.id).toBe('bare-model');
    expect(m.name).toBe('bare-model'); // display_name falsy → falls back to id
    expect(m.owned_by).toBe('CF AI Gateway'); // litellm_provider falsy → falls back to provider → display name
    expect(m.created).toBe(0);
    expect(m.pricing.prompt).toBe('0.00000000');
    expect(m.pricing.completion).toBe('0.00000000');
    expect(m.capabilities.supports_vision).toBe(false);
    expect(m.capabilities.supports_function_calling).toBe(false);
  });

  test('includes parallel_tool_calls and cache cost params when configured', async () => {
    mockGetModelRegistry.mockReturnValue({
      'full-model': {
        ...sampleSpec,
        supports_parallel_function_calling: true,
        cache_read_input_token_cost: 0.5e-6,
        cache_creation_input_token_cost: 1.5e-6,
      },
    });

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data[0].supported_parameters).toContain('parallel_tool_calls');
    expect(body.data[0].pricing.input_cache_read).toBe('0.00000050');
    expect(body.data[0].pricing.input_cache_write).toBe('0.00000150');
  });
});

describe('GET /models (passthrough mode)', () => {
  test('enriches live upstream models into full catalog in passthrough mode', async () => {
    modelCfg.mode = 'passthrough';
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([
        { id: 'upstream-model', name: 'Upstream Model', created: 1, owned_by: 'cf' },
      ]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.object).toBe('list');
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe('upstream-model');
    expect(body.data[0].object).toBe('model');
    expect(body.data[0].owned_by).toBe('Cf');
  });

  test('falls through to registry when upstream returns empty list', async () => {
    modelCfg.mode = 'passthrough';
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );
    mockGetModelRegistry.mockReturnValue({ 'test-model': sampleSpec });

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe('test-model');
  });

  test('falls through to registry when cf-aigw unavailable in passthrough mode', async () => {
    modelCfg.mode = 'passthrough';
    mockGetModelRegistry.mockReturnValue({ 'test-model': sampleSpec });

    const app = createTestApp();
    const res = await app.request('/models');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe('test-model');
  });
});

describe('GET /models/:id (from registry)', () => {
  test('returns model detail from registry', async () => {
    mockGetModel.mockReturnValue(sampleSpec);

    const app = createTestApp();
    const res = await app.request('/models/test-model');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.id).toBe('test-model');
    expect(body.object).toBe('model');
    expect(body.capabilities.supports_reasoning).toBe(true);
  });

  test('returns 404 for unknown model', async () => {
    const app = createTestApp();
    const res = await app.request('/models/nonexistent');
    expect(res.status).toBe(404);

    const body = await res.json();
    expect(body.error.code).toBe(404);
  });

  test('uses || fallbacks in makeModelDetail for falsy fields', async () => {
    mockGetModel.mockReturnValue({
      name: 'Minimal Model',
      provider: 'openrouter',
      mode: 'chat' as const,
      max_tokens: 8192,
      max_input_tokens: 8192,
      max_output_tokens: 4096,
      input_cost_per_token: 0,
      output_cost_per_token: 0,
      created: 0,
      supports_reasoning: false,
      supports_streaming: false,
      supports_tools: false,
      supports_json_mode: false,
    });

    const app = createTestApp();
    const res = await app.request('/models/minimal');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.id).toBe('minimal');
    expect(body.name).toBe('minimal'); // display_name falsy → falls back to id
    expect(body.owned_by).toBe('openrouter'); // litellm_provider falsy → falls back to provider
    expect(body.created).toBe(0);
    expect(body.pricing.prompt).toBe('0.00000000');
    expect(body.pricing.completion).toBe('0.00000000');
    expect(body.capabilities.supports_vision).toBe(false);
    expect(body.capabilities.supports_function_calling).toBe(false);
  });

  test('returns 400 for empty model ID', async () => {
    const app = createTestApp();
    const res = await app.request('/models/');
    expect(res.status).toBe(400);
  });
});

describe('GET /models/* on-demand provider query', () => {
  test('returns model found via on-demand provider query', async () => {
    const liveModel = {
      id: 'provider-only-model',
      name: 'Provider Only Model',
      created: 1700000000,
      owned_by: 'cf-aigw',
      description: 'Only available via provider',
      context_length: 8192,
      architecture: { modality: 'text->text', input_modalities: ['text'], output_modalities: ['text'] },
      capabilities: { supports_streaming: true },
      pricing: { prompt: '0.00000100', completion: '0.00000200' },
      top_provider: { context_length: 8192, max_completion_tokens: 4096 },
    };
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([liveModel]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models/provider-only-model');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.id).toBe('provider-only-model');
    expect(body.object).toBe('model');
  });

  test('returns 404 when model not found in any provider', async () => {
    const otherModel = {
      id: 'some-other-model',
      name: 'Some Other Model',
      created: 1700000000,
      owned_by: 'cf-aigw',
      context_length: 4096,
      capabilities: {},
      pricing: { prompt: '0', completion: '0' },
      top_provider: { context_length: 4096, max_completion_tokens: 4096 },
    };
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([otherModel]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models/not-in-any-provider');
    expect(res.status).toBe(404);

    const body = await res.json();
    expect(body.error.code).toBe(404);
  });

  test('returns model from liveModelCache populated by list endpoint', async () => {
    const liveModel = {
      id: 'cached-live-model',
      name: 'Cached Live Model',
      created: 1700000000,
      owned_by: 'provider-x',
      description: 'A cached live model',
      context_length: 8192,
      capabilities: { supports_streaming: true },
      pricing: { prompt: '0.00000100', completion: '0.00000200' },
      top_provider: { context_length: 8192, max_completion_tokens: 4096 },
    };
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([liveModel]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    // Populate liveModelCache via the list endpoint
    await app.request('/models');

    // Now query via wildcard — should hit liveModelCache
    const res = await app.request('/models/cached-live-model');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.id).toBe('cached-live-model');
    expect(body.object).toBe('model');
  });

  test('on-demand model without pricing or top_provider gets defaults', async () => {
    const bareModel = {
      id: 'bare-model',
      name: 'Bare Model',
      created: 1700000000,
      owned_by: 'cf-aigw',
      context_length: 4096,
      capabilities: {},
    };
    const mockProvider = {
      name: 'cf-aigw',
      listModels: vi.fn().mockResolvedValue([bareModel]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'cf-aigw' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models/bare-model');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.pricing.prompt).toBe('0');
    expect(body.pricing.completion).toBe('0');
    expect(body.top_provider.context_length).toBe(4096);
    expect(body.top_provider.max_completion_tokens).toBe(4096);
  });

  test('handles multi-segment model IDs like openai/gpt-4.1', async () => {
    const multiSegModel = {
      id: 'openai/gpt-4.1',
      name: 'GPT-4.1',
      created: 1710000000,
      owned_by: 'openai',
      description: 'Multi-segment model',
      context_length: 128000,
      capabilities: { supports_streaming: true },
      pricing: { prompt: '0.00000500', completion: '0.00001500' },
      top_provider: { context_length: 128000, max_completion_tokens: 16384 },
    };
    const mockProvider = {
      name: 'openrouter',
      listModels: vi.fn().mockResolvedValue([multiSegModel]),
    };
    mockGetProvider.mockImplementation((name: string) =>
      name === 'openrouter' ? mockProvider : undefined,
    );

    const app = createTestApp();
    const res = await app.request('/models/openai/gpt-4.1');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.id).toBe('openai/gpt-4.1');
  });
});
