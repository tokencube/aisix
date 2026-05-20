import { config } from '../config.js';
import type { ChatRequest, ChatResult, ModelInfo, Provider } from './types.js';
import { createFetch } from './proxy.js';

interface AnthropicContentBlock {
  type: 'text' | 'tool_use';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface AnthropicResponse {
  id: string;
  type: 'message';
  role: 'assistant';
  model: string;
  content: AnthropicContentBlock[];
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null;
  stop_sequence: string | null;
  usage: { input_tokens: number; output_tokens: number };
}

const BASE = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';

function apiKey(): string {
  return config.anthropic?.apiKey || '';
}

function stripPrefix(modelId: string): string {
  const prefixes = ['anthropic/', 'cf/', 'deepseek/', 'openrouter/', 'ollama/', 'openai/'];
  for (const p of prefixes) {
    if (modelId.startsWith(p)) return modelId.slice(p.length);
  }
  return modelId;
}

/** Convert OpenAI-format messages to Anthropic Messages API format. */
function convertMessages(messages: ChatRequest['messages']): {
  system?: string;
  messages: { role: 'user' | 'assistant'; content: string | any[] }[];
} {
  let system: string | undefined;
  const converted: { role: 'user' | 'assistant'; content: string }[] = [];

  for (const m of messages) {
    if (m.role === 'system') {
      system = (system || '') + (m.content || '') + '\n';
      continue;
    }
    let role: 'user' | 'assistant';
    if (m.role === 'user') role = 'user';
    else if (m.role === 'assistant') role = 'assistant';
    else continue; // skip tool messages for simplicity

    converted.push({ role, content: m.content || '' });
  }

  // Anthropic requires alternating user/assistant, starting with user
  const merged: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const m of converted) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) {
      last.content += '\n\n' + m.content;
    } else {
      merged.push(m);
    }
  }
  if (merged.length > 0 && merged[0]?.role === 'assistant') {
    merged.unshift({ role: 'user', content: 'Hello' });
  }

  return { system: system?.trim() || undefined, messages: merged };
}

async function chat(req: ChatRequest): Promise<ChatResult> {
  const start = Date.now();
  const key = apiKey();
  if (!key) {
    return { success: false, error: 'Anthropic API key not configured', status: 500, latency_ms: 0 };
  }

  const doFetch = createFetch();
  try {
    const { system, messages: antMessages } = convertMessages(req.messages);

    const body: Record<string, unknown> = {
      model: stripPrefix(req.model),
      messages: antMessages,
      max_tokens: req.max_tokens ?? 4096,
    };
    if (system) body.system = system;
    if (req.temperature !== undefined) body.temperature = req.temperature;
    if (req.top_p !== undefined) body.top_p = req.top_p;
    if (req.stop) {
      body.stop_sequences = Array.isArray(req.stop) ? req.stop : [req.stop];
    }

    const res = await doFetch(`${BASE}/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': ANTHROPIC_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      return { success: false, error: `Anthropic ${res.status}: ${text}`, status: res.status, latency_ms: latency, retryable };
    }

    const json = (await res.json()) as AnthropicResponse;
    const textBlocks = json.content?.filter((c) => c.type === 'text') || [];
    const content = textBlocks.map((c) => c.text || '').join('\n') || null;

    return {
      success: true,
      data: {
        content,
        model: json.model || req.model,
        usage: {
          prompt_tokens: json.usage?.input_tokens || 0,
          completion_tokens: json.usage?.output_tokens || 0,
          total_tokens: (json.usage?.input_tokens || 0) + (json.usage?.output_tokens || 0),
        },
      },
      latency_ms: latency,
    };
  } catch (err) {
    return { success: false, error: String(err), status: 502, latency_ms: Date.now() - start, retryable: true };
  }
}

async function listModels(): Promise<ModelInfo[]> {
  return [
    { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', owned_by: 'anthropic' },
    { id: 'claude-opus-4-7', name: 'Claude Opus 4.7', owned_by: 'anthropic' },
    { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', owned_by: 'anthropic' },
  ];
}

export const anthropicDirectProvider: Provider = {
  name: 'anthropic-direct',
  chat,
  listModels,
};
