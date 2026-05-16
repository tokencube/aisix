import { config } from '../config.js';

interface ChatRequest {
  model: string;
  messages: { role: string; content: string }[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  reasoning_effort?: string;
}

interface ChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    message: { role: string; content: string };
    finish_reason: string;
  }[];
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

interface NonStreamResult {
  success: boolean;
  data?: {
    content: string;
    model: string;
    usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  };
  error?: string;
  latency_ms: number;
}

export async function callCfAigw(req: ChatRequest): Promise<NonStreamResult> {
  const start = Date.now();
  const base = config.cfAigw.base;
  const token = config.cfAigw.masterKey;

  if (!base || !token) {
    return { success: false, error: 'CF AI Gateway not configured', latency_ms: 0 };
  }

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: req.model,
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

    const json = (await res.json()) as ChatResponse;
    const choice = json.choices?.[0];
    if (!choice?.message?.content) {
      return { success: false, error: 'Empty response from CF AIGW', latency_ms: latency };
    }

    return {
      success: true,
      data: {
        content: choice.message.content,
        model: json.model || req.model,
        usage: json.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      },
      latency_ms: latency,
    };
  } catch (err) {
    return { success: false, error: String(err), latency_ms: Date.now() - start };
  }
}

export async function callCfAigwStream(req: ChatRequest): Promise<Response> {
  const base = config.cfAigw.base;
  const token = config.cfAigw.masterKey;

  if (!base || !token) {
    return new Response(
      'data: {"error":"CF AI Gateway not configured"}\n\ndata: [DONE]\n',
      { status: 500, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }

  try {
    return await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: req.model,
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

export async function fetchModels(): Promise<{ id: string; name?: string; created?: number }[]> {
  const base = config.cfAigw.base;
  const token = config.cfAigw.masterKey;
  if (!base || !token) return [];

  try {
    const res = await fetch(`${base}/models`, {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { id: string; name?: string; created?: number }[] };
    return json.data ?? [];
  } catch {
    return [];
  }
}
