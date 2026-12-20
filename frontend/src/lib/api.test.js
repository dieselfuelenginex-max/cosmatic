import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  api, clearCsrfToken, createAttemptKeyTracker, extractCsrfToken,
  isCsrfError, isMfaRequiredError, setCsrfToken, setMfaChallengeHandler,
  shouldSendCsrf,
} from './api.js';

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

let calls;
beforeEach(() => {
  calls = [];
  clearCsrfToken();
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearCsrfToken();
  setMfaChallengeHandler(null);
});

function stubFetch(handler) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
    calls.push({ url, opts });
    return handler(url, opts, calls.length);
  }));
}

describe('shouldSendCsrf / extractCsrfToken / isCsrfError', () => {
  it('mutations outside /public need CSRF; GET and public do not', () => {
    expect(shouldSendCsrf('POST', '/shops')).toBe(true);
    expect(shouldSendCsrf('DELETE', '/auth/sessions/1')).toBe(true);
    expect(shouldSendCsrf('GET', '/shops')).toBe(false);
    expect(shouldSendCsrf('POST', '/public/shops/moon/orders')).toBe(false);
  });
  it('extracts csrfToken spellings only', () => {
    expect(extractCsrfToken({ csrfToken: 'a' })).toBe('a');
    expect(extractCsrfToken({ csrf_token: 'b' })).toBe('b');
    expect(extractCsrfToken({ token: 'invite-token' })).toBeNull();
    expect(extractCsrfToken(null)).toBeNull();
  });
  it('recognises CSRF 403s', () => {
    expect(isCsrfError(403, { error: { code: 'CSRF_TOKEN_INVALID' } })).toBe(true);
    expect(isCsrfError(403, { error: { code: 'FORBIDDEN', message: 'no' } })).toBe(false);
    expect(isCsrfError(401, { error: { code: 'CSRF' } })).toBe(false);
  });
});

describe('api client cookie + CSRF behaviour', () => {
  it('sends credentials:include and the in-memory CSRF header on mutations', async () => {
    setCsrfToken('tok-1');
    stubFetch(() => jsonResponse(200, { ok: true }));
    await api.post('/shops', { name: 'Moon' });
    expect(calls).toHaveLength(1);
    expect(calls[0].opts.credentials).toBe('include');
    expect(calls[0].opts.headers['x-csrf-token']).toBe('tok-1');
    expect(calls[0].opts.headers.Authorization).toBeUndefined();
  });

  it('fetches /auth/csrf first when no token is held', async () => {
    stubFetch((url) => (url.endsWith('/auth/csrf')
      ? jsonResponse(200, { csrfToken: 'fresh' })
      : jsonResponse(200, { ok: true })));
    await api.post('/auth/login', { email: 'a@b.c', password: 'x' });
    expect(calls.map((c) => c.url.split('/').slice(-2).join('/')))
      .toEqual(['auth/csrf', 'auth/login']);
    expect(calls[1].opts.headers['x-csrf-token']).toBe('fresh');
  });

  it('refreshes the token and retries once on a 403 CSRF failure', async () => {
    setCsrfToken('stale');
    stubFetch((url, opts) => {
      if (url.endsWith('/auth/csrf')) return jsonResponse(200, { csrfToken: 'rotated' });
      if (opts.headers['x-csrf-token'] === 'stale') {
        return jsonResponse(403, { error: { code: 'CSRF_TOKEN_INVALID', message: 'bad csrf' } });
      }
      return jsonResponse(200, { ok: true });
    });
    const res = await api.patch('/auth/profile', { displayName: 'B' });
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(3);
    expect(calls[2].opts.headers['x-csrf-token']).toBe('rotated');
  });

  it('does not retry a non-CSRF 403', async () => {
    setCsrfToken('tok');
    stubFetch(() => jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'no' } }));
    await expect(api.get('/platform/overview')).rejects.toMatchObject({ status: 403 });
    await expect(api.post('/shops', {})).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(calls).toHaveLength(2);
  });

  it('public checkout sends no CSRF but does send the Idempotency-Key', async () => {
    stubFetch(() => jsonResponse(201, { order: { orderNumber: 'A1' } }));
    await api.post('/public/shops/moon/orders', { items: [] }, { idempotencyKey: 'key-1' });
    expect(calls).toHaveLength(1); // no /auth/csrf prefetch
    expect(calls[0].opts.headers['x-csrf-token']).toBeUndefined();
    expect(calls[0].opts.headers['Idempotency-Key']).toBe('key-1');
    expect(calls[0].opts.credentials).toBe('include');
  });

  it('remembers a csrfToken issued by /auth/me', async () => {
    stubFetch((url) => (url.endsWith('/auth/me')
      ? jsonResponse(200, { user: { id: 'u1' }, csrfToken: 'from-me' })
      : jsonResponse(200, { ok: true })));
    await api.get('/auth/me');
    await api.post('/auth/logout', {});
    expect(calls[1].opts.headers['x-csrf-token']).toBe('from-me');
  });
});

describe('platform MFA challenge retry (FE-04)', () => {
  const mfaBody = {
    error: {
      code: 'FORBIDDEN',
      message: 'MFA verification required: POST /platform/mfa/challenge or send x-mfa-code',
    },
  };

  it('recognises only the platform MFA gate', () => {
    expect(isMfaRequiredError(403, mfaBody, '/platform/shops/1/status')).toBe(true);
    expect(isMfaRequiredError(403, { error: { code: 'MFA_REQUIRED' } }, '/platform/plans/1')).toBe(true);
    expect(isMfaRequiredError(403, mfaBody, '/platform/mfa/challenge')).toBe(false);
    expect(isMfaRequiredError(403, mfaBody, '/shops/1/members')).toBe(false);
    expect(isMfaRequiredError(403, { error: { code: 'FORBIDDEN', message: 'no' } }, '/platform/plans/1')).toBe(false);
    expect(isMfaRequiredError(401, mfaBody, '/platform/plans/1')).toBe(false);
  });

  it('runs the challenge handler then retries the original action once', async () => {
    setCsrfToken('tok');
    let challenged = false;
    setMfaChallengeHandler(async () => {
      // The real handler POSTs /platform/mfa/challenge here.
      challenged = true;
      return true;
    });
    stubFetch(() => (challenged
      ? jsonResponse(200, { ok: true })
      : jsonResponse(403, mfaBody)));
    const res = await api.patch('/platform/shops/1/status', { status: 'suspended', reason: 'r' });
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1].opts.body).toBe(calls[0].opts.body);
  });

  it('cancelled challenge surfaces the original MFA error, no retry', async () => {
    setCsrfToken('tok');
    setMfaChallengeHandler(async () => false);
    stubFetch(() => jsonResponse(403, mfaBody));
    await expect(api.delete('/platform/categories/1'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(calls).toHaveLength(1);
  });

  it('no handler registered: MFA error surfaces directly', async () => {
    setCsrfToken('tok');
    stubFetch(() => jsonResponse(403, mfaBody));
    await expect(api.delete('/platform/categories/1'))
      .rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(1);
  });
});

describe('createAttemptKeyTracker (checkout idempotency)', () => {
  it('reuses the key for the same payload, new key when it changes', () => {
    const tracker = createAttemptKeyTracker();
    const first = tracker.keyFor('{"a":1}');
    expect(tracker.keyFor('{"a":1}')).toBe(first); // retry
    const changed = tracker.keyFor('{"a":2}');
    expect(changed).not.toBe(first);
    tracker.reset();
    expect(tracker.keyFor('{"a":2}')).not.toBe(changed); // new attempt
  });
});
