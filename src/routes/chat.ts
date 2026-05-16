import { Hono } from 'hono';
import { config } from '../config.js';
import { pgPool } from '../db/pool.js';
import { getProvider } from '../providers/registry.js';
import { getModel, getModelProvider, calcModelCost } from '../lib/model-registry.js';
import { insertLlmLog } from './logs.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { getAuth } from '../middleware/auth.js';
import type { ChatRequest } from '../providers/types.js';

export const chatRoutes = new Hono();

interface ChatRequestBody {
  model: string;
  messages: { role: string; content: string }[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  reasoning_effort?: string;
}

async function checkRateLimit(agentId: string): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return true;

  const key = `rl:${agentId}:${new Date().toISOString().slice(0, 10)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 86400);
  return count <= 1000;
}

function makeChatCompletion(result: { content: string; model: string; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } }) {
  return {
    id: `chatcmpl-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: result.model,
    choices: [{
      index: 0,
      message: { role: 'assistant', content: result.content },
      finish_reason: 'stop',
    }],
    usage: result.usage,
  };
}

async function resolveAndCall(body: ChatRequestBody) {
  const modelId = body.model;

  // Determine which provider handles this model
  const providerName = getModelProvider(modelId);
  if (!providerName) {
    return { error: { message: `Unknown model: ${modelId}`, code: 400 }, status: 400 as const };
  }

  const provider = getProvider(providerName);
  if (!provider) {
    return { error: { message: `Provider not available: ${providerName}`, code: 502 }, status: 502 };
  }

  const modelSpec = getModel(modelId);
  const upstreamId = modelSpec?.upstream_model_id ?? modelId;

  const req: ChatRequest = {
    model: upstreamId,
    messages: body.messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
    reasoning_effort: body.reasoning_effort,
  };

  const result = await provider.chat(req);

  if (!result.success) {
    return { error: { message: result.error || 'LLM call failed', code: 502 }, status: 502 as const };
  }

  return {
    content: result.data!.content,
    model: result.data!.model,
    usage: result.data!.usage,
    latency_ms: result.latency_ms,
    provider: providerName,
  };
}

chatRoutes.post('/chat/completions', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required. Pass a bearer token or API key.', code: 401 } }, 401);
  }

  const callerAgentId = authUser.agent_id;

  if (authUser.auth_method === 'api_key' || authUser.auth_method === 'session') {
    const redis = getRedis();
    const rlKey = `rl:${callerAgentId}:${new Date().toISOString().slice(0, 10)}`;
    const count = redis ? await redis.incr(rlKey) : 0;
    if (count === 1 && redis) await redis.expire(rlKey, 86400);
    const remaining = Math.max(0, 1000 - count);
    c.res.headers.set('X-RateLimit-Remaining', String(remaining));
    c.res.headers.set('X-RateLimit-Limit', '1000');
    if (count > 1000) {
      return c.json({ error: { message: 'Rate limit exceeded. Max 1000 calls per day.', code: 429 } }, 429);
    }
  }

  let body: ChatRequestBody;
  try {
    body = await c.req.json<ChatRequestBody>();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  if (!body.model || !body.messages?.length) {
    return c.json({ error: { message: 'model and messages are required', code: 400 } }, 400);
  }

  // ── Passthrough mode: proxy directly ──
  if (config.mode === 'passthrough') {
    const provider = getProvider('cf-aigw');
    if (!provider) {
      return c.json({ error: { message: 'CF AI Gateway provider not available', code: 502 } }, 502);
    }
    if (body.stream) {
      return provider.chatStream({
        model: body.model,
        messages: body.messages,
        temperature: body.temperature,
        max_tokens: body.max_tokens,
        reasoning_effort: body.reasoning_effort,
      });
    }
    const result = await provider.chat({
      model: body.model,
      messages: body.messages,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      reasoning_effort: body.reasoning_effort,
    });
    if (!result.success) {
      return c.json({ error: { message: result.error || 'LLM call failed', code: 502 } }, 502);
    }
    return c.json(makeChatCompletion({
      content: result.data!.content,
      model: result.data!.model,
      usage: result.data!.usage,
    }));
  }

  // ── Router mode ──

  // Balance check for non-internal calls
  if (authUser.auth_method !== 'router_token') {
    const { rows: balRows } = await pgPool.query<{ balance_usd: number }>(
      'SELECT balance_usd FROM users WHERE agent_id = $1',
      [callerAgentId],
    );
    if (!balRows[0] || balRows[0].balance_usd <= 0) {
      return c.json({ error: { message: 'Insufficient balance. Top up to continue.', code: 402 } }, 402);
    }
  }

  // Streaming path
  if (body.stream) {
    const providerName = getModelProvider(body.model);
    if (!providerName) {
      return c.json({ error: `Unknown model: ${body.model}` }, 400);
    }
    const provider = getProvider(providerName);
    if (!provider) {
      return c.json({ error: `Provider not available: ${providerName}` }, 502);
    }

    const upstream = await provider.chatStream({
      model: body.model,
      messages: body.messages,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      reasoning_effort: body.reasoning_effort,
    });

    if (!upstream.ok && upstream.status !== 200) {
      const text = await upstream.text().catch(() => '');
      logger.error(`chat stream failed: ${upstream.status} ${text}`);
      return c.json({ error: `${providerName} ${upstream.status}: ${text}` }, 502);
    }

    await insertLlmLog({
      agent_id: callerAgentId,
      model: body.model,
      provider: providerName,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_ms: 0,
      status: 'success',
    }).catch(() => {});

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  }

  // Non-streaming path
  const resolved = await resolveAndCall(body);

  if ('error' in resolved) {
    await insertLlmLog({
      agent_id: callerAgentId,
      model: body.model,
      provider: 'unknown',
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_ms: 0,
      status: 'error',
      error_message: resolved.error?.message || 'Unknown error',
    });
    return c.json(resolved.error, resolved.status as 400 | 502);
  }

  const cost = calcModelCost(
    body.model,
    resolved.usage.prompt_tokens,
    resolved.usage.completion_tokens,
  );

  c.res.headers.set('X-Usage-Cost', cost.toFixed(8));

  if (cost > 0 && authUser.auth_method !== 'router_token') {
    await pgPool.query(
      'UPDATE users SET balance_usd = GREATEST(0, balance_usd - $1) WHERE agent_id = $2',
      [cost, callerAgentId],
    ).catch(() => {});
  }

  await insertLlmLog({
    agent_id: callerAgentId,
    model: body.model,
    provider: resolved.provider,
    prompt_tokens: resolved.usage.prompt_tokens,
    completion_tokens: resolved.usage.completion_tokens,
    total_tokens: resolved.usage.total_tokens,
    cost_usd: cost,
    latency_ms: resolved.latency_ms,
    status: 'success',
  });

  return c.json(makeChatCompletion(resolved));
});
