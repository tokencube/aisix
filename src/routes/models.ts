import { Hono } from 'hono';
import { config } from '../config.js';
import { getModelRegistry, getModel } from '../lib/model-registry.js';
import { getProvider } from '../providers/registry.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';

export const modelRoutes = new Hono();

interface ModelEntry {
  id: string;
  object: string;
  created: number;
  owned_by: string;
  provider?: string;
  name?: string;
  canonical_slug?: string;
  context_length?: number;
  capabilities?: {
    supports_reasoning?: boolean;
    supports_streaming?: boolean;
    supports_function_calling?: boolean;
    supports_json_mode?: boolean;
    supports_vision?: boolean;
  };
  architecture?: {
    modality: string;
    input_modalities: string[];
    output_modalities: string[];
    tokenizer?: string;
  };
  pricing?: {
    prompt: string;
    completion: string;
    per_call?: string;
    image?: string;
    audio?: string;
    web_search?: string;
    internal_reasoning?: string;
    input_cache_read?: string;
    input_cache_write?: string;
  };
  top_provider?: {
    context_length: number;
    max_completion_tokens: number;
    is_moderated: boolean;
  };
  per_request_limits?: { max_tokens?: number; max_prompt_tokens?: number } | null;
  supported_parameters?: string[];
  default_parameters?: {
    temperature: number | null;
    top_p: number | null;
    top_k: number | null;
    frequency_penalty: number | null;
    presence_penalty: number | null;
    repetition_penalty: number | null;
  };
  knowledge_cutoff?: string | null;
  supported_voices?: null;
  expiration_date?: null;
  links?: { details: string };
  description?: string;
}

function normalizeCapabilities(raw: unknown): ModelEntry['capabilities'] {
  if (!raw || typeof raw !== 'object') return {};
  // Already object format — return as-is (filtering to known keys)
  if (!Array.isArray(raw)) {
    const caps = raw as Record<string, unknown>;
    return {
      supports_reasoning: !!caps.supports_reasoning,
      supports_streaming: caps.supports_streaming !== false,
      supports_function_calling: !!(caps.supports_function_calling || caps.supports_tools),
      supports_json_mode: !!caps.supports_json_mode,
      supports_vision: !!caps.supports_vision,
    };
  }
  // Array format: ["reasoning", "tools", "json_mode", "streaming"]
  const set = new Set((raw as string[]).map(s => s.toLowerCase()));
  return {
    supports_reasoning: set.has('reasoning'),
    supports_streaming: set.has('streaming'),
    supports_function_calling: set.has('tools') || set.has('function_calling'),
    supports_json_mode: set.has('json_mode') || set.has('json'),
    supports_vision: set.has('vision'),
  };
}

const PROVIDER_DISPLAY: Record<string, string> = {
  'cf-aigw': 'CF AI Gateway',
  openai: 'OpenAI',
  xai: 'xAI',
  ai21: 'AI21',
  deepinfra: 'DeepInfra',
  azure_ai: 'Azure AI',
};

function toProviderDisplayName(raw: string): string {
  if (PROVIDER_DISPLAY[raw]) return PROVIDER_DISPLAY[raw];
  return raw
    .split(/[_-]/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

let cachedModels: { object: string; data: ModelEntry[] } | null = null;
let cacheTs = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

async function setRateLimitHeaders(c: any, limit = 5000) {
  const redis = getRedis();
  const rlKey = `rl:models:${new Date().toISOString().slice(0, 10)}`;
  const count = redis ? await redis.incr(rlKey) : 0;
  if (count === 1 && redis) await redis.expire(rlKey, 86400);
  const remaining = Math.max(0, limit - count);
  const resetAt = Math.floor(Date.now() / 1000) + 86400 - (Date.now() % 86400000) / 1000;
  c.res.headers.set('X-RateLimit-Limit', String(limit));
  c.res.headers.set('X-RateLimit-Remaining', String(remaining));
  c.res.headers.set('X-RateLimit-Reset', String(Math.floor(resetAt)));
}

function filterBySearch(models: ModelEntry[], q: string): ModelEntry[] {
  const lower = q.toLowerCase();
  return models.filter(m =>
    m.id.toLowerCase().includes(lower) ||
    (m.name?.toLowerCase().includes(lower)) ||
    m.owned_by.toLowerCase().includes(lower) ||
    (m.description?.toLowerCase().includes(lower))
  );
}

modelRoutes.get('/models', async (c) => {
  await setRateLimitHeaders(c);
  c.header('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  const search = c.req.query('search') || '';
  const limit = Math.min(10000, Math.max(1, parseInt(c.req.query('limit') || '100', 10)));
  const offset = Math.max(0, parseInt(c.req.query('offset') || '0', 10));

  if (cachedModels && (Date.now() - cacheTs) < CACHE_TTL_MS) {
    let filtered = search ? filterBySearch(cachedModels.data, search) : cachedModels.data;
    const total = filtered.length;
    filtered = filtered.slice(offset, offset + limit);
    return c.json({ object: 'list', data: filtered, total });
  }

  const registry = getModelRegistry();
  const modelIds = Object.keys(registry);

  // Build model list from static registry
  const models: ModelEntry[] = modelIds.map((id) => {
    const m = registry[id]!;
    const params: string[] = ['max_tokens', 'temperature', 'stop'];
    if (m.supports_tools || m.supports_function_calling) {
      params.push('tools', 'tool_choice');
      if (m.supports_parallel_function_calling) params.push('parallel_tool_calls');
    }
    if (m.supports_json_mode) params.push('response_format');
    if (m.supports_reasoning) params.push('reasoning', 'include_reasoning');
    if (m.supports_streaming) params.push('stream');

    const promptPrice = m.input_cost_per_token || 0;
    const compPrice = m.output_cost_per_token || 0;

    return {
      id,
      object: 'model',
      created: m.created || 0,
      owned_by: toProviderDisplayName(m.litellm_provider || m.provider),
      provider: m.provider,
      name: m.display_name || id,
      canonical_slug: id,
      context_length: m.max_input_tokens,
      architecture: {
        modality: `${(m.input_modalities || ['text']).join('+')}->${(m.output_modalities || ['text']).join('+')}`,
        input_modalities: m.input_modalities || ['text'],
        output_modalities: m.output_modalities || ['text'],
        tokenizer: m.tokenizer,
      },
      capabilities: {
        supports_reasoning: m.supports_reasoning,
        supports_streaming: m.supports_streaming,
        supports_function_calling: m.supports_function_calling || m.supports_tools,
        supports_json_mode: m.supports_json_mode,
        supports_vision: m.supports_vision || false,
      },
      pricing: {
        prompt: promptPrice.toFixed(8),
        completion: compPrice.toFixed(8),
        per_call: '0',
        image: (m.supports_vision ? promptPrice.toFixed(8) : '0'),
        ...(m.audio_cost_per_token ? { audio: m.audio_cost_per_token.toFixed(8) } : {}),
        ...(m.web_search_cost_per_query ? { web_search: m.web_search_cost_per_query.toFixed(8) } : {}),
        ...(m.internal_reasoning_cost_per_token ? { internal_reasoning: m.internal_reasoning_cost_per_token.toFixed(8) } : {}),
        ...(m.cache_read_input_token_cost ? { input_cache_read: m.cache_read_input_token_cost.toFixed(8) } : {}),
        ...(m.cache_creation_input_token_cost ? { input_cache_write: m.cache_creation_input_token_cost.toFixed(8) } : {}),
      },
      top_provider: {
        context_length: m.max_input_tokens,
        max_completion_tokens: m.max_output_tokens,
        is_moderated: false,
      },
      per_request_limits: null,
      supported_parameters: params,
      default_parameters: {
        temperature: null,
        top_p: null,
        top_k: null,
        frequency_penalty: null,
        presence_penalty: null,
        repetition_penalty: null,
      },
      knowledge_cutoff: null,
      supported_voices: null,
      expiration_date: null,
      links: { details: `/v1/models/${encodeURIComponent(id)}` },
      description: m.description,
    };
  });

  // Enrich with live models from each provider
  for (const [name, provider] of [
    ['cf-aigw', getProvider('cf-aigw')],
    ['deepseek', getProvider('deepseek')],
    ['openrouter', getProvider('openrouter')],
  ] as const) {
    if (!provider?.listModels) continue;
    try {
      const live = await provider.listModels();
      for (const lm of live) {
        if (!registry[lm.id]) {
          const entry: ModelEntry = {
            id: lm.id,
            object: 'model',
            created: lm.created || Math.floor(Date.now() / 1000),
            owned_by: toProviderDisplayName(lm.owned_by || name),
            provider: lm.owned_by || name,
            name: lm.name,
            canonical_slug: lm.id,
            description: lm.description,
            context_length: lm.context_length,
            architecture: lm.architecture ? {
              modality: lm.architecture.modality || 'text->text',
              input_modalities: lm.architecture.input_modalities || ['text'],
              output_modalities: lm.architecture.output_modalities || ['text'],
              tokenizer: lm.architecture.tokenizer,
            } : { modality: 'text->text', input_modalities: ['text'], output_modalities: ['text'] },
            capabilities: normalizeCapabilities(lm.capabilities),
            pricing: lm.pricing ? {
              prompt: lm.pricing.prompt || '0',
              completion: lm.pricing.completion || '0',
              per_call: lm.pricing.per_call,
              image: lm.pricing.image,
              audio: lm.pricing.audio,
              web_search: lm.pricing.web_search,
              internal_reasoning: lm.pricing.internal_reasoning,
              input_cache_read: lm.pricing.input_cache_read,
              input_cache_write: lm.pricing.input_cache_write,
            } : { prompt: '0', completion: '0' },
            top_provider: lm.top_provider ? {
              context_length: lm.top_provider.context_length || 4096,
              max_completion_tokens: lm.top_provider.max_completion_tokens || 4096,
              is_moderated: lm.top_provider.is_moderated ?? false,
            } : { context_length: 4096, max_completion_tokens: 4096, is_moderated: false },
            per_request_limits: lm.per_request_limits ?? null,
            supported_parameters: lm.supported_parameters,
            default_parameters: lm.default_parameters ?? {
              temperature: null,
              top_p: null,
              top_k: null,
              frequency_penalty: null,
              presence_penalty: null,
              repetition_penalty: null,
            },
            knowledge_cutoff: lm.knowledge_cutoff ?? null,
            supported_voices: null,
            expiration_date: null,
            links: { details: `/v1/models/${encodeURIComponent(lm.id)}` },
          };
          liveModelCache.set(lm.id, entry);
          if (!registry[lm.id]) {
            models.push(entry);
          }
        }
      }
    } catch { /* skip unreachable provider */ }
  }

  cachedModels = { object: 'list', data: models };
  cacheTs = Date.now();

  if (models.length === 0) {
    logger.warn('models: empty registry + no live models from any provider');
  }

  let filtered = search ? filterBySearch(models, search) : models;
  const total = filtered.length;
  filtered = filtered.slice(offset, offset + limit);
  return c.json({ object: 'list', data: filtered, total });
});

function makeModelDetail(m: NonNullable<ReturnType<typeof getModel>>, modelId: string) {
  const params: string[] = ['max_tokens', 'temperature', 'stop'];
  if (m.supports_tools || m.supports_function_calling) {
    params.push('tools', 'tool_choice');
    if (m.supports_parallel_function_calling) params.push('parallel_tool_calls');
  }
  if (m.supports_json_mode) params.push('response_format');
  if (m.supports_reasoning) params.push('reasoning', 'include_reasoning');
  if (m.supports_streaming) params.push('stream');

  const promptPrice = m.input_cost_per_token || 0;
  const compPrice = m.output_cost_per_token || 0;

  return {
    id: modelId,
    object: 'model' as const,
    created: m.created || 0,
    owned_by: m.litellm_provider || m.provider,
    provider: m.provider,
    name: m.display_name || modelId,
    canonical_slug: modelId,
    context_length: m.max_input_tokens,
    architecture: {
      modality: `${(m.input_modalities || ['text']).join('+')}->${(m.output_modalities || ['text']).join('+')}`,
      input_modalities: m.input_modalities || ['text'],
      output_modalities: m.output_modalities || ['text'],
      tokenizer: m.tokenizer,
    },
    capabilities: {
      supports_reasoning: m.supports_reasoning,
      supports_streaming: m.supports_streaming,
      supports_function_calling: m.supports_function_calling || m.supports_tools,
      supports_json_mode: m.supports_json_mode,
      supports_vision: m.supports_vision || false,
    },
    pricing: {
      prompt: promptPrice.toFixed(8),
      completion: compPrice.toFixed(8),
      ...(m.cache_read_input_token_cost ? { input_cache_read: m.cache_read_input_token_cost.toFixed(8) } : {}),
      ...(m.cache_creation_input_token_cost ? { input_cache_write: m.cache_creation_input_token_cost.toFixed(8) } : {}),
    },
    top_provider: {
      context_length: m.max_input_tokens,
      max_completion_tokens: m.max_output_tokens,
      is_moderated: false,
    },
    per_request_limits: null,
    supported_parameters: params,
    default_parameters: {
      temperature: null,
      top_p: null,
      top_k: null,
      frequency_penalty: null,
      presence_penalty: null,
      repetition_penalty: null,
    },
    knowledge_cutoff: null,
    supported_voices: null,
    expiration_date: null,
    links: { details: `/v1/models/${encodeURIComponent(modelId)}` },
    description: m.description,
  };
}

// Live-model cache: populated during list and on-demand detail lookups.
// Maps model ID → ModelEntry for models discovered from provider listModels().
const liveModelCache = new Map<string, ModelEntry>();

// Wildcard route catches both single-segment (deepseek-v4-pro) and
// multi-segment (openai/gpt-4.1, anthropic/claude-sonnet-4.6) model IDs.
modelRoutes.get('/models/*', async (c) => {
  c.header('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  const prefix = '/models/';
  const modelId = c.req.path.slice(c.req.path.indexOf(prefix) + prefix.length);
  if (!modelId) return c.json({ error: { message: 'Model ID required', code: 400 } }, 400);

  const m = getModel(modelId);
  if (m) return c.json(makeModelDetail(m, modelId));

  // Not in static registry — check live-model cache first
  const cached = liveModelCache.get(modelId);
  if (cached) return c.json(cached);

  // Query providers on-demand for this model
  const providers = [
    getProvider('cf-aigw'),
    getProvider('deepseek'),
    getProvider('openrouter'),
  ].filter(Boolean);

  for (const provider of providers) {
    if (!provider?.listModels) continue;
    try {
      const live = await provider.listModels();
      for (const lm of live) {
        // Cache all live models we discover
        if (!liveModelCache.has(lm.id)) {
          liveModelCache.set(lm.id, {
            id: lm.id,
            object: 'model',
            created: lm.created || Math.floor(Date.now() / 1000),
            owned_by: toProviderDisplayName(lm.owned_by || provider!.name),
            provider: lm.owned_by || provider!.name,
            name: lm.name,
            canonical_slug: lm.id,
            description: lm.description,
            context_length: lm.context_length,
            architecture: lm.architecture ? {
              modality: lm.architecture.modality || 'text->text',
              input_modalities: lm.architecture.input_modalities || ['text'],
              output_modalities: lm.architecture.output_modalities || ['text'],
              tokenizer: lm.architecture.tokenizer,
            } : { modality: 'text->text', input_modalities: ['text'], output_modalities: ['text'] },
            capabilities: normalizeCapabilities(lm.capabilities),
            pricing: lm.pricing ? {
              prompt: lm.pricing.prompt || '0',
              completion: lm.pricing.completion || '0',
              per_call: lm.pricing.per_call,
              image: lm.pricing.image,
              audio: lm.pricing.audio,
              web_search: lm.pricing.web_search,
              internal_reasoning: lm.pricing.internal_reasoning,
              input_cache_read: lm.pricing.input_cache_read,
              input_cache_write: lm.pricing.input_cache_write,
            } : { prompt: '0', completion: '0' },
            top_provider: lm.top_provider ? {
              context_length: lm.top_provider.context_length || 4096,
              max_completion_tokens: lm.top_provider.max_completion_tokens || 4096,
              is_moderated: lm.top_provider.is_moderated ?? false,
            } : { context_length: 4096, max_completion_tokens: 4096, is_moderated: false },
            per_request_limits: lm.per_request_limits ?? null,
            supported_parameters: lm.supported_parameters,
            default_parameters: lm.default_parameters ?? {
              temperature: null,
              top_p: null,
              top_k: null,
              frequency_penalty: null,
              presence_penalty: null,
              repetition_penalty: null,
            },
            knowledge_cutoff: lm.knowledge_cutoff ?? null,
            supported_voices: null,
            expiration_date: null,
            links: { details: `/v1/models/${encodeURIComponent(lm.id)}` },
          });
        }
      }
      if (liveModelCache.has(modelId)) {
        return c.json(liveModelCache.get(modelId)!);
      }
    } catch { /* skip unreachable provider */ }
  }

  return c.json({ error: { message: `Model not found: ${modelId}`, code: 404 } }, 404);
});
