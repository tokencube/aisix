import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { trace, SpanStatusCode, type Tracer } from '@opentelemetry/api';
import { logger } from './logger.js';

export let otelTracer: Tracer | null = null;

const otelEnabled = process.env.OTEL_ENABLED === 'true' || !!process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

if (otelEnabled) {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces';

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || 'router',
      [ATTR_SERVICE_VERSION]: process.env.OTEL_SERVICE_VERSION || '2.0.0',
    }),
    traceExporter: new OTLPTraceExporter({ url: endpoint }),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-http': { enabled: true },
        '@opentelemetry/instrumentation-pg': { enabled: true },
        '@opentelemetry/instrumentation-redis': { enabled: true },
        '@opentelemetry/instrumentation-fs': { enabled: false },
      }),
    ],
  });

  sdk.start();
  otelTracer = trace.getTracer('router');
  logger.info(`OTel tracing enabled → ${endpoint}`);

  // Graceful shutdown
  process.on('SIGTERM', () => {
    sdk.shutdown().catch(() => {});
  });
} else {
  logger.info('OTel tracing disabled (set OTEL_ENABLED=true to enable)');
}

// Hono middleware — creates a span per request
export async function tracingMiddleware(c: any, next: () => Promise<void>) {
  if (!otelTracer) return next();

  const span = otelTracer.startSpan(`${c.req.method} ${c.req.path}`, {
    attributes: {
      'http.method': c.req.method,
      'http.url': c.req.url,
      'http.route': c.req.path,
    },
  });

  try {
    await next();
    span.setAttribute('http.status_code', c.res.status);
    if (c.res.status >= 400) {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
  } catch (err) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: String(err) });
    throw err;
  } finally {
    span.end();
  }
}
