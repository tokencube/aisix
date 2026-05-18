import { config } from '../config.js';
import type { EmbedRequest, EmbedResult, Provider } from './types.js';

interface OllamaEmbedResponse {
  embeddings: number[][];
}

async function embed(req: EmbedRequest): Promise<EmbedResult> {
  const start = Date.now();
  const baseUrl = config.ollama.baseUrl;
  if (!baseUrl) {
    return { success: false, error: 'Ollama base URL not configured', latency_ms: 0 };
  }

  try {
    const input = Array.isArray(req.input) ? req.input : [req.input];
    const embeddings: number[][] = [];

    for (const text of input) {
      const res = await fetch(`${baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: req.model, input: text }),
        signal: AbortSignal.timeout(30_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { success: false, error: `Ollama ${res.status}: ${errText}`, latency_ms: Date.now() - start };
      }

      const json = (await res.json()) as OllamaEmbedResponse;
      if (!json.embeddings?.[0]?.length) {
        return { success: false, error: 'Empty embedding from Ollama', latency_ms: Date.now() - start };
      }
      embeddings.push(json.embeddings[0]);
    }

    return {
      success: true,
      data: {
        object: 'list',
        data: embeddings.map((embedding, i) => ({ object: 'embedding', index: i, embedding })),
        model: req.model,
        usage: { prompt_tokens: 0, total_tokens: 0 },
      },
      latency_ms: Date.now() - start,
    };
  } catch (err) {
    return { success: false, error: String(err), latency_ms: Date.now() - start };
  }
}

export const ollamaProvider: Provider = {
  name: 'ollama',
  embed,
};
