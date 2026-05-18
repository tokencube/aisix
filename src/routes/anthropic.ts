import { Hono } from 'hono';
import { getModelRegistry, getModelProvider, getModel, calcModelCost, isModelDisabled, isProviderDisabled } from '../lib/model-registry.js';
import { getProvider } from '../providers/registry.js';
import { getAuth } from '../middleware/auth.js';
import { getRedis } from '../lib/redis.js';
import { pgPool } from '../db/pool.js';

export const anthropicRoutes = new Hono();

interface AnthropicRequest {
  model: string;
  messages: { role: string; content: string | { type: string; text?: string }[] }[];
  max_tokens: number;
  temperature?: number;
  stream?: boolean;
  system?: string;
  stop_sequences?: string[];
}

/** Normalize Anthropic model version strings: claude-sonnet-4-6 ↔ claude-sonnet-4.6 */
export function normModel(name: string): string {
  return name.replace(/\.(\d+)$/, '-$1');
}

export function resolveAnthropicModel(modelId: string): string | null {
  const reg = getModelRegistry();

  // Direct match — but only if it has a configured provider
  if (reg[modelId] && getModelProvider(modelId)) return modelId;

  // Try anthropic/ prefix — only if it has a provider
  const prefixed = `anthropic/${modelId}`;
  if (reg[prefixed] && getModelProvider(prefixed)) return prefixed;

  // Collect fuzzy matches, prefer ones with a configured provider
  const normalized = normModel(modelId);
  const candidates: string[] = [];
  for (const key of Object.keys(reg)) {
    if (key.endsWith(`/${modelId}`) || key === modelId) {
      candidates.push(key);
    }
    // Match with dot/dash normalization (claude-sonnet-4-6 ↔ claude-sonnet-4.6)
    if (modelId.startsWith('claude-') && normModel(key).includes(normalized)) {
      candidates.push(key);
    }
  }
  // Prefer candidates with a provider, then take the first
  candidates.sort((a, b) => {
    const aHas = !!getModelProvider(a);
    const bHas = !!getModelProvider(b);
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    return 0;
  });
  return candidates[0] || null;
}

export function normalizeMessages(messages: AnthropicRequest['messages']): { role: string; content: string }[] {
  return messages.map((m) => {
    let content = '';
    if (typeof m.content === 'string') {
      content = m.content;
    } else if (Array.isArray(m.content)) {
      for (const block of m.content) {
        if (block.type === 'text' && block.text) content += block.text;
      }
    }
    return { role: m.role, content };
  });
}

export function makeAnthropicResponse(internalResult: {
  content: string | null;
  model: string;
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}, originalModel: string) {
  return {
    id: `msg_${Date.now()}`,
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: internalResult.content || '' }],
    model: originalModel,
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: internalResult.usage.prompt_tokens,
      output_tokens: internalResult.usage.completion_tokens,
    },
  };
}

anthropicRoutes.post('/messages', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { type: 'authentication_error', message: 'Missing or invalid x-api-key header' } }, 401);
  }

  const callerAgentId = authUser.agent_id;

  // Rate limit
  const redis = getRedis();
  const rlKey = `rl:${callerAgentId}:${new Date().toISOString().slice(0, 10)}`;
  const count = redis ? await redis.incr(rlKey) : 0;
  if (count === 1 && redis) await redis.expire(rlKey, 86400);
  if (count > 1000) {
    return c.json({ error: { type: 'rate_limit_error', message: 'Rate limit exceeded. Max 1000 calls per day.' } }, 429);
  }

  // Balance check (skip for router_token/internal calls)
  if (authUser.auth_method !== 'router_token') {
    const { rows: balRows } = await pgPool.query<{ balance_cents: number }>(
      'SELECT balance_cents FROM users WHERE agent_id = $1',
      [callerAgentId],
    );
    if (!balRows[0] || Number(balRows[0].balance_cents) <= 0) {
      return c.json({ error: { type: 'payment_required', message: 'Insufficient balance. Top up to continue.' } }, 402);
    }
  }

  let body: AnthropicRequest;
  try {
    body = await c.req.json<AnthropicRequest>();
  } catch {
    return c.json({ error: { type: 'invalid_request_error', message: 'Invalid JSON body' } }, 400);
  }

  if (!body.model || !body.messages?.length) {
    return c.json({ error: { type: 'invalid_request_error', message: 'model and messages are required' } }, 400);
  }

  if (!body.max_tokens) {
    return c.json({ error: { type: 'invalid_request_error', message: 'max_tokens is required' } }, 400);
  }

  const resolvedModel = resolveAnthropicModel(body.model);
  if (!resolvedModel) {
    return c.json({ error: { type: 'invalid_request_error', message: `Unknown model: ${body.model}` } }, 400);
  }

  // Reject disabled models
  if (isModelDisabled(resolvedModel)) {
    return c.json({ error: { type: 'invalid_request_error', message: `Model is disabled: ${resolvedModel}` } }, 403);
  }
  const resolvedProvider = getModelProvider(resolvedModel);
  if (resolvedProvider && isProviderDisabled(resolvedProvider)) {
    return c.json({ error: { type: 'invalid_request_error', message: `Provider is disabled: ${resolvedProvider}` } }, 403);
  }

  const providerName = getModelProvider(resolvedModel) || 'cf-aigw';

  const provider = getProvider(providerName);
  if (!provider) {
    return c.json({ error: { type: 'server_error', message: `Provider not available: ${providerName}` } }, 502);
  }

  const modelSpec = getModel(resolvedModel);
  const upstreamModelId = modelSpec?.upstream_model_id ?? resolvedModel;

  const messages = normalizeMessages(body.messages);

  // Inject system prompt as a system message
  if (body.system) {
    messages.unshift({ role: 'system', content: body.system });
  }

  // Streaming path
  if (body.stream) {
    if (!provider.chatStream) {
      return c.json({ error: { type: 'server_error', message: 'Streaming not supported by provider' } }, 502);
    }
    const upstream = await provider.chatStream({
      model: upstreamModelId,
      messages,
      temperature: body.temperature,
      max_tokens: body.max_tokens,
    });

    if (!upstream.ok && upstream.status !== 200) {
      const text = await upstream.text().catch(() => '');
      // Bill failed streaming calls — upstream may still charge
      const maxTok = body.max_tokens || 4096;
      const failCost = calcModelCost(resolvedModel, 0, maxTok);
      if (failCost > 0 && authUser.auth_method !== 'router_token') {
        const failCostCents = Math.round(failCost * 100);
        await pgPool.query(
          'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
          [failCostCents, callerAgentId],
        ).catch(() => {});
      }
      return c.json({ error: { type: 'server_error', message: `${providerName} ${upstream.status}: ${text}` } }, 502);
    }

    // Bill streaming call — estimate from max_tokens (conservative)
    const estStreamCost = calcModelCost(resolvedModel, 0, body.max_tokens || 4096);
    if (estStreamCost > 0 && authUser.auth_method !== 'router_token') {
      const estStreamCents = Math.round(estStreamCost * 100);
      await pgPool.query(
        'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
        [estStreamCents, callerAgentId],
      ).catch(() => {});
    }

    // Transform SSE stream from OpenAI format to Anthropic format
    const encoder = new TextEncoder();
    let msgId = `msg_${Date.now()}`;
    let started = false;
    let inputTokens = 0;
    let outputTokens = 0;

    const transformedStream = new ReadableStream({
      async start(controller) {
        const reader = upstream.body!.getReader();
        const decoder = new TextDecoder();
        let buf = '';

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';

            for (const line of lines) {
              if (!line.startsWith('data: ')) continue;
              const data = line.slice(6);
              if (data === '[DONE]') {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`));
                continue;
              }
              try {
                const chunk = JSON.parse(data);
                const delta = chunk.choices?.[0]?.delta;
                if (!delta) continue;

                if (!started) {
                  started = true;
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'message_start', message: { id: msgId, type: 'message', role: 'assistant', content: [], model: body.model } })}\n\n`));
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`));
                }

                const content = delta.content || '';
                if (content) {
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: content } })}\n\n`));
                }

                // Track usage from final chunk
                if (chunk.usage) {
                  inputTokens = chunk.usage.prompt_tokens || 0;
                  outputTokens = chunk.usage.completion_tokens || 0;
                }
              } catch {}
            }
          }
        } catch {}

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`));
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: outputTokens } })}\n\n`));
        controller.close();
      },
    });

    return new Response(transformedStream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  }

  // Non-streaming path
  if (!provider.chat) {
    return c.json({ error: { type: 'server_error', message: 'Chat not supported by provider' } }, 502);
  }
  const result = await provider.chat({
    model: upstreamModelId,
    messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
  });

  if (!result.success) {
    // Bill failed Anthropic calls — upstream may still charge
    const maxTok = body.max_tokens || 4096;
    const failCost = calcModelCost(resolvedModel, 0, maxTok);
    if (failCost > 0 && authUser.auth_method !== 'router_token') {
      const failCostCents = Math.round(failCost * 100);
      await pgPool.query(
        'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
        [failCostCents, callerAgentId],
      ).catch(() => {});
    }
    return c.json({ error: { type: 'server_error', message: result.error || 'LLM call failed' } }, 502);
  }

  // Deduct cost for non-streaming Anthropic call
  const anthroCost = calcModelCost(resolvedModel, result.data!.usage.prompt_tokens, result.data!.usage.completion_tokens);
  if (anthroCost > 0 && authUser.auth_method !== 'router_token') {
    const anthroCostCents = Math.round(anthroCost * 100);
    await pgPool.query(
      'UPDATE users SET balance_cents = GREATEST(0, balance_cents - $1) WHERE agent_id = $2',
      [anthroCostCents, callerAgentId],
    ).catch(() => {});
  }

  return c.json(makeAnthropicResponse({
    content: result.data!.content,
    model: result.data!.model,
    usage: result.data!.usage,
  }, body.model));
});
