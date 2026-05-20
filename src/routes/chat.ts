import { Hono } from 'hono';
import { z } from 'zod';
import { config } from '../config.js';
import { pgPool } from '../db/pool.js';
import { getProvider } from '../providers/registry.js';
import { getModel, getModelProvider, getModelProviders, calcModelCost, isModelDisabled, isProviderDisabled, resolveModelId } from '../lib/model-registry.js';
import { selectProvider } from '../lib/load_balancer.js';
import { insertLlmLog } from './logs.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { getCache, setCache, chatCacheKey } from '../lib/cache.js';
import { getAuth } from '../middleware/auth.js';
import { withRetry } from '../lib/retry.js';
import { allowRequest, recordSuccess, recordFailure } from '../lib/circuit_breaker.js';
import { moderateText } from '../lib/moderation.js';
import type { ChatMessage, ChatRequest, ChatTool } from '../providers/types.js';

export const chatRoutes = new Hono();

const chatMessageSchema = z.object({
  role: z.string(),
  content: z.string().nullable(),
  reasoning_content: z.string().optional(),
  tool_calls: z.array(z.object({
    id: z.string(),
    type: z.literal('function'),
    function: z.object({ name: z.string(), arguments: z.string() }),
  })).optional(),
  tool_call_id: z.string().optional(),
  name: z.string().optional(),
});

const chatToolSchema = z.object({
  type: z.literal('function'),
  function: z.object({
    name: z.string(),
    description: z.string().optional(),
    parameters: z.record(z.unknown()).optional(),
  }),
});

const chatBodySchema = z.object({
  model: z.string().min(1),
  messages: z.array(chatMessageSchema).min(1),
  temperature: z.number().optional(),
  max_tokens: z.number().int().positive().optional(),
  stream: z.boolean().optional(),
  reasoning_effort: z.string().optional(),
  tools: z.array(chatToolSchema).optional(),
  tool_choice: z.union([
    z.literal('auto'), z.literal('none'), z.literal('required'),
    z.object({ type: z.literal('function'), function: z.object({ name: z.string() }) }),
  ]).optional(),
  top_p: z.number().min(0).max(2).optional(),
  frequency_penalty: z.number().min(-2).max(2).optional(),
  presence_penalty: z.number().min(-2).max(2).optional(),
  repetition_penalty: z.number().min(0).max(2).optional(),
  seed: z.number().int().optional(),
  stop: z.union([z.string(), z.array(z.string())]).optional(),
  response_format: z.object({ type: z.enum(['json_object', 'text']) }).optional(),
  stream_options: z.object({ include_usage: z.boolean().optional() }).optional(),
  logit_bias: z.record(z.number().min(-100).max(100)).optional(),
});

type ChatRequestBody = z.infer<typeof chatBodySchema>;

async function checkRateLimit(agentId: string): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return true;

  const key = `rl:${agentId}:${new Date().toISOString().slice(0, 10)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 86400);
  return count <= 1000;
}

/** Check per-key spend limit. Returns true if allowed, false if exceeded. */
async function checkKeySpendLimit(keyHash: string): Promise<{ allowed: boolean; spent: number; limit: number }> {
  const { rows } = await pgPool.query<{ spend_limit_usd: number }>(
    'SELECT spend_limit_usd FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL',
    [keyHash],
  );
  const limit = rows[0]?.spend_limit_usd || 0;
  if (limit <= 0) return { allowed: true, spent: 0, limit: 0 }; // No limit set

  const { rows: spendRows } = await pgPool.query<{ spent: number }>(
    `SELECT COALESCE(SUM(cost_usd), 0)::float AS spent
     FROM llm_logs WHERE key_hash = $1
     AND created_at >= date_trunc('month', CURRENT_DATE)`,
    [keyHash],
  );
  const spent = spendRows[0]?.spent || 0;
  return { allowed: spent < limit, spent, limit };
}

function makeChatCompletion(
  result: {
    content: string | null;
    model: string;
    usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
    provider?: string;
    tool_calls?: ChatMessage['tool_calls'];
    reasoning_content?: string;
  },
  userModel: string,
) {
  const message: Record<string, unknown> = { role: 'assistant' };
  if (result.content) message.content = result.content;
  if (result.tool_calls) message.tool_calls = result.tool_calls;
  if (result.reasoning_content) message.reasoning_content = result.reasoning_content;
  return {
    id: `chatcmpl-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: userModel,
    choices: [{
      index: 0,
      message,
      finish_reason: 'stop' as const,
    }],
    usage: {
      prompt_tokens: result.usage.prompt_tokens,
      completion_tokens: result.usage.completion_tokens,
      total_tokens: result.usage.total_tokens,
    },
    ...(result.provider ? { provider: result.provider } : {}),
  };
}

/** Extract token usage from an SSE stream's accumulated text.
 *  OpenAI-compatible providers include `"usage":{"prompt_tokens":N,"completion_tokens":N}` in
 *  the final chunk (before `data: [DONE]`). Returns null if usage can't be parsed. */
export function extractStreamUsage(sseText: string): { prompt_tokens: number; completion_tokens: number; total_tokens: number } | null {
  const lines = sseText.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (line.startsWith('data: ') && line !== 'data: [DONE]') {
      try {
        const json = JSON.parse(line.slice(6));
        if (typeof json.usage?.completion_tokens === 'number') {
          return {
            prompt_tokens: json.usage.prompt_tokens ?? 0,
            completion_tokens: json.usage.completion_tokens ?? 0,
            total_tokens: json.usage.total_tokens ?? 0,
          };
        }
      } catch { /* not JSON, skip */ }
    }
  }
  return null;
}

/** Log a failed chat attempt before returning an error response. */
async function logFailedCall(params: {
  agent_id: string;
  model?: string;
  error_message: string;
  key_hash?: string;
}): Promise<void> {
  await insertLlmLog({
    agent_id: params.agent_id,
    model: params.model || 'unknown',
    provider: 'unknown',
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    cost_usd: 0,
    latency_ms: 0,
    status: 'error',
    error_message: params.error_message,
    key_hash: params.key_hash,
  });
}

export function isRetryableError(error?: string): boolean {
  if (!error) return false;
  if (/\b(429|502|503)\b/.test(error)) return true;
  if (/timeout|fetch failed|network|abort/i.test(error)) return true;
  return false;
}

/** Provider prefix hints: when model ID starts with "cf/", "deepseek/", etc., the prefix
 *  overrides the provider from the registry. This lets users force a specific provider. */
const PROVIDER_PREFIX_MAP: Record<string, string> = {
  'cf': 'cf-aigw',
  'deepseek': 'cf-aigw',
  'openrouter': 'openrouter',
  'ollama': 'ollama',
  'anthropic': 'anthropic-direct',
  'openai': 'openai-direct',
  'google': 'google-direct',
};

function stripProviderPrefix(modelId: string): string {
  const slash = modelId.indexOf('/');
  if (slash > 0 && slash < 12 && PROVIDER_PREFIX_MAP[modelId.slice(0, slash)]) {
    return modelId.slice(slash + 1);
  }
  return modelId;
}

/** Resolve provider for a model ID, with fuzzy matching + passthrough fallback. */
export function resolveProviderForModel(modelId: string): string | undefined {
  // 1. Exact registry match with load balancing
  const fromRegistry = getModelProviders(modelId);
  if (fromRegistry.length > 0 && fromRegistry[0]) {
    const selected = selectProvider(fromRegistry);
    if (selected) return selected.name;
    // All providers unhealthy, return first for error message
    return fromRegistry[0].name;
  }

  // 2. Provider prefix hint (e.g. "cf/deepseek-chat" → cf-aigw provider)
  const slash = modelId.indexOf('/');
  if (slash > 0 && slash < 12) {
    const prefix = modelId.slice(0, slash);
    const mapped = PROVIDER_PREFIX_MAP[prefix];
    if (mapped) {
      return mapped;
    }
  }

  // 3. Fuzzy match: try to resolve short names like "deepseek-chat" → "deepseek/deepseek-chat"
  const resolved = resolveModelId(modelId);
  if (resolved.modelId) {
    const resolvedProviders = getModelProviders(resolved.modelId);
    if (resolvedProviders.length > 0 && resolvedProviders[0]) {
      const selected = selectProvider(resolvedProviders);
      if (selected) return selected.name;
      return resolvedProviders[0].name;
    }
    return getModelProvider(resolved.modelId) ?? 'openrouter';
  }

  // 4. Passthrough: any model not in registry → OpenRouter (universal proxy)
  return 'openrouter';
}

async function resolveAndCall(body: ChatRequestBody) {
  const modelId = body.model;

  // Resolve short model names (e.g. "deepseek-chat" → "deepseek/deepseek-chat")
  const resolvedModel = resolveModelId(modelId);
  if (resolvedModel.candidates) {
    return { error: { message: `Ambiguous model "${modelId}" matches multiple models. Use the full ID: ${resolvedModel.candidates.slice(0, 5).join(', ')}`, code: 400 }, status: 400 as const };
  }
  const effectiveModelId = resolvedModel.modelId ?? modelId;

  const providerName = resolveProviderForModel(effectiveModelId);
  if (!providerName) {
    return { error: { message: `Unknown model: ${modelId}`, code: 400 }, status: 400 as const };
  }

  const provider = getProvider(providerName);
  if (!provider) {
    return { error: { message: `Provider not available: ${providerName}`, code: 502 }, status: 502 };
  }

  // Resolve model spec: strip provider prefix for lookup (e.g. "cf/deepseek-chat" → "deepseek-chat")
  const modelSpec = getModel(effectiveModelId) ?? getModel(stripProviderPrefix(effectiveModelId));
  const upstreamId = modelSpec?.upstream_model_id ?? effectiveModelId;

  const req: ChatRequest = {
    model: upstreamId,
    messages: body.messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
    reasoning_effort: body.reasoning_effort,
    tools: body.tools,
    tool_choice: body.tool_choice,
    top_p: body.top_p,
    frequency_penalty: body.frequency_penalty,
    presence_penalty: body.presence_penalty,
    repetition_penalty: body.repetition_penalty,
    seed: body.seed,
    stop: body.stop,
    response_format: body.response_format,
    stream_options: body.stream_options,
    logit_bias: body.logit_bias,
  };

  if (!provider.chat) {
    return { error: { message: `Chat not supported by provider: ${providerName}`, code: 502 }, status: 502 as const };
  }

  // Circuit breaker: fail fast if provider is unhealthy
  if (!allowRequest(providerName)) {
    logger.warn(`circuit open for ${providerName}, failing fast`);
    // Try fallback if configured
    const fbId = modelSpec?.fallback_model;
    if (fbId) {
      const fbProv = getModelProvider(fbId);
      if (fbProv && fbProv !== providerName) {
        const fbProvider = getProvider(fbProv);
        if (fbProvider?.chat && allowRequest(fbProv)) {
          logger.info(`circuit open for ${providerName}, trying fallback: ${fbId}`);
          const fbSpec = getModel(fbId);
          const fbResult = await fbProvider.chat({
            ...req,
            model: fbSpec?.upstream_model_id ?? fbId,
          });
          if (fbResult.success) {
            recordSuccess(fbProv);
            return {
              content: fbResult.data!.content,
              model: fbResult.data!.model,
              usage: fbResult.data!.usage,
              latency_ms: fbResult.latency_ms,
              provider: fbProv,
            };
          }
          recordFailure(fbProv, fbResult.error);
        }
      }
    }
    return { error: { message: `Provider temporarily unavailable: ${providerName}`, code: 503 }, status: 503 as const };
  }

  // Retry on transient errors (429/502/503 + network errors)
  const doChat = provider.chat;
  const { result, attempts } = await withRetry(
    () => doChat(req),
    (r) => !r.success && isRetryableError(r.error),
    { attempts: 3, initialDelayMs: 1000, backoff: 'exponential' },
  );

  if (!result.success) {
    recordFailure(providerName, result.error);
    // Try fallback model if configured
    const fallbackId = modelSpec?.fallback_model;
    if (fallbackId) {
      logger.info(`model ${modelId} failed after ${attempts} attempts, trying fallback: ${fallbackId}`);
      const fbProviderName = getModelProvider(fallbackId);
      if (fbProviderName) {
        const fbProvider = getProvider(fbProviderName);
        if (fbProvider) {
          const fbSpec = getModel(fallbackId);
          if (fbProvider.chat) {
            const fbResult = await fbProvider.chat({
            ...req,
            model: fbSpec?.upstream_model_id ?? fallbackId,
          });
          if (fbResult.success) {
            return {
              content: fbResult.data!.content,
              model: fbResult.data!.model,
              usage: fbResult.data!.usage,
              latency_ms: fbResult.latency_ms,
              provider: fbProviderName,
            };
          }
          }
        }
      }
    }
    // Use provider-reported HTTP status, default to 502 if not provided
    const upstreamStatus = result.status || 502;
    // Map 4xx upstream errors to 400 (invalid request), 5xx keep as-is
    const errStatus = upstreamStatus >= 400 && upstreamStatus < 500 ? 400 : (upstreamStatus >= 500 ? upstreamStatus : 502);
    // Sanitize: don't leak raw provider JSON to users
    const cleanMsg = (result.error || `LLM call failed after ${attempts} attempts`).replace(/\s*\{[\s\S]*$/, '');
    return { error: { message: cleanMsg, code: errStatus }, status: errStatus as 400 | 402 | 429 | 502 };
  }

  recordSuccess(providerName);
  return {
    content: result.data!.content,
    model: result.data!.model,
    usage: result.data!.usage,
    latency_ms: result.latency_ms,
    provider: providerName,
    tool_calls: result.data!.tool_calls,
    reasoning_content: result.data!.reasoning_content,
  };
}

chatRoutes.post('/chat/completions', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required. Pass a bearer token or API key.', code: 401 } }, 401);
  }

  const callerAgentId = authUser.agent_id;

  // Set rate limit headers on every chat response (OpenRouter compat)
  if (authUser.auth_method === 'api_key' || authUser.auth_method === 'session' || authUser.auth_method === 'router_token') {
    const redis = getRedis();
    const rlKey = `rl:${callerAgentId}:${new Date().toISOString().slice(0, 10)}`;
    const count = redis ? await redis.incr(rlKey) : 0;
    if (count === 1 && redis) await redis.expire(rlKey, 86400);
    const remaining = Math.max(0, 1000 - count);
    const resetAt = Math.floor(Date.now() / 1000) + 86400 - (Date.now() % 86400000) / 1000;
    c.res.headers.set('X-RateLimit-Limit', '1000');
    c.res.headers.set('X-RateLimit-Remaining', String(remaining));
    c.res.headers.set('X-RateLimit-Reset', String(Math.floor(resetAt)));
    if (count > 1000) {
      await logFailedCall({ agent_id: callerAgentId, model: 'unknown', error_message: 'Rate limit exceeded', key_hash: authUser.key_hash });
      return c.json({ error: { message: 'Rate limit exceeded. Max 1000 calls per day.', code: 429 } }, 429);
    }
  }

  // Per-key spend limit check
  if (authUser.key_hash) {
    const { allowed, spent, limit } = await checkKeySpendLimit(authUser.key_hash);
    if (!allowed) {
      await logFailedCall({ agent_id: callerAgentId, model: 'unknown', error_message: `Key spend limit exceeded ($${spent.toFixed(2)} / $${limit.toFixed(2)})`, key_hash: authUser.key_hash });
      return c.json({ error: { message: `API key spend limit exceeded. Used $${spent.toFixed(2)} of $${limit.toFixed(2)} this month.`, code: 402 } }, 402);
    }
  }

  const raw = await c.req.json().catch(() => null);
  if (raw === null) {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }
  const parsed = chatBodySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: { message: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '), code: 400 } }, 400);
  }
  const body: ChatRequestBody = parsed.data;

  // Content moderation — check user messages before any upstream call
  const userText = body.messages
    .filter(m => m.role === 'user' && m.content)
    .map(m => m.content!)
    .join('\n');
  if (userText) {
    const modResult = moderateText(userText);
    if (modResult.flagged) {
      logger.warn({ flaggedCategories: Object.entries(modResult.categories).filter(([, v]) => v).map(([k]) => k) }, 'chat input flagged by moderation');
      return c.json({
        error: { message: 'Content moderation flagged the input', code: 400 },
        moderation: modResult,
      }, 400);
    }
  }

  // Resolve short model names (e.g. "deepseek-chat" → "deepseek/deepseek-chat")
  const effectiveModel = resolveModelId(body.model);
  if (effectiveModel.candidates) {
    return c.json({ error: { message: `Ambiguous model "${body.model}" matches multiple models. Use the full ID: ${effectiveModel.candidates.slice(0, 5).join(', ')}`, code: 400 } }, 400);
  }
  const resolvedModel = effectiveModel.modelId ?? body.model;

  // Reject disabled models early
  if (isModelDisabled(resolvedModel)) {
    await logFailedCall({ agent_id: callerAgentId, model: resolvedModel, error_message: `Model is disabled: ${resolvedModel}`, key_hash: authUser.key_hash });
    return c.json({ error: { message: `Model is disabled: ${resolvedModel}`, code: 403 } }, 403);
  }
  const modelProvider = resolveProviderForModel(resolvedModel);
  if (modelProvider && isProviderDisabled(modelProvider)) {
    await logFailedCall({ agent_id: callerAgentId, model: resolvedModel, error_message: `Provider is disabled: ${modelProvider}`, key_hash: authUser.key_hash });
    return c.json({ error: { message: `Provider is disabled: ${modelProvider}`, code: 403 } }, 403);
  }

  // ── Passthrough mode: proxy directly ──
  if (config.mode === 'passthrough') {
    const provider = getProvider('cf-aigw');
    if (!provider || !provider.chat || !provider.chatStream) {
      await logFailedCall({ agent_id: callerAgentId, model: resolvedModel, error_message: 'CF AI Gateway provider not available', key_hash: authUser.key_hash });
      return c.json({ error: { message: 'CF AI Gateway provider not available', code: 502 } }, 502);
    }
    if (body.stream) {
      return provider.chatStream({
        model: resolvedModel,
        messages: body.messages,
        temperature: body.temperature,
        max_tokens: body.max_tokens,
        reasoning_effort: body.reasoning_effort,
        tools: body.tools,
        tool_choice: body.tool_choice,
        top_p: body.top_p,
        frequency_penalty: body.frequency_penalty,
        presence_penalty: body.presence_penalty,
        repetition_penalty: body.repetition_penalty,
        seed: body.seed,
        stop: body.stop,
        response_format: body.response_format,
        stream_options: body.stream_options,
      });
    }
    // Check response cache (skip when tools are present — non-deterministic)
    const hasTools = body.tools && body.tools.length > 0;
    const cacheKey = hasTools ? null : chatCacheKey({
      model: resolvedModel,
      messages: body.messages,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      top_p: body.top_p,
      frequency_penalty: body.frequency_penalty,
      presence_penalty: body.presence_penalty,
      repetition_penalty: body.repetition_penalty,
      seed: body.seed,
      stop: body.stop,
      response_format: body.response_format,
      reasoning_effort: body.reasoning_effort,
    });
    if (cacheKey) {
      const cached = await getCache(cacheKey);
      if (cached) {
        c.res.headers.set('X-Cache', 'HIT');
        return c.json(JSON.parse(cached));
      }
    }

    const result = await provider.chat({
      model: resolvedModel,
      messages: body.messages,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      reasoning_effort: body.reasoning_effort,
      tools: body.tools,
      tool_choice: body.tool_choice,
      top_p: body.top_p,
      frequency_penalty: body.frequency_penalty,
      presence_penalty: body.presence_penalty,
      repetition_penalty: body.repetition_penalty,
      seed: body.seed,
      stop: body.stop,
      response_format: body.response_format,
      stream_options: body.stream_options,
    });
    if (!result.success) {
      const msg = result.error || 'LLM call failed';
      await logFailedCall({ agent_id: callerAgentId, model: resolvedModel, error_message: msg });
      return c.json({ error: { message: msg, code: 502 } }, 502);
    }
    const response = makeChatCompletion({
      content: result.data!.content,
      model: result.data!.model,
      usage: result.data!.usage,
      provider: 'cf-aigw',
    }, body.model);
    if (cacheKey) {
      await setCache(cacheKey, JSON.stringify(response));
    }
    return c.json(response);
  }

  // ── Router mode ──

  // Balance check for non-internal calls (uses cents for financial precision)
  if (authUser.auth_method !== 'router_token') {
    const { rows: balRows } = await pgPool.query<{ balance_cents: number }>(
      'SELECT balance_cents FROM users WHERE agent_id = $1',
      [callerAgentId],
    );
    if (!balRows[0] || Number(balRows[0].balance_cents) <= 0) {
      await logFailedCall({ agent_id: callerAgentId, model: resolvedModel, error_message: 'Insufficient balance' });
      return c.json({ error: { message: 'Insufficient balance. Top up to continue.', code: 402 } }, 402);
    }
  }

  // Streaming path — tee stream to bill actual tokens
  if (body.stream) {
    // Resolve short model names first
    const streamResolved = resolveModelId(body.model);
    if (streamResolved.candidates) {
      return c.json({ error: { message: `Ambiguous model "${body.model}" matches multiple models. Use the full ID: ${streamResolved.candidates.slice(0, 5).join(', ')}`, code: 400 } }, 400);
    }
    const streamModelId = streamResolved.modelId ?? body.model;

    const providerName = resolveProviderForModel(streamModelId);
    if (!providerName) {
      return c.json({ error: { message: `Unknown model: ${body.model}`, code: 400 } }, 400);
    }
    const provider = getProvider(providerName);
    if (!provider || !provider.chatStream) {
      return c.json({ error: { message: `Provider not available: ${providerName}`, code: 502 } }, 502);
    }

    // Resolve upstream model ID for prefixed models (e.g. "cf/deepseek-chat" → "deepseek/deepseek-chat")
    const streamSpec = getModel(streamModelId) ?? getModel(stripProviderPrefix(streamModelId));
    const streamUpstreamId = streamSpec?.upstream_model_id ?? streamModelId;

    const startTime = Date.now();
    const upstream = await provider.chatStream({
      model: streamUpstreamId,
      messages: body.messages,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      reasoning_effort: body.reasoning_effort,
      tools: body.tools,
      tool_choice: body.tool_choice,
      top_p: body.top_p,
      frequency_penalty: body.frequency_penalty,
      presence_penalty: body.presence_penalty,
      repetition_penalty: body.repetition_penalty,
      seed: body.seed,
      stop: body.stop,
      response_format: body.response_format,
      stream_options: body.stream_options,
    });

    if (!upstream.ok && upstream.status !== 200) {
      const text = await upstream.text().catch(() => '');
      logger.error(`chat stream failed: ${upstream.status} ${text}`);

      // Bill failed streams too — upstream may still charge
      const maxTok = body.max_tokens || 4096;
      const failCost = calcModelCost(streamModelId, 0, maxTok);
      if (failCost > 0 && authUser.auth_method !== 'router_token') {
        const failCostCents = Math.round(failCost * 100);
        await pgPool.query(
          'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
          [failCostCents, callerAgentId],
        ).catch(() => {});
      }
      await insertLlmLog({
        agent_id: callerAgentId,
        model: streamModelId,
        provider: providerName,
        prompt_tokens: 0,
        completion_tokens: maxTok,
        total_tokens: maxTok,
        cost_usd: failCost,
        latency_ms: Date.now() - startTime,
        status: 'error',
        error_message: `${providerName} ${upstream.status}: ${text.slice(0, 500)}`,
        key_hash: authUser.key_hash,
      });
      const errMsg = `${providerName} ${upstream.status}: ${text}`;
      const cleanMsg = errMsg.replace(/\s*\{[\s\S]*$/, '');
      const httpCode = upstream.status >= 400 ? upstream.status as 400 | 401 | 402 | 403 | 404 | 429 | 500 | 502 | 503 : 502;
      return c.json({ error: { message: cleanMsg, code: httpCode } }, httpCode);
    }

    // Tee the SSE stream: forward chunks immediately + collect to extract usage
    const upstreamBody = upstream.body;
    if (!upstreamBody) {
      logger.error('chat stream returned null body');
      return c.json({ error: { message: `${providerName} returned empty stream`, code: 502 } }, 502);
    }

    const reader = upstreamBody.getReader();
    const decoder = new TextDecoder();
    let streamText = '';

    const teeStream = new ReadableStream({
      async start(controller) {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            streamText += decoder.decode(value, { stream: true });
            controller.enqueue(value);
          }

          // Extract actual usage from SSE (falls back to max_tokens estimate)
          const usage = extractStreamUsage(streamText);
          const actualPrompt = usage?.prompt_tokens ?? 0;
          const actualCompletion = usage?.completion_tokens ?? (body.max_tokens || 4096);
          const streamCost = calcModelCost(streamModelId, actualPrompt, actualCompletion);

          // Bill actual tokens (await — Node.js doesn't support waitUntil)
          if (streamCost > 0 && authUser.auth_method !== 'router_token') {
            const costCents = Math.round(streamCost * 100);
            await pgPool.query(
              'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
              [costCents, callerAgentId],
            ).catch(() => {});
          }
          await insertLlmLog({
            agent_id: callerAgentId,
            model: streamModelId,
            provider: providerName,
            prompt_tokens: actualPrompt,
            completion_tokens: actualCompletion,
            total_tokens: actualPrompt + actualCompletion,
            cost_usd: streamCost,
            latency_ms: Date.now() - startTime,
            status: 'success',
            key_hash: authUser.key_hash,
          });

          // OpenRouter/LiteLLM parity: emit [DONE] before closing
          const doneChunk = new TextEncoder().encode('data: [DONE]\n\n');
          controller.enqueue(doneChunk);
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });

    const responseHeaders: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    };
    // Mirror rate limit headers on streaming response
    const rlLimit = c.res.headers.get('X-RateLimit-Limit');
    const rlRemaining = c.res.headers.get('X-RateLimit-Remaining');
    const rlReset = c.res.headers.get('X-RateLimit-Reset');
    if (rlLimit) responseHeaders['X-RateLimit-Limit'] = rlLimit;
    if (rlRemaining) responseHeaders['X-RateLimit-Remaining'] = rlRemaining;
    if (rlReset) responseHeaders['X-RateLimit-Reset'] = rlReset;

    return new Response(teeStream, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  // Non-streaming path — check cache first (skip when tools are present)
  const hasTools = body.tools && body.tools.length > 0;
  const cacheKey = hasTools ? null : chatCacheKey({
    model: resolvedModel,
    messages: body.messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
    top_p: body.top_p,
    frequency_penalty: body.frequency_penalty,
    presence_penalty: body.presence_penalty,
    repetition_penalty: body.repetition_penalty,
    seed: body.seed,
    stop: body.stop,
    response_format: body.response_format,
    reasoning_effort: body.reasoning_effort,
  });
  if (cacheKey) {
    const cached = await getCache(cacheKey);
    if (cached) {
      c.res.headers.set('X-Cache', 'HIT');
      return c.json(JSON.parse(cached));
    }
  }

  const resolved = await resolveAndCall(body);

  if ('error' in resolved) {
    await insertLlmLog({
      agent_id: callerAgentId,
      model: resolvedModel,
      provider: 'unknown',
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_ms: 0,
      status: 'error',
      error_message: resolved.error?.message || 'Unknown error',
      key_hash: authUser.key_hash,
    });
    return c.json({ error: { message: resolved.error?.message || 'Unknown error', code: resolved.status || 502 } }, resolved.status as 400 | 402 | 429 | 502);
  }

  const cost = calcModelCost(
    resolvedModel,
    resolved.usage.prompt_tokens,
    resolved.usage.completion_tokens,
  );

  c.res.headers.set('X-Usage-Cost', cost.toFixed(8));
  if (resolved.provider) c.res.headers.set('X-Provider', resolved.provider);

  if (cost > 0 && authUser.auth_method !== 'router_token') {
    const costCents = Math.round(cost * 100);
    await pgPool.query(
      'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
      [costCents, callerAgentId],
    ).catch(() => {});
  }

  await insertLlmLog({
    agent_id: callerAgentId,
    model: resolvedModel,
    provider: resolved.provider,
    prompt_tokens: resolved.usage.prompt_tokens,
    completion_tokens: resolved.usage.completion_tokens,
    total_tokens: resolved.usage.total_tokens,
    cost_usd: cost,
    latency_ms: resolved.latency_ms,
    status: 'success',
    key_hash: authUser.key_hash,
  });

  const response = makeChatCompletion(resolved, body.model);
  if (cacheKey) {
    await setCache(cacheKey, JSON.stringify(response));
  }
  return c.json(response);
});

// ── POST /v1/completions — legacy text completions (OpenAI/LiteLLM parity) ──
// Maps prompt→messages internally, delegates to same chat pipeline.

const completionsBodySchema = z.object({
  model: z.string().min(1),
  prompt: z.union([z.string(), z.array(z.string())]).transform(p => {
    if (Array.isArray(p)) return p.join('\n');
    return p;
  }),
  temperature: z.number().optional(),
  max_tokens: z.number().int().positive().optional(),
  stream: z.boolean().optional(),
  top_p: z.number().min(0).max(2).optional(),
  frequency_penalty: z.number().min(-2).max(2).optional(),
  presence_penalty: z.number().min(-2).max(2).optional(),
  stop: z.union([z.string(), z.array(z.string())]).optional(),
  seed: z.number().int().optional(),
  logit_bias: z.record(z.number().min(-100).max(100)).optional(),
  user: z.string().optional(),
});

chatRoutes.post('/completions', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required.', code: 401 } }, 401);
  }

  const callerAgentId = authUser.agent_id;

  const raw = await c.req.json().catch(() => null);
  if (raw === null) {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }
  const parsed = completionsBodySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: { message: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '), code: 400 } }, 400);
  }
  const body = parsed.data;

  // Convert legacy prompt to chat messages
  const messages: ChatMessage[] = [{ role: 'user', content: body.prompt }];
  const chatBody: ChatRequestBody = {
    model: body.model,
    messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
    stream: body.stream,
    top_p: body.top_p,
    frequency_penalty: body.frequency_penalty,
    presence_penalty: body.presence_penalty,
    stop: body.stop,
    seed: body.seed,
    logit_bias: body.logit_bias,
  };

  const effectiveModel = resolveModelId(chatBody.model);
  if (effectiveModel.candidates) {
    return c.json({ error: { message: `Ambiguous model "${chatBody.model}" matches multiple models. Use the full ID: ${effectiveModel.candidates.slice(0, 5).join(', ')}`, code: 400 } }, 400);
  }
  const resolvedModel = effectiveModel.modelId ?? chatBody.model;

  if (isModelDisabled(resolvedModel)) {
    return c.json({ error: { message: `Model is disabled: ${resolvedModel}`, code: 403 } }, 403);
  }
  const modelProvider = resolveProviderForModel(resolvedModel);
  if (modelProvider && isProviderDisabled(modelProvider)) {
    return c.json({ error: { message: `Provider is disabled: ${modelProvider}`, code: 403 } }, 403);
  }

  // Rate limit
  const redis = getRedis();
  const rlKey = `rl:${callerAgentId}:${new Date().toISOString().slice(0, 10)}`;
  const count = redis ? await redis.incr(rlKey) : 0;
  if (count === 1 && redis) await redis.expire(rlKey, 86400);
  if (count > 1000) {
    return c.json({ error: { message: 'Rate limit exceeded.', code: 429 } }, 429);
  }

  const resolved = await resolveAndCall(chatBody);

  if ('error' in resolved) {
    await insertLlmLog({
      agent_id: callerAgentId,
      model: resolvedModel,
      provider: 'unknown',
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_ms: 0,
      status: 'error',
      error_message: resolved.error?.message || 'Unknown error',
      key_hash: authUser.key_hash,
    });
    return c.json({ error: { message: resolved.error?.message || 'Unknown error', code: resolved.status || 502 } }, resolved.status as 400 | 402 | 429 | 502);
  }

  const content = resolved.content ?? '';

  // Convert chat response to legacy completions format
  const completionResponse = {
    id: `chatcmpl-${crypto.randomUUID().slice(0, 8)}`,
    object: 'text_completion',
    created: Math.floor(Date.now() / 1000),
    model: body.model,
    choices: [{
      text: content,
      index: 0,
      finish_reason: 'stop' as const,
    }],
    usage: {
      prompt_tokens: resolved.usage.prompt_tokens,
      completion_tokens: resolved.usage.completion_tokens,
      total_tokens: resolved.usage.total_tokens,
    },
  };

  const cost = calcModelCost(resolvedModel, resolved.usage.prompt_tokens, resolved.usage.completion_tokens);
  c.res.headers.set('X-Usage-Cost', cost.toFixed(8));
  if (resolved.provider) c.res.headers.set('X-Provider', resolved.provider);

  if (cost > 0 && authUser.auth_method !== 'router_token') {
    const costCents = Math.round(cost * 100);
    await pgPool.query(
      'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
      [costCents, callerAgentId],
    ).catch(() => {});
  }

  await insertLlmLog({
    agent_id: callerAgentId,
    model: resolvedModel,
    provider: resolved.provider ?? 'unknown',
    prompt_tokens: resolved.usage.prompt_tokens,
    completion_tokens: resolved.usage.completion_tokens,
    total_tokens: resolved.usage.total_tokens,
    cost_usd: cost,
    latency_ms: resolved.latency_ms,
    status: 'success',
    key_hash: authUser.key_hash,
  });

  return c.json(completionResponse);
});
