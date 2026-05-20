import 'dotenv/config';
import './lib/telemetry.js'; // OTel init — must be first after dotenv
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { logger } from './lib/logger.js';
import { pgPool, runMigrations, seedAdminUser } from './db/pool.js';
import { connectRedis } from './lib/redis.js';
import { authMiddleware, requireScope } from './middleware/auth.js';
import { tracingMiddleware } from './lib/telemetry.js';
import { metricsMiddleware } from './lib/metrics.js';
import { metricsRoutes } from './routes/metrics.js';
import { homeRoutes } from './routes/home.js';
import { playgroundRoutes } from './routes/playground_page.js';
import { rankingsPageRoutes } from './routes/rankings_page.js';
import { billingPageRoutes } from './routes/billing_page.js';
import { adminPageRoutes } from './routes/admin_page.js';
import { docsRoutes } from './routes/docs.js';
import { modelDetailRoutes } from './routes/model_detail_page.js';
import { modelsPageRoutes } from './routes/models_page.js';
import { chatRoutes } from './routes/chat.js';
import { modelRoutes } from './routes/models.js';
import { authRoutes } from './routes/auth.js';
import { apiKeyRoutes } from './routes/apikeys.js';
import { meRoutes } from './routes/me.js';
import { logRoutes } from './routes/logs.js';
import { adminRoutes, adminAuthRoutes } from './routes/admin.js';
import { anthropicRoutes } from './routes/anthropic.js';
import { embeddingRoutes } from './routes/embeddings.js';
import { imageRoutes } from './routes/images.js';
import { audioRoutes } from './routes/audio.js';
import { billingRoutes } from './routes/billing.js';
import { usageRoutes } from './routes/usage.js';
import { creditsRoutes } from './routes/credits.js';
import { moderationRoutes } from './routes/moderations.js';
import { parameterRoutes } from './routes/parameters.js';
import { sha256hex } from './lib/sha256.js';

const app = new Hono();

// ── Middleware ──────────────────────────────────────────────
// X-Request-ID — unique request identifier
app.use('*', async (c, next) => {
  c.res.headers.set('X-Request-ID', sha256hex(`${Date.now()}:${Math.random()}`).slice(0, 16));
  await next();
});

// OTel tracing
app.use('*', tracingMiddleware);
// Prometheus metrics collection
app.use('*', metricsMiddleware);

// Timing + access log
app.use('*', async (c, next) => {
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  if (c.res.status >= 400) {
    logger.warn(`${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
  } else {
    logger.info(`${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
  }
});

// ── Health ──────────────────────────────────────────────────
app.get('/health', (c) =>
  c.json({ status: 'ok', mode: process.env.RT_MODE || 'router', ts: Date.now() })
);

// ── HTML pages (no auth) ────────────────────────────────────────
app.route('/', homeRoutes);
app.route('/', playgroundRoutes);
app.route('/', rankingsPageRoutes);
app.route('/', billingPageRoutes);
app.route('/', adminPageRoutes);
app.route('/', docsRoutes);
app.route('/', modelDetailRoutes);
app.route('/', modelsPageRoutes);

// ── Metrics (Prometheus endpoint, no auth) ──
app.route('/', metricsRoutes);

// ── Public API routes (no auth, registered before protected routes) ──
// Direct route registrations so Hono trie resolves them before sub-app middleware
app.get('/v1/rankings', async (c) => {
  try {
    const { rows } = await pgPool.query<{
      model: string; provider: string; total_calls: number;
      success_rate: number; avg_latency_ms: number;
      total_cost_usd: number; avg_tokens_per_call: number;
    }>(`SELECT model, provider, COUNT(*)::int AS total_calls,
       ROUND(COUNT(*) FILTER (WHERE status = 'success')::numeric / NULLIF(COUNT(*), 0) * 100, 1) AS success_rate,
       ROUND(AVG(latency_ms))::int AS avg_latency_ms,
       ROUND(SUM(cost_usd)::numeric, 6) AS total_cost_usd,
       ROUND(AVG(total_tokens))::int AS avg_tokens_per_call
       FROM llm_logs WHERE created_at > NOW() - INTERVAL '7 days'
       GROUP BY model, provider ORDER BY total_calls DESC`);
    return c.json({ object: 'list', data: rows });
  } catch (err) {
    return c.json({ error: { message: 'Failed to fetch rankings', code: 500 } }, 500);
  }
});

app.route('/v1', authRoutes);
app.route('/v1', modelRoutes);
app.route('/v1', parameterRoutes);
// rankingRoutes now registered as direct app.get above
app.route('/v1', adminAuthRoutes); // /v1/auth/admin/login — no auth required

// ── Protected routes ────────────────────────────────────────
const protectedRoutes = new Hono();
protectedRoutes.use('*', authMiddleware);

// Account management (no specific scope required)
protectedRoutes.route('/', apiKeyRoutes);
protectedRoutes.route('/', meRoutes);
protectedRoutes.route('/', logRoutes);
protectedRoutes.route('/', moderationRoutes);

// Scope-gated route groups
(function () {
  const r = new Hono();
  r.use('*', requireScope('chat:completions'));
  r.route('/', chatRoutes);
  r.route('/', anthropicRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('embeddings'));
  r.route('/', embeddingRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('images:generations'));
  r.route('/', imageRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('audio:speech'));
  r.route('/', audioRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('credits:read'));
  r.route('/', creditsRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('usage:read'));
  r.route('/', usageRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('admin'));
  r.route('/', adminRoutes);
  protectedRoutes.route('/', r);
})();

(function () {
  const r = new Hono();
  r.use('*', requireScope('billing'));
  r.route('/billing', billingRoutes);
  protectedRoutes.route('/', r);
})();

app.route('/v1', protectedRoutes);

// ── Start ───────────────────────────────────────────────────
const port = parseInt(process.env.PORT || '8787', 10);

async function main() {
  // Start HTTP server immediately
  serve({ fetch: app.fetch, port }, (info) => {
    logger.info(`Router listening on :${info.port} [mode=${process.env.RT_MODE || 'router'}]`);
  });

  // Init ParadeDB in background (non-blocking)
  pgPool.query('SELECT 1')
    .then(async () => {
      logger.info('ParadeDB connected');
      await runMigrations();
      await seedAdminUser();
    })
    .catch((err) => {
      logger.error('ParadeDB unavailable — starting without DB, some features disabled');
      logger.error(String(err));
    });

  // Init Redis in background (non-blocking)
  connectRedis()
    .then(() => logger.info('Redis connected'))
    .catch(() => {}); // already logged in connectRedis
}

main();
