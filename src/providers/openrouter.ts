import { config } from '../config.js';
import type { ChatRequest, ChatResult, EmbedRequest, EmbedResult, ModelInfo, Provider } from './types.js';

interface OrChatResponse {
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

function upstreamModel(modelId: string): string {
  // Strip openrouter/ prefix — OpenRouter API expects provider/model
  return modelId.replace(/^openrouter\//, '');
}

const BASE = 'https://openrouter.ai/api/v1';

function apiKey(): string {
  return config.openrouter?.apiKey || '';
}

async function chat(req: ChatRequest): Promise<ChatResult> {
  const start = Date.now();
  const key = apiKey();
  if (!key) {
    return { success: false, error: 'OpenRouter API key not configured', status: 500, latency_ms: 0 };
  }

  try {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://router.zmail.bot',
      },
      body: JSON.stringify(buildChatBody(req, false)),
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const raw = await res.text().catch(() => '');
      // Try to extract a clean message from JSON error response
      let text = raw;
      try {
        const j = JSON.parse(raw);
        text = j.error?.message || j.message || raw;
      } catch {
        text = raw.replace(/\s*\{[\s\S]*$/, '').trim() || raw;
      }
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: text, status: res.status, latency_ms: latency, retryable };
    }

    const json = (await res.json()) as OrChatResponse;
    const choice = json.choices?.[0];
    const msg = choice?.message;
    const content = msg?.content ?? null;
    const reasoning = msg?.reasoning_content;
    const toolCalls = msg?.tool_calls;
    if (!content && !toolCalls?.length) {
      return { success: false, error: 'Empty response from OpenRouter', status: 502, latency_ms: latency, retryable: true };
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

function buildChatBody(req: ChatRequest, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: upstreamModel(req.model),
    messages: req.messages,
    temperature: req.temperature ?? 0.7,
    max_tokens: req.max_tokens ?? 4096,
    stream,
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
  return body;
}

async function chatStream(req: ChatRequest): Promise<Response> {
  const key = apiKey();
  if (!key) {
    return new Response(
      'data: {"error":"OpenRouter API key not configured"}\n\ndata: [DONE]\n',
      { status: 500, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }

  try {
    return await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://router.zmail.bot',
      },
      body: JSON.stringify(buildChatBody(req, true)),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    return new Response(
      `data: {"error":"${String(err).replace(/"/g, '\\"')}"}\n\ndata: [DONE]\n`,
      { status: 502, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }
}

async function listModels(): Promise<ModelInfo[]> {
  const key = apiKey();
  if (!key) return [];
  try {
    const res = await fetch(`${BASE}/models`, {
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

async function embed(req: EmbedRequest): Promise<EmbedResult> {
  const start = Date.now();
  const key = apiKey();
  if (!key) {
    return { success: false, error: 'OpenRouter API key not configured', status: 500, latency_ms: 0 };
  }

  try {
    const body: Record<string, unknown> = {
      model: upstreamModel(req.model),
      input: req.input,
    };
    if (req.encoding_format) body.encoding_format = req.encoding_format;
    if (req.dimensions) body.dimensions = req.dimensions;

    const res = await fetch(`${BASE}/embeddings`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://router.zmail.bot',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const raw = await res.text().catch(() => '');
      // Try to extract a clean message from JSON error response
      let text = raw;
      try {
        const j = JSON.parse(raw);
        text = j.error?.message || j.message || raw;
      } catch {
        text = raw.replace(/\s*\{[\s\S]*$/, '').trim() || raw;
      }
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: text, status: res.status, latency_ms: latency, retryable };
    }

    // embed success path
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
    return { success: false, error: String(err), latency_ms: Date.now() - start, retryable: true };
  }
}

export const openrouterProvider: Provider = {
  name: 'openrouter',
  chat,
  chatStream,
  embed,
  listModels,
};
