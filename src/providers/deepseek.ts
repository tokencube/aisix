import { config } from '../config.js';
import type { ChatRequest, ChatResult, ModelInfo, Provider } from './types.js';

interface DsChatResponse {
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

const BASE = 'https://api.deepseek.com/v1';

function apiKey(): string {
  return config.deepseek?.apiKey || '';
}

/** Strip provider prefixes like "deepseek/" from model IDs for the upstream API. */
function stripPrefix(modelId: string): string {
  const prefixes = ['deepseek/', 'cf/', 'openrouter/', 'ollama/'];
  for (const p of prefixes) {
    if (modelId.startsWith(p)) return modelId.slice(p.length);
  }
  return modelId;
}

async function chat(req: ChatRequest): Promise<ChatResult> {
  const start = Date.now();
  const key = apiKey();
  if (!key) {
    return { success: false, error: 'DeepSeek API key not configured', status: 500, latency_ms: 0 };
  }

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
    if (req.repetition_penalty !== undefined) body.repetition_penalty = req.repetition_penalty;
    if (req.seed !== undefined) body.seed = req.seed;
    if (req.stop) body.stop = req.stop;
    if (req.response_format) body.response_format = req.response_format;
    if (req.stream_options) body.stream_options = req.stream_options;
    if (req.tools) body.tools = req.tools;
    if (req.tool_choice) body.tool_choice = req.tool_choice;

    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: `DeepSeek ${res.status}: ${text}`, status: res.status, latency_ms: latency, retryable };
    }

    const json = (await res.json()) as DsChatResponse;
    const choice = json.choices?.[0];
    const msg = choice?.message;
    const content = msg?.content ?? null;
    const reasoning = msg?.reasoning_content;
    const toolCalls = msg?.tool_calls;
    if (!content && !toolCalls?.length) {
      return { success: false, error: 'Empty response from DeepSeek', status: 502, latency_ms: latency, retryable: true };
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
      'data: {"error":"DeepSeek API key not configured"}\n\ndata: [DONE]\n',
      { status: 500, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }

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
    if (req.repetition_penalty !== undefined) body.repetition_penalty = req.repetition_penalty;
    if (req.seed !== undefined) body.seed = req.seed;
    if (req.stop) body.stop = req.stop;
    if (req.response_format) body.response_format = req.response_format;
    if (req.stream_options) body.stream_options = req.stream_options;
    if (req.tools) body.tools = req.tools;
    if (req.tool_choice) body.tool_choice = req.tool_choice;

    return await fetch(`${BASE}/chat/completions`, {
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

async function listModels(): Promise<ModelInfo[]> {
  // DeepSeek API doesn't have a public /models endpoint; return known models
  return [
    { id: 'deepseek-chat', name: 'DeepSeek Chat (V3)', owned_by: 'deepseek' },
    { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner (R1)', owned_by: 'deepseek' },
  ];
}

export const deepseekProvider: Provider = {
  name: 'deepseek',
  chat,
  chatStream,
  listModels,
};
