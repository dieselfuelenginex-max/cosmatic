# COSMATIC Slice 6 Report — CORS + Order List

Date: 2026-12-12 · Authorized by Bernard (local only)
Status: DONE locally. Not pushed, not deployed, no Firebase/Neon/
Cloudflare account created.

Closes the two Slice 4/5 limitations that blocked browser use:
backend had no CORS, and there was no order-list route.

## Backend CORS (`src/api/cors.js`)

Hand-rolled middleware — no new dependency for a small fixed policy.

- Allowlist from `CORS_ALLOWED_ORIGINS` (comma-separated exact
  origins). Unset/empty → dev default `http://localhost:5173`
  (Vite). Documented in `.env.example`; validated in
  `src/config/env.js` (`loadEnv` throws on bad values).
- `*` is rejected at boot, as are non-URL and non-http(s) entries;
  a pasted path is trimmed to the origin.
- Allowlisted `Origin` is reflected exactly (+ `Vary: Origin`).
  A disallowed origin gets no `Access-Control-Allow-Origin`
  header at all, so the browser blocks the response.
- Preflight (`OPTIONS` + `Access-Control-Request-Method`) is
  answered before auth (browsers send it without `Authorization`):
  allowlisted → 204 with `Allow-Methods: GET, POST, PUT, PATCH,
  DELETE, OPTIONS`, `Allow-Headers: Authorization, Content-Type,
  Idempotency-Key`, `Max-Age: 600`; disallowed → bare 204 with no
  CORS headers (browser treats it as failed preflight).
- No cookies are used (Bearer tokens only), so no
  `Access-Control-Allow-Credentials` is sent. Nothing extra is
  exposed (`Access-Control-Expose-Headers` not set).
- `createApp({ corsAllowedOrigins })` is injectable for tests;
  `src/index.js` passes the validated env value.

Production note: set `CORS_ALLOWED_ORIGINS` to the real frontend
origin(s) (e.g. the Cloudflare Pages domain) when deploying — the
localhost default is for dev only.

## Order list (`GET /shops/:shopId/orders`)

Same pattern as other shop routes: Bearer auth → membership check
inside one tenant-context transaction; non-member = 404.

- Query (Zod): `limit` 1–100 (default 50), `offset` ≥ 0,
  optional `status` ∈ draft/confirmed/completed/cancelled.
  Invalid status/pagination → 400 `VALIDATION`.
- Newest first (`created_at DESC, id DESC`).
- Each row: `id`, `order_number`, `customer_id`, `customer_name`
  (null when no customer), `status`, `currency_code`,
  `total_minor`, `net_paid_minor`, derived `payment_status`
  (unpaid/partial/paid — same rule as
  `services/payments.js`: net = allocated − recorded refunds),
  `created_at`.
- Response: `{ orders, limit, offset, total }` where `total` is
  the full filtered count (separate count query, correct even
  when offset is past the end).

Customers list already had limit/offset pagination from Slice 4,
so it was left unchanged (scope kept tight).

## Frontend (`frontend/src/pages/Orders.jsx`)

- Orders page now shows the real list: status filter tabs
  (အားလုံး / မူကြမ်း / အတည်ပြုပြီး / ပြီးဆုံး / ပယ်ဖျက်),
  20 per page with a load-more button (`ထပ်ကြည့်မယ် (n/total)`),
  tap a row → order detail. Rows show order number, customer
  name, date, status + payment status (Burmese), total.
- Loading / empty / error-with-retry states; filter change
  refetches from page 1.
- The Slice 5 placeholder text is gone. The Order-ID lookup form
  is kept (harmless, still useful for deep links).
- Create-order form unchanged; past_due read-only behaviour
  unchanged (list is a read, mutations stay disabled).

## Tests (actual runs, 2026-12-12)

- New `tests/slice6.test.js`: **10/10 passed**
  - CORS: allowlisted origin reflected; disallowed origin not
    reflected; preflight without auth OK with methods/headers;
    disallowed preflight gets no CORS headers;
    `parseCorsOrigins` default/path-trim/`*`-reject/junk-reject;
    `loadEnv` rejects `*`.
  - Order list: empty list; 3 orders newest-first with customer
    name, total, currency, order number, unpaid/partial payment
    status; status filter; pagination limit/offset + total;
    invalid status/limit → 400; cross-shop isolation,
    non-member 404, no-token 401.
- Backend full suite: **106/106 passed** (7 files; 96 previous +
  10 new), no failures.
- Frontend: unit tests **7/7 passed**; `npm run build` ✓
  (JS 306.46 kB / gzip 94.16 kB, CSS 13.99 kB).

Not run: a real browser against a running backend (no live
server/DB in this slice — CORS behaviour is verified at the HTTP
header level via supertest, which is what the browser checks).

## Limitations (unchanged unless noted)

- Rate limiting still absent; no security-headers middleware.
- Real Firebase login/token verification still untested (no
  Firebase project).
- Neon pooled-connection RLS still untested.
- CORS allowlist must be set to the production frontend origin
  at deploy time; localhost default must not ship as-is.
- Still no member-management, subscription-billing, or
  platform-admin UI/routes beyond Slice 4 scope.

## Next steps (need Bernard's authorization)

1. Push Slice 6 to GitHub `cosmatic` main.
2. Firebase project for a real login test.
3. Neon database + pooled-RLS verification, then deploy
   (Cloudflare Pages + Railway/Render per OD-11).
