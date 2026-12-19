/**
 * Auth error type. Codes map to HTTP status in src/api/http.js
 * (UNAUTHORIZED 401, FORBIDDEN 403, VALIDATION 400, DUPLICATE 409,
 * RATE_LIMITED 429, AUTH_NOT_CONFIGURED 503).
 */
export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}
