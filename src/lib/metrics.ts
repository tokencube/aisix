import { collectDefaultMetrics, Counter, Histogram, Gauge, Registry } from 'prom-client';
import { pgPool } from '../db/pool.js';
import { logger } from './logger.js';

export const registry = new Registry();

// ── Default metrics (CPU, memory, event loop, GC) ──
collectDefaultMetrics({ register: registry, prefix: 'router_' });

// ── Custom metrics ──
export const httpRequestsTotal = new Counter({
  name: 'router_http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['method', 'path', 'status'],
  registers: [registry],
});

export const httpRequestDurationSeconds = new Histogram({
  name: 'router_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'path'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
  registers: [registry],
});

export const llmCallsTotal = new Counter({
  name: 'router_llm_calls_total',
  help: 'Total LLM calls',
  labelNames: ['model', 'provider', 'status'],
  registers: [registry],
});

export const llmCallDurationSeconds = new Histogram({
  name: 'router_llm_call_duration_seconds',
  help: 'LLM call duration in seconds',
  labelNames: ['model', 'provider'],
  buckets: [0.1, 0.5, 1, 2.5, 5, 10, 30, 60],
  registers: [registry],
});

export const llmTokensTotal = new Counter({
  name: 'router_llm_tokens_total',
  help: 'Total tokens used',
  labelNames: ['model', 'type'],
  registers: [registry],
});

export const llmCostTotal = new Counter({
  name: 'router_llm_cost_usd_total',
  help: 'Total cost in USD',
  labelNames: ['model'],
  registers: [registry],
});

export const activeModelsGauge = new Gauge({
  name: 'router_active_models',
  help: 'Number of active models',
  registers: [registry],
});

export const providerHealthGauge = new Gauge({
  name: 'router_provider_health',
  help: 'Provider health (1=healthy, 0=unhealthy)',
  labelNames: ['provider'],
  registers: [registry],
});

// ── Periodic gauge refresh ──
let gaugeInterval: ReturnType<typeof setInterval> | null = null;

export function startGaugeRefresh(intervalMs = 60000) {
  if (gaugeInterval) return;
  gaugeInterval = setInterval(refreshGauges, intervalMs);
  refreshGauges();
}

async function refreshGauges() {
  try {
    const { rows: modelRows } = await pgPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM llm_logs WHERE created_at > NOW() - INTERVAL '1 hour'`,
    );
    // Count distinct models used in last hour
    const { rows: distinctRows } = await pgPool.query<{ count: string }>(
      `SELECT COUNT(DISTINCT model)::text AS count FROM llm_logs WHERE created_at > NOW() - INTERVAL '24 hours'`,
    );
    activeModelsGauge.set(parseInt(distinctRows[0]?.count || '0', 10));
  } catch {
    // DB may be unavailable
  }

  try {
    const { rows: provRows } = await pgPool.query<{ provider: string; enabled: boolean }>(
      'SELECT provider, enabled FROM provider_state',
    );
    for (const r of provRows) {
      providerHealthGauge.set({ provider: r.provider }, r.enabled ? 1 : 0);
    }
  } catch {
    // DB may be unavailable
  }
}

export function stopGaugeRefresh() {
  if (gaugeInterval) {
    clearInterval(gaugeInterval);
    gaugeInterval = null;
  }
}

// ── HTTP middleware ──
export async function metricsMiddleware(c: any, next: () => Promise<void>) {
  const start = Date.now();
  let status = 200;
  try {
    await next();
    status = c.res.status;
  } catch (e) {
    status = 500;
    throw e;
  } finally {
    const duration = (Date.now() - start) / 1000;
    httpRequestsTotal.inc({ method: c.req.method, path: c.req.path, status: String(status) });
    httpRequestDurationSeconds.observe({ method: c.req.method, path: c.req.path }, duration);
  }
}

logger.info('[metrics] prom-client initialized');
