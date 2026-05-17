import { config } from '../config.js';
import { getModel } from '../lib/model-registry.js';
import type { ChatRequest, ChatResult, ModelInfo, Provider } from './types.js';

interface CfChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: { index: number; message: { role: string; content: string; reasoning_content?: string }; finish_reason: string }[];
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

const base = () => config.cfAigw.base;
const token = () => config.cfAigw.masterKey;

function upstreamModel(modelId: string): string {
  return getModel(modelId)?.upstream_model_id ?? modelId;
}

async function chat(req: ChatRequest): Promise<ChatResult> {
  const start = Date.now();
  if (!base() || !token()) {
    return { success: false, error: 'CF AI Gateway not configured', latency_ms: 0 };
  }

  try {
    const res = await fetch(`${base()}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: upstreamModel(req.model),
        messages: req.messages,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.max_tokens ?? 4096,
        stream: false,
        ...(req.reasoning_effort ? { reasoning_effort: req.reasoning_effort } : {}),
      }),
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { success: false, error: `CF AIGW ${res.status}: ${text}`, latency_ms: latency };
    }

    const json = (await res.json()) as CfChatResponse;
    const choice = json.choices?.[0];
    const content = choice?.message?.content || choice?.message?.reasoning_content || '';
    if (!content) {
      return { success: false, error: 'Empty response from CF AIGW', latency_ms: latency };
    }

    return {
      success: true,
      data: {
        content,
        model: json.model || req.model,
        usage: json.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      },
      latency_ms: latency,
    };
  } catch (err) {
    return { success: false, error: String(err), latency_ms: Date.now() - start };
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
    return await fetch(`${base()}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: upstreamModel(req.model),
        messages: req.messages,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.max_tokens ?? 4096,
        stream: true,
        ...(req.reasoning_effort ? { reasoning_effort: req.reasoning_effort } : {}),
      }),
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
  if (!base() || !token()) return [];
  try {
    const res = await fetch(`${base()}/models`, {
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
  listModels,
};

// Re-export standalone functions for backwards compat
export { chat as callCfAigw, chatStream as callCfAigwStream, listModels as fetchModels };
