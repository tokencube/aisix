#!/usr/bin/env npx tsx
/**
 * Fetch OpenRouter model list and merge pricing into models-custom.json.
 * Covers passthrough models that have zero-cost billing in our registry.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = new URL('.', import.meta.url).pathname;
const customPath = resolve(__dirname, '../data/models-custom.json');

interface OpenRouterModel {
  id: string;
  pricing?: {
    prompt?: string;
    completion?: string;
    input_cache_read?: string;
    input_cache_write?: string;
    image?: string;
  };
  context_length?: number;
  per_request_limits?: { prompt_tokens?: string; completion_tokens?: string };
}

async function main() {
  const res = await fetch('https://openrouter.ai/api/v1/models');
  const body = await res.json() as { data: OpenRouterModel[] };

  const models = body.data.filter((m) => m.pricing?.prompt && m.pricing?.completion);
  console.log(`OpenRouter: ${body.data.length} total, ${models.length} with pricing`);

  // Load existing custom overlay
  let custom: Record<string, Record<string, unknown>> = {};
  try { custom = JSON.parse(readFileSync(customPath, 'utf-8')); } catch { /* ok */ }

  let merged = 0;
  for (const m of models) {
    // Use the OpenRouter model ID directly (matches our org/model passthrough convention)
    const id = m.id;
    const existing = custom[id] || {};

    const entry: Record<string, unknown> = { ...existing };

    // Only set pricing if not already set
    if (!entry.input_cost_per_token && m.pricing!.prompt) {
      entry.input_cost_per_token = parseFloat(m.pricing!.prompt);
    }
    if (!entry.output_cost_per_token && m.pricing!.completion) {
      entry.output_cost_per_token = parseFloat(m.pricing!.completion);
    }
    if (!entry.cache_read_input_token_cost && m.pricing!.input_cache_read) {
      entry.cache_read_input_token_cost = parseFloat(m.pricing!.input_cache_read);
    }
    if (!entry.cache_creation_input_token_cost && m.pricing!.input_cache_write) {
      entry.cache_creation_input_token_cost = parseFloat(m.pricing!.input_cache_write);
    }
    if (!entry.max_input_tokens && m.context_length) {
      entry.max_input_tokens = m.context_length;
    }
    if (!entry.max_output_tokens && m.per_request_limits?.completion_tokens) {
      entry.max_output_tokens = parseInt(m.per_request_limits.completion_tokens, 10);
    }
    if (!entry.provider && m.id.includes('/')) {
      entry.provider = 'openrouter';
    }

    if (Object.keys(entry).length > Object.keys(existing).length) {
      custom[id] = entry;
      merged++;
    }
  }

  writeFileSync(customPath, JSON.stringify(custom, null, 2) + '\n');
  console.log(`Merged ${merged} new entries → models-custom.json (${Object.keys(custom).length} total)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
