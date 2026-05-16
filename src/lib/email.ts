import { config } from '../config.js';
import { logger } from './logger.js';

interface SendEmailOpts {
  to: string;
  subject: string;
  html: string;
}

export async function sendEmail(opts: SendEmailOpts): Promise<boolean> {
  const key = config.resendApiKey;
  if (!key) {
    logger.warn(`Resend not configured — skipping email to ${opts.to}`);
    return false;
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'Zero Router <router@zmail.bot>',
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      logger.error(`Resend API error ${res.status}: ${text}`);
      return false;
    }

    return true;
  } catch (err) {
    logger.error(`Resend send failed: ${String(err)}`);
    return false;
  }
}

export function otpEmailHtml(code: string): string {
  return `<!DOCTYPE html>
<html lang="zh">
<head><meta charset="utf-8"></head>
<body style="font-family: system-ui, sans-serif; max-width: 480px; margin: 40px auto; padding: 20px;">
  <h2 style="color: #1a1a1a;">Zmail Login Code</h2>
  <p style="font-size: 16px; color: #444;">Your one-time verification code is:</p>
  <div style="margin: 32px 0; padding: 20px; background: #f5f5f5; border-radius: 8px; text-align: center;">
    <span style="font-size: 36px; font-family: 'SF Mono', 'Fira Code', monospace; font-weight: 700; letter-spacing: 8px; color: #1a1a1a;">${code}</span>
  </div>
  <p style="font-size: 14px; color: #666;">This code expires in 10 minutes. If you didn't request this, ignore this email.</p>
</body>
</html>`;
}
