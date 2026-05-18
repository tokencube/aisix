import { Hono } from 'hono';
import { getAuth } from '../middleware/auth.js';
import { getProvider } from '../providers/registry.js';
import { getModelProvider, calcModelCost } from '../lib/model-registry.js';
import { insertLlmLog } from './logs.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { pgPool } from '../db/pool.js';

export const embeddingRoutes = new Hono();

interface EmbedRequestBody {
  model: string;
  input: string | string[];
  encoding_format?: 'float' | 'base64';
  dimensions?: number;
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

  // Resolve provider: model registry → cf-aigw (supports embeddings via CF AI Gateway) → ollama
  const modelProvider = getModelProvider(body.model);
  let providerName = modelProvider || 'cf-aigw';
  let provider = getProvider(providerName);
  if (!provider?.embed) {
    providerName = 'cf-aigw';
    provider = getProvider('cf-aigw');
  }
  if (!provider?.embed) {
    providerName = 'ollama';
    provider = getProvider('ollama');
  }
  if (!provider?.embed) {
    return c.json({ error: { message: 'No embedding provider available', code: 502 } }, 502);
  }

  const startTime = Date.now();
  const result = await provider.embed({
    model: body.model,
    input: body.input,
    encoding_format: body.encoding_format,
    dimensions: body.dimensions,
  });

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
  });

  return c.json({
    object: 'list',
    data: result.data!.data,
    model: body.model,
    usage: { prompt_tokens: tokens, total_tokens: tokens },
  });
});
