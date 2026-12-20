// API client — first-party cookie session auth (no bearer SDK, no
// bearer tokens, nothing auth-related in localStorage).
// - Every request sends credentials:'include' so the HttpOnly
//   session cookie rides along (public storefront works without it).
// - Mutations (POST/PUT/PATCH/DELETE) carry the CSRF token in the
//   `x-csrf-token` header. The token lives in memory only, is taken
//   from /auth/me or GET /auth/csrf, and is refreshed + the request
//   retried once on a 403 CSRF failure.
// - Public storefront paths (/public/...) never fetch/send CSRF:
//   no auth is needed there.
// Error envelope: { error: { code, message } }.
const BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

let csrfToken = null;
let csrfFetchPromise = null;
let onUnauthorized = () => {};
export function setOnUnauthorized(fn) { onUnauthorized = fn; }

// Platform MFA challenge: when a destructive /platform action is
// rejected because MFA proof is required, the registered handler
// (PlatformLayout modal) collects a 6-digit code, POSTs
// /platform/mfa/challenge (which sets the signed challenge
// cookie), and resolves true; the original request is then
// retried once. Resolving false / rejecting surfaces the
// original MFA error. No handler registered = no retry.
let mfaChallengeHandler = null;
export function setMfaChallengeHandler(fn) { mfaChallengeHandler = fn; }

/** Pure: is this failure the platform MFA gate (FE-04)? */
export function isMfaRequiredError(status, body, path) {
  if (status !== 403) return false;
  if (!path?.startsWith('/platform/')) return false;
  if (path.startsWith('/platform/mfa/')) return false;
  const code = body?.error?.code || '';
  const message = body?.error?.message || '';
  return code === 'MFA_REQUIRED' || /MFA verification required/i.test(message);
}
export function setCsrfToken(token) { csrfToken = token || null; }
export function getCsrfToken() { return csrfToken; }
export function clearCsrfToken() { csrfToken = null; csrfFetchPromise = null; }

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const CODE_MESSAGES_MY = {
  VALIDATION: 'ထည့်ထားတဲ့ အချက်အလက် မမှန်ပါ',
  UNAUTHORIZED: 'ဝင်ရောက်မှု သက်တမ်းကုန်သွားပြီ၊ ပြန်ဝင်ပေးပါ',
  FORBIDDEN: 'ဒီလုပ်ဆောင်ချက်အတွက် ခွင့်ပြုချက် မရှိပါ',
  NOT_FOUND: 'ရှာမတွေ့ပါ',
  LIMIT_EXCEEDED: 'Subscription limit ပြည့်သွားပြီ',
  SUBSCRIPTION_READ_ONLY: 'Subscription က read-only ဖြစ်နေလို့ ပြင်လို့မရပါ',
  IDEMPOTENCY_CONFLICT: 'ဒီတောင်းဆိုမှုကို အရင်က ပို့ပြီးသားဖြစ်နေတယ်',
  NO_PRICE: 'ဈေးနှုန်း မသတ်မှတ်ရသေးပါ',
  CURRENCY_MISMATCH: 'ငွေကြေး အမျိုးအစား မကိုက်ပါ',
  INSUFFICIENT_STOCK: 'Stock မလုံလောက်ပါ',
  OUT_OF_STOCK: 'Stock ကုန်သွားပြီ / မလုံလောက်ပါ',
  RATE_LIMITED: 'တောင်းဆိုမှု များသွားပြီ၊ ခဏနေ ပြန်ကြိုးစားပါ',
  DUPLICATE: 'ဒီအချက်အလက် ရှိနေပြီးသားပါ',
  INVALID_TRANSITION: 'ဒီအခြေအနေကနေ ပြောင်းလို့မရပါ',
  CSRF: 'လုံခြုံရေး စစ်ဆေးမှု မအောင်မြင်ပါ၊ ပြန်ကြိုးစားပါ',
  CSRF_TOKEN_INVALID: 'လုံခြုံရေး စစ်ဆေးမှု မအောင်မြင်ပါ၊ ပြန်ကြိုးစားပါ',
  INVALID_CREDENTIALS: 'Email သို့မဟုတ် password မမှန်ပါ',
  EMAIL_NOT_VERIFIED: 'Email အတည်ပြုရန် လိုအပ်ပါတယ်',
  TOKEN_EXPIRED: 'လင့်ခ် သက်တမ်းကုန်သွားပြီ၊ အသစ် တောင်းပေးပါ',
  TOKEN_INVALID: 'လင့်ခ် မမှန်ပါ သို့မဟုတ် သုံးပြီးသားဖြစ်နေတယ်',
  ALREADY_ADDED: 'ဒီပစ္စည်းကို ဆိုင်ထဲ ထည့်ပြီးသားပါ',
  STORAGE_NOT_CONFIGURED: 'ပုံ upload စနစ် မသတ်မှတ်ရသေးပါ — ပုံ URL ဖြင့် ထည့်ပါ',
  IMAGE_LIMIT_EXCEEDED: 'ပုံ အများဆုံး ၈ ပုံသာ ထည့်နိုင်ပါတယ်',
};

/** Pure: backend error body + status -> Burmese-first readable message. */
export function mapErrorMessage(status, body) {
  const code = body?.error?.code;
  const serverMessage = body?.error?.message;
  const my = CODE_MESSAGES_MY[code];
  if (my && serverMessage) return `${my} (${serverMessage})`;
  if (my) return my;
  if (serverMessage) return serverMessage;
  if (status === 0) return 'Backend နဲ့ ချိတ်ဆက်လို့မရပါ (server run နေလား စစ်ပေးပါ)';
  return `အမှားဖြစ်သွားတယ် (HTTP ${status})`;
}

export function newIdempotencyKey() {
  return crypto.randomUUID();
}

/**
 * One checkout/order attempt = one Idempotency-Key. Retrying the
 * exact same payload reuses the key (server dedupes); changing the
 * payload starts a new attempt with a fresh key.
 */
export function createAttemptKeyTracker() {
  let current = null; // { fingerprint, key }
  return {
    keyFor(fingerprint) {
      if (!current || current.fingerprint !== fingerprint) {
        current = { fingerprint, key: newIdempotencyKey() };
      }
      return current.key;
    },
    reset() { current = null; },
    get key() { return current?.key ?? null; },
  };
}

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Pure: does this request need the CSRF header? */
export function shouldSendCsrf(method, path) {
  if (!MUTATIONS.has(method)) return false;
  if (path.startsWith('/public/')) return false;
  return true;
}

/** Pure: pull a CSRF token out of an /auth/me or /auth/csrf body. */
export function extractCsrfToken(data) {
  if (!data || typeof data !== 'object') return null;
  return data.csrfToken || data.csrf_token || null;
}

/** Pure: is this failure a CSRF rejection worth one refresh+retry? */
export function isCsrfError(status, body) {
  if (status !== 403) return false;
  const code = body?.error?.code || '';
  const message = body?.error?.message || '';
  return /csrf/i.test(code) || /csrf/i.test(message);
}

async function rawFetch(method, path, { body, idempotencyKey, csrf } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf) headers['x-csrf-token'] = csrf;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', mapErrorMessage(0, null));
  }
  const data = await res.json().catch(() => null);
  // Any response may rotate/issue the CSRF token (login, /auth/me…).
  const issued = extractCsrfToken(data);
  if (issued) csrfToken = issued;
  return { res, data };
}

/** Fetch (once, deduped) and remember the CSRF token. */
export async function fetchCsrfToken(force = false) {
  if (csrfToken && !force) return csrfToken;
  if (!csrfFetchPromise || force) {
    csrfFetchPromise = (async () => {
      try {
        const { res, data } = await rawFetch('GET', '/auth/csrf');
        if (res.ok) csrfToken = extractCsrfToken(data) || csrfToken;
      } catch { /* surfaced by the real request that follows */ }
      return csrfToken;
    })().finally(() => { csrfFetchPromise = null; });
  }
  return csrfFetchPromise;
}

async function request(method, path, { body, idempotencyKey } = {}) {
  const needsCsrf = shouldSendCsrf(method, path);
  let csrf = null;
  if (needsCsrf) csrf = csrfToken || (await fetchCsrfToken());
  let { res, data } = await rawFetch(method, path, { body, idempotencyKey, csrf });
  if (needsCsrf && isCsrfError(res.status, data)) {
    // Token rotated/expired: refresh once and retry the same request
    // (same Idempotency-Key, so a mutation cannot double-apply).
    csrf = await fetchCsrfToken(true);
    ({ res, data } = await rawFetch(method, path, { body, idempotencyKey, csrf }));
  }
  if (mfaChallengeHandler && isMfaRequiredError(res.status, data, path)) {
    // MFA gate: let the UI run the challenge, then retry the
    // original action once (same Idempotency-Key).
    let challenged = false;
    try {
      challenged = await mfaChallengeHandler();
    } catch { challenged = false; }
    if (challenged) {
      ({ res, data } = await rawFetch(method, path, { body, idempotencyKey, csrf }));
    }
  }
  if (!res.ok) {
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, data?.error?.code || 'UNKNOWN', mapErrorMessage(res.status, data));
  }
  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body, opts) => request('POST', path, { body: body ?? {}, ...opts }),
  put: (path, body, opts) => request('PUT', path, { body: body ?? {}, ...opts }),
  patch: (path, body, opts) => request('PATCH', path, { body: body ?? {}, ...opts }),
  delete: (path, opts) => request('DELETE', path, { ...opts }),
};
