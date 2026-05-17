import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  toCents,
  fromCents,
  hexFromBuf,
  timingSafeEqualHex,
  parseStripeSignature,
  hmacSha256Hex,
  verifyStripeSignature,
} from '../../src/routes/billing.js';

describe('toCents', () => {
  test('converts whole dollars', () => {
    expect(toCents(5)).toBe(500);
  });

  test('converts fractional dollars', () => {
    expect(toCents(4.99)).toBe(499);
  });

  test('handles sub-cent rounding up', () => {
    expect(toCents(0.005)).toBe(1);
  });

  test('handles sub-cent rounding down', () => {
    expect(toCents(0.004)).toBe(0);
  });

  test('zero dollars = zero cents', () => {
    expect(toCents(0)).toBe(0);
  });

  test('large values within safe integer range', () => {
    expect(toCents(500)).toBe(50000);
  });

  test('rounds 0.009999 to 1 cent due to Math.round', () => {
    // 0.009999 * 100 = 0.9999 → Math.round = 1
    expect(toCents(0.009999)).toBe(1);
  });
});

describe('fromCents', () => {
  test('converts integer cents to dollars', () => {
    expect(fromCents(500)).toBe(5);
  });

  test('converts string cents', () => {
    expect(fromCents('499')).toBe(4.99);
  });

  test('zero cents = zero dollars', () => {
    expect(fromCents(0)).toBe(0);
  });

  test('handles large values', () => {
    expect(fromCents(100000)).toBe(1000);
  });
});

describe('hexFromBuf', () => {
  test('converts empty buffer to empty string', () => {
    const buf = new ArrayBuffer(0);
    expect(hexFromBuf(buf)).toBe('');
  });

  test('converts single byte', () => {
    const arr = new Uint8Array([0xff]);
    expect(hexFromBuf(arr.buffer)).toBe('ff');
  });

  test('converts multiple bytes with zero-padding', () => {
    const arr = new Uint8Array([0x0a, 0x0b, 0x00, 0xff]);
    expect(hexFromBuf(arr.buffer)).toBe('0a0b00ff');
  });

  test('handles full range byte values', () => {
    const arr = new Uint8Array([0x00, 0x7f, 0x80, 0xff]);
    expect(hexFromBuf(arr.buffer)).toBe('007f80ff');
  });

  test('produces lowercase hex', () => {
    const arr = new Uint8Array([0xab, 0xcd, 0xef]);
    const result = hexFromBuf(arr.buffer);
    expect(result).toBe(result.toLowerCase());
    expect(result).toBe('abcdef');
  });
});

describe('timingSafeEqualHex', () => {
  test('equal strings return true', () => {
    expect(timingSafeEqualHex('abc123', 'abc123')).toBe(true);
  });

  test('different strings return false', () => {
    expect(timingSafeEqualHex('abc123', 'abc124')).toBe(false);
  });

  test('different length strings return false', () => {
    expect(timingSafeEqualHex('abc', 'abcd')).toBe(false);
  });

  test('empty strings equal', () => {
    expect(timingSafeEqualHex('', '')).toBe(true);
  });

  test('case-sensitive comparison', () => {
    expect(timingSafeEqualHex('ABC', 'abc')).toBe(false);
  });

  test('same-length different strings detected', () => {
    // Ensures the XOR diff detection works on all positions
    expect(timingSafeEqualHex('ffff', 'fffe')).toBe(false);
    expect(timingSafeEqualHex('ffff', 'feff')).toBe(false);
  });
});

describe('parseStripeSignature', () => {
  test('parses valid signature header', () => {
    const header = 't=1700000000,v1=abc123,v1=def456';
    const result = parseStripeSignature(header);
    expect(result).toEqual({
      t: 1700000000,
      v1: ['abc123', 'def456'],
    });
  });

  test('returns null for empty header', () => {
    expect(parseStripeSignature('')).toBeNull();
  });

  test('returns null when t is missing', () => {
    expect(parseStripeSignature('v1=abc123')).toBeNull();
  });

  test('returns null when v1 is missing', () => {
    expect(parseStripeSignature('t=1700000000')).toBeNull();
  });

  test('returns null for malformed key-value', () => {
    expect(parseStripeSignature('garbage')).toBeNull();
  });

  test('ignores extra whitespace around keys/values', () => {
    const header = ' t = 1700000000 , v1 = abc123 ';
    const result = parseStripeSignature(header);
    expect(result).toEqual({
      t: 1700000000,
      v1: ['abc123'],
    });
  });

  test('skips malformed parts while keeping valid ones', () => {
    const header = 't=1700000000,garbage,v1=sig1';
    const result = parseStripeSignature(header);
    expect(result).toEqual({
      t: 1700000000,
      v1: ['sig1'],
    });
  });

  test('rejects non-finite timestamp', () => {
    expect(parseStripeSignature('t=NaN,v1=abc')).toBeNull();
  });
});

describe('hmacSha256Hex', () => {
  test('produces 64-char hex string', async () => {
    const hash = await hmacSha256Hex('secret', 'payload');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  test('is deterministic', async () => {
    const a = await hmacSha256Hex('key', 'data');
    const b = await hmacSha256Hex('key', 'data');
    expect(a).toBe(b);
  });

  test('different keys produce different hashes', async () => {
    const a = await hmacSha256Hex('key1', 'data');
    const b = await hmacSha256Hex('key2', 'data');
    expect(a).not.toBe(b);
  });

  test('different payloads produce different hashes', async () => {
    const a = await hmacSha256Hex('key', 'data1');
    const b = await hmacSha256Hex('key', 'data2');
    expect(a).not.toBe(b);
  });

  test('empty payload produces valid hash', async () => {
    const hash = await hmacSha256Hex('secret', '');
    expect(hash).toHaveLength(64);
  });

  test('empty secret throws (Web Crypto rejects zero-length key)', async () => {
    await expect(hmacSha256Hex('', 'payload')).rejects.toThrow();
  });

  test('matches known RFC 4231 test vector (case 1)', async () => {
    // Key: 0x0b repeated 20 times = "\x0b\x0b..."
    const key = '\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b\x0b';
    const data = 'Hi There';
    const hash = await hmacSha256Hex(key, data);
    expect(hash).toBe('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
  });
});

describe('verifyStripeSignature', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('valid signature returns true', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const body = '{"type":"checkout.session.completed"}';
    const secret = 'whsec_test_12345';
    const payload = `${now}.${body}`;
    const sig = await hmacSha256Hex(secret, payload);
    const header = `t=${now},v1=${sig}`;

    const result = await verifyStripeSignature(body, header, secret);
    expect(result).toBe(true);
  });

  test('valid signature with multiple v1 candidates', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const body = '{}';
    const secret = 'whsec_test';
    const payload = `${now}.${body}`;
    const sig = await hmacSha256Hex(secret, payload);
    const header = `t=${now},v1=wrong_first,v1=${sig}`;

    const result = await verifyStripeSignature(body, header, secret);
    expect(result).toBe(true);
  });

  test('wrong secret returns false', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const body = '{}';
    const secret = 'whsec_real';
    const payload = `${now}.${body}`;
    const sig = await hmacSha256Hex(secret, payload);
    const header = `t=${now},v1=${sig}`;

    const result = await verifyStripeSignature(body, header, 'whsec_wrong');
    expect(result).toBe(false);
  });

  test('expired timestamp returns false', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const oldT = now - 600; // 10 minutes old, beyond default 5-min tolerance
    const body = '{}';
    const secret = 'whsec_test';
    const payload = `${oldT}.${body}`;
    const sig = await hmacSha256Hex(secret, payload);
    const header = `t=${oldT},v1=${sig}`;

    const result = await verifyStripeSignature(body, header, secret);
    expect(result).toBe(false);
  });

  test('future timestamp returns false', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const futureT = now + 600;
    const body = '{}';
    const secret = 'whsec_test';
    const payload = `${futureT}.${body}`;
    const sig = await hmacSha256Hex(secret, payload);
    const header = `t=${futureT},v1=${sig}`;

    const result = await verifyStripeSignature(body, header, secret);
    expect(result).toBe(false);
  });

  test('malformed header returns false', async () => {
    const result = await verifyStripeSignature('{}', 'garbage', 'whsec_test');
    expect(result).toBe(false);
  });

  test('empty header returns false', async () => {
    const result = await verifyStripeSignature('{}', '', 'whsec_test');
    expect(result).toBe(false);
  });

  test('custom tolerance accepts near-boundary timestamp', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const body = '{}';
    const secret = 'whsec_test';
    const nearEdge = now - 590; // Within 10-min tolerance but outside default 5-min
    const payload = `${nearEdge}.${body}`;
    const sig = await hmacSha256Hex(secret, payload);
    const header = `t=${nearEdge},v1=${sig}`;

    const result = await verifyStripeSignature(body, header, secret, 600);
    expect(result).toBe(true);
  });

  test('wrong payload body returns false', async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.setSystemTime(now * 1000);

    const secret = 'whsec_test';
    const originalPayload = `${now}.{"original":"body"}`;
    const sig = await hmacSha256Hex(secret, originalPayload);
    const header = `t=${now},v1=${sig}`;

    // Verify with a different body — should fail
    const result = await verifyStripeSignature('{"tampered":"body"}', header, secret);
    expect(result).toBe(false);
  });
});
