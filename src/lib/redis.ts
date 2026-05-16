import { createClient } from 'redis';

let redis: ReturnType<typeof createClient> | null = null;

export async function connectRedis(): Promise<ReturnType<typeof createClient>> {
  if (redis?.isOpen) return redis;

  redis = createClient({
    url: process.env.REDIS_URL || 'redis://redis:6379',
    socket: { connectTimeout: 3000, reconnectStrategy: false },
  });

  redis.on('error', (err) => {
    console.warn('Redis error:', err.message);
  });

  try {
    await redis.connect();
  } catch {
    redis = null;
    console.warn('Redis unavailable — rate limiting and caching disabled');
  }
  return redis!;
}

export function getRedis() {
  if (!redis?.isOpen) return null;
  return redis;
}
