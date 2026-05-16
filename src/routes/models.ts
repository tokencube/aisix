import { Hono } from 'hono';
import { config } from '../config.js';

export const modelRoutes = new Hono();

// Known models with pricing (USD per 1K tokens)
const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  'deepseek-v4-pro': { input: 0.0014, output: 0.0042 },
  'deepseek-v4-flash': { input: 0.00028, output: 0.0011 },
  'deepseek-reasoner': { input: 0.00055, output: 0.00219 },
  'deepseek-chat': { input: 0.00027, output: 0.0011 },
  'moonshotai/kimi-k2-0905': { input: 0.002, output: 0.008 },
};

modelRoutes.get('/models', async (c) => {
  const models = Object.entries(MODEL_PRICES).map(([id, price]) => ({
    id,
    object: 'model',
    created: 0,
    owned_by: 'tokencube',
    pricing: {
      prompt_tokens: price.input,
      completion_tokens: price.output,
    },
  }));

  return c.json({ object: 'list', data: models });
});
