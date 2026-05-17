import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ModelSpec {
  name: string;
  provider: string;
  litellm_provider?: string;
  /** Upstream model ID to use when calling the provider. Defaults to the registry key. */
  upstream_model_id?: string;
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
  supports_function_calling?: boolean;
  supports_vision?: boolean;
  description?: string;
  fallback_model?: string;
}

let registry: Record<string, ModelSpec> | null = null;

export function getModelRegistry(): Record<string, ModelSpec> {
  if (registry) return registry;
  try {
    const path = resolve(__dirname, '../data/models.json');
    registry = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, ModelSpec>;
    return registry!;
  } catch {
    return {};
  }
}

export function getModel(modelId: string): ModelSpec | undefined {
  return getModelRegistry()[modelId];
}

export function getModelList(): { id: string }[] {
  return Object.keys(getModelRegistry()).map((id) => ({ id }));
}

export function getModelsByProvider(providerName: string): ModelSpec[] {
  return Object.entries(getModelRegistry())
    .filter(([_, m]) => m.provider === providerName)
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

/** Get the routing provider name for a model. Falls back to litellm_provider if provider is absent. */
export function getModelProvider(modelId: string): string | undefined {
  const m = getModel(modelId);
  if (!m) return undefined;
  return m.provider || m.litellm_provider;
}

/** Reload registry from disk (for hot-reload / testing) */
export function reloadModelRegistry(): void {
  registry = null;
}
