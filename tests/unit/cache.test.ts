import { describe, test, expect, beforeEach, vi } from 'vitest';

const mockRedis = {
  get: vi.fn<[string], Promise<string | null>>(),
  set: vi.fn<[string, string, { EX: number }], Promise<string>>(),
};

vi.mock('../../src/lib/redis.js', () => ({
  getRedis: vi.fn(() => mockRedis as any),
}));

import { getCache, setCache, chatCacheKey } from '../../src/lib/cache.js';

beforeEach(() => {
  vi.clearAllMocks();
  mockRedis.get.mockReset();
  mockRedis.set.mockReset();
});

describe('getCache', () => {
  test('returns cached value on hit', async () => {
    mockRedis.get.mockResolvedValue('{"test":true}');
    const result = await getCache('cache:chat:abc');
    expect(result).toBe('{"test":true}');
  });

  test('returns null on miss', async () => {
    mockRedis.get.mockResolvedValue(null);
    const result = await getCache('cache:chat:abc');
    expect(result).toBeNull();
  });

  test('returns null when Redis throws', async () => {
    mockRedis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    const result = await getCache('cache:chat:abc');
    expect(result).toBeNull();
  });
});

describe('setCache', () => {
  test('sets value with default TTL', async () => {
    mockRedis.set.mockResolvedValue('OK');
    await setCache('cache:chat:abc', '{"test":true}');
    expect(mockRedis.set).toHaveBeenCalledWith('cache:chat:abc', '{"test":true}', { EX: 60 });
  });

  test('sets value with custom TTL', async () => {
    mockRedis.set.mockResolvedValue('OK');
    await setCache('cache:chat:abc', 'value', 300);
    expect(mockRedis.set).toHaveBeenCalledWith('cache:chat:abc', 'value', { EX: 300 });
  });

  test('silently swallows Redis errors', async () => {
    mockRedis.set.mockRejectedValue(new Error('OOM'));
    await expect(setCache('cache:chat:abc', 'value')).resolves.toBeUndefined();
  });
});

describe('chatCacheKey', () => {
  test('produces same key for identical params', () => {
    const params = { model: 'deepseek-v4-pro', messages: [{ role: 'user', content: 'hi' }] };
    const k1 = chatCacheKey(params);
    const k2 = chatCacheKey(params);
    expect(k1).toBe(k2);
    expect(k1).toMatch(/^cache:chat:[a-f0-9]{64}$/);
  });

  test('produces different keys for different models', () => {
    const k1 = chatCacheKey({ model: 'model-a', messages: [] });
    const k2 = chatCacheKey({ model: 'model-b', messages: [] });
    expect(k1).not.toBe(k2);
  });

  test('produces different keys for different messages', () => {
    const k1 = chatCacheKey({ model: 'x', messages: [{ role: 'user', content: 'hello' }] });
    const k2 = chatCacheKey({ model: 'x', messages: [{ role: 'user', content: 'world' }] });
    expect(k1).not.toBe(k2);
  });

  test('includes optional params in key', () => {
    const k1 = chatCacheKey({ model: 'x', messages: [], temperature: 0.7 });
    const k2 = chatCacheKey({ model: 'x', messages: [], temperature: 0.1 });
    expect(k1).not.toBe(k2);
  });
});
