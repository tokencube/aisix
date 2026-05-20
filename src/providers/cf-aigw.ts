import { config } from '../config.js';
import { getModel } from '../lib/model-registry.js';
import { logger } from '../lib/logger.js';
import type { ChatRequest, ChatResult, EmbedRequest, EmbedResult, ModelInfo, Provider } from './types.js';

interface CfChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    message: {
      role: string;
      content: string | null;
      reasoning_content?: string;
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
    };
    finish_reason: string;
  }[];
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

const base = () => config.cfAigw.base;
const token = () => config.cfAigw.masterKey;

function stripProviderPrefix(modelId: string): string {
  const prefixes = ['cf/', 'deepseek/', 'openrouter/', 'ollama/'];
  for (const p of prefixes) {
    if (modelId.startsWith(p)) return modelId.slice(p.length);
  }
  return modelId;
}

function upstreamModel(modelId: string): string {
  return getModel(modelId)?.upstream_model_id
    ?? getModel(stripProviderPrefix(modelId))?.upstream_model_id
    ?? modelId;
}

async function chat(req: ChatRequest): Promise<ChatResult> {
  const start = Date.now();
  logger.warn({ base: base() ? 'set' : 'empty', token: token() ? 'set' : 'empty' }, 'cf-aigw chat() called');

  if (!base() || !token()) {
    return { success: false, error: 'CF AI Gateway not configured', status: 500, latency_ms: 0 };
  }

  try {
    const resolvedModel = upstreamModel(req.model);
    logger.warn({ reqModel: req.model, resolvedModel }, 'cf-aigw resolved model');

    const body: Record<string, unknown> = {
      model: resolvedModel,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.max_tokens ?? 4096,
      stream: false,
    };
    if (req.top_p !== undefined) body.top_p = req.top_p;
    if (req.frequency_penalty !== undefined) body.frequency_penalty = req.frequency_penalty;
    if (req.presence_penalty !== undefined) body.presence_penalty = req.presence_penalty;
    if (req.repetition_penalty !== undefined) body.repetition_penalty = req.repetition_penalty;
    if (req.seed !== undefined) body.seed = req.seed;
    if (req.stop) body.stop = req.stop;
    if (req.response_format) body.response_format = req.response_format;
    if (req.stream_options) body.stream_options = req.stream_options;
    if (req.tools) body.tools = req.tools;
    if (req.tool_choice) body.tool_choice = req.tool_choice;
    if (req.reasoning_effort) body.reasoning_effort = req.reasoning_effort;

    const url = `${base()}/v1/chat/completions`;
    logger.warn({ reqModel: req.model, resolvedModel, url, modelInBody: body.model, msgCount: (req.messages as unknown[] | undefined)?.length }, 'cf-aigw chat request');

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      logger.warn({ status: res.status, body: text.slice(0, 500), reqModel: req.model, resolvedModel, url }, 'cf-aigw chat FAILED');
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: `CF AIGW ${res.status}: ${text}`, status: res.status, latency_ms: latency, retryable };
    }

    const json = (await res.json()) as CfChatResponse;
    const choice = json.choices?.[0];
    const msg = choice?.message;
    const content = msg?.content || msg?.reasoning_content || null;
    const reasoning = msg?.reasoning_content;
    const toolCalls = msg?.tool_calls;
    if (!content && !toolCalls?.length) {
      return { success: false, error: 'Empty response from CF AIGW', status: 502, latency_ms: latency, retryable: true };
    }

    return {
      success: true,
      data: {
        content,
        model: json.model || req.model,
        usage: json.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        ...(toolCalls ? { tool_calls: toolCalls } : {}),
        ...(reasoning ? { reasoning_content: reasoning } : {}),
      },
      latency_ms: latency,
    };
  } catch (err) {
    return { success: false, error: String(err), status: 502, latency_ms: Date.now() - start, retryable: true };
  }
}

async function chatStream(req: ChatRequest): Promise<Response> {
  if (!base() || !token()) {
    return new Response(
      'data: {"error":"CF AI Gateway not configured"}\n\ndata: [DONE]\n',
      { status: 500, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }

  try {
    const body: Record<string, unknown> = {
      model: upstreamModel(req.model),
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.max_tokens ?? 4096,
      stream: true,
    };
    if (req.top_p !== undefined) body.top_p = req.top_p;
    if (req.frequency_penalty !== undefined) body.frequency_penalty = req.frequency_penalty;
    if (req.presence_penalty !== undefined) body.presence_penalty = req.presence_penalty;
    if (req.repetition_penalty !== undefined) body.repetition_penalty = req.repetition_penalty;
    if (req.seed !== undefined) body.seed = req.seed;
    if (req.stop) body.stop = req.stop;
    if (req.response_format) body.response_format = req.response_format;
    if (req.stream_options) body.stream_options = req.stream_options;
    if (req.tools) body.tools = req.tools;
    if (req.tool_choice) body.tool_choice = req.tool_choice;
    if (req.reasoning_effort) body.reasoning_effort = req.reasoning_effort;

    const upstream = await fetch(`${base()}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
    });
  } catch (err) {
    return new Response(
      `data: {"error":"${String(err).replace(/"/g, '\\"')}"}\n\ndata: [DONE]\n`,
      { status: 502, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }
}

async function embed(req: EmbedRequest): Promise<EmbedResult> {
  const start = Date.now();
  if (!base() || !token()) {
    return { success: false, error: 'CF AI Gateway not configured', status: 500, latency_ms: 0 };
  }

  try {
    const body: Record<string, unknown> = {
      model: upstreamModel(req.model),
      input: req.input,
    };
    if (req.encoding_format) body.encoding_format = req.encoding_format;
    if (req.dimensions) body.dimensions = req.dimensions;

    const res = await fetch(`${base()}/v1/embeddings`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: `CF AIGW ${res.status}: ${text}`, status: res.status, latency_ms: latency, retryable };
    }

    type EmbedData = NonNullable<EmbedResult['data']>;
    const json = (await res.json()) as EmbedData & { usage?: EmbedData['usage'] };
    return {
      success: true,
      data: {
        object: 'list',
        data: json.data,
        model: json.model || req.model,
        usage: json.usage || { prompt_tokens: 0, total_tokens: 0 },
      },
      latency_ms: latency,
    };
  } catch (err) {
    return { success: false, error: String(err), status: 502, latency_ms: Date.now() - start, retryable: true };
  }
}

async function listModels(): Promise<ModelInfo[]> {
  if (!base() || !token()) return [];
  try {
    const res = await fetch(`${base()}/v1/models`, {
      headers: { 'Authorization': `Bearer ${token()}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: ModelInfo[] };
    return json.data ?? [];
  } catch {
    return [];
  }
}

export const cfAigwProvider: Provider = {
  name: 'cf-aigw',
  chat,
  chatStream,
  embed,
  listModels,
};

// Re-export standalone functions for backwards compat
export { chat as callCfAigw, chatStream as callCfAigwStream, listModels as fetchModels };
