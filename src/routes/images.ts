import { Hono } from 'hono';
import { config } from '../config.js';
import { getAuth } from '../middleware/auth.js';
import { insertLlmLog } from './logs.js';

export const imageRoutes = new Hono();

interface ImageGenBody {
  model: string;
  prompt: string;
  n?: number;
  size?: string;
  response_format?: string;
  quality?: string;
  style?: string;
}

function upstreamModel(modelId: string): string {
  const prefixes = ['cf/', 'deepseek/', 'openrouter/', 'ollama/'];
  for (const p of prefixes) {
    if (modelId.startsWith(p)) return modelId.slice(p.length);
  }
  return modelId;
}

imageRoutes.post('/images/generations', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required', code: 401 } }, 401);
  }

  let body: ImageGenBody;
  try {
    body = await c.req.json<ImageGenBody>();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  if (!body.model || !body.prompt) {
    return c.json({ error: { message: 'model and prompt are required', code: 400 } }, 400);
  }

  const base = config.cfAigw.base;
  const token = config.cfAigw.masterKey;
  if (!base || !token) {
    return c.json({ error: { message: 'Image generation not configured', code: 503 } }, 503);
  }

  const startTime = Date.now();
  try {
    const res = await fetch(`${base}/v1/images/generations`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...body,
        model: upstreamModel(body.model),
      }),
      signal: AbortSignal.timeout(120_000),
    });

    const data = await res.json() as Record<string, unknown>;
    const latency = Date.now() - startTime;

    if (!res.ok) {
      await insertLlmLog({
        agent_id: authUser.agent_id,
        model: body.model,
        provider: 'cf-aigw',
        prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
        cost_usd: 0,
        latency_ms: latency,
        status: 'error',
        error_message: JSON.stringify(data).slice(0, 500),
        key_hash: authUser.key_hash,
      });
      const msg = (data?.error as { message?: string })?.message || data?.message || 'Image generation failed';
      const code = (res.status >= 400 ? res.status : 502) as 400|401|402|403|404|429|500|502|503;
      return c.json({ error: { message: String(msg), code } }, code);
    }

    await insertLlmLog({
      agent_id: authUser.agent_id,
      model: body.model,
      provider: 'cf-aigw',
      prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
      cost_usd: 0,
      latency_ms: latency,
      status: 'success',
      key_hash: authUser.key_hash,
    });

    return c.json(data, res.status as 200 | 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ error: { message, code: 'server_error' } }, 502);
  }
});
