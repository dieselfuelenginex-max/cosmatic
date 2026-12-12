/** Domain error with a stable machine-readable code. */
export class ServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
  }
}

export function assertPositiveInt(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ServiceError('VALIDATION', `${field} must be a positive integer`);
  }
}

export function assertNonNegativeInt(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ServiceError(
      'VALIDATION',
      `${field} must be a non-negative integer`,
    );
  }
}
