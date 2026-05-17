import { describe, test, expect, vi, beforeEach } from 'vitest';
import { withRetry } from '../../src/lib/retry.js';

// Silence logger during tests
vi.mock('../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

describe('withRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  test('returns result on first attempt if not retryable', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const { result, attempts } = await withRetry(fn, () => false);
    expect(result).toBe('ok');
    expect(attempts).toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test('retries when isRetryable returns true', async () => {
    const fn = vi.fn()
      .mockResolvedValueOnce('fail1')
      .mockResolvedValueOnce('fail2')
      .mockResolvedValueOnce('ok');

    let call = 0;
    const isRetryable = vi.fn().mockImplementation(() => {
      call++;
      return call < 3;
    });

    // Fire all timers forward for each retry
    const promise = withRetry(fn, isRetryable, { attempts: 3, initialDelayMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);

    const { result, attempts } = await promise;

    expect(result).toBe('ok');
    expect(attempts).toBe(3);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  test('returns last result after max attempts even if retryable', async () => {
    const fn = vi.fn().mockResolvedValue('still-failing');
    const isRetryable = vi.fn().mockReturnValue(true);

    const promise = withRetry(fn, isRetryable, { attempts: 3, initialDelayMs: 100 });
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(200);

    const { result, attempts } = await promise;

    expect(result).toBe('still-failing');
    expect(attempts).toBe(3);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  test('uses exponential backoff', async () => {
    const fn = vi.fn()
      .mockResolvedValueOnce('fail')
      .mockResolvedValueOnce('fail')
      .mockResolvedValueOnce('ok');

    let call = 0;
    const isRetryable = vi.fn().mockImplementation(() => {
      call++;
      return call < 3;
    });

    const promise = withRetry(fn, isRetryable, { attempts: 3, initialDelayMs: 1000 });

    // First retry: should wait 2^0 * 1000 = 1000ms
    await vi.advanceTimersByTimeAsync(999);
    expect(fn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fn).toHaveBeenCalledTimes(2);

    // Second retry: should wait 2^1 * 1000 = 2000ms
    await vi.advanceTimersByTimeAsync(1999);
    expect(fn).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(fn).toHaveBeenCalledTimes(3);

    await promise;
    expect(fn).toHaveBeenCalledTimes(3);
  });

  test('works with partial options', async () => {
    const fn = vi.fn()
      .mockResolvedValueOnce('fail')
      .mockResolvedValueOnce('ok');

    let call = 0;
    const isRetryable = vi.fn().mockImplementation(() => {
      call++;
      return call < 2;
    });

    const promise = withRetry(fn, isRetryable, { attempts: 2 });
    await vi.advanceTimersByTimeAsync(1000);

    const { result, attempts } = await promise;
    expect(result).toBe('ok');
    expect(attempts).toBe(2);
  });

  test('defaults to 3 attempts', async () => {
    const fn = vi.fn().mockResolvedValue('fail');
    const isRetryable = vi.fn().mockReturnValue(true);

    const promise = withRetry(fn, isRetryable);
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);

    const { attempts } = await promise;
    expect(attempts).toBe(3);
  });

  test('does not retry if attempts is 1', async () => {
    const fn = vi.fn().mockResolvedValue('fail');
    const isRetryable = vi.fn().mockReturnValue(true);

    const { result, attempts } = await withRetry(fn, isRetryable, { attempts: 1 });
    expect(result).toBe('fail');
    expect(attempts).toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test('returns immediately when attempts is 0', async () => {
    const fn = vi.fn().mockResolvedValue('never-called');
    const isRetryable = vi.fn().mockReturnValue(true);

    const { result, attempts } = await withRetry(fn, isRetryable, { attempts: 0 });
    expect(attempts).toBe(0);
    expect(fn).not.toHaveBeenCalled();
  });
});
