import { Hono } from 'hono';
import { config } from '../config.js';
import { pgPool } from '../db/pool.js';
import { callCfAigw, callCfAigwStream } from '../providers/cf-aigw.js';
import { insertLlmLog } from './logs.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { getAuth } from '../middleware/auth.js';

export const chatRoutes = new Hono();

interface ChatRequestBody {
  model: string;
  messages: { role: string; content: string }[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  reasoning_effort?: string;
}

const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  'deepseek-v4-pro': { input: 0.0014, output: 0.0042 },
  'deepseek-v4-flash': { input: 0.00028, output: 0.0011 },
  'deepseek-reasoner': { input: 0.00055, output: 0.00219 },
  'deepseek-chat': { input: 0.00027, output: 0.0011 },
  'moonshotai/kimi-k2-0905': { input: 0.002, output: 0.008 },
};

function calcCost(model: string, promptTokens: number, completionTokens: number): number {
  const p = MODEL_PRICES[model];
  if (!p) return 0;
  return (promptTokens / 1000) * p.input + (completionTokens / 1000) * p.output;
}

async function checkRateLimit(agentId: string): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return true;

  const key = `rl:${agentId}:${new Date().toISOString().slice(0, 10)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 86400);
  return count <= 1000;
}

chatRoutes.post('/chat/completions', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const callerAgentId = authUser.agent_id;

  // Rate limit check (skip for router_token internal calls)
  if (authUser.auth_method === 'api_key' || authUser.auth_method === 'session') {
    const ok = await checkRateLimit(callerAgentId);
    if (!ok) {
      return c.json({ error: 'Rate limit exceeded. Max 1000 calls/day.' }, 429);
    }
  }

  let body: ChatRequestBody;
  try {
    body = await c.req.json<ChatRequestBody>();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  if (!body.model || !body.messages?.length) {
    return c.json({ error: 'model and messages are required' }, 400);
  }

  // Passthrough mode: proxy directly to CF AIGW
  if (config.mode === 'passthrough') {
    if (body.stream) {
      return callCfAigwStream(body);
    }
    const result = await callCfAigw(body);
    if (!result.success) {
      return c.json({ error: result.error || 'LLM call failed' }, 502);
    }
    return c.json({
      id: `chatcmpl-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: result.data!.model,
      choices: [{
        index: 0,
        message: { role: 'assistant', content: result.data!.content },
        finish_reason: 'stop',
      }],
      usage: result.data!.usage,
    });
  }

  // Balance check for non-internal calls (router mode)
  if (authUser.auth_method !== 'router_token') {
    const { rows: balRows } = await pgPool.query<{ balance_usd: number }>(
      'SELECT balance_usd FROM users WHERE agent_id = $1',
      [callerAgentId],
    );
    if (!balRows[0] || balRows[0].balance_usd <= 0) {
      return c.json({ error: 'Insufficient balance. Top up to continue.' }, 402);
    }
  }

  // Streaming path
  if (body.stream) {
    const upstream = await callCfAigwStream(body);

    if (!upstream.ok && upstream.status !== 200) {
      const text = await upstream.text().catch(() => '');
      logger.error(`chat stream failed: ${upstream.status} ${text}`);
      return c.json({ error: `CF AIGW ${upstream.status}: ${text}` }, 502);
    }

    await insertLlmLog({
      agent_id: callerAgentId,
      model: body.model,
      provider: 'cf-aigw',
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

  // Non-streaming path (router mode)
  const result = await callCfAigw(body);
  const cost = calcCost(
    body.model,
    result.data?.usage.prompt_tokens || 0,
    result.data?.usage.completion_tokens || 0,
  );

  if (result.success && cost > 0 && authUser.auth_method !== 'router_token') {
    await pgPool.query(
      'UPDATE users SET balance_usd = GREATEST(0, balance_usd - $1) WHERE agent_id = $2',
      [cost, callerAgentId],
    ).catch(() => {});
  }

  await insertLlmLog({
    agent_id: callerAgentId,
    model: body.model,
    provider: 'cf-aigw',
    prompt_tokens: result.data?.usage.prompt_tokens || 0,
    completion_tokens: result.data?.usage.completion_tokens || 0,
    total_tokens: result.data?.usage.total_tokens || 0,
    cost_usd: cost,
    latency_ms: result.latency_ms,
    status: result.success ? 'success' : 'error',
    error_message: result.error,
  });

  if (!result.success) {
    logger.error(`chat failed: ${result.error}`);
    return c.json({ error: result.error || 'LLM call failed' }, 502);
  }

  return c.json({
    id: `chatcmpl-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: result.data!.model,
    choices: [{
      index: 0,
      message: { role: 'assistant', content: result.data!.content },
      finish_reason: 'stop',
    }],
    usage: result.data!.usage,
  });
});
