import { Hono } from 'hono';
import { pgPool } from '../db/pool.js';
import { config } from '../config.js';
import { getAuth } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';
import { sha256hex } from '../lib/sha256.js';

export const billingRoutes = new Hono();

// ── Types ───────────────────────────────────────────────────

interface StripeSession {
  id: string;
  url: string;
  amount_total?: number;
  payment_intent?: string;
  customer_email?: string;
  metadata?: Record<string, string>;
}

// ── Helpers: cents precision ────────────────────────────────

/** Round to integer cents. All internal math uses BIGINT cents; never float. */
export function toCents(usd: number): number {
  return Math.round(usd * 100);
}

export function fromCents(cents: number | string): number {
  return Number(cents) / 100;
}

// ── Helpers: Stripe signature verification ──────────────────

export function hexFromBuf(buf: ArrayBuffer): string {
  const arr = new Uint8Array(buf);
  let out = '';
  for (const b of arr) out += b.toString(16).padStart(2, '0');
  return out;
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return hexFromBuf(sig);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function parseStripeSignature(header: string): { t: number; v1: string[] } | null {
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=');
    if (!k || !v) continue;
    if (k.trim() === 't') {
      const n = Number(v.trim());
      if (Number.isFinite(n)) t = n;
    } else if (k.trim() === 'v1') {
      v1.push(v.trim());
    }
  }
  if (t === null || v1.length === 0) return null;
  return { t, v1 };
}

export async function verifyStripeSignature(
  body: string, headerValue: string, secret: string, toleranceSec = 300,
): Promise<boolean> {
  const parsed = parseStripeSignature(headerValue);
  if (!parsed) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parsed.t) > toleranceSec) return false;
  const expected = await hmacSha256Hex(secret, `${parsed.t}.${body}`);
  for (const candidate of parsed.v1) {
    if (timingSafeEqualHex(candidate, expected)) return true;
  }
  return false;
}

// ── Helpers: transaction recording ──────────────────────────

async function recordTransaction(params: {
  agent_id: string; kind: string; amount_cents: number;
  balance_after_cents: number; ref?: string; metadata?: Record<string, unknown>;
}): Promise<void> {
  await pgPool.query(
    `INSERT INTO transactions (agent_id, kind, amount_cents, balance_after_cents, ref, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [params.agent_id, params.kind, params.amount_cents, params.balance_after_cents,
     params.ref || null, JSON.stringify(params.metadata || {})],
  ).catch(() => {});
}

// ── Helpers: balance ────────────────────────────────────────

async function getBalanceCents(agentId: string): Promise<number> {
  const { rows } = await pgPool.query<{ balance_cents: number }>(
    'SELECT balance_cents FROM users WHERE agent_id = $1', [agentId],
  );
  if (!rows[0]) return 0;
  return Number(rows[0].balance_cents);
}

// ── POST /v1/billing/checkout ───────────────────────────────

billingRoutes.post('/checkout', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authentication required', code: 401 } }, 401);
  }

  const agentId = authUser.agent_id;
  let body: { amount_usd: number; return_to?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  const amount = Number(body.amount_usd);
  if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
    return c.json({ error: { message: 'amount_usd must be between 1 and 500', code: 400 } }, 400);
  }

  const secret = config.stripe.secretKey;
  if (!secret) {
    return c.json({ error: { message: 'Stripe not configured', code: 503 } }, 503);
  }

  const amountCents = toCents(amount);
  const base = `https://${config.domain}`;
  const returnTo = body.return_to || '/';

  // Idempotency: dedup within 1-minute window per (agent, amount)
  const nonce = `${agentId}:${amountCents}:${Math.floor(Date.now() / 60_000)}`;
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', `${base}/?topup=ok&session={CHECKOUT_SESSION_ID}`);
  form.set('cancel_url', `${base}${returnTo}?topup=cancel`);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'usd');
  form.set('line_items[0][price_data][unit_amount]', String(amountCents));
  form.set('line_items[0][price_data][product_data][name]', `ZeroRouter credits — $${amount.toFixed(2)}`);
  form.set('metadata[agent_id]', agentId);
  form.set('metadata[amount_usd]', String(amount));

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 10_000);
  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': nonce,
      },
      body: form.toString(),
      signal: ac.signal,
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => '');
      logger.error(`Stripe checkout failed: ${r.status} ${detail}`);
      return c.json({ error: { message: `Stripe ${r.status}: ${detail.slice(0, 200)}`, code: 502 } }, 502);
    }
    const j = (await r.json()) as StripeSession;
    if (!j.url || !j.id) {
      return c.json({ error: { message: 'Stripe response missing url/id', code: 502 } }, 502);
    }
    return c.json({ url: j.url, session_id: j.id, amount_usd: amount, agent_id: agentId });
  } catch (err) {
    return c.json({ error: { message: String(err), code: 502 } }, 502);
  } finally {
    clearTimeout(timer);
  }
});

// ── POST /v1/billing/webhook ────────────────────────────────

billingRoutes.post('/webhook', async (c) => {
  const rawBody = await c.req.text().catch(() => '');
  if (!rawBody) {
    return c.json({ error: { message: 'Empty body', code: 400 } }, 400);
  }

  const sigHeader = c.req.header('stripe-signature') || '';
  const liveSecret = config.stripe.webhookSecret;
  const testSecret = config.stripe.testWebhookSecret;

  if (!liveSecret && !testSecret) {
    return c.json({ error: { message: 'Stripe webhook not configured', code: 503 } }, 503);
  }

  // Verify signature: try live first, then test
  let verified = false;
  if (liveSecret) verified = await verifyStripeSignature(rawBody, sigHeader, liveSecret);
  if (!verified && testSecret) verified = await verifyStripeSignature(rawBody, sigHeader, testSecret);
  if (!verified) {
    return c.json({ error: { message: 'Invalid Stripe signature', code: 403 } }, 403);
  }

  let event: { id?: string; type?: string; livemode?: boolean; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  // Only process checkout.session.completed
  if (event.type !== 'checkout.session.completed') {
    return c.json({ received: true, type: event.type || 'unknown' });
  }

  const session = event.data?.object ?? {};
  const metadata = (session.metadata ?? {}) as Record<string, unknown>;
  const agentId = typeof metadata.agent_id === 'string' ? metadata.agent_id : '';
  const amount = typeof metadata.amount_usd === 'string'
    ? Number(metadata.amount_usd)
    : typeof session.amount_total === 'number'
      ? session.amount_total / 100
      : NaN;
  const sessionId = typeof session.id === 'string' ? session.id : '';

  if (!agentId || !Number.isFinite(amount) || amount <= 0 || !sessionId) {
    return c.json({ error: { message: 'Missing agent_id/amount/session_id', code: 400 } }, 400);
  }

  const amountCents = toCents(amount);

  // Idempotency: check if we already processed this session
  const { rows: existing } = await pgPool.query(
    `SELECT 1 FROM transactions WHERE kind = 'credit' AND ref = $1 LIMIT 1`,
    [`stripe:${sessionId}`],
  );
  if (existing.length > 0) {
    return c.json({ received: true, dedup: true, session_id: sessionId });
  }

  // Atomically credit user balance
  await pgPool.query(
    'UPDATE users SET balance_cents = balance_cents + $1 WHERE agent_id = $2',
    [amountCents, agentId],
  );

  const newBalance = await getBalanceCents(agentId);
  await recordTransaction({
    agent_id: agentId,
    kind: 'credit',
    amount_cents: amountCents,
    balance_after_cents: newBalance,
    ref: `stripe:${sessionId}`,
    metadata: { amount_usd: amount, livemode: event.livemode ?? false },
  });

  logger.info(`Billing: ${agentId} credited $${amount.toFixed(2)} via Stripe ${sessionId}`);
  return c.json({ received: true, agent_id: agentId, amount_usd: amount });
});

// ── GET /v1/billing/balance ─────────────────────────────────

billingRoutes.get('/balance', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authentication required', code: 401 } }, 401);
  }

  const agentId = authUser.agent_id;
  const balanceCents = await getBalanceCents(agentId);

  // Compute debit total from llm_logs (last 30 days)
  const { rows: debitRows } = await pgPool.query<{ total_cost: number }>(
    `SELECT COALESCE(SUM(cost_usd), 0) as total_cost FROM llm_logs
     WHERE agent_id = $1 AND status = 'success' AND created_at > NOW() - INTERVAL '30 days'`,
    [agentId],
  );
  const debitUsd = Number(debitRows[0]?.total_cost || 0);

  // Compute credit total from transactions
  const { rows: creditRows } = await pgPool.query<{ total_credits: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) as total_credits FROM transactions
     WHERE agent_id = $1 AND kind IN ('credit', 'voucher_credit', 'welcome_credit')`,
    [agentId],
  );
  const creditUsd = fromCents(Number(creditRows[0]?.total_credits || 0));

  return c.json({
    balance_usd: fromCents(balanceCents),
    credit_usd: creditUsd,
    debit_usd: debitUsd,
    agent_id: agentId,
    balance_cents: balanceCents,
  });
});

// ── GET /v1/billing/ledger ──────────────────────────────────

billingRoutes.get('/ledger', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authentication required', code: 401 } }, 401);
  }

  const agentId = authUser.agent_id;
  const limit = Math.min(Number(c.req.query('limit')) || 50, 200);

  const { rows } = await pgPool.query<{
    id: number; kind: string; amount_cents: number;
    balance_after_cents: number; ref: string; metadata: Record<string, unknown>; created_at: string;
  }>(
    `SELECT id, kind, amount_cents, balance_after_cents, ref, metadata, created_at
     FROM transactions WHERE agent_id = $1
     ORDER BY created_at DESC LIMIT $2`,
    [agentId, limit],
  );

  const entries = rows.map((r) => ({
    kind: r.kind,
    amount_usd: fromCents(r.amount_cents),
    amount_cents: Number(r.amount_cents),
    balance_usd: fromCents(r.balance_after_cents),
    ref: r.ref || '',
    ts: new Date(r.created_at).getTime(),
    metadata: r.metadata || {},
  }));

  // Also include recent LLM debit entries from llm_logs
  const { rows: debitRows } = await pgPool.query<{
    id: number; model: string; cost_usd: number; total_tokens: number; latency_ms: number; created_at: string;
  }>(
    `SELECT id, model, cost_usd, total_tokens, latency_ms, created_at
     FROM llm_logs WHERE agent_id = $1 AND cost_usd > 0
     ORDER BY created_at DESC LIMIT $2`,
    [agentId, limit],
  );

  for (const d of debitRows) {
    entries.push({
      kind: 'debit',
      amount_usd: Number(d.cost_usd),
      amount_cents: toCents(Number(d.cost_usd)),
      balance_usd: 0,
      ref: `call:${d.id}`,
      ts: new Date(d.created_at).getTime(),
      metadata: { model: d.model, total_tokens: d.total_tokens, latency_ms: d.latency_ms },
    });
  }

  entries.sort((a, b) => b.ts - a.ts);
  return c.json({ entries: entries.slice(0, limit), agent_id: agentId });
});

// ── POST /v1/billing/voucher/redeem ─────────────────────────

billingRoutes.post('/voucher/redeem', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authentication required', code: 401 } }, 401);
  }

  const agentId = authUser.agent_id;
  let body: { code: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  const code = (body.code || '').trim().toUpperCase();
  if (!code || code.length < 4 || code.length > 64) {
    return c.json({ error: { message: 'Invalid voucher code', code: 400 } }, 400);
  }

  // Look up voucher
  const { rows: vRows } = await pgPool.query<{
    code: string; amount_cents: number; max_uses: number | null;
    used_count: number; expires_at: string | null;
  }>(
    'SELECT code, amount_cents, max_uses, used_count, expires_at FROM vouchers WHERE code = $1',
    [code],
  );

  if (!vRows[0]) {
    return c.json({ error: { message: 'Voucher not found', code: 404 } }, 404);
  }

  const v = vRows[0];
  if (v.expires_at && new Date(v.expires_at) < new Date()) {
    return c.json({ error: { message: 'Voucher expired', code: 410 } }, 410);
  }
  if (v.max_uses !== null && v.used_count >= v.max_uses) {
    return c.json({ error: { message: 'Voucher fully redeemed', code: 410 } }, 410);
  }

  // Atomically: increment used_count + credit user
  const { rowCount } = await pgPool.query(
    `UPDATE vouchers SET used_count = used_count + 1
     WHERE code = $1 AND (max_uses IS NULL OR used_count < max_uses)
       AND (expires_at IS NULL OR expires_at > NOW())`,
    [code],
  );

  if (rowCount === 0) {
    return c.json({ error: { message: 'Voucher no longer available', code: 410 } }, 410);
  }

  await pgPool.query(
    'UPDATE users SET balance_cents = balance_cents + $1 WHERE agent_id = $2',
    [v.amount_cents, agentId],
  );

  const newBalance = await getBalanceCents(agentId);
  await recordTransaction({
    agent_id: agentId,
    kind: 'voucher_credit',
    amount_cents: v.amount_cents,
    balance_after_cents: newBalance,
    ref: `voucher:${code}`,
    metadata: { voucher_code: code },
  });

  logger.info(`Billing: ${agentId} redeemed voucher ${code} for $${fromCents(v.amount_cents).toFixed(2)}`);
  return c.json({
    redeemed: true,
    code,
    amount_usd: fromCents(v.amount_cents),
    balance_usd: fromCents(newBalance),
  });
});

// ── GET /v1/billing/usage ───────────────────────────────────

billingRoutes.get('/usage', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authentication required', code: 401 } }, 401);
  }

  const agentId = authUser.agent_id;
  const days = Math.min(Number(c.req.query('days')) || 30, 90);

  // Daily cost over time
  const { rows: costRows } = await pgPool.query<{ day: string; cost_usd: number; calls: number; tokens: number }>(
    `SELECT DATE(created_at) as day, COALESCE(SUM(cost_usd), 0) as cost_usd,
            COUNT(*) as calls, COALESCE(SUM(total_tokens), 0) as tokens
     FROM llm_logs WHERE agent_id = $1 AND created_at > NOW() - ($2)::INTERVAL
     GROUP BY DATE(created_at) ORDER BY day`,
    [agentId, `${days} days`],
  );

  // Total stats
  const { rows: statRows } = await pgPool.query<{
    total_calls: number; total_cost: number; total_tokens: number; error_count: number;
  }>(
    `SELECT COUNT(*) as total_calls, COALESCE(SUM(cost_usd), 0) as total_cost,
            COALESCE(SUM(total_tokens), 0) as total_tokens,
            COUNT(*) FILTER (WHERE status = 'error') as error_count
     FROM llm_logs WHERE agent_id = $1`,
    [agentId],
  );

  return c.json({
    agent_id: agentId,
    daily: costRows.map((r) => ({
      day: String(r.day).slice(0, 10),
      cost_usd: Number(r.cost_usd),
      calls: Number(r.calls),
      tokens: Number(r.tokens),
    })),
    totals: {
      total_calls: Number(statRows[0]?.total_calls || 0),
      total_cost_usd: Number(statRows[0]?.total_cost || 0),
      total_tokens: Number(statRows[0]?.total_tokens || 0),
      error_count: Number(statRows[0]?.error_count || 0),
    },
    days,
  });
});

// ── POST /v1/billing/voucher/create (admin) ─────────────────

billingRoutes.post('/voucher/create', async (c) => {
  const authUser = getAuth(c);
  if (!authUser) {
    return c.json({ error: { message: 'Authentication required', code: 401 } }, 401);
  }

  // Admin-only: router_token always passes; session/api_key must match admin email
  if (authUser.auth_method !== 'router_token') {
    const adminEmail = config.admin.email;
    if (!adminEmail) {
      return c.json({ error: { message: 'Admin access required', code: 403 } }, 403);
    }

    const { rows: adminRows } = await pgPool.query<{ agent_id: string }>(
      'SELECT agent_id FROM users WHERE email = $1 AND agent_id = $2',
      [adminEmail, authUser.agent_id],
    );
    if (!adminRows[0]) {
      return c.json({ error: { message: 'Admin access required', code: 403 } }, 403);
    }
  }

  let body: { amount_usd: number; max_uses?: number; expires_days?: number; prefix?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body', code: 400 } }, 400);
  }

  const amount = Number(body.amount_usd);
  if (!Number.isFinite(amount) || amount < 1 || amount > 1000) {
    return c.json({ error: { message: 'amount_usd must be between 1 and 1000', code: 400 } }, 400);
  }

  const prefix = (body.prefix || 'ZR').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'ZR';
  const code = `${prefix}-${sha256hex(`${Date.now()}:${Math.random()}:${amount}`).slice(0, 8).toUpperCase()}`;
  const amountCents = toCents(amount);
  const expiresAt = body.expires_days
    ? new Date(Date.now() + body.expires_days * 86_400_000).toISOString()
    : null;

  await pgPool.query(
    `INSERT INTO vouchers (code, amount_cents, max_uses, expires_at, created_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [code, amountCents, body.max_uses || null, expiresAt, authUser.agent_id],
  );

  logger.info(`Billing: Voucher ${code} created — $${amount.toFixed(2)} by ${authUser.agent_id}`);
  return c.json({
    code,
    amount_usd: amount,
    max_uses: body.max_uses || null,
    expires_at: expiresAt,
  });
});
