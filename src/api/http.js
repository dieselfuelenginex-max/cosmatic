import { ServiceError } from '../services/errors.js';
import { AuthError } from '../auth/errors.js';

/**
 * Consistent error envelope: { error: { code, message } }.
 * Internal errors never leak stack traces or DB details.
 */

const STATUS_BY_CODE = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  LIMIT_EXCEEDED: 403,
  SUBSCRIPTION_READ_ONLY: 403,
  NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  INVALID_TRANSITION: 409,
  SUBSCRIPTION_EXISTS: 409,
  DUPLICATE: 409,
  INSUFFICIENT_STOCK: 409,
  OUT_OF_STOCK: 409,
  RATE_LIMITED: 429,
  ALLOCATION_CAP: 409,
  REFUND_CAP: 409,
  NO_PRICE: 422,
  CURRENCY_MISMATCH: 422,
  AUTH_NOT_CONFIGURED: 503,
  STORAGE_NOT_CONFIGURED: 503,
  ALREADY_ADDED: 409,
  IMAGE_LIMIT_EXCEEDED: 409,
  DUPLICATE_PAYMENT_CLAIM: 409,
  PAYMENT_METHOD_DISABLED: 400,
  UNDERPAYMENT: 400,
  OVERPAYMENT_REVIEW: 409,
};

export class HttpError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'HttpError';
    this.code = code;
  }
}

export function sendError(res, err) {
  if (err instanceof ServiceError || err instanceof HttpError || err instanceof AuthError) {
    const status = STATUS_BY_CODE[err.code] ?? 400;
    return res.status(status).json({ error: { code: err.code, message: err.message } });
  }
  // PostgreSQL constraint errors -> safe, generic mappings.
  if (err?.code === '23505') {
    return res.status(409).json({
      error: { code: 'DUPLICATE', message: 'a record with these unique fields already exists' },
    });
  }
  if (err?.code === '23503' || err?.code === '23514' || err?.code === '22P02') {
    return res.status(400).json({
      error: { code: 'VALIDATION', message: 'request references invalid data' },
    });
  }
  console.error(err);
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'internal error' } });
}

/** Wrap an async handler; thrown errors go through sendError. */
export function handler(fn) {
  return async (req, res) => {
    try {
      const result = await fn(req, res);
      if (!res.headersSent && result !== undefined) {
        const status = result?.__status ?? 200;
        const body = result?.__status ? result.body : result;
        res.status(status).json(body);
      }
    } catch (err) {
      if (!res.headersSent) sendError(res, err);
    }
  };
}

export function created(body) {
  return { __status: 201, body };
}

/** Parse with Zod; failure is a 400 VALIDATION with field detail. */
export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new HttpError('VALIDATION', detail);
  }
  return result.data;
}
