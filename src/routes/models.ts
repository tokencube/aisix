import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry, getModel } from '../lib/model-registry.js';
import { getProvider } from '../providers/registry.js';
import { logger } from '../lib/logger.js';

export const modelRoutes = new Hono();

interface ModelEntry {
  id: string;
  object: string;
  created: number;
  owned_by: string;
  context_length?: number;
  capabilities?: {
    supports_reasoning?: boolean;
    supports_streaming?: boolean;
    supports_function_calling?: boolean;
    supports_json_mode?: boolean;
    supports_vision?: boolean;
  };
  pricing?: {
    prompt: string;
    completion: string;
    per_call?: string;
    image?: string;
  };
  description?: string;
}

let cachedModels: { object: string; data: ModelEntry[] } | null = null;
let cacheTs = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

modelRoutes.get('/models', async (c) => {
  if (config.mode === 'passthrough') {
    const provider = getProvider('cf-aigw');
    if (provider) {
      const upstream = await provider.listModels();
      if (upstream.length > 0) return c.json({ object: 'list', data: upstream });
    }
  }

  if (cachedModels && (Date.now() - cacheTs) < CACHE_TTL_MS) {
    return c.json(cachedModels);
  }

  const registry = getModelRegistry();
  const modelIds = Object.keys(registry);

  // Build model list from static registry
  const models: ModelEntry[] = modelIds.map((id) => {
    const m = registry[id]!;
    return {
      id,
      object: 'model',
      created: 0,
      owned_by: m.litellm_provider || m.provider,
      context_length: m.max_input_tokens,
      capabilities: {
        supports_reasoning: m.supports_reasoning,
        supports_streaming: m.supports_streaming,
        supports_function_calling: m.supports_function_calling || m.supports_tools,
        supports_json_mode: m.supports_json_mode,
        supports_vision: m.supports_vision || false,
      },
      pricing: {
        prompt: (m.input_cost_per_token * 1e6).toFixed(4),
        completion: (m.output_cost_per_token * 1e6).toFixed(4),
        per_call: '0',
        image: (m.supports_vision ? (m.input_cost_per_token * 1e6).toFixed(4) : '0'),
      },
      description: m.description,
    };
  });

  // Enrich with live models from each provider
  for (const [name, provider] of [
    ['cf-aigw', getProvider('cf-aigw')],
    ['deepseek', getProvider('deepseek')],
    ['openrouter', getProvider('openrouter')],
  ] as const) {
    if (!provider) continue;
    try {
      const live = await provider.listModels();
      for (const lm of live) {
        if (!registry[lm.id]) {
          models.push({
            id: lm.id,
            object: 'model',
            created: lm.created || 0,
            owned_by: lm.owned_by || name,
          });
        }
      }
    } catch { /* skip unreachable provider */ }
  }

  cachedModels = { object: 'list', data: models };
  cacheTs = Date.now();

  if (models.length === 0) {
    logger.warn('models: empty registry + no live models from any provider');
  }

  return c.json(cachedModels);
});

modelRoutes.get('/models/:modelId', async (c) => {
  const modelId = c.req.param('modelId');
  const m = getModel(modelId);
  if (!m) return c.json({ error: { message: `Model not found: ${modelId}`, code: 404 } }, 404);

  return c.json({
    id: modelId,
    object: 'model',
    created: 0,
    owned_by: m.litellm_provider || m.provider,
    context_length: m.max_input_tokens,
    capabilities: {
      supports_reasoning: m.supports_reasoning,
      supports_streaming: m.supports_streaming,
      supports_function_calling: m.supports_function_calling || m.supports_tools,
      supports_json_mode: m.supports_json_mode,
      supports_vision: m.supports_vision || false,
    },
    pricing: {
      prompt: (m.input_cost_per_token * 1e6).toFixed(4),
      completion: (m.output_cost_per_token * 1e6).toFixed(4),
    },
    description: m.description,
  });
});
