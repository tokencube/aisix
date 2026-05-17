import { describe, test, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/db/pool.js', () => ({
  pgPool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
}));

vi.mock('../../src/config.js', () => ({
  config: {
    sessionHmacSecret: 'test-session-hmac',
    welcomeCreditCents: 100,
    emailOtpEnabled: true,
  },
}));

vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('../../src/lib/sha256.js', () => ({
  sha256hex: vi.fn((s: string) => {
    let hash = '';
    for (let i = 0; i < s.length && i < 64; i++) {
      hash += ((s.charCodeAt(i) % 16).toString(16));
    }
    return hash.padEnd(64, '0');
  }),
  sha256hexShort: vi.fn((s: string) => s.slice(0, 16)),
}));

vi.mock('../../src/lib/password.js', () => ({
  hashPassword: vi.fn(async (pw: string) => `salt${pw.length}:hash${pw}`),
  verifyPassword: vi.fn(async (pw: string, hash: string) => hash === `salt${pw.length}:hash${pw}`),
}));

vi.mock('../../src/lib/email.js', () => ({
  sendEmail: vi.fn().mockResolvedValue(true),
  otpEmailHtml: vi.fn((code: string) => `<html>OTP: ${code}</html>`),
}));

import { Hono } from 'hono';
import { authRoutes } from '../../src/routes/auth.js';
import { pgPool } from '../../src/db/pool.js';

const mockPgQuery = pgPool.query as ReturnType<typeof vi.fn>;

function createTestApp() {
  const app = new Hono();
  app.route('/', authRoutes);
  return app;
}

function postJson(app: Hono, path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /auth/register', () => {

  test('registers a new user successfully', async () => {
    mockPgQuery
      .mockResolvedValueOnce({ rows: [] })              // check existing user
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // insert user
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // insert transaction

    const app = createTestApp();
    const res = await postJson(app, '/auth/register', {
      email: 'test@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.agent_id).toMatch(/^u_/);
    expect(body.data.email).toBe('test@example.com');
    expect(body.data.token).toBeTruthy();
  });

  test('returns 409 when email already registered with password', async () => {
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ password_hash: 'existing-hash' }],
    });

    const app = createTestApp();
    const res = await postJson(app, '/auth/register', {
      email: 'existing@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(409);
  });

  test('allows OTP-only user to set first password', async () => {
    mockPgQuery
      .mockResolvedValueOnce({ rows: [{ password_hash: null }] }) // user exists, no password
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })            // UPDATE password
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });            // INSERT transaction

    const app = createTestApp();
    const res = await postJson(app, '/auth/register', {
      email: 'otp-only@example.com',
      password: 'newpassword123',
    });
    expect(res.status).toBe(200);
  });

  test('returns 400 for invalid email', async () => {
    const app = createTestApp();
    const res = await postJson(app, '/auth/register', {
      email: 'not-an-email',
      password: 'password123',
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for short password', async () => {
    const app = createTestApp();
    const res = await postJson(app, '/auth/register', {
      email: 'test@example.com',
      password: 'short',
    });
    expect(res.status).toBe(400);
  });

  test('returns 400 for invalid JSON body', async () => {
    const app = createTestApp();
    const res = await app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not json',
    });
    expect(res.status).toBe(400);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('unique violation'));

    const app = createTestApp();
    const res = await postJson(app, '/auth/register', {
      email: 'test@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(500);
  });
});

describe('POST /auth/login', () => {
  test('logs in with valid credentials', async () => {
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ password_hash: 'salt11:hashpassword123', activated: true }],
    });

    const app = createTestApp();
    const res = await postJson(app, '/auth/login', {
      email: 'test@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.token).toBeTruthy();
  });

  test('returns 401 for wrong password', async () => {
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ password_hash: 'salt12:hashcorrectpass', activated: true }],
    });

    const app = createTestApp();
    const res = await postJson(app, '/auth/login', {
      email: 'test@example.com',
      password: 'wrongpassword',
    });
    expect(res.status).toBe(401);
  });

  test('returns 401 when user has no password set', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [{ password_hash: null, activated: true }] });

    const app = createTestApp();
    const res = await postJson(app, '/auth/login', {
      email: 'otp-only@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(401);
  });

  test('returns 401 for non-existent user', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await postJson(app, '/auth/login', {
      email: 'nobody@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(401);
  });

  test('returns 403 when account not activated', async () => {
    mockPgQuery.mockResolvedValueOnce({
      rows: [{ password_hash: 'salt12:hashpassword123', activated: false }],
    });

    const app = createTestApp();
    const res = await postJson(app, '/auth/login', {
      email: 'pending@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(403);
  });

  test('returns 400 when email or password missing', async () => {
    const app = createTestApp();

    const res1 = await postJson(app, '/auth/login', { email: '', password: '' });
    expect(res1.status).toBe(400);

    const res2 = await postJson(app, '/auth/login', { email: 'x@x.com' });
    expect(res2.status).toBe(400);
  });

  test('returns 400 for invalid JSON', async () => {
    const app = createTestApp();
    const res = await app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'bad',
    });
    expect(res.status).toBe(400);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('timeout'));

    const app = createTestApp();
    const res = await postJson(app, '/auth/login', {
      email: 'test@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(500);
  });
});

describe('POST /auth/otp/send', () => {
  test('sends OTP code to email', async () => {
    mockPgQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // DELETE old codes
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // INSERT otp code
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPSERT user

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/send', { email: 'test@example.com' });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('returns 400 for invalid email', async () => {
    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/send', { email: 'bad' });
    expect(res.status).toBe(400);
  });

  test('returns 400 for invalid JSON', async () => {
    const app = createTestApp();
    const res = await app.request('/auth/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'bad',
    });
    expect(res.status).toBe(400);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('connection lost'));

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/send', { email: 'test@example.com' });
    expect(res.status).toBe(500);
  });
});

describe('POST /auth/otp/verify', () => {
  test('verifies correct OTP code and returns token', async () => {
    // The OTP code is random in auth.ts, but our mock sha256hex is deterministic
    // We need to query by email_hash; we mock the query to return a valid record
    // with a code_hash that matches our deterministic mock
    mockPgQuery
      .mockResolvedValueOnce({
        rows: [{
          code_hash: '0'.padEnd(64, '0'),
          agent_id: 'u_test123',
          expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        }],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // DELETE used code
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPDATE activated

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/verify', {
      email: 'test@example.com',
      code: '0', // sha256hex('0') → '0'*64 which matches our mock
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.agent_id).toBe('u_test123');
    expect(body.data.token).toBeTruthy();
  });

  test('returns 401 for incorrect code', async () => {
    // Return a code_hash that won't match the hash of 'wrongcode'
    mockPgQuery.mockResolvedValueOnce({
      rows: [{
        code_hash: 'abcdef' + '0'.repeat(58),
        agent_id: 'u_test123',
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      }],
    });

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/verify', {
      email: 'test@example.com',
      code: 'zzzzzz',
    });
    expect(res.status).toBe(401);
  });

  test('returns 401 when no OTP record found', async () => {
    mockPgQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/verify', {
      email: 'unknown@example.com',
      code: 'ABC123',
    });
    expect(res.status).toBe(401);
  });

  test('returns 401 for expired code', async () => {
    mockPgQuery.mockResolvedValueOnce({
      rows: [{
        code_hash: '0'.padEnd(64, '0'),
        agent_id: 'u_test123',
        expires_at: new Date(Date.now() - 60 * 1000).toISOString(), // expired 1 min ago
      }],
    });

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/verify', {
      email: 'test@example.com',
      code: '0',
    });
    expect(res.status).toBe(401);
  });

  test('returns 400 when email or code missing', async () => {
    const app = createTestApp();

    const res1 = await postJson(app, '/auth/otp/verify', { email: '', code: '' });
    expect(res1.status).toBe(400);

    const res2 = await postJson(app, '/auth/otp/verify', { email: 'x@x.com' });
    expect(res2.status).toBe(400);
  });

  test('returns 400 for invalid JSON', async () => {
    const app = createTestApp();
    const res = await app.request('/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'bad',
    });
    expect(res.status).toBe(400);
  });

  test('returns 500 on database error', async () => {
    mockPgQuery.mockRejectedValueOnce(new Error('deadlock'));

    const app = createTestApp();
    const res = await postJson(app, '/auth/otp/verify', {
      email: 'test@example.com',
      code: 'ABC123',
    });
    expect(res.status).toBe(500);
  });
});
