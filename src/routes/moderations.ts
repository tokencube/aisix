import { Hono } from 'hono';
import { z } from 'zod';
import { moderate } from '../lib/moderation.js';
import { logger } from '../lib/logger.js';

export const moderationRoutes = new Hono();

const moderationBodySchema = z.object({
  input: z.union([z.string(), z.array(z.string())]),
  model: z.string().optional(),
});

moderationRoutes.post('/moderations', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  const parsed = moderationBodySchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: { message: parsed.error.issues[0]?.message || 'Invalid request', code: 400 } }, 400);
  }

  const result = moderate(parsed.data);
  logger.info(`Moderation: ${result.results.filter(r => r.flagged).length}/${result.results.length} flagged`);
  return c.json(result);
});
