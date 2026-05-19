import { createHash } from 'crypto';
import { getRedis } from './redis.js';
import { logger } from './logger.js';

const DEFAULT_TTL = parseInt(process.env.CHAT_CACHE_TTL_SECONDS || '60', 10);

function makeKey(parts: unknown[]): string {
  const raw = JSON.stringify(parts);
  return `cache:chat:${createHash('sha256').update(raw).digest('hex')}`;
}

export async function getCache(key: string): Promise<string | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    return await redis.get(key);
  } catch (err) {
    logger.warn({ err }, 'cache get failed');
    return null;
  }
}

export async function setCache(key: string, value: string, ttl: number = DEFAULT_TTL): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(key, value, { EX: ttl });
  } catch (err) {
    logger.warn({ err }, 'cache set failed');
  }
}

export interface CacheParams {
  model: string;
  messages: unknown;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  repetition_penalty?: number;
  seed?: number;
  stop?: string | string[];
  response_format?: unknown;
  reasoning_effort?: string;
}

export function chatCacheKey(params: CacheParams): string {
  return makeKey([
    params.model,
    params.messages,
    params.temperature,
    params.max_tokens,
    params.top_p,
    params.frequency_penalty,
    params.presence_penalty,
    params.repetition_penalty,
    params.seed,
    params.stop,
    params.response_format,
    params.reasoning_effort,
  ]);
}
