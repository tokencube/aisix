import { Hono } from 'hono';
import { registry } from '../lib/metrics.js';

export const metricsRoutes = new Hono();

metricsRoutes.get('/metrics', async (c) => {
  const metrics = await registry.metrics();
  return new Response(metrics, {
    headers: { 'Content-Type': registry.contentType },
  });
});
