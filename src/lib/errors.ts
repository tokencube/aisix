import { err, ok, Result } from 'neverthrow';

// Base error with HTTP status code
export class RouterError extends Error {
  readonly code: number;
  readonly kind: string;

  constructor(message: string, code: number, kind: string) {
    super(message);
    this.code = code;
    this.kind = kind;
  }

  toJSON() {
    return { error: { message: this.message, code: this.code } };
  }
}

export class AuthError extends RouterError {
  constructor(message = 'Unauthorized') { super(message, 401, 'auth'); }
}

export class ProviderError extends RouterError {
  readonly retryable: boolean;
  constructor(message: string, code = 502, retryable = true) {
    super(message, code, 'provider');
    this.retryable = retryable;
  }
}

export class ValidationError extends RouterError {
  constructor(message: string) { super(message, 400, 'validation'); }
}

export class NotFoundError extends RouterError {
  constructor(message = 'Not found') { super(message, 404, 'not_found'); }
}

export class RateLimitError extends RouterError {
  constructor(message = 'Rate limited') { super(message, 429, 'rate_limit'); }
}

export class InternalError extends RouterError {
  constructor(message = 'Internal error') { super(message, 500, 'internal'); }
}

export type AppResult<T> = Result<T, RouterError>;

export const okResult = <T>(value: T): AppResult<T> => ok(value);
export const errResult = (error: RouterError): AppResult<never> => err(error);

export function fromError(err: unknown): RouterError {
  if (err instanceof RouterError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  return new InternalError(msg);
}

export function toJsonResponse(error: RouterError): Response {
  return new Response(JSON.stringify(error.toJSON()), {
    status: error.code,
    headers: { 'Content-Type': 'application/json' },
  });
}
