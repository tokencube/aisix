import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { getAuth } from '../middleware/auth.js';

export const meRoutes = new Hono();

interface UserRow {
  agent_id: string;
  email: string;
  balance_usd: number;
  created_at: string;
}

interface UsageRow {
  total_calls: string;
  total_cost: string;
  total_tokens: string;
}

meRoutes.get('/me', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Unauthorized', code: 401 } }, 401);
  }
  const agentId = authUser.agent_id;

  try {
    // Get user profile
    const { rows: users } = await pgPool.query<UserRow>(
      'SELECT agent_id, email, balance_usd, created_at FROM users WHERE agent_id = $1',
      [agentId],
    );

    if (users.length === 0) {
      return c.json({ error: { message: 'User not found', code: 404 } }, 404);
    }

    const user = users[0]!;

    // Get 30-day usage summary
    const { rows: usage } = await pgPool.query<UsageRow>(
      `SELECT
         COUNT(*)::text AS total_calls,
         COALESCE(SUM(cost_usd), 0)::text AS total_cost,
         COALESCE(SUM(total_tokens), 0)::text AS total_tokens
       FROM llm_logs
       WHERE agent_id = $1 AND created_at > NOW() - INTERVAL '30 days'`,
      [agentId],
    );

    // Get active API keys count
    const { rows: keys } = await pgPool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM api_keys WHERE agent_id = $1 AND revoked_at IS NULL',
      [agentId],
    );

    return c.json({
      success: true,
      data: {
        agent_id: user.agent_id,
        email: user.email,
        balance_usd: user.balance_usd,
        created_at: user.created_at,
        usage_30d: {
          total_calls: parseInt(usage[0]?.total_calls || '0'),
          total_cost_usd: parseFloat(usage[0]?.total_cost || '0'),
          total_tokens: parseInt(usage[0]?.total_tokens || '0'),
        },
        active_api_keys: parseInt(keys[0]?.count || '0'),
      },
    });
  } catch (err) {
    logger.error(`me query failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to fetch user info', code: 500 } }, 500);
  }
});
