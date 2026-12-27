# COSMATIC — DeepSeek Full Audit (2026-12-25)

Report-first audit. No code changes made. DeepSeek Flash (`deepseek-chat`)
used as development-time reviewer only — never a production runtime provider.
Every DeepSeek finding below was re-checked against actual source and marked
CONFIRMED / FALSE POSITIVE / UNVERIFIED.

## Verdict: LIMITED PILOT READY

COD pilot for one real shop: yes. Public/paid launch: not yet
(email provider, KBZ/Wave numbers, staging R2, bulk upload pending).

## What was checked (everything)

| Area | Method | Result |
|---|---|---|
| Static auditor (`cosmatic-auditor --static-only`) | 231 files scanned | 57 findings, 0 confirmed, 57 potential (19 LOW, 4 MEDIUM, 34 INFO), PASS WITH WARNINGS |
| Backend tests | `npm test` | **284/284** (18 files) |
| Frontend tests | `npm test` | **77/77** (10 files) |
| Frontend build | `npm run build` | PASS; bundle 550.59 kB (gzip 149.57 kB), chunk-size warning |
| Production | health, web, `/s/moon`, public API, headers | 200s; HSTS/nosniff/frame DENY/referrer/permissions present; paymentInfo kbzpay/wavepay = null |
| Staging | `/s/pilot-a` | 200; no R2 env (upload disabled there by design) |
| Neon prod (read-only) | HTTPS SQL | 45 tables, RLS enabled+forced **45/45**, 57 policies, ledger 19 rows, shops 3, shop_products 112, central 100, orders 2, users 2, shop images 27, central images 0 |
| Render env names | API, names only | prod api: R2_* complete incl. R2_SLIP_BUCKET; stale FIREBASE_PROJECT_ID + VITE_FIREBASE_* remain; staging api: no R2 vars |
| DeepSeek Flash review | 7 chunks, ~80k tokens total | 52 findings (0 P0, 23 P1, 29 P2) before validation |
| Firebase/TS/LLM runtime | grep | 1 firebase mention (comment/env), no runtime dependency |

## DeepSeek findings — validated

### Confirmed (fix recommended, in priority order)

P1:
1. **Slip bucket fallback** `src/storage/slip-storage.js:170` — if
   `R2_SLIP_BUCKET` is unset, slips go to `R2_BUCKET` (the public image
   bucket). Prod has R2_SLIP_BUCKET set, so not live-exposed, but the
   fallback should fail closed instead.
2. **Login rate limit keyed IP+email only** `src/api/auth-routes.js` —
   rotating IPs bypass per-account throttling. Add email-only scope.
3. **acceptInvite platform flag** `src/api/members-routes.js:95` —
   whole transaction runs `isPlatformAdmin:true` (RLS bypass) though the
   service checks token/email/verified. Narrow the flag to the invite
   lookup only.
4. **Shop image API returns objectKey** `src/services/catalog-images.js:152,195,291`
   — tenants see R2 object keys. Low sensitivity (public bucket) but
   unnecessary; drop `includeObjectKey` for shop-facing responses.
5. **Assistant provider output shape-validated only** `src/services/assistant.js:248`
   — if a provider is ever enabled, invented products/prices are not
   cross-checked against shop rows. Provider is currently disabled and
   rule-based fallback is grounded; fix before enabling any provider.
6. **Subscription overpayment / duplicate payment race**
   `src/services/subscriptions.js` — no cap/idempotency on
   recordSubscriptionPayment. Manual billing, low volume; still fix.
7. **Image limit race** `src/services/catalog-images.js` — concurrent
   uploads can exceed 8/product. Cosmetic, not security.

P2 (confirmed, batch later): idempotency key-order hash false conflicts;
CORS preflight missing `Vary: Origin`; empty CORS env falls back to
localhost; reset/verify-email missing active-status check; dev mail sink
token logging gated on `!production` instead of `===development`;
invite token returned when `NODE_ENV!=='production'` (staging is
production mode, so not exposed); assistant budget parser false
positives; scheduler error logging thin; bundle code-splitting.

### False positives (DeepSeek chunk lacked the enforcing file)

- TOTP replay — enforced in `src/services/platform-admin.js:256`
  (`mfa_last_counter` monotonic check + conditional UPDATE).
- Rate limiter fail-open — `src/services/rate-limit.js:124` rethrows
  all errors except undefined_table.
- Static auditor MEDIUMs: md5/sha1 in totp.js is HMAC-SHA1 (TOTP
  standard); auth-routes IDORs are session revoke scoped by user_id
  (verified 2026-12-22); platform separation now enforced (P0 fix).

### Unverified (needs targeted test, not assumed)

Idempotency replay vs read-only gate; reservation expiry payment-status
race; refund concurrent cap; platform MFA limiter ordering;
manager-slot hashtext collisions; JPEG parser malformed-input loop.

## Known blockers (owner decisions)

1. Email provider — verification/reset/invite delivery dead in prod.
2. KBZPay/WavePay numbers — transfer checkout untested live; COD works.
3. Staging R2 buckets — upload/slip cannot be tested on staging.
4. Bulk image upload into central catalog — offered, decision pending.
   (27 shop images uploaded so far; central images still 0, so shops
   selecting central products get no images yet.)
5. Stale Firebase env vars on Render — harmless, remove for hygiene.
6. CI workflow not pushed (GitHub App cannot push workflows);
   branch protection not set.
7. Neon history retention 6h — backup branch exists; RPO window small.

## Recommendation sequence

1. Fail-closed slip bucket + login email-scope rate limit (small, P1).
2. Narrow acceptInvite platform flag; drop objectKey from shop API.
3. Owner: KBZ/Wave numbers + slip test order; email provider choice.
4. Bulk central image upload build (owner decision).
5. Re-audit after fixes; then pilot one real shop COD-first.
