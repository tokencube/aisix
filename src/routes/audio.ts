import { Hono } from 'hono';
import { config } from '../config.js';
import { getAuth } from '../middleware/auth.js';
import { insertLlmLog } from './logs.js';

export const audioRoutes = new Hono();

interface SpeechBody {
  model: string;
  input: string;
  voice: string;
  response_format?: string;
  speed?: number;
}

function upstreamModel(modelId: string): string {
  const prefixes = ['cf/', 'deepseek/', 'openrouter/', 'ollama/'];
  for (const p of prefixes) {
    if (modelId.startsWith(p)) return modelId.slice(p.length);
  }
  return modelId;
}

audioRoutes.post('/audio/speech', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required', code: 401 } }, 401);
  }

  let body: SpeechBody;
  try {
    body = await c.req.json<SpeechBody>();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  if (!body.model || !body.input || !body.voice) {
    return c.json({ error: { message: 'model, input, and voice are required', code: 400 } }, 400);
  }

  const base = config.cfAigw.base;
  const token = config.cfAigw.masterKey;
  if (!base || !token) {
    return c.json({ error: { message: 'Audio generation not configured', code: 503 } }, 503);
  }

  const startTime = Date.now();
  try {
    const res = await fetch(`${base}/v1/audio/speech`, {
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

    const latency = Date.now() - startTime;

    if (!res.ok) {
      let errorMsg = 'Audio generation failed';
      try {
        const data = await res.json() as Record<string, unknown>;
        errorMsg = String((data?.error as { message?: string })?.message || data?.message || errorMsg);
      } catch { /* non-JSON error body, use status text */ }
      await insertLlmLog({
        agent_id: authUser.agent_id,
        model: body.model,
        provider: 'cf-aigw',
        prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
        cost_usd: 0,
        latency_ms: latency,
        status: 'error',
        error_message: errorMsg.slice(0, 500),
        key_hash: authUser.key_hash,
      });
      const code = (res.status >= 400 ? res.status : 502) as 400|401|402|403|404|429|500|502|503;
      return c.json({ error: { message: errorMsg, code } }, code);
    }

    // Audio speech returns binary audio, stream it through
    const audioBuffer = await res.arrayBuffer();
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

    const contentType = res.headers.get('Content-Type') || 'audio/mpeg';
    return new Response(audioBuffer, {
      status: res.status,
      headers: { 'Content-Type': contentType },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ error: { message, code: 'server_error' } }, 502);
  }
});

// POST /v1/audio/transcriptions — speech-to-text (OpenRouter parity)
audioRoutes.post('/audio/transcriptions', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authorization header required', code: 401 } }, 401);
  }

  const base = config.cfAigw.base;
  const token = config.cfAigw.masterKey;
  if (!base || !token) {
    return c.json({ error: { message: 'Audio transcription not configured', code: 503 } }, 503);
  }

  const contentType = c.req.header('Content-Type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return c.json({ error: { message: 'Content-Type must be multipart/form-data', code: 400 } }, 400);
  }

  const startTime = Date.now();
  try {
    // Forward the multipart body directly to CF AI Gateway
    const body = await c.req.arrayBuffer();
    const res = await fetch(`${base}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body,
      signal: AbortSignal.timeout(120_000),
    });

    const latency = Date.now() - startTime;
    const resBody = await res.text();

    if (!res.ok) {
      let errorMsg = 'Transcription failed';
      try {
        const data = JSON.parse(resBody) as Record<string, unknown>;
        errorMsg = String((data?.error as { message?: string })?.message || data?.message || errorMsg);
      } catch { /* non-JSON body */ }
      await insertLlmLog({
        agent_id: authUser.agent_id,
        model: 'whisper-1',
        provider: 'cf-aigw',
        prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
        cost_usd: 0,
        latency_ms: latency,
        status: 'error',
        error_message: errorMsg.slice(0, 500),
        key_hash: authUser.key_hash,
      });
      const code = (res.status >= 400 ? res.status : 502) as 400|401|402|403|404|429|500|502|503;
      return c.json({ error: { message: errorMsg, code } }, code);
    }

    await insertLlmLog({
      agent_id: authUser.agent_id,
      model: 'whisper-1',
      provider: 'cf-aigw',
      prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
      cost_usd: 0,
      latency_ms: latency,
      status: 'success',
      key_hash: authUser.key_hash,
    });

    // Return the transcription result as JSON
    return c.json(JSON.parse(resBody));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ error: { message, code: 'server_error' } }, 502);
  }
});
