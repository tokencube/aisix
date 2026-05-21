// Sync models from models.json + models-custom.json → router-rs etcd
//
// Usage:
//   npx tsx src/scripts/sync-models-to-etcd.ts [--dry-run] [--etcd-url http://etcd:2379] [--prefix /aisix]
//
// The script reads the merged model catalog and PUTs each model to etcd at
// {prefix}/models/{name} so router-rs can serve them via /v1/models.

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '../data');
const MODELS_PATH = resolve(DATA_DIR, 'models.json');
const CUSTOM_PATH = resolve(DATA_DIR, 'models-custom.json');

// ── CLI args ──────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const ETCD_URL = args.find((_, i) => args[i - 1] === '--etcd-url') || 'http://etcd:2379';
const PREFIX = args.find((_, i) => args[i - 1] === '--prefix') || '/aisix';
const MODELS_KEY_PREFIX = `${PREFIX}/models/`;

// ── Types ─────────────────────────────────────────────────────────────────────

interface ModelSpec {
  name: string;
  provider?: string;
  upstream_model_id?: string;
  litellm_provider?: string;
  display_name?: string;
  description?: string;
  max_input_tokens?: number;
  max_output_tokens?: number;
  max_tokens?: number;
  input_cost_per_token?: number;
  output_cost_per_token?: number;
  created?: number;
  supports_reasoning?: boolean;
  supports_streaming?: boolean;
  supports_tools?: boolean;
  supports_json_mode?: boolean;
  supports_function_calling?: boolean;
  supports_vision?: boolean;
  input_modalities?: string[];
  output_modalities?: string[];
  fallback_model?: string;
  fallback_providers?: string[];
  supported_parameters?: string[];
  [key: string]: unknown;
}

interface RouterRsModel {
  name: string;
  provider_id: string;
  model: string;
  display_name?: string;
  description?: string;
  context_length?: number;
  max_completion_tokens?: number;
  input_price_per_million?: number;
  output_price_per_million?: number;
  input_modalities?: string[];
  output_modalities?: string[];
  supports_streaming?: boolean;
  supports_function_calling?: boolean;
  supports_json_mode?: boolean;
  supports_vision?: boolean;
  supported_parameters?: string[];
  fallback_model?: string;
  fallback_providers?: string[];
}

// ── Transform ─────────────────────────────────────────────────────────────────

function toRouterRsModel(spec: ModelSpec): RouterRsModel {
  // provider_id: the routing provider. For most models this is "openrouter".
  // Custom models may use "cf-aigw", "anthropic-direct", etc.
  const providerId = spec.provider || 'openrouter';

  // model: upstream model ID for the provider to call
  const upstreamModel =
    spec.upstream_model_id ||
    (spec.litellm_provider && !spec.name.includes('/')
      ? `${spec.litellm_provider}/${spec.name}`
      : spec.name);

  // Prices: per-token → per-million
  const inputPricePerMillion =
    spec.input_cost_per_token != null
      ? Math.round(spec.input_cost_per_token * 1_000_000 * 1e8) / 1e8
      : undefined;
  const outputPricePerMillion =
    spec.output_cost_per_token != null
      ? Math.round(spec.output_cost_per_token * 1_000_000 * 1e8) / 1e8
      : undefined;

  // Context length: prefer max_input_tokens, fall back to max_tokens
  const contextLength = spec.max_input_tokens || spec.max_tokens;

  // Capabilities
  const supportsStreaming = spec.supports_streaming ?? true;
  const supportsFunctionCalling =
    spec.supports_function_calling ?? spec.supports_tools ?? false;
  const supportsJsonMode = spec.supports_json_mode ?? false;
  const supportsVision = spec.supports_vision ?? false;

  // Input/output modalities
  const inputMods = spec.input_modalities || ['text'];
  const outputMods = spec.output_modalities || ['text'];

  // Build supported_parameters from capabilities
  const params: string[] = ['max_tokens', 'temperature', 'stop', 'stream'];
  if (supportsJsonMode) params.push('response_format');
  if (supportsFunctionCalling) {
    params.push('tools', 'tool_choice');
  }

  return {
    name: spec.name,
    provider_id: providerId,
    model: upstreamModel,
    display_name: spec.display_name,
    description: spec.description,
    context_length: contextLength,
    max_completion_tokens: spec.max_output_tokens,
    input_price_per_million: inputPricePerMillion,
    output_price_per_million: outputPricePerMillion,
    input_modalities: inputMods,
    output_modalities: outputMods,
    supports_streaming: supportsStreaming,
    supports_function_calling: supportsFunctionCalling,
    supports_json_mode: supportsJsonMode,
    supports_vision: supportsVision,
    supported_parameters: params,
    fallback_model: spec.fallback_model,
    fallback_providers: spec.fallback_providers || [],
  };
}

// ── etcd HTTP API (v3 gRPC-gateway) ──────────────────────────────────────────

async function etcdPut(key: string, value: unknown): Promise<void> {
  const keyB64 = Buffer.from(key).toString('base64');
  const valueB64 = Buffer.from(JSON.stringify(value)).toString('base64');

  const res = await fetch(`${ETCD_URL}/v3/kv/put`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: keyB64, value: valueB64 }),
  });

  if (!res.ok) {
    throw new Error(`etcd PUT ${key} failed: HTTP ${res.status}`);
  }
}

async function etcdDelete(key: string): Promise<void> {
  const keyB64 = Buffer.from(key).toString('base64');

  const res = await fetch(`${ETCD_URL}/v3/kv/deleterange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: keyB64 }),
  });

  if (!res.ok) {
    console.warn(`etcd DELETE ${key} failed: HTTP ${res.status} (ignoring)`);
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`ETCD_URL: ${ETCD_URL}`);
  console.log(`PREFIX: ${PREFIX}`);
  console.log(`DRY_RUN: ${DRY_RUN}`);
  console.log('');

  // 1. Read models.json
  if (!existsSync(MODELS_PATH)) {
    console.error(`models.json not found at ${MODELS_PATH}`);
    process.exit(1);
  }
  const models: Record<string, ModelSpec> = JSON.parse(
    readFileSync(MODELS_PATH, 'utf-8')
  );
  console.log(`Read ${Object.keys(models).length} models from models.json`);

  // 2. Read models-custom.json and merge
  let customCount = 0;
  if (existsSync(CUSTOM_PATH)) {
    const custom: Record<string, Partial<ModelSpec>> = JSON.parse(
      readFileSync(CUSTOM_PATH, 'utf-8')
    );
    for (const [id, overrides] of Object.entries(custom)) {
      if (models[id]) {
        // If custom entry has providers array, use first provider's name
        if (Array.isArray(overrides.providers) && overrides.providers.length > 0) {
          const firstProvider = overrides.providers[0] as { name?: string };
          if (firstProvider.name) {
            overrides.provider = firstProvider.name;
          }
          // Collect fallback providers
          if (overrides.providers.length > 1) {
            overrides.fallback_providers = overrides.providers
              .slice(1)
              .map((p: { name?: string }) => p.name || '')
              .filter(Boolean);
          }
          delete overrides.providers;
        }
        models[id] = { ...models[id], ...overrides };
        customCount++;
      } else {
        // New model from custom that's not in LiteLLM
        // Skip if provider is missing (shouldn't happen)
        if (!overrides.provider && Array.isArray(overrides.providers)) {
          const firstProvider = overrides.providers[0] as { name?: string };
          if (firstProvider.name) overrides.provider = firstProvider.name;
        }
        models[id] = {
          name: id,
          max_input_tokens: 131072,
          max_output_tokens: 131072,
          input_cost_per_token: 0,
          output_cost_per_token: 0,
          supports_streaming: true,
          supports_tools: true,
          supports_json_mode: true,
          ...overrides,
        };
        customCount++;
      }
    }
    console.log(`Merged ${customCount} custom model overrides`);
  }

  // 3. Transform to router-rs format
  const entries: [string, RouterRsModel][] = [];
  for (const [id, spec] of Object.entries(models)) {
    const transformed = toRouterRsModel(spec);
    entries.push([id, transformed]);
  }
  console.log(`Transformed ${entries.length} models to router-rs format`);

  if (DRY_RUN) {
    // Show first 3 models as sample
    for (let i = 0; i < Math.min(3, entries.length); i++) {
      const [id, model] = entries[i]!;
      console.log(`\n[${id}]:`);
      console.log(JSON.stringify(model, null, 2));
    }
    console.log(`\n(Dry run — no data written. ${entries.length} models would be synced.)`);
    return;
  }

  // 4. PUT each model into etcd
  let success = 0;
  let errors = 0;
  const batchSize = 50;

  for (let i = 0; i < entries.length; i += batchSize) {
    const batch = entries.slice(i, i + batchSize);
    const promises = batch.map(async ([id, model]) => {
      const key = `${MODELS_KEY_PREFIX}${id}`;
      try {
        await etcdPut(key, model);
        success++;
      } catch (err) {
        errors++;
        console.error(`  FAIL ${key}:`, (err as Error).message);
      }
    });
    await Promise.all(promises);
    const done = Math.min(i + batchSize, entries.length);
    process.stdout.write(`\r  ${done}/${entries.length} (${success} OK, ${errors} ERR)`);
  }
  console.log('');

  console.log(`\nDone. ${success} models synced to etcd.`);
  if (errors > 0) {
    console.error(`${errors} errors.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('sync-models-to-etcd failed:', err);
  process.exit(1);
});
