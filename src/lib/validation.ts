import { z, ZodSchema } from 'zod';
import type { Context, Next } from 'hono';
import { ValidationError } from './errors.js';

interface ValidatedRequest {
  query?: ZodSchema;
  body?: ZodSchema;
  params?: ZodSchema;
}

export function validate(schemas: ValidatedRequest) {
  return async (c: Context, next: Next) => {
    try {
      if (schemas.query) {
        const parsed = schemas.query.safeParse(c.req.query());
        if (!parsed.success) {
          throw new ValidationError(formatZodError(parsed.error));
        }
        c.set('validatedQuery', parsed.data);
      }
      if (schemas.body) {
        const raw = await c.req.json().catch(() => ({}));
        const parsed = schemas.body.safeParse(raw);
        if (!parsed.success) {
          throw new ValidationError(formatZodError(parsed.error));
        }
        c.set('validatedBody', parsed.data);
      }
      if (schemas.params) {
        const parsed = schemas.params.safeParse(c.req.param());
        if (!parsed.success) {
          throw new ValidationError(formatZodError(parsed.error));
        }
        c.set('validatedParams', parsed.data);
      }
      await next();
    } catch (err) {
      if (err instanceof ValidationError) {
        return c.json(err.toJSON(), err.code as 400);
      }
      throw err;
    }
  };
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((i) => `${i.path.join('.')}: ${i.message}`)
    .join('; ');
}

export { z };
