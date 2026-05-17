import { describe, test, expect } from 'vitest';
import { sha256hex, sha256hexShort, timingSafeEqual } from '../../src/lib/sha256.js';

describe('sha256hex', () => {
  test('produces 64-char hex for string input', () => {
    const hash = sha256hex('abc');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  test('is deterministic', () => {
    expect(sha256hex('abc')).toBe(sha256hex('abc'));
  });

  test('different inputs produce different hashes', () => {
    expect(sha256hex('abc')).not.toBe(sha256hex('abd'));
  });

  test('matches known RFC 4231 test vector', () => {
    // SHA-256 of "" (empty string)
    expect(sha256hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    // SHA-256 of "abc"
    expect(sha256hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('accepts Uint8Array input', () => {
    const hash = sha256hex(new Uint8Array([97, 98, 99]));
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('handles unicode strings', () => {
    const hash = sha256hex('你好');
    expect(hash).toHaveLength(64);
  });
});

describe('sha256hexShort', () => {
  test('returns 16-char hex by default', () => {
    const short = sha256hexShort('abc');
    expect(short).toHaveLength(16);
    expect(short).toMatch(/^[0-9a-f]{16}$/);
  });

  test('is a prefix of the full hash', () => {
    const full = sha256hex('abc');
    const short = sha256hexShort('abc');
    expect(full.startsWith(short)).toBe(true);
  });

  test('custom length', () => {
    expect(sha256hexShort('abc', 8)).toHaveLength(8);
    expect(sha256hexShort('abc', 32)).toHaveLength(32);
  });

  test('is deterministic', () => {
    expect(sha256hexShort('abc')).toBe(sha256hexShort('abc'));
    expect(sha256hexShort('abc', 8)).toBe(sha256hexShort('abc', 8));
  });
});

describe('timingSafeEqual', () => {
  test('returns true for equal strings', () => {
    expect(timingSafeEqual('abc123', 'abc123')).toBe(true);
  });

  test('returns false for different strings of same length', () => {
    expect(timingSafeEqual('abc123', 'abc124')).toBe(false);
  });

  test('returns false for strings of different length', () => {
    expect(timingSafeEqual('abc', 'abc123')).toBe(false);
  });

  test('returns false for empty vs non-empty', () => {
    expect(timingSafeEqual('', 'abc')).toBe(false);
  });

  test('returns true for two empty strings', () => {
    expect(timingSafeEqual('', '')).toBe(true);
  });

  test('is case sensitive', () => {
    expect(timingSafeEqual('ABC', 'abc')).toBe(false);
  });
});
