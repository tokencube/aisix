import { Hono } from 'hono';
import { getModel, getModelRegistry } from '../lib/model-registry.js';

export const parameterRoutes = new Hono();

parameterRoutes.get('/parameters', (c) => {
  const registry = getModelRegistry();
  const data: Record<string, { supported_parameters: string[]; frequency_penalty_p10?: number; presence_penalty_p10?: number; repetition_penalty_p10?: number }> = {};

  for (const [id, m] of Object.entries(registry)) {
    const params: string[] = ['max_tokens', 'temperature', 'stop'];
    if (m.supports_tools || m.supports_function_calling) {
      params.push('tools', 'tool_choice');
      if (m.supports_parallel_function_calling) params.push('parallel_tool_calls');
    }
    if (m.supports_json_mode) params.push('response_format');
    if (m.supports_reasoning) params.push('reasoning', 'include_reasoning');
    if (m.supports_streaming) params.push('stream');
    params.push('top_p', 'top_k', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'logit_bias', 'seed', 'stream_options');

    data[id] = {
      supported_parameters: params,
      frequency_penalty_p10: 0,
      presence_penalty_p10: 0,
      repetition_penalty_p10: 1,
    };
  }

  return c.json({ object: 'list', data });
});

parameterRoutes.get('/parameters/:modelId', (c) => {
  const modelId = c.req.param('modelId')!;
  const m = getModel(modelId);
  if (!m) {
    return c.json({ error: { message: `Model not found: ${modelId}`, code: 404 } }, 404);
  }

  const params: string[] = ['max_tokens', 'temperature', 'stop'];
  if (m.supports_tools || m.supports_function_calling) {
    params.push('tools', 'tool_choice');
    if (m.supports_parallel_function_calling) params.push('parallel_tool_calls');
  }
  if (m.supports_json_mode) params.push('response_format');
  if (m.supports_reasoning) params.push('reasoning', 'include_reasoning');
  if (m.supports_streaming) params.push('stream');
  params.push('top_p', 'top_k', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'logit_bias', 'seed', 'stream_options');

  return c.json({
    data: {
      [modelId]: {
        supported_parameters: params,
        frequency_penalty_p10: 0,
        presence_penalty_p10: 0,
        repetition_penalty_p10: 1,
      },
    },
  });
});
