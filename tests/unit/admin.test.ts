import { describe, test, expect } from 'vitest';
import { generateVoucherCode, issueSessionToken } from '../../src/routes/admin.js';
import { sha256hex } from '../../src/lib/sha256.js';
import { config } from '../../src/config.js';

describe('generateVoucherCode', () => {
  const VALID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  test('returns 12-character string', () => {
    const code = generateVoucherCode();
    expect(code).toHaveLength(12);
    expect(typeof code).toBe('string');
  });

  test('only uses allowed charset (no I, O, 0, 1)', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateVoucherCode();
      for (const ch of code) {
        expect(VALID_CHARS).toContain(ch);
      }
    }
  });

  test('generates unique codes across multiple calls', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 100; i++) {
      codes.add(generateVoucherCode());
    }
    // All 100 should be unique (odds of collision with 32^12 space are negligible)
    expect(codes.size).toBe(100);
  });

  test('all uppercase', () => {
    for (let i = 0; i < 10; i++) {
      const code = generateVoucherCode();
      expect(code).toBe(code.toUpperCase());
    }
  });
});

describe('issueSessionToken', () => {
  test('returns string in format agentId.timestamp.sig', () => {
    const token = issueSessionToken('u_test123');
    const parts = token.split('.');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('u_test123');
    // timestamp should be a number
    expect(Number.isFinite(Number(parts[1]))).toBe(true);
    // sig should be 32 hex chars
    expect(parts[2]).toMatch(/^[0-9a-f]{32}$/);
  });

  test('different agent IDs produce different tokens', () => {
    const a = issueSessionToken('agent_a');
    const b = issueSessionToken('agent_b');
    expect(a).not.toBe(b);
  });

  test('sig matches expected computation', () => {
    const agentId = 'u_test';
    const token = issueSessionToken(agentId);
    const parts = token.split('.');
    const ts = parts[1];

    const expectedSig = sha256hex(
      `${config.sessionHmacSecret}:${agentId}:${ts}`
    ).slice(0, 32);
    expect(parts[2]).toBe(expectedSig);
  });

  test('contains agentId in token prefix', () => {
    const token = issueSessionToken('my_custom_agent');
    expect(token.startsWith('my_custom_agent.')).toBe(true);
  });
});
