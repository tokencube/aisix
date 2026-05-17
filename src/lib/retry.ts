import { logger } from './logger.js';

export interface RetryOptions {
  attempts: number;
  initialDelayMs: number;
  backoff: 'exponential';
}

const DEFAULTS: RetryOptions = {
  attempts: 3,
  initialDelayMs: 1000,
  backoff: 'exponential',
};

export async function withRetry<T>(
  fn: () => Promise<T>,
  isRetryable: (result: T) => boolean,
  opts?: Partial<RetryOptions>,
): Promise<{ result: T; attempts: number }> {
  const o = { ...DEFAULTS, ...opts };
  let lastResult: T | undefined;

  for (let i = 1; i <= o.attempts; i++) {
    lastResult = await fn();

    if (!isRetryable(lastResult) || i === o.attempts) {
      return { result: lastResult, attempts: i };
    }

    const delay = o.initialDelayMs * Math.pow(2, i - 1);
    logger.info(`retry ${i}/${o.attempts} — waiting ${delay}ms`);
    await sleep(delay);
  }

  return { result: lastResult!, attempts: o.attempts };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
