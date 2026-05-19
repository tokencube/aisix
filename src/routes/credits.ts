import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { getAuth } from '../middleware/auth.js';

export const creditsRoutes = new Hono();

// GET /v1/credits — OpenRouter parity: return user's credit balance + usage
creditsRoutes.get('/credits', async (c) => {
  try {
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
  } catch (err) {
    logger.error(`credits query failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch credits', code: 500 } }, 500);
  }
});

// GET /v1/credits/history — transaction history
creditsRoutes.get('/credits/history', async (c) => {
  try {
    const authUser = getAuth(c);
    if (!authUser) {
      return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
    }
    const agentId = authUser.agent_id;
    const limit = Math.min(Number(c.req.query('limit')) || 50, 200);

    const res = await pgPool.query<{
      id: number; amount_cents: number; kind: string;
      ref: string | null; metadata: Record<string, unknown> | null;
      created_at: string; balance_after_cents: number;
    }>(
      `SELECT id, amount_cents, kind, ref, metadata, created_at, balance_after_cents
       FROM transactions
       WHERE agent_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [agentId, limit],
    );

    const { rows: creditSum } = await pgPool.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount_cents), 0)::text AS total FROM transactions
       WHERE agent_id = $1 AND kind IN ('credit', 'voucher_credit', 'welcome_credit')`,
      [agentId],
    );

    return c.json({
      data: {
        entries: res.rows.map((r) => ({
          id: r.id,
          amount_cents: r.amount_cents,
          amount_usd: (r.amount_cents / 100).toFixed(2),
          kind: r.kind,
          ref: r.ref,
          metadata: r.metadata || {},
          balance_after_cents: r.balance_after_cents,
          created_at: r.created_at,
        })),
        total_credits_cents: Number(creditSum[0]?.total || 0),
      },
    });
  } catch (err) {
    logger.error(`credits history query failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch credit history', code: 500 } }, 500);
  }
});
