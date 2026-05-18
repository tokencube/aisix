import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { getAuth } from '../middleware/auth.js';

export const creditsRoutes = new Hono();

// GET /v1/credits — OpenRouter parity: return user's credit balance + usage
creditsRoutes.get('/credits', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  const agentId = authUser.agent_id;

  const [creditRes, usageRes] = await Promise.all([
    pgPool.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount_cents), 0) as total FROM transactions
       WHERE agent_id = $1 AND kind IN ('credit', 'voucher_credit', 'welcome_credit')`,
      [agentId],
    ),
    pgPool.query<{ total: string }>(
      `SELECT COALESCE(SUM(cost_usd), 0) as total FROM llm_logs
       WHERE agent_id = $1 AND status = 'success'`,
      [agentId],
    ),
  ]);

  const totalCredits = Number(creditRes.rows[0]?.total || 0) / 100;
  const totalUsage = Number(usageRes.rows[0]?.total || 0);

  return c.json({
    data: {
      total_credits: Math.round(totalCredits * 100) / 100,
      total_usage: Math.round(totalUsage * 1e9) / 1e9,
    },
  });
});
