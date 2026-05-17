import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '../data');
const MODELS_PATH = resolve(DATA_DIR, 'models.json');
const CUSTOM_PATH = resolve(DATA_DIR, 'models-custom.json');

const LITELLM_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';

interface LiteLLMModel {
  litellm_provider: string;
  mode?: string;
  max_tokens?: number;
  max_input_tokens?: number;
  max_output_tokens?: number;
  input_cost_per_token?: number;
  output_cost_per_token?: number;
  supports_vision?: boolean;
  supports_function_calling?: boolean;
  supports_tool_choice?: boolean;
  supports_assistant_prefill?: boolean;
  supports_prompt_caching?: boolean;
  supports_response_schema?: boolean;
  supports_system_messages?: boolean;
  supports_parallel_function_calling?: boolean;
  supports_web_search?: boolean;
  supports_reasoning?: boolean;
  supports_streaming?: boolean;
  supports_native_streaming?: boolean;
  supports_json_mode?: boolean;
  supports_computer_use?: boolean;
  source?: string;
  [key: string]: unknown;
}

interface ModelSpec {
  name: string;
  provider?: string;
  upstream_model_id?: string;
  litellm_provider?: string;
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

// LiteLLM provider → our internal provider routing
const PROVIDER_MAP: Record<string, string> = {
  deepseek: 'cf-aigw',
  openrouter: 'openrouter',
};

function mapModel(id: string, m: LiteLLMModel): ModelSpec | null {
  const mode = m.mode || 'chat';
  if (mode !== 'chat') return null;

  const provider = PROVIDER_MAP[m.litellm_provider] || undefined;
  const maxInput = m.max_input_tokens || m.max_tokens || 4096;
  const maxOutput = m.max_output_tokens || m.max_tokens || 4096;

  return {
    name: id,
    litellm_provider: m.litellm_provider,
    mode: 'chat',
    max_tokens: maxInput,
    max_input_tokens: maxInput,
    max_output_tokens: maxOutput,
    input_cost_per_token: m.input_cost_per_token ?? 0,
    output_cost_per_token: m.output_cost_per_token ?? 0,
    supports_reasoning: m.supports_reasoning ?? false,
    supports_streaming: m.supports_native_streaming ?? m.supports_streaming ?? true,
    supports_tools: m.supports_tool_choice ?? m.supports_function_calling ?? false,
    supports_json_mode: m.supports_json_mode ?? m.supports_response_schema ?? false,
    supports_function_calling: m.supports_function_calling,
    supports_vision: m.supports_vision,
    description: m.source ? `Source: ${m.source}` : undefined,
    // Only set provider if we can actually route to it
    ...(provider ? { provider } : {}),
  };
}

async function main() {
  console.log('Fetching LiteLLM model_prices_and_context_window.json ...');
  const res = await fetch(LITELLM_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  const raw = (await res.json()) as Record<string, LiteLLMModel>;

  const merged: Record<string, ModelSpec> = {};
  let chatCount = 0;
  let skippedCount = 0;

  for (const [id, m] of Object.entries(raw)) {
    // Skip the "sample_spec" entry
    if (id === 'sample_spec') continue;
    const mapped = mapModel(id, m);
    if (mapped) {
      merged[id] = mapped;
      chatCount++;
    } else {
      skippedCount++;
    }
  }

  console.log(`LiteLLM models: ${chatCount} chat, ${skippedCount} non-chat skipped`);

  // Read custom overlay
  let custom: Record<string, Partial<ModelSpec>> = {};
  if (existsSync(CUSTOM_PATH)) {
    custom = JSON.parse(readFileSync(CUSTOM_PATH, 'utf-8'));
    console.log(`Custom overlay: ${Object.keys(custom).length} models`);
  }

  // Merge custom overlay (deep merge: custom keys override LiteLLM)
  for (const [id, overrides] of Object.entries(custom)) {
    if (merged[id]) {
      merged[id] = { ...merged[id], ...overrides };
    } else {
      // Custom model not in LiteLLM — add it with minimal defaults
      merged[id] = {
        name: id,
        mode: 'chat',
        max_tokens: 4096,
        max_input_tokens: 4096,
        max_output_tokens: 4096,
        input_cost_per_token: 0,
        output_cost_per_token: 0,
        supports_reasoning: false,
        supports_streaming: true,
        supports_tools: false,
        supports_json_mode: false,
        ...overrides,
      };
    }
    console.log(`  ${id}: custom overlay applied`);
  }

  // Preserve our hand-curated entries that aren't in LiteLLM and aren't custom overrides
  const existingPath = MODELS_PATH;
  if (existsSync(existingPath)) {
    const existing = JSON.parse(readFileSync(existingPath, 'utf-8')) as Record<string, ModelSpec>;
    for (const [id, spec] of Object.entries(existing)) {
      if (!merged[id] && !custom[id]) {
        merged[id] = spec;
        console.log(`  ${id}: preserved from existing (not in LiteLLM)`);
      }
    }
  }

  const count = Object.keys(merged).length;
  writeFileSync(MODELS_PATH, JSON.stringify(merged, null, 2) + '\n');
  console.log(`Wrote ${count} models to ${MODELS_PATH}`);
}

main().catch((err) => {
  console.error('sync-models failed:', err);
  process.exit(1);
});
