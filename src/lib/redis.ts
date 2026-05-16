import { createClient } from 'redis';

let redis: ReturnType<typeof createClient> | null = null;

export async function connectRedis(): Promise<ReturnType<typeof createClient>> {
  if (redis?.isOpen) return redis;

  redis = createClient({
    url: process.env.REDIS_URL || 'redis://redis:6379',
  });

  redis.on('error', (err) => {
    console.warn('Redis error:', err.message);
  });

  await redis.connect();
  return redis;
}

export function getRedis() {
  if (!redis?.isOpen) return null;
  return redis;
}
