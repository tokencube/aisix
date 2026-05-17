import { describe, test, expect } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/lib/password.js';

describe('hashPassword', () => {
  test('returns a salt:hash string', async () => {
    const hash = await hashPassword('mypassword');
    const parts = hash.split(':');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(parts[1]).toHaveLength(128);
    expect(parts[1]).toMatch(/^[0-9a-f]{128}$/);
  });

  test('produces different hashes for the same password', async () => {
    const h1 = await hashPassword('mypassword');
    const h2 = await hashPassword('mypassword');
    expect(h1).not.toBe(h2);
  });

  test('different passwords produce different hashes', async () => {
    const h1 = await hashPassword('pass1');
    const h2 = await hashPassword('pass2');
    expect(h1).not.toBe(h2);
  });

  test('empty password works', async () => {
    const hash = await hashPassword('');
    expect(hash).toContain(':');
  });

  test('long password works', async () => {
    const long = 'a'.repeat(1000);
    const hash = await hashPassword(long);
    expect(hash).toContain(':');
  });
});

describe('verifyPassword', () => {
  test('returns true for correct password', async () => {
    const hash = await hashPassword('mypassword');
    expect(await verifyPassword('mypassword', hash)).toBe(true);
  });

  test('returns false for wrong password', async () => {
    const hash = await hashPassword('mypassword');
    expect(await verifyPassword('wrongpass', hash)).toBe(false);
  });

  test('returns false for empty string', async () => {
    expect(await verifyPassword('mypassword', '')).toBe(false);
  });

  test('returns false for malformed hash', async () => {
    expect(await verifyPassword('mypassword', 'not-a-valid-hash')).toBe(false);
  });

  test('returns false for hash with only salt', async () => {
    expect(await verifyPassword('mypassword', 'abcdef:')).toBe(false);
  });

  test('returns false for hash with only hash part', async () => {
    expect(await verifyPassword('mypassword', ':abc123')).toBe(false);
  });

  test('returns false for case-different password', async () => {
    const hash = await hashPassword('MyPassword');
    expect(await verifyPassword('mypassword', hash)).toBe(false);
  });
});
