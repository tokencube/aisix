import { Hono } from 'hono';
import { config } from '../config.js';
import { fetchModels } from '../providers/cf-aigw.js';
import { logger } from '../lib/logger.js';

export const modelRoutes = new Hono();

// Static fallback — used when CF AIGW is unreachable or passthrough mode
const STATIC_MODELS: Record<string, { input: number; output: number }> = {
  'deepseek-v4-pro': { input: 0.0014, output: 0.0042 },
  'deepseek-v4-flash': { input: 0.00028, output: 0.0011 },
  'deepseek-reasoner': { input: 0.00055, output: 0.00219 },
  'deepseek-chat': { input: 0.00027, output: 0.0011 },
  'moonshotai/kimi-k2-0905': { input: 0.002, output: 0.008 },
};

let cachedModels: { object: string; data: unknown[] } | null = null;
let cacheTs = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

modelRoutes.get('/models', async (c) => {
  // In passthrough mode, proxy to CF AIGW directly
  if (config.mode === 'passthrough') {
    const upstream = await fetchModels();
    if (upstream.length > 0) {
      return c.json({ object: 'list', data: upstream });
    }
  }

  // In router mode, serve cached if fresh
  if (cachedModels && (Date.now() - cacheTs) < CACHE_TTL_MS) {
    return c.json(cachedModels);
  }

  // Try to fetch live models from CF AIGW
  const live = await fetchModels();
  if (live.length > 0) {
    cachedModels = { object: 'list', data: live };
    cacheTs = Date.now();
    return c.json(cachedModels);
  }

  // Fall back to static list
  const models = Object.entries(STATIC_MODELS).map(([id, price]) => ({
    id,
    object: 'model',
    created: 0,
    owned_by: 'tokencube',
    pricing: {
      prompt_tokens: price.input,
      completion_tokens: price.output,
    },
  }));

  logger.info('models: using static fallback (CF AIGW unreachable)');
  return c.json({ object: 'list', data: models });
});
