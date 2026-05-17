import { describe, test, expect, vi } from 'vitest';
import { normModel, normalizeMessages, makeAnthropicResponse, resolveAnthropicModel } from '../../src/routes/anthropic.js';

// Mock model-registry — vi.mock hoisted to top
vi.mock('../../src/lib/model-registry.js', () => {
  const registry: Record<string, {
    name: string;
    provider: string;
    mode: string;
    max_tokens: number;
    max_input_tokens: number;
    max_output_tokens: number;
    input_cost_per_token: number;
    output_cost_per_token: number;
    supports_reasoning: boolean;
    supports_streaming: boolean;
    supports_tools: boolean;
    supports_json_mode: boolean;
  }> = {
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
    },
    'anthropic/claude-sonnet-4-6': {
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
    },
    'anthropic/claude-opus-4-7': {
      name: 'Anthropic: Claude Opus 4.7',
      provider: 'openrouter',
      mode: 'chat',
      max_tokens: 200000,
      max_input_tokens: 200000,
      max_output_tokens: 32000,
      input_cost_per_token: 1.5e-5,
      output_cost_per_token: 7.5e-5,
      supports_reasoning: false,
      supports_streaming: true,
      supports_tools: true,
      supports_json_mode: true,
    },
    // Model WITHOUT a provider — should be deprioritized
    'anthropic/claude-haiku-4-5': {
      name: 'Anthropic: Claude Haiku 4.5',
      provider: '',
      mode: 'chat',
      max_tokens: 200000,
      max_input_tokens: 200000,
      max_output_tokens: 32000,
      input_cost_per_token: 8e-7,
      output_cost_per_token: 4e-6,
      supports_reasoning: false,
      supports_streaming: true,
      supports_tools: true,
      supports_json_mode: true,
    },
  };

  return {
    getModelRegistry: () => registry,
    getModelProvider: (modelId: string) => registry[modelId]?.provider || undefined,
    getModel: (modelId: string) => registry[modelId],
    isModelDisabled: () => false,
    isProviderDisabled: () => false,
    calcModelCost: () => 0,
  };
});

describe('normModel', () => {
  test('converts dot to dash in version suffix', () => {
    expect(normModel('claude-sonnet-4.6')).toBe('claude-sonnet-4-6');
  });

  test('leaves dash version unchanged', () => {
    expect(normModel('claude-sonnet-4-6')).toBe('claude-sonnet-4-6');
  });

  test('leaves model without version unchanged', () => {
    expect(normModel('claude-opus')).toBe('claude-opus');
  });

  test('handles multiple dot-segments', () => {
    // Only the last .number is converted
    expect(normModel('claude-3.5-sonnet-4.6')).toBe('claude-3.5-sonnet-4-6');
  });

  test('does not convert dots mid-name', () => {
    expect(normModel('google/gemini-2.5-flash')).toBe('google/gemini-2.5-flash');
  });
});

describe('normalizeMessages', () => {
  test('extracts string content as-is', () => {
    const result = normalizeMessages([
      { role: 'user', content: 'Hello!' },
    ]);
    expect(result).toEqual([{ role: 'user', content: 'Hello!' }]);
  });

  test('extracts text from content blocks array', () => {
    const result = normalizeMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is 2+2?' },
        ],
      },
    ]);
    expect(result).toEqual([{ role: 'user', content: 'What is 2+2?' }]);
  });

  test('concatenates multiple text blocks', () => {
    const result = normalizeMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Part A. ' },
          { type: 'text', text: 'Part B.' },
        ],
      },
    ]);
    expect(result).toEqual([{ role: 'user', content: 'Part A. Part B.' }]);
  });

  test('skips non-text blocks and blocks without text', () => {
    const result = normalizeMessages([
      {
        role: 'user',
        content: [
          { type: 'image', text: 'ignored' },
          { type: 'text' },
          { type: 'text', text: 'Visible text' },
        ],
      },
    ]);
    expect(result).toEqual([{ role: 'user', content: 'Visible text' }]);
  });

  test('handles empty content array', () => {
    const result = normalizeMessages([
      { role: 'assistant', content: [] },
    ]);
    expect(result).toEqual([{ role: 'assistant', content: '' }]);
  });

  test('preserves role for all message types', () => {
    const result = normalizeMessages([
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
    ]);
    expect(result).toHaveLength(3);
    expect(result.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
  });
});

describe('makeAnthropicResponse', () => {
  const internal = {
    content: 'Hello from Claude!',
    model: 'claude-sonnet-4-6',
    usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
  };

  test('produces valid Anthropic message shape', () => {
    const resp = makeAnthropicResponse(internal, 'claude-sonnet-4-6');
    expect(resp.id).toMatch(/^msg_\d+$/);
    expect(resp.type).toBe('message');
    expect(resp.role).toBe('assistant');
    expect(resp.model).toBe('claude-sonnet-4-6');
    expect(resp.stop_reason).toBe('end_turn');
    expect(resp.stop_sequence).toBeNull();
  });

  test('wraps content in Anthropic content block array', () => {
    const resp = makeAnthropicResponse(internal, 'claude-sonnet-4-6');
    expect(resp.content).toEqual([{ type: 'text', text: 'Hello from Claude!' }]);
  });

  test('maps usage tokens correctly', () => {
    const resp = makeAnthropicResponse(internal, 'claude-sonnet-4-6');
    expect(resp.usage).toEqual({
      input_tokens: 10,
      output_tokens: 20,
    });
  });

  test('uses original model name (not resolved internal model)', () => {
    const resp = makeAnthropicResponse(
      { ...internal, model: 'deepseek-v4-pro' },
      'anthropic/claude-sonnet-4-6',
    );
    // model field should be the original model the user requested, not internal
    expect(resp.model).toBe('anthropic/claude-sonnet-4-6');
  });
});

describe('resolveAnthropicModel', () => {
  test('direct match with provider returns the model id', () => {
    expect(resolveAnthropicModel('deepseek-v4-pro')).toBe('deepseek-v4-pro');
  });

  test('anthropic/ prefix match returns full id', () => {
    expect(resolveAnthropicModel('claude-sonnet-4-6')).toBe('anthropic/claude-sonnet-4-6');
  });

  test('dot-version normalization (claude-sonnet-4.6 → claude-sonnet-4-6)', () => {
    expect(resolveAnthropicModel('claude-sonnet-4.6')).toBe('anthropic/claude-sonnet-4-6');
  });

  test('dot-version normalization (claude-opus-4.7 → claude-opus-4-7)', () => {
    expect(resolveAnthropicModel('claude-opus-4.7')).toBe('anthropic/claude-opus-4-7');
  });

  test('returns null for unknown model', () => {
    expect(resolveAnthropicModel('nonexistent-model')).toBeNull();
  });

  test('returns model from fuzzy match even when provider is empty', () => {
    // claude-haiku-4.5 exists in mock registry as 'anthropic/claude-haiku-4-5' with provider=""
    // Since it's the only match, it's returned despite no provider
    const result = resolveAnthropicModel('claude-haiku-4.5');
    expect(result).toBe('anthropic/claude-haiku-4-5');
  });

  test('returns null when no model with a provider matches', () => {
    expect(resolveAnthropicModel('nonexistent-claude')).toBeNull();
  });
});
