import { describe, test, expect, beforeEach, vi } from 'vitest';

// Mock fs before importing the module
const mockFiles: Record<string, string> = {
  'models.json': JSON.stringify({
    'deepseek-v4-pro': {
      name: 'DeepSeek V4 Pro',
      provider: 'cf-aigw',
      mode: 'chat',
      max_tokens: 128000,
      max_input_tokens: 96000,
      max_output_tokens: 32000,
      input_cost_per_token: 4e-7,
      output_cost_per_token: 1.1e-6,
      supports_reasoning: true,
      supports_streaming: true,
      supports_tools: true,
      supports_json_mode: true,
      created: 1700000000,
    },
    'deepseek-v4-flash': {
      name: 'DeepSeek V4 Flash',
      provider: 'cf-aigw',
      mode: 'chat',
      max_tokens: 128000,
      max_input_tokens: 96000,
      max_output_tokens: 32000,
      input_cost_per_token: 2e-7,
      output_cost_per_token: 5.5e-7,
      supports_reasoning: false,
      supports_streaming: true,
      supports_tools: true,
      supports_json_mode: true,
      created: 1700000001,
    },
    'openrouter/anthropic/claude-sonnet-4-6': {
      name: 'Anthropic: Claude Sonnet 4.6',
      provider: 'openrouter',
      mode: 'chat',
      max_tokens: 200000,
      max_input_tokens: 200000,
      max_output_tokens: 32000,
      input_cost_per_token: 3e-6,
      output_cost_per_token: 1.5e-5,
      supports_reasoning: false,
      supports_streaming: true,
      supports_tools: true,
      supports_json_mode: true,
      created: 1700000002,
    },
  }),
  'models-disabled.json': JSON.stringify({ disabled_models: [], disabled_providers: [] }),
};

const readFileSync = vi.fn((path: string, _encoding: string) => {
  for (const [file, content] of Object.entries(mockFiles)) {
    if (path.endsWith(file)) return content;
  }
  throw new Error(`ENOENT: ${path}`);
});

const writeFileSync = vi.fn((path: string, data: string) => {
  for (const file of Object.keys(mockFiles)) {
    if (path.endsWith(file)) {
      mockFiles[file] = data;
      return;
    }
  }
});

vi.mock('node:fs', () => ({
  readFileSync,
  writeFileSync,
}));

// Clear the module cache so our mock takes effect
let mod: typeof import('../../src/lib/model-registry.js');
beforeEach(async () => {
  // Reset disabled state
  mockFiles['models-disabled.json'] = JSON.stringify({ disabled_models: [], disabled_providers: [] });
  // Need to re-import to clear the module-level registry cache
  mod = await import('../../src/lib/model-registry.js');
  mod.reloadModelRegistry();
});

describe('getModelRegistry', () => {
  test('returns all models from models.json', () => {
    const reg = mod.getModelRegistry();
    expect(Object.keys(reg)).toHaveLength(3);
    expect(reg['deepseek-v4-pro']).toBeDefined();
  });

  test('returns empty object when readFileSync throws', () => {
    const saved = mockFiles['models.json'];
    delete mockFiles['models.json'];
    mod.reloadModelRegistry();
    const reg = mod.getModelRegistry();
    expect(reg).toEqual({});
    // Restore for subsequent tests
    mockFiles['models.json'] = saved;
    mod.reloadModelRegistry();
  });

  test('returns cached registry on second call', () => {
    const callsBefore = readFileSync.mock.calls.filter(
      (c: string[]) => (c[0] as string).endsWith('models.json'),
    ).length;
    mod.getModelRegistry();
    mod.getModelRegistry();
    // readFileSync should only be called once more due to caching
    const callsAfter = readFileSync.mock.calls.filter(
      (c: string[]) => (c[0] as string).endsWith('models.json'),
    ).length;
    expect(callsAfter).toBe(callsBefore + 1);
  });
});

describe('getModel', () => {
  test('returns model spec for valid model id', () => {
    const m = mod.getModel('deepseek-v4-pro');
    expect(m).toBeDefined();
    expect(m!.name).toBe('DeepSeek V4 Pro');
    expect(m!.provider).toBe('cf-aigw');
  });

  test('returns undefined for unknown model', () => {
    expect(mod.getModel('nonexistent')).toBeUndefined();
  });

  test('returns undefined for disabled model', () => {
    mod.disableModels(['deepseek-v4-pro']);
    expect(mod.getModel('deepseek-v4-pro')).toBeUndefined();
  });

  test('returns undefined for model whose provider is disabled', () => {
    mod.disableProviders(['cf-aigw']);
    expect(mod.getModel('deepseek-v4-pro')).toBeUndefined();
    expect(mod.getModel('deepseek-v4-flash')).toBeUndefined();
  });

  test('openrouter models still work when cf-aigw is disabled', () => {
    mod.disableProviders(['cf-aigw']);
    const m = mod.getModel('openrouter/anthropic/claude-sonnet-4-6');
    expect(m).toBeDefined();
  });
});

describe('getModelList', () => {
  test('returns all non-disabled model IDs', () => {
    const list = mod.getModelList();
    expect(list).toHaveLength(3);
    expect(list.map(m => m.id)).toContain('deepseek-v4-pro');
  });

  test('excludes disabled models', () => {
    mod.disableModels(['deepseek-v4-pro']);
    const list = mod.getModelList();
    expect(list).toHaveLength(2);
    expect(list.map(m => m.id)).not.toContain('deepseek-v4-pro');
  });

  test('excludes models from disabled providers', () => {
    mod.disableProviders(['cf-aigw']);
    const list = mod.getModelList();
    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe('openrouter/anthropic/claude-sonnet-4-6');
  });
});

describe('getModelsByProvider', () => {
  test('returns all models for a given provider', () => {
    const models = mod.getModelsByProvider('cf-aigw');
    expect(models).toHaveLength(2);
  });

  test('returns empty array for disabled provider', () => {
    mod.disableProviders(['cf-aigw']);
    expect(mod.getModelsByProvider('cf-aigw')).toEqual([]);
  });

  test('excludes individually disabled models', () => {
    mod.disableModels(['deepseek-v4-pro']);
    const models = mod.getModelsByProvider('cf-aigw');
    expect(models).toHaveLength(1);
    expect(models[0]!.name).toBe('DeepSeek V4 Flash');
  });
});

describe('calcModelCost', () => {
  test('calculates cost correctly', () => {
    const cost = mod.calcModelCost('deepseek-v4-pro', 1000, 500);
    // 1000 * 4e-7 + 500 * 1.1e-6 = 0.0004 + 0.00055 = 0.00095
    expect(cost).toBeCloseTo(0.00095, 10);
  });

  test('returns 0 for unknown model', () => {
    expect(mod.calcModelCost('unknown', 1000, 500)).toBe(0);
  });

  test('returns 0 for disabled model', () => {
    mod.disableModels(['deepseek-v4-pro']);
    expect(mod.calcModelCost('deepseek-v4-pro', 1000, 500)).toBe(0);
  });

  test('zero tokens = zero cost', () => {
    expect(mod.calcModelCost('deepseek-v4-pro', 0, 0)).toBe(0);
  });
});

describe('getModelProvider', () => {
  test('returns provider name for valid model', () => {
    expect(mod.getModelProvider('deepseek-v4-pro')).toBe('cf-aigw');
  });

  test('returns undefined for unknown model', () => {
    expect(mod.getModelProvider('unknown')).toBeUndefined();
  });

  test('returns undefined for disabled model', () => {
    mod.disableModels(['deepseek-v4-pro']);
    expect(mod.getModelProvider('deepseek-v4-pro')).toBeUndefined();
  });
});

describe('disableModels / enableModels', () => {
  test('disableModels returns disabled and already arrays', () => {
    const result = mod.disableModels(['deepseek-v4-pro', 'nonexistent']);
    expect(result.disabled).toContain('deepseek-v4-pro');
    expect(result.disabled).toContain('nonexistent');
    expect(result.already).toEqual([]);
  });

  test('disableModels detects already disabled', () => {
    mod.disableModels(['deepseek-v4-pro']);
    const result = mod.disableModels(['deepseek-v4-pro']);
    expect(result.already).toContain('deepseek-v4-pro');
    expect(result.disabled).toEqual([]);
  });

  test('enableModels restores disabled models', () => {
    mod.disableModels(['deepseek-v4-pro']);
    expect(mod.isModelDisabled('deepseek-v4-pro')).toBe(true);

    const result = mod.enableModels(['deepseek-v4-pro']);
    expect(result.enabled).toContain('deepseek-v4-pro');
    expect(mod.isModelDisabled('deepseek-v4-pro')).toBe(false);
  });

  test('enableModels detects not-disabled models', () => {
    const result = mod.enableModels(['deepseek-v4-pro']);
    expect(result.wasNotDisabled).toContain('deepseek-v4-pro');
  });
});

describe('disableProviders / enableProviders', () => {
  test('disableProviders persists to file', () => {
    const result = mod.disableProviders(['cf-aigw']);
    expect(result.disabled).toContain('cf-aigw');
    expect(mod.isProviderDisabled('cf-aigw')).toBe(true);
  });

  test('disableProviders detects already disabled', () => {
    mod.disableProviders(['cf-aigw']);
    const result = mod.disableProviders(['cf-aigw']);
    expect(result.already).toContain('cf-aigw');
  });

  test('enableProviders restores disabled providers', () => {
    mod.disableProviders(['cf-aigw']);
    const result = mod.enableProviders(['cf-aigw']);
    expect(result.enabled).toContain('cf-aigw');
    expect(mod.isProviderDisabled('cf-aigw')).toBe(false);
  });

  test('enableProviders identifies wasNotDisabled for non-disabled providers', () => {
    const result = mod.enableProviders(['cf-aigw', 'nonexistent']);
    expect(result.wasNotDisabled).toContain('cf-aigw');
    expect(result.wasNotDisabled).toContain('nonexistent');
    expect(result.enabled).toEqual([]);
  });
});

describe('getDisabledState', () => {
  test('returns current disabled state', () => {
    mod.disableModels(['deepseek-v4-pro']);
    mod.disableProviders(['openrouter']);
    const state = mod.getDisabledState();
    expect(state.disabled_models).toContain('deepseek-v4-pro');
    expect(state.disabled_providers).toContain('openrouter');
  });
});

describe('reloadModelRegistry', () => {
  test('forces re-read from disk', () => {
    mod.getModelRegistry();
    const callsBefore = readFileSync.mock.calls.filter(
      (c: string[]) => (c[0] as string).endsWith('models.json'),
    ).length;
    mod.reloadModelRegistry();
    mod.getModelRegistry();
    const callsAfter = readFileSync.mock.calls.filter(
      (c: string[]) => (c[0] as string).endsWith('models.json'),
    ).length;
    expect(callsAfter).toBeGreaterThan(callsBefore);
  });
});
