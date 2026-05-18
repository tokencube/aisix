import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { logger } from '../lib/logger.js';

export const rankingRoutes = new Hono();

interface ModelStats {
  model: string;
  provider: string;
  total_calls: number;
  success_rate: number;
  avg_latency_ms: number;
  total_cost_usd: number;
  avg_tokens_per_call: number;
}

rankingRoutes.get('/rankings', async (c) => {
  try {
    const { rows } = await pgPool.query<ModelStats>(`
      SELECT
        model,
        provider,
        COUNT(*)::int AS total_calls,
        ROUND(
          COUNT(*) FILTER (WHERE status = 'success')::numeric / NULLIF(COUNT(*), 0) * 100,
          1
        ) AS success_rate,
        ROUND(AVG(latency_ms))::int AS avg_latency_ms,
        ROUND(SUM(cost_usd)::numeric, 6) AS total_cost_usd,
        ROUND(AVG(total_tokens))::int AS avg_tokens_per_call
      FROM llm_logs
      WHERE created_at > NOW() - INTERVAL '7 days'
      GROUP BY model, provider
      ORDER BY total_calls DESC
    `);

    return c.json({ object: 'list', data: rows });
  } catch (err) {
    logger.error(`rankings query failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch rankings', code: 500 } }, 500);
  }
});
