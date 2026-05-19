import { describe, test, expect, beforeEach, vi } from 'vitest';

// ── Mock layer ──────────────────────────────────────────────────


vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/config.js', () => ({
  config: {
    sessionHmacSecret: 'test-session-hmac',
    welcomeCreditCents: 100,
    emailOtpEnabled: true,
    routerToken: 'test-router-token',
  },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

// Deterministic "sha256" — char-code based, but stable enough for token matching
vi.mock('../../src/lib/sha256.js', () => ({
  sha256hex: vi.fn((s: string) => {
    let hash = '';
    for (let i = 0; i < s.length && i < 64; i++) {
      hash += ((s.charCodeAt(i) % 16).toString(16));
    }
    return hash.padEnd(64, '0');
  }),
  sha256hexShort: vi.fn((s: string) => s.slice(0, 16)),
  timingSafeEqual: vi.fn((a: Buffer, b: Buffer) =>
    a.length === b.length && Buffer.compare(a, b) === 0,
  ),
}));

vi.mock('../../src/lib/password.js', () => ({
  hashPassword: vi.fn(async (pw: string) => `salt${pw.length}:hash${pw}`),
  verifyPassword: vi.fn(async (pw: string, hash: string) => hash === `salt${pw.length}:hash${pw}`),
}));

vi.mock('../../src/lib/email.js', () => ({
  sendEmail: vi.fn().mockResolvedValue(true),
  otpEmailHtml: vi.fn((code: string) => `<html>OTP: ${code}</html>`),
}));

// No Redis → no rate limiting
vi.mock('../../src/lib/redis.js', () => ({
  getRedis: vi.fn().mockReturnValue(undefined),
}));

// Deterministic randomBytes — bytes [0,1,2,...]
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    randomBytes: vi.fn((size: number) => {
      const buf = Buffer.alloc(size);
      for (let i = 0; i < size; i++) buf[i] = i;
      return buf;
    }),
    // Keep real timingSafeEqual — our mock above overrides sha256 module's version
  };
});

// One test model + provider for chat flow
const TEST_MODEL_SPEC = vi.hoisted(() => ({
  name: 'Test Model',
  provider: 'cf-aigw',
  mode: 'chat' as const,
  max_tokens: 128000,
  max_input_tokens: 96000,
  max_output_tokens: 32000,
  input_cost_per_token: 1e-6,
  output_cost_per_token: 2e-6,
  supports_reasoning: true,
  supports_streaming: true,
  supports_tools: true,
  supports_json_mode: true,
  created: 1700000000,
}));

const FALLBACK_MODEL_SPEC = vi.hoisted(() => ({
  name: 'Fallback Model',
  provider: 'openrouter',
  mode: 'chat' as const,
  max_tokens: 128000,
  max_input_tokens: 96000,
  max_output_tokens: 32000,
  input_cost_per_token: 5e-7,
  output_cost_per_token: 5.5e-7,
  supports_reasoning: false,
  supports_streaming: true,
  supports_tools: true,
  supports_json_mode: true,
  created: 1700000001,
  fallback_model: 'test-model',
}));

// Hoisted so retry/fallback tests can override per-test
const providerChatMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    success: true,
    data: { content: 'Hello from contract test!', model: 'test-model', usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } },
    latency_ms: 100,
  }),
);

const fallbackChatMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    success: true,
    data: { content: 'Hello from fallback!', model: 'fallback-model', usage: { prompt_tokens: 5, completion_tokens: 10, total_tokens: 15 } },
    latency_ms: 50,
  }),
);

vi.mock('../../src/lib/model-registry.js', () => ({
  getModelRegistry: vi.fn().mockReturnValue({ 'test-model': TEST_MODEL_SPEC, 'fallback-model': FALLBACK_MODEL_SPEC }),
  getModel: vi.fn((id: string) => {
    if (id === 'test-model') return TEST_MODEL_SPEC;
    if (id === 'fallback-model') return FALLBACK_MODEL_SPEC;
    return undefined;
  }),
  getModelList: vi.fn(() => [{ id: 'test-model' }, { id: 'fallback-model' }]),
  getModelProvider: vi.fn((id: string) => {
    if (id === 'test-model') return 'cf-aigw';
    if (id === 'fallback-model') return 'openrouter';
    return undefined;
  }),
  getModelProviders: vi.fn((id: string) => {
    if (id === 'test-model') return [{ name: 'cf-aigw', weight: 1 }];
    if (id === 'fallback-model') return [{ name: 'openrouter', weight: 1 }];
    return [];
  }),
  calcModelCost: vi.fn().mockReturnValue(0.01), // 1 cent — verifiable debit
  isModelDisabled: vi.fn().mockReturnValue(false),
  isProviderDisabled: vi.fn().mockReturnValue(false),
  reloadModelRegistry: vi.fn(),
  resolveModelId: vi.fn((shortName: string) => {
    if (shortName === 'test-model' || shortName === 'fallback-model') return { modelId: shortName };
    if (shortName === 'ambiguous-model') return { candidates: ['deepseek/deepseek-chat', 'deepseek/deepseek-chat-v2.5'] };
    return {};
  }),
}));

vi.mock('../../src/providers/registry.js', () => ({
  getProvider: vi.fn((name: string) => {
    if (name === 'cf-aigw') return {
      name: 'cf-aigw',
      chat: providerChatMock,
      chatStream: vi.fn(),
      listModels: vi.fn().mockResolvedValue([]),
    };
    if (name === 'openrouter') return {
      name: 'openrouter',
      chat: fallbackChatMock,
      chatStream: vi.fn(),
      listModels: vi.fn().mockResolvedValue([]),
    };
    return undefined;
  }),
  registerProvider: vi.fn(),
  listProviders: vi.fn(() => ['cf-aigw', 'openrouter']),
}));

// ── Imports ─────────────────────────────────────────────────────

import { Hono } from 'hono';
import { authRoutes } from '../../src/routes/auth.js';
import { authMiddleware } from '../../src/middleware/auth.js';
import { meRoutes } from '../../src/routes/me.js';
import { apiKeyRoutes } from '../../src/routes/apikeys.js';
import { chatRoutes } from '../../src/routes/chat.js';
import { modelRoutes } from '../../src/routes/models.js';
import { pgPool } from '../../src/db/pool.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;

// ── Simulated DB ────────────────────────────────────────────────

interface SimUser {
  agent_id: string;
  email: string;
  password_hash: string | null;
  balance_cents: number;
  activated: boolean;
}

interface SimApiKey {
  key_hash: string;
  key_prefix: string;
  agent_id: string;
  label: string;
  scopes: string[];
  revoked: boolean;
}

interface SimOtpCode {
  code_hash: string;
  email_hash: string;
  agent_id: string;
  expires_at: string;
}

const simDb = {
  users: new Map<string, SimUser>(),
  apiKeys: new Map<string, SimApiKey>(),
  otpCodes: new Map<string, SimOtpCode>(),
};

function resetSimDb() {
  simDb.users.clear();
  simDb.apiKeys.clear();
  simDb.otpCodes.clear();
  providerChatMock.mockReset();
  providerChatMock.mockResolvedValue({
    success: true,
    data: { content: 'Hello from contract test!', model: 'test-model', usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } },
    latency_ms: 100,
  });
  fallbackChatMock.mockReset();
  fallbackChatMock.mockResolvedValue({
    success: true,
    data: { content: 'Hello from fallback!', model: 'fallback-model', usage: { prompt_tokens: 5, completion_tokens: 10, total_tokens: 15 } },
    latency_ms: 50,
  });
  mockPgQuery.mockReset();
  mockPgQuery.mockImplementation(async (sql: string, params: any[]) => {
    const sqlUpper = sql.toUpperCase().replace(/\s+/g, ' ');

    // ── Users ──
    if (sqlUpper.includes('SELECT PASSWORD_HASH FROM USERS') && !sqlUpper.includes('ACTIVATED')) {
      const agentId = params[0] as string;
      const u = simDb.users.get(agentId);
      return { rows: u ? [{ password_hash: u.password_hash }] : [] };
    }
    if (sqlUpper.includes('SELECT PASSWORD_HASH, ACTIVATED FROM USERS')) {
      const agentId = params[0] as string;
      const u = simDb.users.get(agentId);
      return { rows: u ? [{ password_hash: u.password_hash, activated: u.activated }] : [] };
    }
    if (sqlUpper.includes('SELECT EMAIL, ACTIVATED FROM USERS')) {
      const agentId = params[0] as string;
      const u = simDb.users.get(agentId);
      return { rows: u ? [{ email: u.email, activated: u.activated }] : [] };
    }
    if (sqlUpper.includes('SELECT AGENT_ID, EMAIL, BALANCE_USD, CREATED_AT FROM USERS')) {
      const agentId = params[0] as string;
      const u = simDb.users.get(agentId);
      return { rows: u ? [{ agent_id: u.agent_id, email: u.email, balance_usd: u.balance_cents / 100, created_at: '2025-01-01T00:00:00Z' }] : [] };
    }
    if (sqlUpper.includes('SELECT BALANCE_CENTS FROM USERS')) {
      const agentId = params[0] as string;
      const u = simDb.users.get(agentId);
      return { rows: u ? [{ balance_cents: u.balance_cents }] : [] };
    }
    if (sqlUpper.includes('INSERT INTO USERS') && sqlUpper.includes('ON CONFLICT')) {
      const [agentId, email] = params;
      const existing = simDb.users.get(agentId as string);
      if (existing) {
        existing.email = email as string;
      } else {
        simDb.users.set(agentId as string, {
          agent_id: agentId as string,
          email: email as string,
          password_hash: null,
          balance_cents: 0,
          activated: false,
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('INSERT INTO USERS') && sqlUpper.includes('VALUES')) {
      const [agentId, email, passwordHash, balanceUsd, balanceCents] = params;
      simDb.users.set(agentId as string, {
        agent_id: agentId as string,
        email: email as string,
        password_hash: passwordHash as string,
        balance_cents: Number(balanceCents),
        activated: false,
      });
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('UPDATE USERS SET PASSWORD_HASH')) {
      const [passwordHash, email, welcomeCents, agentId] = params;
      const u = simDb.users.get(agentId as string);
      if (u) {
        u.password_hash = passwordHash as string;
        u.balance_cents += Number(welcomeCents);
      }
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('UPDATE USERS SET BALANCE_CENTS')) {
      const [amount, agentId] = params;
      const u = simDb.users.get(agentId as string);
      if (u) u.balance_cents = Math.max(0, u.balance_cents - Number(amount));
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('UPDATE USERS SET ACTIVATED')) {
      const agentId = params[0] as string;
      const u = simDb.users.get(agentId);
      if (u) u.activated = true;
      return { rows: [], rowCount: 1 };
    }

    // ── API Keys ──
    if (sqlUpper.includes('INSERT INTO API_KEYS')) {
      const [keyHash, keyPrefix, agentId, label, scopes] = params;
      simDb.apiKeys.set(keyHash as string, {
        key_hash: keyHash as string,
        key_prefix: keyPrefix as string,
        agent_id: agentId as string,
        label: label as string,
        scopes: scopes as string[],
        revoked: false,
      });
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('SELECT AGENT_ID, REVOKED_AT, SCOPES FROM API_KEYS') || sqlUpper.includes('SELECT AGENT_ID, REVOKED_AT FROM API_KEYS')) {
      const keyHash = params[0] as string;
      const k = simDb.apiKeys.get(keyHash);
      return { rows: k ? [{ agent_id: k.agent_id, revoked_at: k.revoked ? new Date().toISOString() : null, scopes: k.scopes }] : [] };
    }
    if (sqlUpper.includes('SELECT KEY_HASH, KEY_PREFIX, AGENT_ID, LABEL, SCOPES, CREATED_AT, LAST_USED_AT, REVOKED_AT FROM API_KEYS')) {
      const agentId = params[0] as string;
      const keys = [...simDb.apiKeys.values()].filter(k => k.agent_id === agentId && !k.revoked);
      return { rows: keys.map(k => ({ key_hash: k.key_hash, key_prefix: k.key_prefix, agent_id: k.agent_id, label: k.label, scopes: k.scopes, created_at: '2025-01-01', last_used_at: null, revoked_at: null })) };
    }
    if (sqlUpper.includes('UPDATE API_KEYS SET LAST_USED_AT')) {
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('UPDATE API_KEYS SET REVOKED_AT')) {
      const [hashPattern, agentId] = params;
      const prefix = (hashPattern as string).replace('%', '');
      let found = 0;
      for (const [keyHash, key] of simDb.apiKeys) {
        if (key.agent_id === agentId && keyHash.startsWith(prefix) && !key.revoked) {
          key.revoked = true;
          found++;
        }
      }
      return { rows: [], rowCount: found };
    }

    // ── OTP Codes ──
    if (sqlUpper.includes('DELETE FROM OTP_CODES')) {
      simDb.otpCodes.delete(params[0] as string);
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('INSERT INTO OTP_CODES')) {
      const [emailHash, codeHash, agentId, expiresAt] = params;
      simDb.otpCodes.set(emailHash as string, { code_hash: codeHash as string, email_hash: emailHash as string, agent_id: agentId as string, expires_at: expiresAt as string });
      return { rows: [], rowCount: 1 };
    }
    if (sqlUpper.includes('SELECT CODE_HASH, AGENT_ID, EXPIRES_AT FROM OTP_CODES')) {
      const emailHash = params[0] as string;
      const code = simDb.otpCodes.get(emailHash);
      return { rows: code ? [{ code_hash: code.code_hash, agent_id: code.agent_id, expires_at: code.expires_at }] : [] };
    }

    // ── LLM Logs / Usage ──
    if (sqlUpper.includes('FROM LLM_LOGS')) {
      return { rows: [{ total_calls: '0', total_cost: '0', total_tokens: '0' }] };
    }
    if (sqlUpper.includes('INSERT INTO LLM_LOGS')) {
      return { rows: [], rowCount: 1 };
    }

    // ── API Keys count for /me ──
    if (sqlUpper.includes("COUNT(*)::TEXT AS COUNT FROM API_KEYS")) {
      const agentId = params[0] as string;
      const count = [...simDb.apiKeys.values()].filter(k => k.agent_id === agentId && !k.revoked).length;
      return { rows: [{ count: String(count) }] };
    }

    // ── Transactions ──
    if (sqlUpper.includes('INSERT INTO TRANSACTIONS')) {
      return { rows: [], rowCount: 1 };
    }

    return { rows: [] };
  });
}

// ── App factory ─────────────────────────────────────────────────

function createFullApp() {
  const app = new Hono();

  // Public
  app.route('/v1', authRoutes);
  app.route('/v1', modelRoutes);

  // Protected
  const protectedRoutes = new Hono();
  protectedRoutes.use('*', authMiddleware);
  protectedRoutes.route('/', chatRoutes);
  protectedRoutes.route('/', apiKeyRoutes);
  protectedRoutes.route('/', meRoutes);
  app.route('/v1', protectedRoutes);

  return app;
}

function postJson(app: Hono, path: string, body: unknown, headers?: Record<string, string>) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function getJson(app: Hono, path: string, headers?: Record<string, string>) {
  return app.request(path, {
    method: 'GET',
    headers: { ...headers },
  });
}

// ═══════════════════════════════════════════════════════════════
// Contract 1: Password Register → Login → /me → API key → Chat
// ═══════════════════════════════════════════════════════════════
describe('Contract: Register → Login → /me → API key → Chat', () => {
  beforeEach(() => resetSimDb());

  test('complete user journey with password auth', async () => {
    const app = createFullApp();

    // Step 1: Register
    const r1 = await postJson(app, '/v1/auth/register', {
      email: 'alice@example.com',
      password: 'password123',
    });
    expect(r1.status).toBe(200);
    const reg = await r1.json();
    expect(reg.success).toBe(true);
    expect(reg.data.agent_id).toMatch(/^u_/);
    expect(reg.data.token).toBeTruthy();
    const sessionToken = reg.data.token as string;
    const agentId = reg.data.agent_id as string;

    // Activate the user so login works
    const u = simDb.users.get(agentId);
    expect(u).toBeTruthy();
    u!.activated = true;

    // Step 2: Login (sanity — re-auth)
    const r2 = await postJson(app, '/v1/auth/login', {
      email: 'alice@example.com',
      password: 'password123',
    });
    expect(r2.status).toBe(200);
    const login = await r2.json();
    expect(login.success).toBe(true);
    expect(login.data.token).toBeTruthy();

    // Step 3: GET /me with session token
    const r3 = await getJson(app, '/v1/me', {
      Authorization: `Bearer ${sessionToken}`,
    });
    expect(r3.status).toBe(200);
    const me = await r3.json();
    expect(me.success).toBe(true);
    expect(me.data.agent_id).toBe(agentId);
    expect(me.data.email).toBe('alice@example.com');
    expect(typeof me.data.balance_usd).toBe('number');
    expect(me.data.usage_30d.total_calls).toBe(0);
    expect(me.data.active_api_keys).toBe(0);

    // Step 4: Create API key
    const r4 = await postJson(app, '/v1/apikeys', {
      label: 'my-key',
      scopes: ['chat:completions'],
    }, { Authorization: `Bearer ${sessionToken}` });
    expect(r4.status).toBe(200);
    const keyResp = await r4.json();
    expect(keyResp.success).toBe(true);
    expect(keyResp.data.apikey).toMatch(/^zb_/);
    expect(keyResp.data.label).toBe('my-key');
    const apiKey = keyResp.data.apikey as string;

    // Step 5: Chat completion with the API key
    const r5 = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hello!' }],
    }, { Authorization: `Bearer ${apiKey}` });
    expect(r5.status).toBe(200);
    const chat = await r5.json();
    expect(chat.object).toBe('chat.completion');
    expect(chat.choices[0].message.content).toBe('Hello from contract test!');
    expect(chat.model).toBe('test-model');
    expect(chat.usage.total_tokens).toBe(30);

    // Step 6: GET /me again — active_api_keys should now be 1
    const r6 = await getJson(app, '/v1/me', {
      Authorization: `Bearer ${sessionToken}`,
    });
    expect(r6.status).toBe(200);
    const me2 = await r6.json();
    expect(me2.data.active_api_keys).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════
// Contract 2: OTP Send → Verify → API keys → Models
// ═══════════════════════════════════════════════════════════════
describe('Contract: OTP Send → Verify → API keys → Models', () => {
  beforeEach(() => resetSimDb());

  test('complete user journey with OTP auth', async () => {
    const app = createFullApp();

    // Step 1: Send OTP
    const r1 = await postJson(app, '/v1/auth/otp/send', {
      email: 'bob@example.com',
    });
    expect(r1.status).toBe(200);
    const sendResp = await r1.json();
    expect(sendResp.success).toBe(true);

    // Step 2: Verify OTP — with deterministic randomBytes, code = '012345'
    const r2 = await postJson(app, '/v1/auth/otp/verify', {
      email: 'bob@example.com',
      code: '012345',
    });
    const verifyResp = await r2.json();
    expect(r2.status, `OTP verify failed: ${JSON.stringify(verifyResp)}`).toBe(200);
    expect(verifyResp.success).toBe(true);
    expect(verifyResp.data.agent_id).toMatch(/^u_/);
    expect(verifyResp.data.token).toBeTruthy();
    const sessionToken = verifyResp.data.token as string;

    // Step 3: Create API key
    const r3 = await postJson(app, '/v1/apikeys', {
      label: 'otp-key',
    }, { Authorization: `Bearer ${sessionToken}` });
    expect(r3.status).toBe(200);
    const keyResp = await r3.json();
    expect(keyResp.success).toBe(true);
    expect(keyResp.data.apikey).toMatch(/^zb_/);

    // Step 4: List API keys
    const r4 = await getJson(app, '/v1/apikeys', {
      Authorization: `Bearer ${sessionToken}`,
    });
    expect(r4.status).toBe(200);
    const listResp = await r4.json();
    expect(listResp.success).toBe(true);
    expect(listResp.data).toHaveLength(1);
    expect(listResp.data[0].label).toBe('otp-key');

    // Step 5: GET /models (public, no auth needed)
    const r5 = await getJson(app, '/v1/models');
    expect(r5.status).toBe(200);
    const modelsResp = await r5.json();
    expect(modelsResp.object).toBe('list');
    expect(modelsResp.data.length).toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════════════════════════
// Contract 3: Error contract chain
// ═══════════════════════════════════════════════════════════════
describe('Contract: Error states across endpoints', () => {
  beforeEach(() => resetSimDb());

  test('401 when accessing protected routes without auth', async () => {
    const app = createFullApp();

    const r1 = await getJson(app, '/v1/me');
    expect(r1.status).toBe(401);
    expect((await r1.json()).error.code).toBe(401);

    const r2 = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(r2.status).toBe(401);

    const r3 = await postJson(app, '/v1/apikeys', { label: 'x' });
    expect(r3.status).toBe(401);
  });

  test('409 when re-registering with same email', async () => {
    const app = createFullApp();

    await postJson(app, '/v1/auth/register', {
      email: 'dup@example.com',
      password: 'password123',
    });

    const r2 = await postJson(app, '/v1/auth/register', {
      email: 'dup@example.com',
      password: 'different123',
    });
    expect(r2.status).toBe(409);
    expect((await r2.json()).error.code).toBe(409);
  });

  test('401 for wrong password on activated account, 403 for non-activated account', async () => {
    const app = createFullApp();

    const r = await postJson(app, '/v1/auth/register', {
      email: 'pending@example.com',
      password: 'password123',
    });
    expect(r.status).toBe(200);
    const { agent_id } = (await r.json()).data;

    // Activate the user
    simDb.users.get(agent_id)!.activated = true;

    // Wrong password on activated account → 401
    const r1 = await postJson(app, '/v1/auth/login', {
      email: 'pending@example.com',
      password: 'wrongpassword',
    });
    expect(r1.status).toBe(401);

    // Deactivate the account
    simDb.users.get(agent_id)!.activated = false;

    // Correct password but not activated → 403 (activation checked before password)
    const r2 = await postJson(app, '/v1/auth/login', {
      email: 'pending@example.com',
      password: 'password123',
    });
    expect(r2.status).toBe(403);
    expect((await r2.json()).error.code).toBe(403);
  });

  test('chat: passthrough model routes to openrouter successfully', async () => {
    const app = createFullApp();

    // Register + activate
    await postJson(app, '/v1/auth/register', {
      email: 'chatter@example.com',
      password: 'password123',
    });
    // Find the agent and activate
    for (const [id, u] of simDb.users) {
      u.activated = true;
      const r = await postJson(app, '/v1/auth/login', {
        email: 'chatter@example.com',
        password: 'password123',
      });
      const body = await r.json();
      const token = body.data.token;

      // Any model not in registry → passthrough to openrouter
      const r2 = await postJson(app, '/v1/chat/completions', {
        model: 'nonexistent-model',
        messages: [{ role: 'user', content: 'hi' }],
      }, { Authorization: `Bearer ${token}` });
      expect(r2.status).toBe(200);
      const res = await r2.json();
      expect(res.model).toBe('nonexistent-model');
      expect(res.choices).toBeDefined();
      break;
    }
  });

  test('error response always has { error: { message, code } } shape', async () => {
    const app = createFullApp();

    const cases: [string, () => Promise<Response>][] = [
      ['register bad email', () => postJson(app, '/v1/auth/register', { email: 'bad', password: '12345678' })],
      ['register short pw', () => postJson(app, '/v1/auth/register', { email: 'x@x.com', password: 'short' })],
      ['register bad JSON', () => app.request('/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'bad' })],
      ['login missing fields', () => postJson(app, '/v1/auth/login', { email: '', password: '' })],
      ['otp bad email', () => postJson(app, '/v1/auth/otp/send', { email: 'bad' })],
      ['otp verify missing code', () => postJson(app, '/v1/auth/otp/verify', { email: 'x@x.com' })],
      ['chat no model', () => postJson(app, '/v1/chat/completions', { model: '', messages: [] }, { Authorization: 'Bearer zb_testkey' })],
    ];

    for (const [label, fn] of cases) {
      const res = await fn();
      const body = await res.json();
      expect(body.error, `${label}: missing error object`).toBeDefined();
      expect(typeof body.error.message, `${label}: error.message must be string`).toBe('string');
      expect(['number', 'string'], `${label}: error.code must be number or string`).toContain(typeof body.error.code);
      expect(body.error.message.length, `${label}: error.message should not be empty`).toBeGreaterThan(0);
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// Contract 4: Token lifecycle — Register → use token → token reuse
// ═══════════════════════════════════════════════════════════════
describe('Contract: Token lifecycle', () => {
  beforeEach(() => resetSimDb());

  test('session token works across multiple endpoints', async () => {
    const app = createFullApp();

    // Register + activate
    const r1 = await postJson(app, '/v1/auth/register', {
      email: 'token-test@example.com',
      password: 'password123',
    });
    expect(r1.status).toBe(200);
    const { token, agent_id } = (await r1.json()).data;
    simDb.users.get(agent_id)!.activated = true;

    // Same token used 3 times — should work each time
    for (let i = 0; i < 3; i++) {
      const r = await getJson(app, '/v1/me', {
        Authorization: `Bearer ${token}`,
      });
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.data.agent_id).toBe(agent_id);
    }
  });

  test('API key can be used as x-api-key header', async () => {
    const app = createFullApp();

    // Register + activate
    const r1 = await postJson(app, '/v1/auth/register', {
      email: 'header-test@example.com',
      password: 'password123',
    });
    const { token, agent_id } = (await r1.json()).data;
    simDb.users.get(agent_id)!.activated = true;

    // Create API key
    const r2 = await postJson(app, '/v1/apikeys', { label: 'header-key' }, {
      Authorization: `Bearer ${token}`,
    });
    const apiKey = (await r2.json()).data.apikey;

    // Use with x-api-key header (Anthropic-compatible)
    const r3 = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Test via x-api-key' }],
    }, { 'x-api-key': apiKey });
    expect(r3.status).toBe(200);
    const chat = await r3.json();
    expect(chat.object).toBe('chat.completion');
  });
});

// ═══════════════════════════════════════════════════════════════
// Contract 5: Balance debit — state mutation on chat completion
// ═══════════════════════════════════════════════════════════════
describe('Contract: Balance debit on chat', () => {
  beforeEach(() => resetSimDb());

  async function registerAndActivate(app: Hono) {
    const r = await postJson(app, '/v1/auth/register', {
      email: 'wallet@example.com',
      password: 'password123',
    });
    const { token, agent_id } = (await r.json()).data;
    simDb.users.get(agent_id)!.activated = true;
    simDb.users.get(agent_id)!.balance_cents = 100;
    return { token, agent_id };
  }

  test('balance decreases by 1 cent after a successful chat', async () => {
    const app = createFullApp();
    const { token, agent_id } = await registerAndActivate(app);

    expect(simDb.users.get(agent_id)!.balance_cents).toBe(100);

    const r = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hello!' }],
    }, { Authorization: `Bearer ${token}` });
    expect(r.status).toBe(200);

    // calcModelCost returns 0.01 USD = 1 cent debit
    expect(simDb.users.get(agent_id)!.balance_cents).toBe(99);
  });

  test('returns 402 when balance is zero', async () => {
    const app = createFullApp();
    const { token, agent_id } = await registerAndActivate(app);

    simDb.users.get(agent_id)!.balance_cents = 0;

    const r = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Hello!' }],
    }, { Authorization: `Bearer ${token}` });
    expect(r.status).toBe(402);
    const body = await r.json();
    expect(body.error.code).toBe(402);
    expect(body.error.message).toContain('balance');
  });

  test('balance does not go negative', async () => {
    const app = createFullApp();
    const { token, agent_id } = await registerAndActivate(app);

    simDb.users.get(agent_id)!.balance_cents = 1;

    const r1 = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'First call' }],
    }, { Authorization: `Bearer ${token}` });
    expect(r1.status).toBe(200);
    expect(simDb.users.get(agent_id)!.balance_cents).toBe(0);

    const r2 = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Second call' }],
    }, { Authorization: `Bearer ${token}` });
    expect(r2.status).toBe(402);
    expect(simDb.users.get(agent_id)!.balance_cents).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════
// Contract 6: Retry + Fallback chain
// ═══════════════════════════════════════════════════════════════
describe('Contract: Retry + Fallback', () => {
  beforeEach(() => resetSimDb());

  async function setupUser(app: Hono) {
    const r = await postJson(app, '/v1/auth/register', {
      email: 'retry@example.com',
      password: 'password123',
    });
    const { token, agent_id } = (await r.json()).data;
    simDb.users.get(agent_id)!.activated = true;
    simDb.users.get(agent_id)!.balance_cents = 10000;
    return token;
  }

  test('retries on 502 and succeeds on 3rd attempt', async () => {
    vi.useFakeTimers();
    const app = createFullApp();
    const token = await setupUser(app);

    // Primary provider fails 2x with 502, succeeds on 3rd
    providerChatMock
      .mockResolvedValueOnce({
        success: false, error: 'Upstream 502', latency_ms: 10,
      })
      .mockResolvedValueOnce({
        success: false, error: 'Upstream 502', latency_ms: 10,
      })
      .mockResolvedValueOnce({
        success: true,
        data: { content: 'Success after retry!', model: 'test-model', usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } },
        latency_ms: 100,
      });

    const reqPromise = postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Retry test' }],
    }, { Authorization: `Bearer ${token}` });

    // Advance past exponential backoff: 1s + 2s = 3s
    await vi.advanceTimersByTimeAsync(3000);
    const r = await reqPromise;

    expect(r.status).toBe(200);
    const chat = await r.json();
    expect(chat.choices[0].message.content).toBe('Success after retry!');
    expect(providerChatMock).toHaveBeenCalledTimes(3);

    vi.useRealTimers();
  }, 10000);

  test('falls back to fallback_model when primary fails permanently', async () => {
    vi.useFakeTimers();
    const app = createFullApp();
    const token = await setupUser(app);

    // Primary (openrouter) always fails — fallback_model points to test-model (cf-aigw)
    fallbackChatMock.mockResolvedValue({
      success: false, error: 'Upstream 503', latency_ms: 10,
    });

    const reqPromise = postJson(app, '/v1/chat/completions', {
      model: 'fallback-model',
      messages: [{ role: 'user', content: 'Fallback test' }],
    }, { Authorization: `Bearer ${token}` });

    // Retry backoff for primary (3 attempts) — 1s + 2s = 3s
    await vi.advanceTimersByTimeAsync(3000);
    const r = await reqPromise;

    // Fallback (cf-aigw providerChatMock) should succeed
    expect(r.status).toBe(200);
    const chat = await r.json();
    expect(chat.choices[0].message.content).toBe('Hello from contract test!');
    // Primary was called for retries, fallback was called once
    expect(fallbackChatMock).toHaveBeenCalled();
    expect(providerChatMock).toHaveBeenCalled();

    vi.useRealTimers();
  }, 10000);

  test('returns 502 when both primary and fallback fail', async () => {
    vi.useFakeTimers();
    const app = createFullApp();
    const token = await setupUser(app);

    // Both providers fail
    fallbackChatMock.mockResolvedValue({
      success: false, error: 'OpenRouter down', latency_ms: 10,
    });
    providerChatMock.mockResolvedValue({
      success: false, error: 'CF AI Gateway down', latency_ms: 10,
    });

    const reqPromise = postJson(app, '/v1/chat/completions', {
      model: 'fallback-model',
      messages: [{ role: 'user', content: 'Double failure' }],
    }, { Authorization: `Bearer ${token}` });

    // 3 retries primary + 1 fallback attempt (no retry on fallback currently) = 1s+2s = 3s
    await vi.advanceTimersByTimeAsync(3000);
    const r = await reqPromise;

    expect(r.status).toBe(502);
    const body = await r.json();
    expect(body.error.code).toBe(502);

    vi.useRealTimers();
  }, 15000);
});

// ═══════════════════════════════════════════════════════════════
// Contract 7: API key lifecycle — create, list, revoke, verify state
// ═══════════════════════════════════════════════════════════════
describe('Contract: API key lifecycle', () => {
  beforeEach(() => resetSimDb());

  async function registerUser(app: Hono) {
    const r = await postJson(app, '/v1/auth/register', {
      email: 'keylife@example.com',
      password: 'password123',
    });
    const { token, agent_id } = (await r.json()).data;
    simDb.users.get(agent_id)!.activated = true;
    return { token, agent_id };
  }

  test('create → list → verify state → revoke → list (count decreases)', async () => {
    const app = createFullApp();
    const { token, agent_id } = await registerUser(app);

    // Initially 0 keys
    expect(simDb.apiKeys.size).toBe(0);

    // Create a key
    const r1 = await postJson(app, '/v1/apikeys', { label: 'my-key' }, {
      Authorization: `Bearer ${token}`,
    });
    expect(r1.status).toBe(200);
    const keyData = (await r1.json()).data;
    expect(keyData.apikey).toMatch(/^zb_/);
    expect(keyData.label).toBe('my-key');
    expect(simDb.apiKeys.size).toBe(1);

    // Verify the key in simDb is NOT revoked
    const [keyHash] = simDb.apiKeys.keys();
    expect(simDb.apiKeys.get(keyHash!)!.revoked).toBe(false);

    // List — 1 active key
    const r2 = await getJson(app, '/v1/apikeys', { Authorization: `Bearer ${token}` });
    expect(r2.status).toBe(200);
    const list1 = await r2.json();
    expect(list1.data).toHaveLength(1);
    expect(list1.data[0].label).toBe('my-key');

    // Revoke by prefix
    const revokePrefix = keyHash!.slice(0, 16);
    const r3 = await app.request(`/v1/apikeys/${revokePrefix}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(r3.status).toBe(200);

    // Verify simDb state — key is now revoked
    expect(simDb.apiKeys.get(keyHash!)!.revoked).toBe(true);

    // List — 0 active keys (revoked keys excluded)
    const r4 = await getJson(app, '/v1/apikeys', { Authorization: `Bearer ${token}` });
    expect(r4.status).toBe(200);
    const list2 = await r4.json();
    expect(list2.data).toHaveLength(0);
  });

  test('revoke non-existent key returns 404', async () => {
    const app = createFullApp();
    const { token } = await registerUser(app);

    const r = await app.request('/v1/apikeys/nonexistent123', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(r.status).toBe(404);
    const body = await r.json();
    expect(body.error.code).toBe(404);
  });

  test('cannot access another user\'s API keys', async () => {
    const app = createFullApp();

    // User A: register + create a key
    const rA = await postJson(app, '/v1/auth/register', {
      email: 'userA@example.com',
      password: 'password123',
    });
    const { token: tokenA, agent_id: idA } = (await rA.json()).data;
    simDb.users.get(idA)!.activated = true;

    await postJson(app, '/v1/apikeys', { label: 'A-key' }, {
      Authorization: `Bearer ${tokenA}`,
    });

    // User B: register
    const rB = await postJson(app, '/v1/auth/register', {
      email: 'userB@example.com',
      password: 'password123',
    });
    const { token: tokenB, agent_id: idB } = (await rB.json()).data;
    simDb.users.get(idB)!.activated = true;

    // User B tries to revoke User A's key — hash won't match B's agent_id
    const [aKeyHash] = simDb.apiKeys.keys();
    const r = await app.request(`/v1/apikeys/${aKeyHash!.slice(0, 16)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(r.status).toBe(404);
    // Verify A's key is still NOT revoked
    expect(simDb.apiKeys.get(aKeyHash!)!.revoked).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════
// Contract 8: Disabled model/provider enforcement
// ═══════════════════════════════════════════════════════════════
describe('Contract: Disabled model/provider enforcement', () => {
  beforeEach(() => resetSimDb());

  async function setupUser(app: Hono) {
    const r = await postJson(app, '/v1/auth/register', {
      email: 'disabled@example.com',
      password: 'password123',
    });
    const { token, agent_id } = (await r.json()).data;
    simDb.users.get(agent_id)!.activated = true;
    simDb.users.get(agent_id)!.balance_cents = 10000;
    return token;
  }

  test('chat returns 403 when model is disabled', async () => {
    const app = createFullApp();
    const token = await setupUser(app);

    const { isModelDisabled } = await import('../../src/lib/model-registry.js');
    (isModelDisabled as ReturnType<typeof vi.fn>).mockReturnValue(true);

    const r = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Should be blocked' }],
    }, { Authorization: `Bearer ${token}` });
    expect(r.status).toBe(403);
    const body = await r.json();
    expect(body.error.message).toContain('disabled');

    (isModelDisabled as ReturnType<typeof vi.fn>).mockReturnValue(false);
  });

  test('chat returns 403 when model\'s provider is disabled', async () => {
    const app = createFullApp();
    const token = await setupUser(app);

    const { isProviderDisabled } = await import('../../src/lib/model-registry.js');
    (isProviderDisabled as ReturnType<typeof vi.fn>).mockReturnValue(true);

    const r = await postJson(app, '/v1/chat/completions', {
      model: 'test-model',
      messages: [{ role: 'user', content: 'Should be blocked' }],
    }, { Authorization: `Bearer ${token}` });
    expect(r.status).toBe(403);
    const body = await r.json();
    expect(body.error.message).toContain('disabled');

    (isProviderDisabled as ReturnType<typeof vi.fn>).mockReturnValue(false);
  });

  test('model list reflects registry state', async () => {
    const app = createFullApp();

    // /models uses getModelRegistry() — verify it returns whatever the mock provides
    const r = await getJson(app, '/v1/models');
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.object).toBe('list');
    expect(body.data.length).toBeGreaterThanOrEqual(2);
    // Both test-model and fallback-model should be in the registry
    const ids = body.data.map((m: { id: string }) => m.id);
    expect(ids).toContain('test-model');
    expect(ids).toContain('fallback-model');
  });
});