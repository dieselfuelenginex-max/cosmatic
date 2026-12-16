// API client for the Slice 4 backend.
// Error envelope: { error: { code, message } }.
const BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

let tokenProvider = async () => null;
let onUnauthorized = () => {};
export function setTokenProvider(fn) { tokenProvider = fn; }
export function setOnUnauthorized(fn) { onUnauthorized = fn; }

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
  AUTH_NOT_CONFIGURED: 'Backend auth မသတ်မှတ်ရသေးပါ',
  INSUFFICIENT_STOCK: 'Stock မလုံလောက်ပါ',
  OUT_OF_STOCK: 'Stock ကုန်သွားပြီ / မလုံလောက်ပါ',
  RATE_LIMITED: 'တောင်းဆိုမှု များသွားပြီ၊ ခဏနေ ပြန်ကြိုးစားပါ',
  DUPLICATE: 'ဒီအချက်အလက် ရှိနေပြီးသားပါ',
  INVALID_TRANSITION: 'ဒီအခြေအနေကနေ ပြောင်းလို့မရပါ',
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

async function request(method, path, { body, idempotencyKey } = {}) {
  const token = await tokenProvider();
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', mapErrorMessage(0, null));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, data?.error?.code || 'UNKNOWN', mapErrorMessage(res.status, data));
  }
  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body, opts) => request('POST', path, { body: body ?? {}, ...opts }),
  put: (path, body) => request('PUT', path, { body }),
  patch: (path, body) => request('PATCH', path, { body: body ?? {} }),
};
