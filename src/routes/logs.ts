import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { getAuth } from '../middleware/auth.js';

export const logRoutes = new Hono();

interface LlmLogRow {
  id: number;
  agent_id: string;
  model: string;
  provider: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  latency_ms: number;
  status: string;
  error_message: string | null;
  created_at: string;
}

logRoutes.get('/logs', async (c) => {
  const authUser = getAuth(c);
  const agentId = authUser?.agent_id || '';
  const limit = Math.min(parseInt(c.req.query('limit') || '50', 10), 200);

  try {
    let rows: LlmLogRow[];
    if (agentId) {
      ({ rows } = await pgPool.query<LlmLogRow>(
        `SELECT id, agent_id, model, provider, prompt_tokens, completion_tokens,
                total_tokens, cost_usd, latency_ms, status, error_message, created_at
         FROM llm_logs WHERE agent_id = $1
         ORDER BY created_at DESC LIMIT $2`,
        [agentId, limit],
      ));
    } else {
      ({ rows } = await pgPool.query<LlmLogRow>(
        `SELECT id, agent_id, model, provider, prompt_tokens, completion_tokens,
                total_tokens, cost_usd, latency_ms, status, error_message, created_at
         FROM llm_logs
         ORDER BY created_at DESC LIMIT $1`,
        [limit],
      ));
    }

    return c.json({ success: true, data: rows, meta: { limit } });
  } catch (err) {
    logger.error(`logs query failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch logs', code: 500 } }, 500);
  }
});

export async function insertLlmLog(entry: {
  agent_id: string;
  model: string;
  provider: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  latency_ms: number;
  status: string;
  error_message?: string;
  key_hash?: string;
}): Promise<void> {
  try {
    await pgPool.query(
      `INSERT INTO llm_logs (agent_id, model, provider, prompt_tokens, completion_tokens,
         total_tokens, cost_usd, latency_ms, status, error_message, key_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        entry.agent_id, entry.model, entry.provider,
        entry.prompt_tokens, entry.completion_tokens, entry.total_tokens,
        entry.cost_usd, entry.latency_ms, entry.status,
        entry.error_message || null,
        entry.key_hash || null,
      ],
    );
  } catch (err) {
    logger.error(`llm_log insert failed: ${String(err)}`);
  }
}
