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
  display_name?: string;
  mode: string;
  max_tokens: number;
  max_input_tokens: number;
  max_output_tokens: number;
  input_cost_per_token: number;
  output_cost_per_token: number;
  cache_read_input_token_cost?: number;
  cache_creation_input_token_cost?: number;
  created?: number;
  supports_reasoning: boolean;
  supports_streaming: boolean;
  supports_tools: boolean;
  supports_json_mode: boolean;
  supports_function_calling?: boolean;
  supports_vision?: boolean;
  supports_prompt_caching?: boolean;
  supports_web_search?: boolean;
  supports_computer_use?: boolean;
  supports_native_streaming?: boolean;
  supports_parallel_function_calling?: boolean;
  description?: string;
  fallback_model?: string;
  input_modalities?: string[];
  output_modalities?: string[];
  tokenizer?: string;
}

// LiteLLM provider → our internal provider routing
//   - deepseek → cf-aigw (CF AI Gateway has DeepSeek V4 Pro/Flash)
//   - openrouter → openrouter (works for DeepSeek/Meta/Mistral from HK; Anthropic/OpenAI/Google blocked)
//   - all others → openrouter (best-effort universal proxy; may be unavailable from HK)
const PROVIDER_MAP: Record<string, string> = {
  deepseek: 'openrouter',        // non-V4 deepseek → OpenRouter; V4 models explicitly in models-custom.json → cf-aigw
  openrouter: 'openrouter',
  anthropic: 'openrouter',        // blocked HK, but correct routing
  openai: 'openrouter',           // blocked HK
  google: 'openrouter',           // blocked HK
  bedrock: 'openrouter',
  azure: 'openrouter',
  vertex_ai: 'openrouter',
  mistral: 'openrouter',          // verified working from HK via OpenRouter
  meta_llama: 'openrouter',       // verified working from HK via OpenRouter
  cohere: 'openrouter',
  xai: 'openrouter',
  qwen: 'openrouter',
};

function makeDisplayName(id: string, provider: string): string {
  const parts = id.split('/');
  if (parts.length >= 2) {
    const org = parts[0]!;
    const model = parts.slice(1).join('/');
    const orgName = org.charAt(0).toUpperCase() + org.slice(1);
    return `${orgName}: ${model}`;
  }
  // Single-segment IDs: capitalize provider nicely
  const provName = provider.charAt(0).toUpperCase() + provider.slice(1);
  return `${provName}: ${id}`;
}

function makeDescription(m: LiteLLMModel, provider: string): string | undefined {
  const parts: string[] = [];
  if (m.supports_vision) parts.push('Vision');
  if (m.supports_reasoning) parts.push('Reasoning');
  if (m.supports_function_calling || m.supports_tool_choice) parts.push('Tools');
  if (m.supports_json_mode || m.supports_response_schema) parts.push('JSON mode');
  const caps = parts.length > 0 ? `[${parts.join(', ')}]` : '';
  const src = m.source ? ` Pricing: ${m.source}` : '';
  return `${provider} model${caps ? ` ${caps}` : ''}${src}`.trim();
}

function mapModel(id: string, m: LiteLLMModel): ModelSpec | null {
  const mode = m.mode || 'chat';
  if (mode !== 'chat') return null;

  const provider = PROVIDER_MAP[m.litellm_provider] || 'openrouter';
  const maxInput = m.max_input_tokens || m.max_tokens || 4096;
  const maxOutput = m.max_output_tokens || m.max_tokens || 4096;

  // Compute upstream_model_id — OpenRouter uses {provider}/{model} convention
  let upstream_id: string | undefined;
  if (provider === 'openrouter' && m.litellm_provider !== 'openrouter' && !id.includes('/')) {
    upstream_id = `${m.litellm_provider}/${id}`;
  }

  // Build input/output modality lists
  const inputMods: string[] = ['text'];
  if (m.supports_vision) inputMods.push('image');
  if (m.supports_computer_use) inputMods.push('file');
  const outputMods: string[] = ['text'];
  const modality = `${inputMods.join('+')}->${outputMods.join('+')}`;

  return {
    name: id,
    display_name: makeDisplayName(id, m.litellm_provider || provider),
    litellm_provider: m.litellm_provider,
    mode: 'chat',
    upstream_model_id: upstream_id,
    created: Math.floor(Date.now() / 1000),
    max_tokens: maxInput,
    max_input_tokens: maxInput,
    max_output_tokens: maxOutput,
    input_cost_per_token: m.input_cost_per_token ?? 0,
    output_cost_per_token: m.output_cost_per_token ?? 0,
    cache_read_input_token_cost: (m as any).cache_read_input_token_cost,
    cache_creation_input_token_cost: (m as any).cache_creation_input_token_cost,
    supports_reasoning: m.supports_reasoning ?? false,
    supports_streaming: m.supports_native_streaming ?? m.supports_streaming ?? true,
    supports_tools: m.supports_tool_choice ?? m.supports_function_calling ?? false,
    supports_json_mode: m.supports_json_mode ?? m.supports_response_schema ?? false,
    supports_function_calling: m.supports_function_calling,
    supports_vision: m.supports_vision,
    supports_prompt_caching: m.supports_prompt_caching,
    supports_web_search: m.supports_web_search,
    supports_computer_use: m.supports_computer_use,
    supports_native_streaming: m.supports_native_streaming,
    supports_parallel_function_calling: m.supports_parallel_function_calling,
    description: makeDescription(m, m.litellm_provider || provider),
    provider,
    input_modalities: inputMods,
    output_modalities: outputMods,
    tokenizer: m.litellm_provider === 'anthropic' ? 'Claude' :
               m.litellm_provider === 'openai' ? 'GPT' :
               m.litellm_provider === 'google' ? 'Gemini' : undefined,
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

  // Merge custom overlay: for each custom model, inherit pricing/tokens from upstream if available
  for (const [id, overrides] of Object.entries(custom)) {
    const upstreamId = overrides.upstream_model_id;
    // Resolve upstream from both LiteLLM merged data AND custom overlay (some
    // models like deepseek-v4-pro aren't in LiteLLM but have custom entries)
    const upstream = upstreamId
      ? (merged[upstreamId] || (custom[upstreamId] as ModelSpec | undefined))
      : undefined;

    if (merged[id] && upstream) {
      // Model exists in LiteLLM AND has an upstream — inherit missing pricing/tokens from upstream
      const base = merged[id]!;
      merged[id] = {
        ...base,
        // Inherit from upstream when existing data has zero/default values
        input_cost_per_token: base.input_cost_per_token || upstream.input_cost_per_token,
        output_cost_per_token: base.output_cost_per_token || upstream.output_cost_per_token,
        max_tokens: base.max_tokens > 4096 ? base.max_tokens : upstream.max_tokens,
        max_input_tokens: base.max_input_tokens > 4096 ? base.max_input_tokens : upstream.max_input_tokens,
        max_output_tokens: base.max_output_tokens > 4096 ? base.max_output_tokens : upstream.max_output_tokens,
        cache_read_input_token_cost: base.cache_read_input_token_cost ?? upstream.cache_read_input_token_cost,
        cache_creation_input_token_cost: base.cache_creation_input_token_cost ?? upstream.cache_creation_input_token_cost,
        tokenizer: base.tokenizer || upstream.tokenizer,
        ...overrides,
      };
    } else if (merged[id]) {
      merged[id] = { ...merged[id], ...overrides };
    } else if (upstream) {
      // Custom model not in LiteLLM — inherit full spec from upstream
      const org = id.split('/')[0] || upstream.litellm_provider || '';
      const liteProvider = org || '';
      const inferredProvider = overrides.provider || PROVIDER_MAP[org] || PROVIDER_MAP[upstream.litellm_provider || ''] || 'openrouter';

      const inheritedMaxInput = upstream.max_input_tokens || upstream.max_tokens || 4096;
      const inheritedMaxOutput = upstream.max_output_tokens || upstream.max_tokens || 4096;
      merged[id] = {
        name: id,
        litellm_provider: upstream.litellm_provider || liteProvider,
        provider: inferredProvider,
        display_name: upstream.display_name || makeDisplayName(id, liteProvider),
        description: upstream.description || `${liteProvider} model`,
        mode: 'chat',
        created: Math.floor(Date.now() / 1000),
        max_tokens: upstream.max_tokens || inheritedMaxInput,
        max_input_tokens: inheritedMaxInput,
        max_output_tokens: inheritedMaxOutput,
        input_cost_per_token: upstream.input_cost_per_token ?? 0,
        output_cost_per_token: upstream.output_cost_per_token ?? 0,
        cache_read_input_token_cost: upstream.cache_read_input_token_cost,
        cache_creation_input_token_cost: upstream.cache_creation_input_token_cost,
        supports_reasoning: upstream.supports_reasoning ?? false,
        supports_streaming: upstream.supports_streaming ?? true,
        supports_tools: upstream.supports_tools ?? false,
        supports_json_mode: upstream.supports_json_mode ?? false,
        supports_function_calling: upstream.supports_function_calling,
        supports_vision: upstream.supports_vision,
        supports_prompt_caching: upstream.supports_prompt_caching,
        supports_web_search: upstream.supports_web_search,
        supports_computer_use: upstream.supports_computer_use,
        supports_native_streaming: upstream.supports_native_streaming,
        supports_parallel_function_calling: upstream.supports_parallel_function_calling,
        input_modalities: upstream.input_modalities || ['text'],
        output_modalities: upstream.output_modalities || ['text'],
        tokenizer: upstream.tokenizer,
        ...overrides,
      };
    } else {
      // Custom model with no upstream at all — use safe defaults
      const org = id.split('/')[0] || '';
      const liteProvider = org;
      const inferredProvider = overrides.provider || PROVIDER_MAP[org] || 'openrouter';

      merged[id] = {
        name: id,
        litellm_provider: liteProvider,
        provider: inferredProvider,
        display_name: makeDisplayName(id, liteProvider),
        description: `${liteProvider} model`,
        mode: 'chat',
        created: Math.floor(Date.now() / 1000),
        max_tokens: 4096,
        max_input_tokens: 4096,
        max_output_tokens: 4096,
        input_cost_per_token: 0,
        output_cost_per_token: 0,
        supports_reasoning: false,
        supports_streaming: true,
        supports_tools: false,
        supports_json_mode: false,
        input_modalities: ['text'],
        output_modalities: ['text'],
        ...overrides,
      };
    }
    console.log(`  ${id}: custom overlay applied`);
  }

  // Preserve original created timestamps + hand-curated entries not in LiteLLM
  const existingPath = MODELS_PATH;
  if (existsSync(existingPath)) {
    const existing = JSON.parse(readFileSync(existingPath, 'utf-8')) as Record<string, ModelSpec>;
    let preservedCreated = 0;
    for (const [id, spec] of Object.entries(existing)) {
      if (merged[id]) {
        // Preserve original created timestamp for models that already existed
        if (spec.created) { merged[id].created = spec.created; preservedCreated++; }
      } else if (!custom[id]) {
        merged[id] = { ...spec, created: spec.created || Math.floor(Date.now() / 1000) };
        console.log(`  ${id}: preserved from existing (not in LiteLLM)`);
      }
    }
    if (preservedCreated > 0) console.log(`Preserved created timestamps for ${preservedCreated} existing models`);
  }

  const count = Object.keys(merged).length;
  writeFileSync(MODELS_PATH, JSON.stringify(merged, null, 2) + '\n');
  console.log(`Wrote ${count} models to ${MODELS_PATH}`);
}

main().catch((err) => {
  console.error('sync-models failed:', err);
  process.exit(1);
});
