import { Hono } from 'hono';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pgPool } from '../db/pool.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { sha256hex, sha256hexShort } from '../lib/sha256.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { sendEmail, otpEmailHtml } from '../lib/email.js';

export const authRoutes = new Hono();

function generateOtpCode(): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let code = '';
  const bytes = randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i]! % chars.length];
  }
  return code;
}

function deriveAgentId(email: string): string {
  return `u_${sha256hexShort(`email:${email.toLowerCase().trim()}`)}`;
}

function issueSessionToken(agentId: string): string {
  const ts = Date.now().toString();
  const sig = sha256hex(`${config.sessionHmacSecret}:${agentId}:${ts}`).slice(0, 32);
  return `${agentId}.${ts}.${sig}`;
}

// ── Register ─────────────────────────────────────────────────
authRoutes.post('/auth/register', async (c) => {
  let body: { email?: string; password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  const password = (body.password || '').trim();

  if (!email.includes('@') || email.length > 254) {
    return c.json({ error: { message: 'Invalid email', code: 400 } }, 400);
  }
  if (password.length < 8) {
    return c.json({ error: { message: 'Password must be at least 8 characters', code: 400 } }, 400);
  }

  const agentId = deriveAgentId(email);
  const passwordHash = await hashPassword(password);

  try {
    // Check if user already exists BEFORE inserting
    const { rows: prev } = await pgPool.query<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE agent_id = $1',
      [agentId],
    );

    // If user already has a password, reject
    if (prev[0]?.password_hash) {
      return c.json({ error: { message: 'Email already registered. Use login instead.', code: 409 } }, 409);
    }

    const isNewUser = prev.length === 0;

    const welcomeCents = config.welcomeCreditCents;

    // Insert or update (for OTP-only users setting first password)
    if (isNewUser) {
      await pgPool.query(
        `INSERT INTO users (agent_id, email, password_hash, balance_usd, balance_cents, activated)
         VALUES ($1, $2, $3, $4, $5, FALSE)`,
        [agentId, email, passwordHash, welcomeCents / 100, welcomeCents],
      );
    } else {
      await pgPool.query(
        `UPDATE users SET password_hash = $1, email = $2, balance_cents = balance_cents + $3 WHERE agent_id = $4`,
        [passwordHash, email, welcomeCents, agentId],
      );
    }

    // Grant welcome credit for first-time password set
    if (welcomeCents > 0) {
      await pgPool.query(
        `INSERT INTO transactions (agent_id, kind, amount_cents, balance_after_cents, ref)
         VALUES ($1, 'welcome_credit', $2, $2, 'new_user_welcome')`,
        [agentId, welcomeCents],
      );
    }

    const token = issueSessionToken(agentId);

    logger.info(`User registered: ${email} → ${agentId} (welcome ${(config.welcomeCreditCents / 100).toFixed(2)} USD)`);

    return c.json({
      success: true,
      data: { agent_id: agentId, email, token },
    });
  } catch (err) {
    logger.error(`Register failed: ${String(err)}`);
    return c.json({ error: { message: 'Registration failed', code: 500 } }, 500);
  }
});

// ── Login ────────────────────────────────────────────────────
authRoutes.post('/auth/login', async (c) => {
  let body: { email?: string; password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  const password = (body.password || '').trim();

  if (!email || !password) {
    return c.json({ error: { message: 'email and password are required', code: 400 } }, 400);
  }

  const agentId = deriveAgentId(email);

  try {
    const { rows } = await pgPool.query<{ password_hash: string | null; activated: boolean }>(
      'SELECT password_hash, activated FROM users WHERE agent_id = $1',
      [agentId],
    );

    const storedHash = rows[0]?.password_hash;
    if (!storedHash) {
      return c.json({ error: { message: 'Invalid email or password', code: 401 } }, 401);
    }

    if (!rows[0]!.activated) {
      return c.json({ error: { message: 'Account pending activation. Contact admin.', code: 403 } }, 403);
    }

    const valid = await verifyPassword(password, storedHash);
    if (!valid) {
      return c.json({ error: { message: 'Invalid email or password', code: 401 } }, 401);
    }

    const token = issueSessionToken(agentId);

    logger.info(`User logged in: ${email} → ${agentId}`);

    return c.json({
      success: true,
      data: { agent_id: agentId, email, token },
    });
  } catch (err) {
    logger.error(`Login failed: ${String(err)}`);
    return c.json({ error: { message: 'Login failed', code: 500 } }, 500);
  }
});

// ── OTP Send ─────────────────────────────────────────────────
authRoutes.post('/auth/otp/send', async (c) => {
  let body: { email?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  if (!email.includes('@') || email.length > 254) {
    return c.json({ error: { message: 'Invalid email', code: 400 } }, 400);
  }

  const code = generateOtpCode();
  const emailHash = sha256hex(email);
  const codeHash = sha256hex(code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const agentId = deriveAgentId(email);

  try {
    await pgPool.query('DELETE FROM otp_codes WHERE email_hash = $1', [emailHash]);
    await pgPool.query(
      `INSERT INTO otp_codes (email_hash, code_hash, agent_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [emailHash, codeHash, agentId, expiresAt],
    );

    await pgPool.query(
      `INSERT INTO users (agent_id, email) VALUES ($1, $2)
       ON CONFLICT (agent_id) DO UPDATE SET email = EXCLUDED.email`,
      [agentId, email],
    );

    logger.info(`OTP generated for ${email} (code: ${code})`);

    // Send actual email via Resend
    const sent = await sendEmail({
      to: email,
      subject: 'Zmail Login Code',
      html: otpEmailHtml(code),
    });

    if (!sent) {
      logger.warn(`OTP email failed to send to ${email} (Resend may not be configured)`);
    }

    return c.json({ success: true, message: 'OTP code sent' });
  } catch (err) {
    logger.error(`OTP send failed: ${String(err)}`);
    return c.json({ error: { message: 'Failed to send OTP', code: 500 } }, 500);
  }
});

// ── OTP Verify ───────────────────────────────────────────────
authRoutes.post('/auth/otp/verify', async (c) => {
  let body: { email?: string; code?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON', code: 400 } }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  const code = (body.code || '').trim();

  if (!email || !code) {
    return c.json({ error: { message: 'email and code are required', code: 400 } }, 400);
  }

  const emailHash = sha256hex(email);
  const codeHash = sha256hex(code);

  try {
    const { rows } = await pgPool.query<{ code_hash: string; agent_id: string; expires_at: string }>(
      'SELECT code_hash, agent_id, expires_at FROM otp_codes WHERE email_hash = $1',
      [emailHash],
    );

    if (rows.length === 0) {
      return c.json({ error: { message: 'Invalid or expired code', code: 401 } }, 401);
    }

    const record = rows[0]!;
    const storedHash = Buffer.from(record.code_hash, 'hex');
    const providedHash = Buffer.from(codeHash, 'hex');

    if (storedHash.length !== providedHash.length ||
        !timingSafeEqual(storedHash, providedHash)) {
      return c.json({ error: { message: 'Invalid or expired code', code: 401 } }, 401);
    }

    if (new Date(record.expires_at) < new Date()) {
      await pgPool.query('DELETE FROM otp_codes WHERE email_hash = $1', [emailHash]);
      return c.json({ error: { message: 'Code expired', code: 401 } }, 401);
    }

    await pgPool.query('DELETE FROM otp_codes WHERE email_hash = $1', [emailHash]);

    if (config.emailOtpEnabled) {
      await pgPool.query(
        'UPDATE users SET activated = TRUE WHERE agent_id = $1 AND activated = FALSE',
        [record.agent_id],
      );
    }

    const token = issueSessionToken(record.agent_id);

    logger.info(`OTP verified for ${email} → agent ${record.agent_id}`);

    return c.json({
      success: true,
      data: {
        agent_id: record.agent_id,
        email,
        token,
      },
    });
  } catch (err) {
    logger.error(`OTP verify failed: ${String(err)}`);
    return c.json({ error: { message: 'Verification failed', code: 500 } }, 500);
  }
});
