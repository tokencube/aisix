import { config } from '../config.js';
import type { ChatRequest, ChatResult, EmbedRequest, EmbedResult, ModelInfo, Provider } from './types.js';
import { createFetch } from './proxy.js';

interface OaiChatResponse {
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

const BASE = 'https://api.openai.com/v1';

function apiKey(): string {
  return config.openai?.apiKey || '';
}

function stripPrefix(modelId: string): string {
  const prefixes = ['openai/', 'cf/', 'deepseek/', 'openrouter/', 'ollama/'];
  for (const p of prefixes) {
    if (modelId.startsWith(p)) return modelId.slice(p.length);
  }
  return modelId;
}

async function chat(req: ChatRequest): Promise<ChatResult> {
  const start = Date.now();
  const key = apiKey();
  if (!key) {
    return { success: false, error: 'OpenAI API key not configured', status: 500, latency_ms: 0 };
  }

  const doFetch = createFetch();
  try {
    const body: Record<string, unknown> = {
      model: stripPrefix(req.model),
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.max_tokens ?? 4096,
      stream: false,
    };
    if (req.top_p !== undefined) body.top_p = req.top_p;
    if (req.frequency_penalty !== undefined) body.frequency_penalty = req.frequency_penalty;
    if (req.presence_penalty !== undefined) body.presence_penalty = req.presence_penalty;
    if (req.seed !== undefined) body.seed = req.seed;
    if (req.stop) body.stop = req.stop;
    if (req.response_format) body.response_format = req.response_format;
    if (req.tools) body.tools = req.tools;
    if (req.tool_choice) body.tool_choice = req.tool_choice;
    if (req.reasoning_effort) body.reasoning_effort = req.reasoning_effort;

    const res = await doFetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: `OpenAI ${res.status}: ${text}`, status: res.status, latency_ms: latency, retryable };
    }

    const json = (await res.json()) as OaiChatResponse;
    const choice = json.choices?.[0];
    const msg = choice?.message;
    const content = msg?.content ?? null;
    const reasoning = msg?.reasoning_content;
    const toolCalls = msg?.tool_calls;
    if (!content && !toolCalls?.length) {
      return { success: false, error: 'Empty response from OpenAI', status: 502, latency_ms: latency, retryable: true };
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
  const key = apiKey();
  if (!key) {
    return new Response(
      'data: {"error":"OpenAI API key not configured"}\n\ndata: [DONE]\n',
      { status: 500, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }

  const doFetch = createFetch();
  try {
    const body: Record<string, unknown> = {
      model: stripPrefix(req.model),
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.max_tokens ?? 4096,
      stream: true,
    };
    if (req.top_p !== undefined) body.top_p = req.top_p;
    if (req.frequency_penalty !== undefined) body.frequency_penalty = req.frequency_penalty;
    if (req.presence_penalty !== undefined) body.presence_penalty = req.presence_penalty;
    if (req.seed !== undefined) body.seed = req.seed;
    if (req.stop) body.stop = req.stop;
    if (req.response_format) body.response_format = req.response_format;
    if (req.tools) body.tools = req.tools;
    if (req.tool_choice) body.tool_choice = req.tool_choice;
    if (req.reasoning_effort) body.reasoning_effort = req.reasoning_effort;

    return await doFetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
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
  const key = apiKey();
  if (!key) {
    return { success: false, error: 'OpenAI API key not configured', status: 500, latency_ms: 0 };
  }

  const doFetch = createFetch();
  try {
    const body: Record<string, unknown> = {
      model: stripPrefix(req.model),
      input: req.input,
    };
    if (req.encoding_format) body.encoding_format = req.encoding_format;
    if (req.dimensions) body.dimensions = req.dimensions;

    const res = await doFetch(`${BASE}/embeddings`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: `OpenAI ${res.status}: ${text}`, status: res.status, latency_ms: latency, retryable };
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
  const key = apiKey();
  if (!key) return [];
  const doFetch = createFetch();
  try {
    const res = await doFetch(`${BASE}/models`, {
      headers: { 'Authorization': `Bearer ${key}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: ModelInfo[] };
    return json.data ?? [];
  } catch {
    return [];
  }
}

export const openaiDirectProvider: Provider = {
  name: 'openai-direct',
  chat,
  chatStream,
  embed,
  listModels,
};
