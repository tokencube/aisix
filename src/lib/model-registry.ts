import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { ProviderWeight } from './load_balancer.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ModelSpec {
  name: string;
  provider: string;
  /** Multiple providers with weights for load balancing. Overrides `provider` when present. */
  providers?: ProviderWeight[];
  litellm_provider?: string;
  /** Human-readable display name (e.g. "DeepSeek: V4 Flash") */
  display_name?: string;
  /** Upstream model ID to use when calling the provider. Defaults to the registry key. */
  upstream_model_id?: string;
  mode: string;
  max_tokens: number;
  max_input_tokens: number;
  max_output_tokens: number;
  input_cost_per_token: number;
  output_cost_per_token: number;
  /** Cache read cost per token (prompt caching) */
  cache_read_input_token_cost?: number;
  /** Cache write cost per token */
  cache_creation_input_token_cost?: number;
  supports_reasoning: boolean;
  supports_streaming: boolean;
  supports_tools: boolean;
  supports_json_mode: boolean;
  supports_function_calling?: boolean;
  supports_vision?: boolean;
  supports_prompt_caching?: boolean;
  supports_web_search?: boolean;
  /** Audio (TTS/STT) cost per token */
  audio_cost_per_token?: number;
  /** Web search cost per query */
  web_search_cost_per_query?: number;
  /** Internal reasoning token cost */
  internal_reasoning_cost_per_token?: number;
  supports_computer_use?: boolean;
  supports_native_streaming?: boolean;
  supports_parallel_function_calling?: boolean;
  description?: string;
  fallback_model?: string;
  /** Epoch timestamp when model was added/created */
  created?: number;
  /** Input modalities: text, image, file, etc. */
  input_modalities?: string[];
  /** Output modalities */
  output_modalities?: string[];
  /** Tokenizer name */
  tokenizer?: string;
}

interface DisabledRegistry {
  disabled_models: string[];
  disabled_providers: string[];
}

let registry: Record<string, ModelSpec> | null = null;

function disabledPath(): string {
  return resolve(__dirname, '../data/models-disabled.json');
}

function loadDisabled(): DisabledRegistry {
  try {
    return JSON.parse(readFileSync(disabledPath(), 'utf-8')) as DisabledRegistry;
  } catch {
    return { disabled_models: [], disabled_providers: [] };
  }
}

function saveDisabled(d: DisabledRegistry): void {
  writeFileSync(disabledPath(), JSON.stringify(d, null, 2) + '\n');
}

export function getModelRegistry(): Record<string, ModelSpec> {
  if (registry) return registry;
  try {
    const path = resolve(__dirname, '../data/models.json');
    registry = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, ModelSpec>;

    // Merge models-custom.json overlay at runtime so custom entries take effect
    // without requiring a sync-models.ts build step.
    try {
      const customPath = resolve(__dirname, '../data/models-custom.json');
      const custom = JSON.parse(readFileSync(customPath, 'utf-8')) as Record<string, Partial<ModelSpec>>;
      for (const [id, override] of Object.entries(custom)) {
        registry[id] = { ...registry[id], ...override } as ModelSpec;
      }
    } catch { /* custom overlay optional */ }

    return registry;
  } catch {
    return {};
  }
}

export function getModel(modelId: string): ModelSpec | undefined {
  const m = getModelRegistry()[modelId];
  if (!m) return undefined;
  if (isModelDisabled(modelId)) return undefined;
  if (isProviderDisabled(m.provider)) return undefined;
  return m;
}

export function getModelList(): { id: string }[] {
  const d = loadDisabled();
  const disabledSet = new Set(d.disabled_models);
  const disabledProviders = new Set(d.disabled_providers);
  return Object.entries(getModelRegistry())
    .filter(([id, m]) => !disabledSet.has(id) && !disabledProviders.has(m.provider))
    .map(([id]) => ({ id }));
}

export function getModelsByProvider(providerName: string): ModelSpec[] {
  if (isProviderDisabled(providerName)) return [];
  const d = loadDisabled();
  const disabledSet = new Set(d.disabled_models);
  return Object.entries(getModelRegistry())
    .filter(([id, m]) => m.provider === providerName && !disabledSet.has(id))
    .map(([_, m]) => m);
}

export function calcModelCost(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const m = getModel(modelId);
  if (!m) return 0;
  return promptTokens * m.input_cost_per_token + completionTokens * m.output_cost_per_token;
}

/** Get the routing provider name for a model. Returns undefined if model or its provider is disabled. */
export function getModelProvider(modelId: string): string | undefined {
  const m = getModelRegistry()[modelId];
  if (!m) return undefined;
  if (isModelDisabled(modelId)) return undefined;
  if (isProviderDisabled(m.provider)) return undefined;
  return m.provider || undefined;
}

/** Get all providers for a model with weights. Falls back to single `provider` with weight=1. */
export function getModelProviders(modelId: string): ProviderWeight[] {
  const m = getModelRegistry()[modelId];
  if (!m || isModelDisabled(modelId)) return [];

  if (m.providers && m.providers.length > 0) {
    return m.providers.filter(p => !isProviderDisabled(p.name));
  }

  if (m.provider && !isProviderDisabled(m.provider)) {
    return [{ name: m.provider, weight: 1 }];
  }

  return [];
}

export interface ModelResolveResult {
  /** Full model ID (e.g. "deepseek/deepseek-chat") if resolved */
  modelId?: string;
  /** Multiple matches found — caller should return 400 with suggestions */
  candidates?: string[];
}

/**
 * Resolve a short model name to its full registry key.
 *
 * OpenRouter auto-resolves "deepseek-chat" → "deepseek/deepseek-chat" by picking the most
 * popular match. We search the registry for models whose last segment (after the final "/")
 * matches the input, plus any exact-registry matches.
 *
 * Returns { modelId } if exactly one match, { candidates } if ambiguous, or {} if none.
 */
export function resolveModelId(shortName: string): ModelResolveResult {
  const reg = getModelRegistry();
  const enabled = getModelList().map(m => m.id);
  const enabledSet = new Set(enabled);

  // 1. Exact match in enabled models — prefer cf/ prefix for bare names
  if (enabledSet.has(shortName)) {
    const cfKey = `cf/${shortName}`;
    if (!shortName.includes('/') && enabledSet.has(cfKey)) {
      return { modelId: cfKey };
    }
    return { modelId: shortName };
  }

  // 2. Fuzzy: match against last segment (after final "/")
  const candidates: string[] = [];
  for (const id of enabled) {
    const lastSegment = id.slice(id.lastIndexOf('/') + 1);
    if (lastSegment === shortName) {
      candidates.push(id);
    }
  }

  if (candidates.length === 1) {
    return { modelId: candidates[0] };
  }
  if (candidates.length > 1) {
    return { candidates };
  }

  // 3. Substring match as fallback (only if no segment match)
  const substr: string[] = [];
  for (const id of enabled) {
    if (id.includes(shortName)) {
      substr.push(id);
    }
  }
  if (substr.length === 1) {
    return { modelId: substr[0] };
  }
  if (substr.length > 1) {
    return { candidates: substr };
  }

  return {};
}

/** Reload registry from disk (for hot-reload / testing) */
export function reloadModelRegistry(): void {
  registry = null;
}

// ── Disabled model/provider management ──

export function isModelDisabled(modelId: string): boolean {
  const d = loadDisabled();
  return d.disabled_models.includes(modelId);
}

export function isProviderDisabled(providerName: string): boolean {
  const d = loadDisabled();
  return d.disabled_providers.includes(providerName);
}

export function getDisabledState(): DisabledRegistry {
  return loadDisabled();
}

export function disableModels(modelIds: string[]): { disabled: string[]; already: string[] } {
  const d = loadDisabled();
  const disabled: string[] = [];
  const already: string[] = [];
  const set = new Set(d.disabled_models);
  for (const id of modelIds) {
    if (set.has(id)) {
      already.push(id);
    } else {
      set.add(id);
      disabled.push(id);
    }
  }
  d.disabled_models = [...set].sort();
  saveDisabled(d);
  return { disabled, already };
}

export function enableModels(modelIds: string[]): { enabled: string[]; wasNotDisabled: string[] } {
  const d = loadDisabled();
  const set = new Set(d.disabled_models);
  const enabled: string[] = [];
  const wasNotDisabled: string[] = [];
  for (const id of modelIds) {
    if (set.has(id)) {
      set.delete(id);
      enabled.push(id);
    } else {
      wasNotDisabled.push(id);
    }
  }
  d.disabled_models = [...set].sort();
  saveDisabled(d);
  return { enabled, wasNotDisabled };
}

export function disableProviders(providerNames: string[]): { disabled: string[]; already: string[] } {
  const d = loadDisabled();
  const disabled: string[] = [];
  const already: string[] = [];
  const set = new Set(d.disabled_providers);
  for (const name of providerNames) {
    if (set.has(name)) {
      already.push(name);
    } else {
      set.add(name);
      disabled.push(name);
    }
  }
  d.disabled_providers = [...set].sort();
  saveDisabled(d);
  return { disabled, already };
}

export function enableProviders(providerNames: string[]): { enabled: string[]; wasNotDisabled: string[] } {
  const d = loadDisabled();
  const set = new Set(d.disabled_providers);
  const enabled: string[] = [];
  const wasNotDisabled: string[] = [];
  for (const name of providerNames) {
    if (set.has(name)) {
      set.delete(name);
      enabled.push(name);
    } else {
      wasNotDisabled.push(name);
    }
  }
  d.disabled_providers = [...set].sort();
  saveDisabled(d);
  return { enabled, wasNotDisabled };
}
