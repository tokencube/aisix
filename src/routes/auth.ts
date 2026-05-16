import { Hono } from 'hono';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pgPool } from '../db/pool.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { sha256hex, sha256hexShort } from '../lib/sha256.js';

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

authRoutes.post('/auth/otp/send', async (c) => {
  let body: { email?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ success: false, error: 'Invalid JSON' }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  if (!email.includes('@') || email.length > 254) {
    return c.json({ success: false, error: 'Invalid email' }, 400);
  }

  const code = generateOtpCode();
  const emailHash = sha256hex(email);
  const codeHash = sha256hex(code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min TTL
  const agentId = deriveAgentId(email);

  try {
    // Upsert: delete old code for this email, insert new one
    await pgPool.query('DELETE FROM otp_codes WHERE email_hash = $1', [emailHash]);
    await pgPool.query(
      `INSERT INTO otp_codes (email_hash, code_hash, agent_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [emailHash, codeHash, agentId, expiresAt],
    );

    // Ensure user record exists
    await pgPool.query(
      `INSERT INTO users (agent_id, email) VALUES ($1, $2)
       ON CONFLICT (agent_id) DO UPDATE SET email = EXCLUDED.email`,
      [agentId, email],
    );

    logger.info(`OTP sent to ${email} (code: ${code})`);

    // TODO Phase 3: Send actual email via Resend
    return c.json({ success: true, message: 'OTP code sent' });
  } catch (err) {
    logger.error(`OTP send failed: ${String(err)}`);
    return c.json({ success: false, error: 'Failed to send OTP' }, 500);
  }
});

authRoutes.post('/auth/otp/verify', async (c) => {
  let body: { email?: string; code?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ success: false, error: 'Invalid JSON' }, 400);
  }

  const email = (body.email || '').toLowerCase().trim();
  const code = (body.code || '').trim();

  if (!email || !code) {
    return c.json({ success: false, error: 'email and code are required' }, 400);
  }

  const emailHash = sha256hex(email);
  const codeHash = sha256hex(code);

  try {
    const { rows } = await pgPool.query<{ code_hash: string; agent_id: string; expires_at: string }>(
      'SELECT code_hash, agent_id, expires_at FROM otp_codes WHERE email_hash = $1',
      [emailHash],
    );

    if (rows.length === 0) {
      return c.json({ success: false, error: 'Invalid or expired code' }, 401);
    }

    const record = rows[0]!;
    const storedHash = Buffer.from(record.code_hash, 'hex');
    const providedHash = Buffer.from(codeHash, 'hex');

    if (storedHash.length !== providedHash.length ||
        !timingSafeEqual(storedHash, providedHash)) {
      return c.json({ success: false, error: 'Invalid or expired code' }, 401);
    }

    if (new Date(record.expires_at) < new Date()) {
      await pgPool.query('DELETE FROM otp_codes WHERE email_hash = $1', [emailHash]);
      return c.json({ success: false, error: 'Code expired' }, 401);
    }

    // One-shot: delete after successful verification
    await pgPool.query('DELETE FROM otp_codes WHERE email_hash = $1', [emailHash]);

    // Issue session token
    const token = sha256hex(`${config.sessionHmacSecret}:${record.agent_id}:${Date.now()}`);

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
    return c.json({ success: false, error: 'Verification failed' }, 500);
  }
});
