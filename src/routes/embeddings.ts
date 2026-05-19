import { Hono } from 'hono';
import { getAuth } from '../middleware/auth.js';
import { getProvider } from '../providers/registry.js';
import { getModelProvider, getModel, getModelRegistry, calcModelCost } from '../lib/model-registry.js';
import { insertLlmLog } from './logs.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { pgPool } from '../db/pool.js';
import type { EmbedResult } from '../providers/types.js';

export const embeddingRoutes = new Hono();

interface EmbedRequestBody {
  model: string;
  input: string | string[];
  encoding_format?: 'float' | 'base64';
  dimensions?: number;
}

/** Find an embedding-capable model, falling back from the requested model. */
function resolveEmbedModel(requestedModel: string): string {
  const spec = getModel(requestedModel);
  if (spec && spec.mode === 'embedding') return requestedModel;

  // Find first available embedding model, preferring models-custom entries (ollama local)
  const reg = getModelRegistry();
  for (const [id, m] of Object.entries(reg)) {
    if (m.mode === 'embedding' && getModel(id)) return id;
  }
  return requestedModel;
}

/** Try each provider's embed in sequence until one succeeds. */
async function tryAllProviders(
  embedModel: string,
  body: EmbedRequestBody,
): Promise<{ result: EmbedResult; providerName: string }> {
  const tried: string[] = [];
  const errors: string[] = [];
  const modelProvider = getModelProvider(embedModel);

  // Order: model's designated provider → openrouter → ollama → cf-aigw
  const order = [modelProvider, 'openrouter', 'ollama', 'cf-aigw'].filter(Boolean) as string[];

  for (const pName of order) {
    if (tried.includes(pName)) continue;
    tried.push(pName);
    const p = getProvider(pName);
    if (!p?.embed) continue;

    const r = await p.embed({
      model: embedModel,
      input: body.input,
      encoding_format: body.encoding_format,
      dimensions: body.dimensions,
    });

    if (r.success) return { result: r, providerName: pName };

    const errMsg = `${pName}: ${r.error || 'unknown error'}`;
    errors.push(errMsg);
    logger.warn({ provider: pName, error: r.error, model: embedModel }, 'embed provider failed');

    // Non-retryable errors (model doesn't support embeddings on this provider) → try next
    if (!r.retryable) continue;

    // Retryable errors (network flakiness) → also try next rather than immediately failing
  }

  return {
    result: { success: false, error: `All embedding providers failed: ${errors.join('; ')}`, latency_ms: 0 },
    providerName: tried[0] || 'unknown',
  };
}

embeddingRoutes.post('/embeddings', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required', code: 401 } }, 401);
  }

  const callerAgentId = authUser.agent_id;

  // Rate limit
  if (authUser.auth_method === 'api_key' || authUser.auth_method === 'session') {
    const redis = getRedis();
    const rlKey = `rl:${callerAgentId}:${new Date().toISOString().slice(0, 10)}`;
    const count = redis ? await redis.incr(rlKey) : 0;
    if (count === 1 && redis) await redis.expire(rlKey, 86400);
    const remaining = Math.max(0, 1000 - count);
    c.res.headers.set('X-RateLimit-Remaining', String(remaining));
    c.res.headers.set('X-RateLimit-Limit', '1000');
    if (count > 1000) {
      return c.json({ error: { message: 'Rate limit exceeded', code: 429 } }, 429);
    }
  }

  let body: EmbedRequestBody;
  try {
    body = await c.req.json<EmbedRequestBody>();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  if (!body.model || !body.input) {
    return c.json({ error: { message: 'model and input are required', code: 400 } }, 400);
  }

  const embedModel = resolveEmbedModel(body.model);
  const startTime = Date.now();
  const { result, providerName } = await tryAllProviders(embedModel, body);

  if (!result.success) {
    await insertLlmLog({
      agent_id: callerAgentId,
      model: body.model,
      provider: providerName,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_ms: Date.now() - startTime,
      status: 'error',
      error_message: result.error?.slice(0, 500),
      key_hash: authUser.key_hash,
    });
    return c.json({
      error: { message: result.error || 'Embedding failed', code: 'server_error' },
    }, 502);
  }

  const tokens = result.data!.usage.prompt_tokens;
  const cost = calcModelCost(body.model, tokens, 0);

  // Bill
  if (cost > 0 && authUser.auth_method !== 'router_token') {
    const costCents = Math.round(cost * 100);
    await pgPool.query(
      'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
      [costCents, callerAgentId],
    ).catch(() => {});
  }

  await insertLlmLog({
    agent_id: callerAgentId,
    model: body.model,
    provider: providerName,
    prompt_tokens: tokens,
    completion_tokens: 0,
    total_tokens: tokens,
    cost_usd: cost,
    latency_ms: result.latency_ms,
    status: 'success',
    key_hash: authUser.key_hash,
  });

  return c.json({
    object: 'list',
    data: result.data!.data,
    model: body.model,
    usage: { prompt_tokens: tokens, total_tokens: tokens },
  });
});
