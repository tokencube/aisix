import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { getAuth } from '../middleware/auth.js';

export const usageRoutes = new Hono();

interface ModelUsageRow {
  model: string;
  requests: string;
  prompt_tokens: string;
  completion_tokens: string;
  total_tokens: string;
  cost_usd: string;
}

usageRoutes.get('/usage', async (c) => {
  const authUser = getAuth(c);
  const agentId = authUser?.agent_id || '';

  const startDate = c.req.query('start_date') || '';
  const endDate = c.req.query('end_date') || '';

  try {
    let dateFilter = '';
    const params: string[] = [agentId];
    let paramIdx = 2;

    if (startDate) {
      dateFilter += ` AND created_at >= $${paramIdx}`;
      params.push(startDate);
      paramIdx++;
    }
    if (endDate) {
      // end_date is inclusive — extend to end of day
      dateFilter += ` AND created_at < ($${paramIdx}::date + INTERVAL '1 day')`;
      params.push(endDate);
      paramIdx++;
    }

    // Per-model breakdown
    const { rows: modelRows } = await pgPool.query<ModelUsageRow>(
      `SELECT model,
              COUNT(*)::text AS requests,
              SUM(prompt_tokens)::text AS prompt_tokens,
              SUM(completion_tokens)::text AS completion_tokens,
              SUM(total_tokens)::text AS total_tokens,
              SUM(cost_usd)::text AS cost_usd
       FROM llm_logs
       WHERE agent_id = $1${dateFilter}
       GROUP BY model
       ORDER BY SUM(total_tokens) DESC`,
      params,
    );

    // Totals
    const { rows: totalRows } = await pgPool.query(
      `SELECT COUNT(*)::text AS total_requests,
              COALESCE(SUM(prompt_tokens),0)::text AS total_prompt_tokens,
              COALESCE(SUM(completion_tokens),0)::text AS total_completion_tokens,
              COALESCE(SUM(total_tokens),0)::text AS total_tokens,
              COALESCE(SUM(cost_usd),0)::text AS total_cost_usd
       FROM llm_logs
       WHERE agent_id = $1${dateFilter}`,
      params,
    );

    const totals = totalRows[0] || {
      total_requests: '0', total_prompt_tokens: '0', total_completion_tokens: '0',
      total_tokens: '0', total_cost_usd: '0',
    };

    const models: Record<string, {
      requests: number;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
      cost_usd: number;
    }> = {};

    for (const row of modelRows) {
      models[row.model] = {
        requests: parseInt(row.requests, 10),
        prompt_tokens: parseInt(row.prompt_tokens, 10),
        completion_tokens: parseInt(row.completion_tokens, 10),
        total_tokens: parseInt(row.total_tokens, 10),
        cost_usd: parseFloat(row.cost_usd),
      };
    }

    return c.json({
      data: {
        agent_id: agentId,
        total_requests: parseInt(totals.total_requests, 10),
        total_prompt_tokens: parseInt(totals.total_prompt_tokens, 10),
        total_completion_tokens: parseInt(totals.total_completion_tokens, 10),
        total_tokens: parseInt(totals.total_tokens, 10),
        total_cost_usd: parseFloat(totals.total_cost_usd),
        models,
        start_date: startDate || null,
        end_date: endDate || null,
      },
    });
  } catch (err) {
    logger.error(`usage query failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch usage stats', code: 500 } }, 500);
  }
});
