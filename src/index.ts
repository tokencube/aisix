import 'dotenv/config';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { logger } from './lib/logger.js';
import { pgPool, runMigrations } from './db/pool.js';
import { connectRedis } from './lib/redis.js';
import { authMiddleware } from './middleware/auth.js';
import { chatRoutes } from './routes/chat.js';
import { modelRoutes } from './routes/models.js';
import { authRoutes } from './routes/auth.js';
import { apiKeyRoutes } from './routes/apikeys.js';
import { meRoutes } from './routes/me.js';
import { logRoutes } from './routes/logs.js';
import { rankingRoutes } from './routes/rankings.js';
import { adminRoutes } from './routes/admin.js';

const app = new Hono();

// ── Middleware ──────────────────────────────────────────────
app.use('*', async (c, next) => {
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  if (c.res.status >= 400) {
    logger.warn(`${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
  }
});

// ── Health ──────────────────────────────────────────────────
app.get('/health', (c) =>
  c.json({ status: 'ok', mode: process.env.RT_MODE || 'router', ts: Date.now() })
);

// ── Public routes (no auth) ─────────────────────────────────
app.route('/v1', authRoutes);
app.route('/v1', modelRoutes);

// ── Protected routes ────────────────────────────────────────
const protectedRoutes = new Hono();
protectedRoutes.use('*', authMiddleware);
protectedRoutes.route('/chat', chatRoutes);
protectedRoutes.route('/apikeys', apiKeyRoutes);
protectedRoutes.route('/me', meRoutes);
protectedRoutes.route('/logs', logRoutes);
protectedRoutes.route('/rankings', rankingRoutes);
protectedRoutes.route('/admin', adminRoutes);
app.route('/v1', protectedRoutes);

// ── Start ───────────────────────────────────────────────────
const port = parseInt(process.env.PORT || '8787', 10);

async function main() {
  // Init ParadeDB
  try {
    await pgPool.query('SELECT 1');
    logger.info('ParadeDB connected');
    await runMigrations();
  } catch (err) {
    logger.error('ParadeDB connection failed. Starting without DB — some features disabled.');
    logger.error(String(err));
  }

  // Init Redis
  try {
    await connectRedis();
    logger.info('Redis connected');
  } catch (err) {
    logger.warn('Redis unavailable — rate limiting and caching disabled');
  }

  serve({ fetch: app.fetch, port }, (info) => {
    logger.info(`Router listening on :${info.port} [mode=${process.env.RT_MODE || 'router'}]`);
  });
}

main();
