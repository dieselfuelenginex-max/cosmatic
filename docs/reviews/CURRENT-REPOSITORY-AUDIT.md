# COSMATIC Current Repository Audit

- Date: 2026-12-20 · Repo dieselfuelenginex-max/cosmatic · stated HEAD bfbc035 (local tree has no .git; HEAD not independently verified)
- Audit only: no fixes, no production changes, no push.

## Verified test results (run 2026-12-20 by auditor)
- Backend `npm test`: **218/218 passed, 13 files** (182s).
- Frontend `npm test`: **54/54 passed, 8 files**.
- Frontend `npm run build`: **passed** (chunk >500kB warning).
- Production read-only: `/health` ok, `/s/moon` 200, public API returns Moon with paymentInfo kbzpay/wavepay null.
- Unverified: backup restore, R2 upload end-to-end by owner, email delivery (no provider), live login after cutover, expiry scheduler (absent), CI green on GitHub.

# COSMATIC Audit Part A — Backend (read-only)

- Scope: `~/workspace/cosmetic-shop-platform`, stated HEAD `bfbc035`. The local tree is a snapshot with **no `.git`**, so HEAD/branch/push state could not be verified locally; findings are against the files as found.
- Method: static inspection only. No prod changes, no DB connection, no test run (to avoid writes). Two tiny read-only node checks were run (Zod behaviour; slip-storage selection with dummy R2 env names). Line numbers verified with `grep -n`/`nl -ba` at audit time.
- Severity: **P0** = broken/exploitable now under stated prod config; **P1** = material correctness/security/ops risk; **P2** = hardening/consistency.

## Inventory

| Area | Count |
|---|---|
| Backend `src/` | 57 files, 12,600 lines (incl. 10 Drizzle schema files) |
| Migrations | 17 files (`0001`–`0017`), 1,955 lines |
| Backend tests | 13 files + 1 helper, 5,978 lines, ~212 `it/test` cases (grep count; not run) |
| Scripts | 4 files, 332 lines |
| Frontend `frontend/src` (context only) | 37 files, 8,787 lines |
| Docs | 36 files, 9,291 lines |
| DB tables | 43 created in migrations; 43 Drizzle `pgTable`s; 409 columns each, name-for-name match (scripted diff, 0 diffs) |
| RLS | 43/43 tables `ENABLE` + `FORCE ROW LEVEL SECURITY`; 55 policies |
| HTTP routes | 108 literal registrations, ~119 endpoints after loop expansion (platform catalog kinds ×4, order actions ×3) |
| Runtime deps (`package.json`) | `argon2, drizzle-orm, express, pg, zod` only. Frontend: `react, react-dom, react-router-dom` |

**Firebase:** no Firebase in runtime code or dependencies. `grep -ri firebase src frontend/src package.json frontend/package.json` hits only comments (`src/api/context.js:22`, `src/services/assistant.js:12`, `src/ai/provider.js:5,7,62` — the latter are "DeepSeek is dev-only" notes). Remaining Firebase mentions are historical docs. No TypeScript, no DeepSeek/LLM runtime adapter (`src/ai/provider.js:64-79` fails safe to disabled).

---

## Findings

### BE-01 — P0 — Enabling R2 for product images breaks KBZPay/WavePay checkout (slip storage)
- Evidence: `src/storage/slip-storage.js:129-142` — `isR2Configured()` checks the same `R2_ACCOUNT_ID/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET` used by product images (`src/storage/product-images.js:179-198`) and returns `UnimplementedR2SlipStorage`, whose `store()` always throws `STORAGE_NOT_CONFIGURED` (`slip-storage.js:115-127`). `src/services/storefront.js:405` defaults `slipStorage = getSlipStorage()`; transfer orders call `slipStorage.store()` at `storefront.js:445`; even COD-with-slip validates via `store()` at `storefront.js:432-437`. Verified by executing the selector with dummy R2 env: returns `r2-unimplemented` and throws.
- Explanation/impact: The moment R2 env is set for image upload (the documented live config), every public transfer order fails 503 and no slip can be stored. Image upload and checkout are coupled through shared env names with opposite readiness.
- Solution: Implement private R2 slip upload (separate bucket/prefix, signed short-lived GET for owner), or gate slip-R2 on distinct env (e.g. `R2_SLIP_BUCKET`) so image config alone keeps the validated inline-base64 path. Never store slips in the public image bucket.
- Acceptance: With image R2 env set, a KBZPay order with a valid slip returns 201; slip is retrievable only by shop members; COD without slip unaffected.
- Verification: Integration test with R2 env set (mock fetch) for transfer + COD; assert stored key/URL shape and owner-only retrieval.

### BE-02 — P0 — Platform role matrix is defined but never enforced; `support`/`catalog_admin` have full admin power
- Evidence: `src/services/platform-admin.js:31-49` defines `PLATFORM_PERMISSION_MATRIX` (support = read-only-ish, catalog_admin = catalog only). Nothing checks it: `grep` shows the only role checks are super_admin grant/revoke (`platform-admin.js:1024,1094-1104`). `platformRoute` only requires an active admin row (`src/api/context.js:157-179`). Destructive routes (shop suspend `platform-routes.js:119-140`, plan edit `:394-431`, subscription change `:453-487`, invoice create/pay `:505-560`, admin provision/revoke `:607-647`, catalog archive `:237-249`) check MFA-if-enabled only.
- Explanation/impact: A `support` account can suspend shops, change plan prices/limits, extend subscriptions free, record invoice payments, and provision/revoke non-super admins. The matrix gives a false sense of least-privilege.
- Solution: Enforce the matrix in `platformRoute` (permission argument per route) or in each service; default-deny. Add the missing permissions (shops.write, billing.write, admins.write…) explicitly for super_admin only.
- Acceptance: support/catalog_admin get 403 on every mutation outside their matrix; super_admin unaffected; matrix and routes covered by a table-driven test.
- Verification: Authz matrix test iterating roles × platform endpoints.

### BE-03 — P1 — No email provider: verification, password reset, and member invites are dead in production, yet shop creation is gated on verification
- Evidence: `src/auth/email-service.js:38-65` — no transport adapter exists; production `EMAIL_PROVIDER=none` blocks delivery. `src/api/context.js:72-82` blocks `POST /shops` for unverified users in production. Invite token is returned only outside production and never emailed (`src/api/members-routes.js:63-72`); accept requires verified email (`src/services/members.js:190-195`). `EMAIL_PROVIDER` accepts any string and no adapter is registered (`src/config/env.js:27`, `email-service.js:18-21`).
- Explanation/impact: A new production user can register/login but can never verify, never create a shop, never reset a forgotten password, and an invited manager can never receive/accept an invite. This is a known documented blocker, but it is a launch blocker for self-serve signup.
- Solution: Add a real provider adapter (and fail boot in production if `EMAIL_PROVIDER` names an unregistered provider); deliver invite email; until then, explicitly decide/document the manual-verification interim path.
- Acceptance: Register → verification email arrives → shop creation works; forgot/reset and invite accept work end-to-end in production config.
- Verification: Staging E2E with the real provider; unit test that unknown `EMAIL_PROVIDER` fails fast.

### BE-04 — P1 — Platform MFA is optional, un-rate-limited, and unusable from the cross-site frontend once enabled
- Evidence: `requireMfaIfEnabled` is a no-op until the admin enrolls (`src/services/platform-admin.js:193-205`); nothing requires super_admin enrollment. CORS allow-headers omit `X-MFA-Code` (`src/api/cors.js:27`), so browser preflight for the header fails. The challenge cookie is `SameSite=Lax` (`platform-admin.js:180-184`) while the session cookie is `SameSite=None; Secure` for the cross-site frontend (`src/auth/session.js:53-61`), so the MFA cookie will not be sent on cross-site POSTs. MFA verify/challenge/enroll have no rate limit (`src/api/platform-routes.js:49-94`); codes are 6 digits with ±1 step window (`src/services/totp.js:95-113`).
- Explanation/impact: Either MFA stays off (no protection) or, once enabled, destructive platform actions fail from the real frontend; online guessing of TOTP is throttled only by session auth.
- Solution: Add `X-MFA-Code` to CORS allowed headers; set MFA cookie `SameSite=None; Secure` in production (matching session); rate-limit MFA endpoints per user+IP; require MFA enrollment for super_admin (grace period + lockout policy).
- Acceptance: Cross-site frontend can complete challenge → destructive action; 10 bad codes/15 min → 429; super_admin without MFA is forced to enroll.
- Verification: Browser-level test from the frontend origin; rate-limit test; replay test already implied by `mfa_last_counter` (`platform-admin.js:114-123`).

### BE-05 — P1 — Suspended/closed shops keep full dashboard mutation access
- Evidence: `shopRoute` checks membership + subscription read-only, never `shops.status` (`src/api/context.js:102-141`). Platform suspend only changes status (`src/services/platform-admin.js:280-302`); only the public storefront filters `status='active'` (`src/services/storefront.js:52-62`).
- Explanation/impact: Suspending a shop (abuse/billing) stops public browsing/orders but the owner/managers can still create orders, move stock, record payments/refunds, edit catalog, invite members, etc.
- Solution: Decide policy explicitly; enforce in `shopRoute` (e.g. suspended = read-only, closed = no access except export), with a narrow allowlist (subscription/invoice read, release-expired).
- Acceptance: Suspended shop mutations return 403 with a clear code; reads per policy; public behaviour unchanged.
- Verification: Route tests for each shop status × representative mutation/read.

### BE-06 — P1 — Subscription limits are racy and bypassable (public orders, restore, concurrent creates)
- Evidence: Limit check uses a snapshot taken before the handler with no lock (`src/api/context.js:121-130`, `src/services/subscriptions.js:252-350` `getSubscriptionStatus`/`assertWithinLimit`); product/order create check then insert (`src/api/routes.js:612`, `:1108`). Public checkout checks only effective status, not `orders_per_month` (`src/services/storefront.js:380-389,424-425`). Product usage counts `status='active'` only (`subscriptions.js:290-291`), and listing PATCH can flip archived→active with no limit check (`src/api/catalog-routes.js:225-282`). Manager slot check is likewise unlocked (`src/services/members.js:87-110`).
- Explanation/impact: Concurrent creates exceed plan limits; public orders never count against the monthly cap at placement (they do count in usage afterwards, so the shop can be pushed over and then internal orders block); archive/restore cycles bypass the product cap.
- Solution: Serialize limit-critical creates per shop (advisory xact lock on shop_id, or lock the subscription row `FOR UPDATE`) and re-count inside; apply `orders_per_month` to public checkout; check limit on restore-to-active.
- Acceptance: Parallel create test never exceeds limit; public order at cap is rejected with the generic shop-not-accepting message; restore at cap is rejected.
- Verification: Concurrency test (Promise.all creates at limit−1); public-order limit test.

### BE-07 — P1 — Subscription billing period/overpayment/renewal logic is inconsistent
- Evidence: `startPaidSubscription` always adds 1 month regardless of `billing_period` (`src/services/subscriptions.js:83-84`); invoice payment extension is hard-coded `+ interval '1 month'` (`subscriptions.js:227-236`) and only fires when status is `past_due` — paying an invoice for an `active`-but-past-period-end (effectively expired) subscription marks the invoice paid but does not extend/reactivate. Overpayment is accepted with no cap (`subscriptions.js:191-217`). Duplicate invoices for the same period can be created freely (`subscriptions.js:106-153`, `src/services/platform-admin.js:882-909`). Yearly period handling exists only in platform change (`platform-admin.js:715-725`).
- Explanation/impact: Yearly plans renew monthly; shops can pay and stay read-only; double-billing/overpayment has no guard or credit concept.
- Solution: Derive extension from plan `billing_period`; extend whenever payment covers an invoice for a past_due/expired-effective subscription; cap payment at outstanding (or record credit explicitly); prevent duplicate open invoices per subscription/period.
- Acceptance: Yearly invoice payment extends 12 months; expired-effective shop reactivates on payment; overpay/duplicate-invoice attempts are rejected or credited per policy.
- Verification: Service tests for monthly/yearly, expired-active, overpay, duplicate invoice.

### BE-08 — P1 — Refunds/repayment don't work for public-checkout paid orders; gross allocation cap blocks re-payment after refund
- Evidence: Transfer/COD orders become `payment_status='paid'` by owner transition with no `payments`/`payment_allocations` rows (`src/services/orders.js:59-75`). Refund cap is `refunded + amount <= allocated` (`src/services/payments.js:143-149`), so allocated=0 → any refund is rejected. Allocation cap uses gross allocated, ignoring refunds (`payments.js:83-89`), so after a full refund the order can never be re-paid to `paid`. Derived status also reports such orders `unpaid` (`payments.js:185-187`; list view `src/api/routes.js:1052-1057`).
- Explanation/impact: The main storefront payment path cannot be refunded through the API, and list/detail payment views disagree (`payment_status` vs `derived_payment_status`).
- Solution: Record a payment+allocation when slip/COD payment is verified/collected (or make refund cap aware of verified public payment), and make allocation cap net of refunds.
- Acceptance: Public paid order can be refunded up to total; refund-then-repay returns to `paid`; derived and stored status agree.
- Verification: E2E public order → confirm → refund → re-allocate; status assertions.

### BE-09 — P1 — Safe-integer money discipline is incomplete outside orders/payments/storefront
- Evidence: `src/services/money.js:9-14` claims every BIGINT→Number conversion goes through `toSafeInt`, but raw `Number(...)` remains in `src/services/inventory.js:58,104`, `pricing.js:38`, `finance.js:104`, `subscriptions.js:37,140,146,182,215,239,319`, `platform-admin.js:52`, `catalog-images.js:43`, `src/api/routes.js:768-769,1034-1036,1202,1301,1480`, `shop-extras-routes.js:242,289-290`. Input side: several `z.number().int()` money fields have no `.safe()`/max and are inserted directly, e.g. payment record (`routes.js:1274,1284-1301`), plan price (`platform-routes.js:404`), invoice payment (`platform-routes.js:537` — service asserts safe at `subscriptions.js:165`, but payment-record route has no service assert). Verified: Zod accepts `9007199254740993` and silently yields `9007199254740992`.
- Explanation/impact: Amounts above 2^53 minor units are silently rounded on write and/or read — wrong money, wrong caps, audit mismatch. Realistic MMK amounts won't hit this, but the invariant the code claims is false.
- Solution: Use `toSafeMinor` everywhere (grep-gate `Number(` on `_minor`/`quantity_on_hand`); add `.safe()` (or a shared money schema with a sane max) to all money/quantity inputs; assert in the payment-record route.
- Acceptance: Unsafe amounts are 400 on input and never rounded on output; grep shows no raw conversions.
- Verification: Boundary tests at `Number.MAX_SAFE_INTEGER ± 1` for payment, plan, finance report, subscription views.

### BE-10 — P1 — No expiry scheduler: reservations, subscriptions, invoices, tokens rely on manual owner action
- Evidence: Only timer in the backend is keepalive (`src/keepalive.js:25`). Reservation release is owner-endpoint only (`src/api/routes.js:1248-1264`, `src/services/orders.js:463-477` "No scheduler yet"). Subscription effective-expiry is computed on read, rows never transition (`subscriptions.js:245-283`); invoices never become `overdue`; expired sessions/auth tokens/invites/idempotency keys are only cleaned opportunistically (rate-limit buckets) or on use.
- Explanation/impact: Stock stays reserved past 48h/7d until the owner happens to call release-expired (per shop); billing state and cleanup drift; a shop that never logs in keeps stock locked.
- Solution: Add a scheduled job (platform-context sweep with `releaseExpiredReservations(client,{shopId:null})` — already supported at `orders.js:478-496` — plus subscription/invoice/token/session cleanup), with advisory lock so multiple instances don't double-run.
- Acceptance: Expired reservations release without owner action within the schedule interval; sweep is idempotent and audited.
- Verification: Time-travel integration test; double-run test.

### BE-11 — P1 — Migration tooling has no ledger, no incremental apply, no checksum verification
- Evidence: `scripts/migrate.js:23-36` and `scripts/migrate-http.js:50-63` refuse to run if any public table exists; `--force` reapplies **all** files from 0001. There is no `schema_migrations` table, no applied-checksum check (manifest is docs-only, `docs/MIGRATION-MANIFEST.md`, generator `scripts/migration-manifest.mjs:15-29`), and no advisory lock. `package.json` scripts `db:generate`/`db:migrate` invoke drizzle-kit against hand-written SQL in `./migrations` with no meta journal (`drizzle.config.js`) — running them would not do what the names suggest.
- Explanation/impact: Applying 0018 to production is a manual, error-prone operation; editing an applied migration is undetectable at deploy time; `--force` on a populated DB would fail midway or re-run backfills (e.g. `0015` UPDATEs).
- Solution: Add a migration ledger (filename + sha256 + applied_at), apply only pending files in order under an advisory lock, verify checksums of applied files, and remove/replace the drizzle-kit scripts.
- Acceptance: Fresh DB and existing DB both converge; tampered applied file fails the run; concurrent runners serialize.
- Verification: Run migrator twice (second = no-op); modify a copy of an applied file → failure.

### BE-12 — P1 — RLS is context-trusting: any DB login can set the platform flag; `cosmatic_readonly` grants expose PII/secret hashes
- Evidence: Policies trust `current_setting('app.is_platform_admin')` (e.g. `migrations/0004_rls_grants.sql:50-103`); tenant policies check `shop_id = app.shop_id` but **not membership** — membership is app-layer only (`src/api/context.js:105-116` sets shop context from the URL param before checking membership). `cosmatic_readonly` has SELECT on nearly everything incl. `orders` (slip base64, phone, address), `customers`, `shop_invites` incl. `token_hash` (`migrations/0016_members_platform.sql:115-117`), `platform_admins` incl. `mfa_secret_encrypted` (`0004:164-168`), `user_identities`, finance, audit. Only `users.password_hash` was narrowed (`0014:124-126`) and session/token tables excluded. App code also flips the platform flag inside tenant transactions for idempotency (`src/api/context.js:232-239`, `src/services/idempotency.js:130-137`).
- Explanation/impact: RLS protects against app bugs that forget a `shop_id` filter, which is valuable, but it is not a boundary against anyone holding DB credentials: a readonly login can `set_config('app.is_platform_admin','true',false)` and read all tenants + invite hashes + MFA ciphertext. If readonly is never issued, risk is latent.
- Solution: Don't issue `cosmatic_readonly` logins; if analytics access is needed, use column-limited views without PII/secrets and a role that cannot satisfy platform policies (e.g. policies also check `current_user`/session role). Consider membership-aware policies for the highest-value tables.
- Acceptance: Readonly credential (if any) cannot read slip/PII/token-hash/MFA columns even with platform flag set.
- Verification: Connect as readonly in a test DB, set flag, attempt selects.

### BE-13 — P1 — R2 image upload/delete runs inside the DB transaction with no timeout; rollback can orphan or break images; max-8 is racy
- Evidence: Upload route is a `shopRoute`/`platformRoute` transaction (`src/api/catalog-routes.js:339-354,435-447`); `uploadImage` PUTs to R2 then inserts (`src/services/catalog-images.js:215-252`); `deleteImage` deletes the object before commit (`catalog-images.js:321-346`). `signedR2Request` fetch has no `AbortSignal`/timeout (`src/storage/product-images.js:273-281`). Max-8 and primary checks read-then-write with no parent lock (`catalog-images.js:155-176`); only the one-primary partial unique index backstops.
- Explanation/impact: Slow R2 holds a pool connection + open transaction (pool default max 10, `src/db/client.js:15`); audit/commit failure after upload orphans the object; failure after object-delete leaves a DB row pointing at a deleted image; concurrent uploads can exceed 8 images.
- Solution: Validate + check limits in txn, upload outside/after commit with a pending-row pattern (or compensating cleanup on any post-upload failure incl. commit), add fetch timeout, lock parent row for gallery mutations.
- Acceptance: Simulated R2 slowness doesn't exhaust the pool; injected commit failure leaves no orphan/broken image; concurrent uploads stop at 8.
- Verification: Fault-injection tests (fetch delay/failure, audit failure), concurrency test.

### BE-14 — P1 — Public checkout stock-reservation abuse: unauthenticated orders can lock a shop's stock for 48h–7d
- Evidence: Public order deducts stock immediately and reserves 48h (transfer) / 7d (COD) (`src/services/storefront.js:449-454,628-638`); quantity up to 999 × 50 items (`src/api/routes.js:401-409`); rate limit is 20 orders/10 min **per IP** (`src/services/rate-limit.js:30-33`), no phone verification/CAPTCHA, no per-shop/per-phone cap, and release needs owner action or expiry (BE-10). Customer identity is phone-string find-or-create with no normalization (`storefront.js:538-561`).
- Explanation/impact: Rotating IPs (or one IP over time) can reserve all stock with fake COD orders, denying real sales for a week; fake orders also pollute the customer list under victim phone numbers.
- Solution: Per-shop + per-phone velocity caps, lower reservation TTL for unverified COD, CAPTCHA/phone OTP for high-value or repeat orders, auto-release scheduler (BE-10), phone normalization.
- Acceptance: Scripted fake-order flood cannot reserve more than a bounded share of stock; legitimate checkout unaffected.
- Verification: Load/abuse test against staging; limit tests per IP/phone/shop.

### BE-15 — P2 — Idempotency is partial and the authenticated hash is not canonical
- Evidence: Only order-create, payment-allocate, and public checkout support `Idempotency-Key` (`src/api/routes.js:1100-1123,1324-1348,416-440`); payment record, refund, product create, finance, transitions do not. Authenticated hash uses raw `JSON.stringify(req.body)` (`src/api/context.js:198-200`) instead of the existing `stableStringify`/`hashRequestBody` (`src/services/idempotency.js:104-121`), so key-order differences cause false conflicts. Key is optional everywhere; public scope has no customer binding (`idempotency.js:150-156`) — same key+body from another customer replays the first order response (no PII in response, `storefront.js:661-679`, but order id/number leak).
- Solution: Use canonical hash everywhere; extend idempotency to money-moving POSTs; bind public scope to phone hash.
- Acceptance/verification: Reordered-JSON retry replays; refund/payment retries with same key don't double-post.

### BE-16 — P2 — Rate-limit and DoS surface gaps
- Evidence: Login limit is per IP+email only — no per-account global cap (`src/api/auth-routes.js:113-118`, policies `src/auth/rate-limit.js:24-32`); forgot-password per IP+email allows IP-rotation mail-bombing once email exists. No limits on authenticated endpoints, public GETs, or MFA (BE-04). Global JSON limit is 8 MB for every route incl. login (`src/app.js:44`), parsed before rate limiting. Argon2id 19 MiB × concurrent logins on a 512 MB instance (`src/auth/password.js:10-13`) has no concurrency semaphore.
- Solution: Add per-account and per-IP global buckets, smaller body limits per route class, auth concurrency cap/queue.
- Acceptance/verification: Credential-stuffing simulation throttles per account; oversized login body rejected cheaply.

### BE-17 — P2 — Env validation is partial; health doesn't check DB; pool has no timeouts
- Evidence: `src/config/env.js:4-31` validates only NODE_ENV/PORT/DATABASE_URL(S)/CORS/EMAIL_*/APP_PUBLIC_URL. `R2_*`, `MFA_ENCRYPTION_KEY`, `AI_PROVIDER`, `KEEPALIVE_*` are read ad hoc (`src/storage/product-images.js:179-198`, `src/services/totp.js:129-142`, `src/ai/provider.js:64-65`, `src/keepalive.js:10-12`) and absent from `.env.example` (MFA/AI/keepalive). `DATABASE_URL` optional at boot; `/health` returns ok without touching DB (`src/app.js:46-48`). Pool created with only connectionString — no max, `connectionTimeoutMillis`, `statement_timeout`, idle timeout (`src/db/client.js:15`). `createApp` reads `process.env` directly rather than the validated env (`src/app.js:35-54`, `src/index.js:5-6`). Production with unset CORS silently defaults to localhost (`src/api/cors.js:36-43`) — fail-safe but a broken deploy looks healthy.
- Solution: Extend the Zod env schema to all vars with production-required checks (CORS, APP_PUBLIC_URL, email, MFA key format, R2 all-or-nothing); readiness endpoint checks DB; set pool/timeout options; pass validated env through.
- Acceptance/verification: Boot fails with a clear message on partial R2 config / missing prod CORS; `/health` (or `/ready`) fails when DB is down.

### BE-18 — P2 — Zod/validation gaps: non-strict bodies, URL schemes, unbounded fields, 500 on bad date
- Evidence: Most `routes.js` bodies are not `.strict()` (unknown fields silently stripped — safe, but client bugs pass silently; cf. strict auth/platform bodies). `z.string().url()` accepts `javascript:`/`data:` URLs (verified) for image URLs (`src/api/routes.js:96`, `catalog-routes.js:33,75`). Variant `attributes: z.record(z.unknown())` unbounded (`platform-routes.js:285,293`) and is copied into audit payload (`platform-admin.js:543-546`). Pagination `offset` unbounded (`routes.js:69-72`). Finance report `dateInput` transform throws a plain Error → 500, not 400 (verified Zod propagates; `src/api/shop-extras-routes.js:31-38`, `src/api/http.js:82-91`). Shop creation accepts inactive currencies and doesn't normalize case (`routes.js:159-165`). Category `parentId` can create cycles/self-parent (`platform-routes.js:153`, `platform-admin.js:396-428`).
- Solution: Shared schemas: http(s)-only URL, bounded attributes, offset cap, `ctx.addIssue` in transforms, `is_active` currency check, category cycle check; consider `.strict()` everywhere.
- Acceptance/verification: Each malformed input returns 400 VALIDATION; no 500s from validation paths (fuzz-ish test table).

### BE-19 — P2 — Audit coverage gaps; `request_id` never set; `system_events` never written
- Evidence: No audit for auth events (register/login/logout/password change/reset/session revoke — `src/api/auth-routes.js` has zero audit calls; `src/auth/auth-service.js` none), assistant usage, or MFA failures. `writeAuditLog` accepts `requestId` but no caller passes it (`src/services/audit.js:41,62`). `system_events` is only read (`platform-admin.js:983-999`), never inserted anywhere in `src/`. Audit payloads include some PII-adjacent data (invite email `members.js:174`, payment-info phone numbers via settings audit `routes.js:311-314`) while other flows carefully exclude PII (`shop-extras-routes.js:122`).
- Solution: Audit auth/security events (success+failure), generate/propagate request ids, either write system_events for ops signals or drop the surface, and apply one PII rule for audit payloads.
- Acceptance/verification: Login/reset/MFA events appear in audit search with request id; payload review checklist.

### BE-20 — P2 — Member/invite edge cases
- Evidence: Re-inviting the same email at the manager limit fails because the pending invite counts before it is superseded (`src/services/members.js:147-156`). Reactivating a removed member is impossible — `getMemberForUpdate` throws for `removed` (`members.js:286-288`) making the reactivation branch (`members.js:317-319`) dead. `listMembers` returns member user_ids without name/email (`members.js:112-132`), so the UI cannot label members without another lookup. Invite accept doesn't check shop status/subscription beyond manager slot.
- Solution: Supersede before slot check (or exclude same-email pending), allow removed→active via update or document invite-only rejoin, join user display fields.
- Acceptance/verification: Re-invite at limit succeeds and old token dies; member list shows names/emails to owner.

### BE-21 — P2 — Session/auth lifecycle hardening gaps
- Evidence: Login revokes only the presented session, other sessions persist (`src/auth/auth-service.js:160-167`); no session rotation on email verification, role/admin grant, or member-role change. Register returns 409 for existing email (enumeration) while forgot-password is generic (`auth-service.js:121-124` vs `:242-263`). Change-password doesn't reject new == current (`auth-service.js:300-330`). `listSessions` includes idle-expired sessions (only `expires_at` filtered, `auth-service.js:332-352`). Password policy is length-only 12–128 (`src/auth/password.js:23,54-65`) — acceptable per OWASP, noted only.
- Solution: Rotate/revoke sessions on privilege changes; decide enumeration posture consistently; filter idle-expired in session list.
- Acceptance/verification: Admin grant revokes target's sessions; session list matches resolvable sessions.

### BE-22 — P2 — `requireAuth` prefix allowlist is fragile and runs twice for most routes
- Evidence: Auth applies only to `/shops,/categories,/brands,/products,/platform` prefixes; anything else passes through unauthenticated (`src/api/context.js:46-50`). `registerRoutes` installs it globally (`src/api/routes.js:147`) and members/platform/shop-extras/catalog routes add it again per-route (e.g. `members-routes.js:31,35`), so session resolution + CSRF run twice per request (two platform-context DB transactions).
- Explanation/impact: A future route outside the prefixes is silently public; current routes pay double auth DB cost.
- Solution: Default-deny: authenticate everything except an explicit public allowlist (`/health`, `/public/*`, auth-exempt endpoints); install once.
- Acceptance/verification: Unknown/new prefix returns 401 without a session; one session lookup per request (query-count test).

### BE-23 — P2 — Inventory movement semantics and pricing race
- Evidence: `applyInventoryMovement` validates type + non-zero delta but not sign-per-type — `sale` with positive delta inflates stock without the reason required for `adjustment` (`src/services/inventory.js:31-39`); route exposes all types to any member (`src/api/routes.js:874-913`). `next = current + quantityDelta` uses plain Number addition (`inventory.js:58-59`, see BE-09). Order creation reads price without locking the price/variant row (`src/services/orders.js:209-225`) while `setPrice` locks both (`src/services/pricing.js:22-36`) — snapshot is old-or-new, never torn, but not linearizable with a concurrent price change.
- Solution: Enforce sign conventions (or require reason for any manual increase), use safe-int addition, optionally lock variant rows in a consistent order during order creation.
- Acceptance/verification: `sale +10` rejected; concurrent price/order test documents chosen semantics.

### BE-24 — P2 — Order transition inconsistencies
- Evidence: `delivering → cancelled` restores stock as if undelivered (`src/services/orders.js:403-410,440-447`); `pending_verification → completed` directly marks paid (`orders.js:67-70`); narrow `completeOrder` only allows `confirmed → completed` while PATCH allows `delivering → completed` (`orders.js:354-373` vs `:403-410`); PATCH cancel doesn't require a reason (defaults, `orders.js:434-435`) while POST cancel does (`orders.js:376-378`); cancelling a paid order leaves `payment_status='paid'` with stock restored and no forced refund path (see BE-08).
- Solution: One transition table used by all routes; explicit policy for delivering-cancel and paid-cancel (require refund or flag).
- Acceptance/verification: Transition matrix test across both route families.

### BE-25 — P2 — AI settings/assistant limits are decorative
- Evidence: `daily_message_limit` is stored but never enforced; usage counts `assistant.%` audit rows that are never written, so always 0 (`src/api/shop-extras-routes.js:319-357`). `runtime.available` can report true for any `AI_PROVIDER` string matching shop settings (`shop-extras-routes.js:317-344`) although `getAiProvider` always returns disabled (`src/ai/provider.js:64-79`). Shop assistant route is not subscription-gated (no `mutation` flag, `src/api/routes.js:820-844`) — fine for rule-based, revisit before a paid provider.
- Solution: Enforce/report honestly: usage log table + limit check before provider calls; `available` reflects an actual adapter registry.
- Acceptance/verification: With no adapter, status never claims available; limit test once a provider exists.

### BE-26 — P2 — Demo-seed and shop-creation abuse surface
- Evidence: Any shop member (incl. MANAGER) can demo-seed in production; idempotency is by custom_name with no unique constraint, so concurrent seeds can duplicate (`src/api/routes.js:789-818`, `src/services/demo-seed.js:148-174`). Shop creation has no per-user shop cap or slug-reservation policy (`routes.js:150-195`) — trial/slug squatting across accounts.
- Solution: Owner-only + non-production or explicit opt-in for demo seed; unique partial index or advisory lock; per-user shop limit.
- Acceptance/verification: Concurrent seed inserts once; shop cap enforced.

### BE-27 — P2 — Error handling / HTTP hardening
- Evidence: Unknown `ServiceError` codes map to 400 by default (`src/api/http.js:41-45`) masking server bugs as client errors. Unhandled errors `console.error(err)` full object (`http.js:57`) — pg error details can include row values. No security headers (`nosniff`, frame, referrer) or `Cache-Control: no-store` on auth responses (`src/app.js:28-44` only disables `x-powered-by`). No graceful shutdown / server timeouts (`src/index.js:8-11`).
- Solution: Explicit code→status table with 500 default for unknown codes, structured redacted logging, header middleware, SIGTERM drain.
- Acceptance/verification: Header check on `/auth/me`; unknown-code test returns 500 INTERNAL.

### BE-28 — P2 — Drizzle schema is documentation-only; runtime is raw SQL
- Evidence: `getDb()` is never called in `src/` (`src/db/client.js:20-25`); all queries are hand-written `client.query`. Schema currently matches migrations exactly (43 tables/409 columns, scripted diff), but nothing enforces that in CI, and `bigint(..., {mode:'number'})` columns (e.g. `src/db/schema/orders.js:33`) would silently round if the ORM were ever used for money.
- Solution: Add a CI schema-vs-migrations diff check (or generate one from the other); if Drizzle is adopted, use `mode:'bigint'` for money/quantities.
- Acceptance/verification: CI fails on deliberate schema drift.

---

## Verified-good areas (evidence)

- **First-party auth core:** Argon2id OWASP-minimum params with scrypt fallback, PHC strings, dummy-hash timing defence (`src/auth/password.js:29-35,102-140`; `src/auth/auth-service.js:149-155`). Opaque 32-byte sessions, SHA-256 at rest, 7d idle/30d absolute, revocation, login rotation, password-change revokes all + rotates, reset revokes all sessions+tokens (`src/auth/session.js:21-24,108-216`; `auth-service.js:265-330`). One-time tokens hashed, purpose-scoped, atomically consumed, superseded on reissue (`auth-service.js:49-84`).
- **Cookies/CSRF/CORS:** HttpOnly, host-only, `SameSite=None; Secure` prod / `Lax` dev (`session.js:53-87`); synchronizer CSRF token HMAC-bound to session + stored hash check, Origin allowlist on state-changing and auth-exempt endpoints (`src/auth/csrf.js:40-58`, `src/api/context.js:65-71`); CORS exact-origin allowlist, `*` rejected at parse, credentials only for allowlisted (`src/api/cors.js:36-92`).
- **Tenant isolation (app layer):** Whole shop handler in one tenant transaction; membership verified inside it; non-member 404; owner-only gates for settings/refunds/members/AI/release-expired (`src/api/context.js:102-141`; ownerOnly sites in routes/members/shop-extras). Composite FKs `(shop_id, id)` throughout orders/payments/inventory/catalog (e.g. `migrations/0007:65-97,145-180`), so cross-tenant references fail at the DB even if a query forgets a filter. Public storefront resolves active shop by slug, then tenant context; prices/stock from DB only; unpublished/inactive variants excluded (`src/services/storefront.js:52-62,405-535`).
- **RLS/roles:** All 43 tables ENABLE+FORCE, 55 policies, fail-closed `NULLIF(current_setting(...),'')` pattern (`migrations/0004:7-9,18-147`); roles `NOLOGIN NOBYPASSRLS` (`0001:19-27`); `SET LOCAL ROLE cosmatic_app` + transaction-local config in both context helpers, re-established on retry after rollback (`src/db/tenant-context.js:12-36`, `src/auth/transaction-context.js:16-54`); append-only grants for audit/price-history/inventory-movements/order-history (`0008:183-186`, `0011:127-128`); PUBLIC revoked.
- **Migrations/manifest:** All **17/17** files match `docs/MIGRATION-MANIFEST.md` byte counts and SHA-256 (recomputed). Additive-only later migrations; backfills in `0015` are ordered allocation-first. Drizzle schema matches migrations table/column-for-column (43/409, 0 diffs).
- **SQL injection:** No user input interpolated into SQL. Dynamic fragments come from fixed allowlists only (`src/services/catalog-images.js:90-121,271-283`; `src/services/platform-admin.js:308-404,510-527`; field maps in `catalog-routes.js:247-265`, `shop-extras-routes.js:150-160`); LIKE patterns escaped (`routes.js:530-540`); everything else parameterized.
- **Inventory/orders concurrency:** Balance row `FOR UPDATE`, never-negative check + DB CHECK, sorted variant locking, duplicate aggregation (`src/services/inventory.js:41-65`; `storefront.js:456-535`; `orders.js:110-139`). Order row locked for transitions; stock restore only reverses un-reversed sale movements — double-cancel/double-release cannot double-restore (`orders.js:40-53,145-174,478-534`). `SKIP LOCKED` expiry sweep.
- **Payments caps:** Allocation/refund caps enforced under order+payment row locks with safe-int arithmetic (`src/services/payments.js:51-170`); currency mismatch rejected.
- **Money (core paths):** `toSafeMinor/mulMinor/addMinor/sumMinor` BigInt-checked in order creation, public checkout, payments (`src/services/money.js:32-83` and call sites) — gaps are BE-09, outside these paths.
- **Idempotency (where present):** Claim+work+complete in one transaction; concurrent duplicate blocks on unique index then replays/conflicts; expired reclaim (`src/services/idempotency.js:25-102`).
- **Rate limiting (where present):** Postgres fixed-window atomic upsert, hashed bucket keys, counts rejected attempts, shared across instances (`src/auth/rate-limit.js:40-80`, `src/services/rate-limit.js:72-109`); auth + public order/assistant scopes defined.
- **Slip/image validation:** Magic-byte + size validation, declared-type must match signature (`src/storage/slip-storage.js:57-92`; `src/storage/product-images.js:115-176` incl. dimension parsing); server-generated R2 keys, SigV4 signing, no base64 product images in DB (`product-images.js:216-297`); slip body excluded from order list (`routes.js:993-1001`).
- **TOTP:** RFC 6238, ±1 window, replay counter, AES-256-GCM secret storage, production refuses plaintext/missing key (`src/services/totp.js:86-218`; `platform-admin.js:105-125`) — gaps are BE-04.
- **Audit (where present):** Same-transaction audit for shop/platform/member/order/payment/finance/catalog mutations; secret-key rejection in payloads (`src/services/audit.js:11-66`); append-only grant.
- **Error envelope:** Consistent `{error:{code,message}}`, PG constraint mapping without leaking detail, 413/400 body handling (`src/api/http.js:41-91`, `src/app.js:74-88`).
- **Secrets hygiene:** `.env*` gitignored (root + frontend); local `.env` files exist in the snapshot but are ignored patterns — contents not inspected. No secrets found in source grep; R2/MFA keys env-only.

## Not verified / out of scope
- Live production config (actual env values, Render/Neon settings, whether R2 env is set on the API service — BE-01 severity assumes it is, per the documented live image upload), real DB state/RLS grants as applied, frontend behaviour, and test-suite pass/fail (not run, read-only constraint). HEAD `bfbc035` could not be confirmed from the snapshot (no `.git`).


---

# COSMATIC Audit Part B — Frontend + Infra/Docs

- Date: 2026-12-20. Repo: `~/workspace/cosmetic-shop-platform`, stated HEAD `bfbc035`.
- **Limitations:** local checkout has **no `.git`**, so HEAD and whether CI is pushed/green on GitHub could not be verified. No live browser/production test, no build (would write `frontend/dist`), no repo edits. Findings are static code/doc inspection; contract mismatches were cross-checked against backend route schemas/services in-tree.
- Severity: P0 = broken/blocking or money/security-impacting now; P1 = wrong data, broken sub-flow, or production-readiness blocker; P2 = UX/a11y/i18n/maintainability.

## Findings

### FE-01 P0 — Configuring R2 for product images breaks KBZPay/WavePay slip checkout
- **Loc:** `src/storage/product-images.js:179-198`; `src/storage/slip-storage.js:129-141`; `src/services/storefront.js:405,430-446`
- **Explanation/Impact:** Product images use `R2_ACCOUNT_ID/ACCESS_KEY_ID/SECRET_ACCESS_KEY/BUCKET/PUBLIC_BASE_URL`. Slip storage treats the first four as "R2 configured" and returns `UnimplementedR2SlipStorage`, whose `store()` throws `STORAGE_NOT_CONFIGURED`. Since product-image R2 is live (2026-12-19), transfer checkout with a slip can fail while image upload works. COD unaffected. This blocks the pending KBZPay/WavePay launch.
- **Solution:** Implement private R2 slip storage, or gate slip storage on its own flag/vars so image-R2 config cannot break slips.
- **Acceptance:** With all image-R2 vars set, a transfer order with a valid slip succeeds and the slip is retrievable by the owner; COD still succeeds.
- **Verification:** Regression test with image-R2 env set + slip checkout; manual `/s/moon` transfer order once payment numbers exist.

### FE-02 P0 — Members edit/remove always target the wrong ID; member list is anonymous
- **Loc:** `src/services/members.js:112-132` (returns `shop_members.id` + `user_id`, no email/name); `frontend/src/pages/Members.jsx` (picks `id` first for PATCH/DELETE); `src/api/members-routes.js:109-114` (`:userId`); `src/services/members.js:278-286` (lookup by `user_id`)
- **Explanation/Impact:** Frontend sends the membership-row UUID where the backend expects the user UUID → `NOT_FOUND` on every role change/removal. List also shows no name/email (`—`), so the owner cannot tell who is who.
- **Solution:** Return `userId/email/displayName` from list (join users); frontend must send `userId`. Add contract test using the exact list response shape.
- **Acceptance:** Owner sees names/emails; demote/promote-to-manager and remove succeed for a real manager.
- **Verification:** API test: list → PATCH/DELETE using IDs from list response; UI check with 2 members.

### FE-03 P0 — Platform catalog + plan forms send payloads the strict backend schemas reject
- **Loc:** `frontend/src/pages/Platform.jsx:205-349` (catalog), `:418-451` (plans); `src/api/routes.js:1544-1566` (product create requires `variants[]` min 1, no `slug/status`); `src/api/platform-routes.js:149-188` (product/ingredient PATCH has no `slug`), `:395-424` (plan PATCH allows only `name/priceMinor/billingPeriod/status/limits`, `.strict()`), `:251-268` (ingredient create `.strict()`, no `slug/status`)
- **Explanation/Impact:** Create-product always 400 (no variants sent; extra fields). Edit-product always 400 (slug prefilled and sent). Plan edit always 400 (sends `code/currency/description`). Category/brand create fails when slug left blank (backend requires it, UI treats optional). Central catalog cannot be maintained from the admin UI.
- **Solution:** Per-kind payload builders matching each schema; variant editor (or default variant) on product create; required-slug validation for category/brand; plan form limited to editable fields + limits/billingPeriod.
- **Acceptance:** Create/edit/archive succeeds for category, brand, product (with variant), ingredient, and plan edit, against the real API.
- **Verification:** Contract tests posting the exact UI payloads; manual admin pass.

### FE-04 P0 — Enabling platform MFA locks the admin out of destructive actions in the UI
- **Loc:** `src/api/platform-routes.js:133,242,336,378,424,480,519,551,624,640` (`requireMfaIfEnabled` on shop status, catalog archive, variant/ingredient delete, plan edit, subscription change, invoice create/pay, admin add/remove); `frontend/src/pages/Platform.jsx:738-816` (enroll/verify only; no `POST /platform/mfa/challenge`, no `x-mfa-code` anywhere in `frontend/src`)
- **Explanation/Impact:** After enrollment, those actions return MFA-required errors with no UI path to enter a code. Also no `GET /platform/mfa` status fetch, so an already-enrolled admin is offered enrollment again (backend rejects), no QR code, secret shown as plain text, no recovery/disable flow.
- **Solution:** Fetch MFA status on tab load; global MFA challenge modal on MFA-required error → `POST /platform/mfa/challenge` → retry original action; QR + copy + recovery codes.
- **Acceptance:** MFA-enabled admin can change shop status and archive a catalog row after one challenge; status survives reload.
- **Verification:** E2E/manual with MFA on; test that challenge cookie/header is sent on retry.

### FE-05 P1 — Silent `limit=100` truncation corrupts lists, search, and KPIs
- **Loc:** `frontend/src/pages/Customers.jsx:183`; `Finance.jsx:120`; `Orders.jsx:258-260`; `Products.jsx:209,314`; `ShopLayout.jsx:325-326,339-345`; `CentralCatalog.jsx:80`; `Platform.jsx:135,208-212,470-471,544-545,699`
- **Explanation/Impact:** Pages fetch only the first 100 rows, no pagination or truncation warning; search/KPIs run client-side over that slice. Moon/central catalog already sit at 100 products, so product 101 is invisible/unsearchable; dashboard sales/avg/status/low-stock and finance totals undercount silently.
- **Solution:** Server pagination + server search everywhere; aggregate endpoints for KPIs; interim: visible "showing 100 of N" using `total`.
- **Acceptance:** With >100 seeded rows, every record is reachable/searchable and KPIs equal server totals.
- **Verification:** Seed 150 products/orders/customers; compare UI KPIs vs SQL aggregates.

### FE-06 P1 — Order payment record+allocate is not safely retryable (duplicate payment risk)
- **Loc:** `frontend/src/pages/Orders.jsx:644-651`
- **Explanation/Impact:** Record-payment has no idempotency key; allocate mints a fresh key per attempt. If allocate fails and the user retries the form, a second payment is recorded → duplicate/orphan money records.
- **Solution:** One attempt-key tracker for the whole flow (as checkout does), or a single server endpoint; disable resubmit while pending; show recorded-but-unallocated state with resume.
- **Acceptance:** Simulated allocate failure + retry yields exactly one payment, allocated once.
- **Verification:** Fault-injection test; double-click test.

### FE-07 P1 — Finance default month range is off by one day in Asia/Rangoon
- **Loc:** `frontend/src/pages/Finance.jsx:28-34`
- **Explanation/Impact:** `monthRange()` builds local dates then `toISOString().slice(0,10)`; at UTC+6:30 local midnight is the previous UTC date, so both range ends shift back a day. Monthly reports silently include/exclude wrong days.
- **Solution:** Format local Y/M/D directly or use timezone-aware helpers; unit-test under `TZ=Asia/Rangoon`.
- **Acceptance:** On 2026-12-01 in Rangoon, default `from` is `2026-12-01`, not `2026-11-30`.
- **Verification:** Vitest with TZ set; manual check on the 1st.

### FE-08 P1 — Platform invoice form collects amount/currency and silently discards them
- **Loc:** `frontend/src/pages/Platform.jsx:662-685` (inputs+validation) vs `:668` (POSTs only `{shopId}`); `src/api/platform-routes.js:505-519` (schema: `shopId/subscriptionId/dueAt` only)
- **Explanation/Impact:** Admin believes they set the amount; the invoice is created from subscription defaults instead. Misleading money UI. Related: invoice payment has no idempotency key, paid invoices still show pay button, no overpayment check (`Platform.jsx:589-648`).
- **Solution:** Remove amount/currency inputs or extend API to accept them; add idempotency + state guards on payment.
- **Acceptance:** Created invoice amount equals what UI displayed/confirmed; double-pay impossible.
- **Verification:** Create invoice for shop with known plan price; retry payment submit.

### FE-09 P1 — Any `/auth/me` failure (network/500) is treated as "logged out"
- **Loc:** `frontend/src/lib/auth.jsx:35-51`; `frontend/src/lib/api.js:164` (every 401 fires global logout, incl. failed login/public); `frontend/src/App.jsx:304-319`
- **Explanation/Impact:** Backend down/Render cold start looks like session expiry; user is bounced to login with a credentials-flavoured message and loses their place. No fetch timeout either (`api.js:121-135`), so a hung request leaves indefinite loading.
- **Solution:** Distinguish 401 from network/5xx → service-unavailable + retry state preserving route; add bounded timeout; only global-logout on session endpoints.
- **Acceptance:** Backend stopped → "service unavailable, retry", not login; true 401 still redirects; hung GET times out into retry UI.
- **Verification:** Kill backend, reload dashboard; stub slow endpoint.

### FE-10 P1 — UI claims verification/invite emails were sent while no email provider exists
- **Loc:** `frontend/src/pages/Login.jsx:110-128`; `frontend/src/pages/Members.jsx:154-161`; `.env.example` (`EMAIL_PROVIDER=none` blocks production delivery); `src/api/members-routes.js:63-72` (response even says `delivery:'email-adapter-unavailable'`, UI ignores it)
- **Explanation/Impact:** Users wait for mail that never arrives; invites appear sent but the token is undeliverable in production. Also invite form offers OWNER (`Members.jsx:19,164-173`) but backend accepts only MANAGER (`members-routes.js:51`, `members.js:140-145`) → that option always 400s; role select likewise offers promote/demote-owner paths the backend forbids.
- **Solution:** Surface real delivery state from API; block/warn until provider configured; remove OWNER from invite/role options (or implement ownership transfer); add resend/revoke invite controls.
- **Acceptance:** With `EMAIL_PROVIDER=none`, UI says delivery unavailable; every selectable role actually works.
- **Verification:** Register + invite in production-mode config; try each role option.

### FE-11 P1 — More dead/misleading controls: new-plan form, shop "disabled" status, inventory adjustment
- **Loc:** `frontend/src/pages/Platform.jsx:418-451` (new-plan submit throws by design), shop-status select includes `disabled` vs backend enum `active/suspended/closed` (`platform-routes.js:121-133`), cancel-reason prompt still applies change (`Platform.jsx:172-180`); `frontend/src/pages/Products.jsx:371-408` (no reason field, backend requires it for adjustments, `src/services/inventory.js:38`; negative qty passes through for non-sale types)
- **Explanation/Impact:** Buttons/forms that always fail or apply despite cancel erode trust and waste admin time; stock adjustment via UI likely always errors.
- **Solution:** Remove/disable new-plan form until API exists; align status enum; abort on prompt cancel; add required reason + qty sign rules per movement type.
- **Acceptance:** Every visible control either works or is absent/disabled with explanation.
- **Verification:** Click-through of platform + inventory with network log; no 400s.

### FE-12 P1 — Accessibility: contrast, focus, dialogs, live regions
- **Loc:** `frontend/src/index.css:19,23-26` (muted `#7a857c` = 3.52:1 on bg, 3.83:1 on surface; warning 3.74:1; danger 4.45:1 — all < WCAG AA 4.5:1 for normal text); `frontend/src/components/ui.jsx:55` (`focus:outline-none`, border-only), `:20-48,93-100` (no `role=status/alert` on loading/error/feedback; zero `aria-live/aria-invalid/aria-describedby` in frontend); dialogs `catalog-ui.jsx:10-28` (Escape+scroll-lock but no focus trap/restore), `Storefront.jsx:652-664,980-992`, `Orders.jsx:613-627` (no Escape/trap/restore); hidden file inputs `Storefront.jsx:890-900`, `ShopProductItem.jsx:326-332` (label not focusable)
- **Explanation/Impact:** Secondary text/chips unreadable for low-vision users; keyboard users lose focus position, can tab behind drawers, cannot activate uploads; screen readers get no error/loading announcements; form errors not tied to fields.
- **Solution:** Darken muted/warning/danger tokens to ≥4.5:1; shared `focus-visible` ring; shared accessible dialog primitive (trap, Escape, restore); live regions + field-level errors with `aria-invalid/describedby` and focus-first-error; visually-hidden-but-focusable file inputs.
- **Acceptance:** axe/Lighthouse a11y clean on main screens; full keyboard-only checkout + image upload possible.
- **Verification:** Contrast checker on tokens; keyboard walkthrough; screen-reader spot check.

### FE-13 P1 — `MFA_ENCRYPTION_KEY` (and other vars) missing from `.env.example`
- **Loc:** `.env.example` (has NODE_ENV/PORT/DATABASE_URL/DATABASE_MIGRATION_URL/CORS/EMAIL_PROVIDER/APP_PUBLIC_URL; EMAIL_FROM + R2 commented); code also reads `MFA_ENCRYPTION_KEY` (`src/services/totp.js:129-211`, required in prod for MFA), `AI_PROVIDER` (`src/ai/provider.js:64-65`), `KEEPALIVE_URL/KEEPALIVE_INTERVAL_MS` (`src/keepalive.js`), `R2_ENDPOINT`; `src/config/env.js:4-31` validates only a subset, partial R2 config silently disables uploads
- **Explanation/Impact:** Fresh deploy following `.env.example` gets MFA that fails at enrollment time, not boot time. Frontend: `VITE_API_BASE_URL` unset silently falls back to `http://localhost:3000` in production bundle (`frontend/src/lib/api.js:12`).
- **Solution:** Document every var with required/optional + failure mode; validate combinations at startup (fail fast in prod); production build must fail or banner when `VITE_API_BASE_URL` unset.
- **Acceptance:** Clean-env boot either works fully or fails immediately naming the missing var.
- **Verification:** Boot with only `.env.example` vars; build frontend without API URL.

### FE-14 P1 — README/DEPLOYMENT/API/SECURITY/PRD describe a pre-2026-12-19 system
- **Loc:** `README.md:20-22,78,82-84,114,149-157,164,166` (Firebase removal "in progress", R2 unconfigured, MFA "does not exist"); `docs/DEPLOYMENT.md:16,19,47-53,62,91-93,139-152,191-204` (auth cutover future, rollback to Firebase, migrations "0001–0013" vs actual 0001–0017, MFA/R2 unchecked); `docs/API.md:25` (4 MB body vs 8 MB in `src/app.js`), `:52-57,78-96` (checkout idempotency/auth "planned", Firebase baseline), `:136` (reset `{newPassword}` vs actual `{password}`, `src/api/auth-routes.js:60`), `:173,178-179,193-194,203-204,242-244,255,270-303` ("no endpoint" claims contradicted by implemented routes/UI and by API.md's own `:286-364`); `docs/SECURITY.md:31,66,80,114,129,159,165,192,218-226` (planned/baseline language for shipped controls); `docs/COSMATIC-PHASE-1-PRD.md:78,90,113-117,236,242` (Firebase Auth as the design)
- **Explanation/Impact:** Operators/agents following docs will misdiagnose incidents (e.g. R2, MFA, body limit), redo finished migrations, or distrust correct code. README points to MASTER-AUDIT as truth, which itself predates Dec-19 changes.
- **Solution:** One reconciliation pass: date-stamp each doc, split "current" vs "historical", fix the line items above, archive superseded docs under `docs/archive/` with a banner.
- **Acceptance:** No doc claims Firebase/R2-unconfigured/no-MFA as current; API.md matches route table (107 routes) and body limit.
- **Verification:** Grep for `Firebase|planned|baseline` in current docs returns only historical sections.

### FE-15 P1 — Dashboard "total sales" includes draft + pending-verification orders; fake fallbacks
- **Loc:** `frontend/src/pages/ShopLayout.jsx:290-293,339-345` (all non-cancelled), `:121-127` (sidebar shows "Trial" when no plan), `:148-152` (non-owner assumed "Manager"), `:642-644` (hardcoded Trial/Basic 15,000/Pro 30,000 MMK vs editable platform plans); demo-seed button in production UI `ShopLayout.jsx:202-221,373-381` + Products page (API.md:187 itself flags this)
- **Explanation/Impact:** Owner sees inflated sales and possibly wrong plan/role/price; demo products can be seeded into a real shop.
- **Solution:** Define sales = paid/confirmed/completed (server aggregate); show real plan/role or "—"; read plan prices from API; hide demo-seed outside dev/demo shops.
- **Acceptance:** Draft/pending orders don't move sales KPI; plan card matches platform plan row.
- **Verification:** Create draft order, check KPI unchanged; edit plan price in admin, check subscription page.

### FE-16 P1 — Order search only searches loaded page; create-order form gaps
- **Loc:** `frontend/src/pages/Orders.jsx:95-148,179-182` (search over initially 20 loaded; empty filtered list renders no empty-state), `:326-386` (duplicate variant rows, no remove-row, fractional qty, discount > subtotal allowed, no totals preview, unlabelled variant/qty controls), `:298-313` (lookup by internal ID, not order number), `:412-413` (missing payment object → netPaid 0), `:423-432` (unawaited reload), `:542-555` (cancel-reason inconsistency), payment/refund forms always shown with no remaining/refundable checks or confirmation (`:632-711`)
- **Explanation/Impact:** "Order not found" false negatives; money forms invite overpayment/over-refund attempts relying solely on server errors.
- **Solution:** Server search by order number/phone; form validation mirroring server rules; confirmations for money movement; await reload before success feedback.
- **Acceptance:** Searching an old order number finds it; invalid amounts blocked client-side with clear message.
- **Verification:** Seed 50 orders, search the oldest; attempt over-refund.

### FE-17 P2 — `useLoad` races, duplicate fetches, stale-state rendering
- **Loc:** `frontend/src/components/ui.jsx:4-18` (no AbortController/sequence guard; old data kept during reload); duplicate overview fetch `Platform.jsx:32` + `:92`; duplicate shop/subscription fetch `ShopLayout.jsx:56-62` + `:321-332`; platform-admin probe cached per user, network error = non-admin (`frontend/src/lib/auth.jsx:23-33`); loading+stale grid together `Storefront.jsx:376-385`
- **Explanation/Impact:** Rapid filter/shop switching can paint the previous query's data; wasted requests on free-tier backend; admin nav can be stale after grant/revoke.
- **Solution:** Shared cancellable/sequenced loader; capability flag in `/auth/me`; reuse outlet context.
- **Acceptance:** Rapid switching never shows previous shop/query data; one overview request per platform entry.
- **Verification:** Throttled-network click test; request count in devtools.

### FE-18 P2 — Auth UX: password policy hidden, tokens left in URL, invite auto-accept
- **Loc:** Policy 12–128 chars `src/auth/password.js:57-58`, no hint/minLength at `Login.jsx:152-155,247-250`, `Account.jsx:160-167`; tokens not stripped after use `Login.jsx:211-212,264-265`, `Members.jsx:192-193`; accept-invite auto-accepts on mount with no shop/role/email confirmation `Members.jsx:198-214`; signOut failure propagates after local clear (`auth.jsx:89-98`) leaving callers mid-navigation; session expiry mid-form loses work
- **Explanation/Impact:** Avoidable submit failures; bearer tokens persist in history/shared links; wrong-account or link-scanner invite acceptance.
- **Solution:** Show policy + native constraints; `history.replaceState` to strip tokens; confirmation screen before accept; graceful signOut.
- **Acceptance:** Weak password blocked with hint before submit; URL token gone after landing; invite requires explicit confirm showing shop+role+account.
- **Verification:** Manual flows for register/reset/invite.

### FE-19 P2 — Storefront cart/checkout robustness
- **Loc:** Cart localStorage validation only `variantId` + qty>0 (`Storefront.jsx:57-65`) → NaN totals/stale price/stock, no expiry/revalidation; checkout is internal state, refresh/back loses form (`:226,337-349`); inputs lack `maxLength`, phone ≥7 digits only (`:769-843`); slip accepts any `image/*` incl. SVG/GIF/HEIC, no size check before decode (`:754,890-900`); deprecated `execCommand` copy fallback (`:67-84`); confirmation assumes `orderNumber/totalMinor` exist (`:926-934`); advisor FAB overlays content (`:504-512`)
- **Explanation/Impact:** Wrong displayed totals, lost checkout on refresh, huge-image memory blowup on low-end phones.
- **Solution:** Schema-validate + revalidate cart against server on open; route-based checkout with draft persistence; input caps; type/size prechecks with HEIC guidance.
- **Acceptance:** Tampered localStorage cannot produce NaN/huge totals; refresh during checkout restores form.
- **Verification:** Corrupt cart JSON test; 20 MB image upload attempt.

### FE-20 P2 — Catalog/products/image-upload gaps
- **Loc:** Central catalog brand/category options derived from first 100 rows (`CentralCatalog.jsx:79-93`); add-to-shop disabled with no "select variant" hint (`:108-163`); custom product can be created priceless/unsellable, image URL not protocol-checked (`Products.jsx:171-174`); price editor doesn't resync after reload (`ShopProductItem.jsx:23-26`); image upload single-file, no preview/progress/cancel/retry, shared alt-text, broken-image no fallback (no `onError` anywhere); reorder/set-primary partial-failure divergence — sequential PATCHes, rollback without server refresh (`ShopProductItem.jsx:176-212`), despite `POST .../images/reorder` existing (`docs/API.md:347`); legacy image URL unmanageable (`:238-244`)
- **Explanation/Impact:** Incomplete catalogs, silent UI/server divergence after partial failure, poor upload UX on slow connections.
- **Solution:** Use reorder endpoint atomically; refetch on any image-op error; multi-file upload with preview/progress; per-image alt edit; `onError` placeholder.
- **Acceptance:** Kill network mid-reorder → UI matches server after error; broken URL shows placeholder, not broken icon.
- **Verification:** Fault injection; upload 3 images at once.

### FE-21 P2 — Customers/finance/members/account/settings completeness
- **Loc:** No customer edit/delete; notes entered but never displayed; township displayed but not editable; clearing optional address fields omitted from PATCH so they don't clear (`Customers.jsx:29-35,105-173,261-277`, phone not `type=tel`/validated); finance: duplicate KPI sets, no edit/delete/backdating (`occurredAt`), category name not shown, shared feedback state between forms, no from≤to check (`Finance.jsx:117-146`); members: no confirmation on role change, dangerous controls shown for self/last-owner relying on server error (`Members.jsx:83-96`); account: raw user-agent strings (`Account.jsx:180-198`); storefront settings: payment phone unvalidated, slug change breaks old link/saved carts with no warning, copy always claims success, resync can overwrite edits (`StorefrontSettings.jsx:33-55,118-160`)
- **Explanation/Impact:** Everyday corrections require DB access; silent no-op edits; broken shared links after slug change.
- **Solution:** Fill CRUD gaps or label as intentional; send explicit `null` for cleared fields; slug-change warning + redirect note.
- **Acceptance:** Clearing an address field persists; slug change warns about old link.
- **Verification:** Edit/clear/reload cycle per entity.

### FE-22 P2 — Platform admin remainder
- **Loc:** Subscription assign: no confirmation, hardcoded English reason, silent empty lists on fetch failure (`Platform.jsx:470-515`); overview dumps unknown scalar fields raw (`:83-127`); audit: first 100 only, client search, metadata truncated (`:696-735`); no UI for `GET/POST/DELETE /platform/admins`, `/platform/system-events`, central product variants/ingredients/images endpoints; plan limits not shown/editable; status values raw English
- **Explanation/Impact:** Admin blind spots (who is admin? system errors?) and accidental subscription changes.
- **Solution:** Admins + system-events tabs; confirmation + reason input; server search/pagination for audit; whitelist overview fields.
- **Acceptance:** Admin can list/revoke admins and see system events without API tools.
- **Verification:** Manual admin pass against seeded data.

### FE-23 P2 — i18n: strong literal coverage, residual leaks
- **Loc:** Measured: EN dict 481 keys, 425 literal `t()` keys, **0 missing**; 56 dict keys unused literally (mostly dynamic label maps — verify, don't auto-delete). Leaks: API errors append English server message / fall back raw (`frontend/src/lib/api.js:30-66`; unmapped codes incl. `ALLOCATION_CAP, REFUND_CAP, SUBSCRIPTION_EXISTS, AUTH_NOT_CONFIGURED, AI_UNAVAILABLE, INTERNAL`); hardcoded English ("Shop Management" `Login.jsx:20`, "Workspace/Manage/Subscription" `ShopLayout.jsx:99-101,602`, "Stock" `Products.jsx:332`, "Provider/Email/Bank transfer" `Platform.jsx:99,638,750`); assistant replies Burmese in EN mode + quick prompts always Burmese (known design, `Assistant.jsx:124-127` also sends history the API ignores per `docs/API.md:188`, unbounded payload); some dates use browser locale not selected language (`ShopLayout.jsx:452,614-617`, `Orders.jsx:201`); money grouping always `en-US` (`frontend/src/lib/money.js:15`, may be intentional)
- **Explanation/Impact:** Mixed-language errors look broken to MM users and leak internal detail.
- **Solution:** Complete error-code map, localize by selected language, drop server detail in prod; sweep hardcoded strings; cap assistant history/message length.
- **Acceptance:** Every backend error code renders fully in selected language.
- **Verification:** Trigger each error code in MM and EN; grep hardcoded JSX text.

### FE-24 P2 — Mobile/responsive + touch targets
- **Loc:** Buttons 40px (`ui.jsx:58-60`), icon/qty/copy controls 36px (`Storefront.jsx:681-693`, `ShopProductItem.jsx:226,264-299`), language toggle 32px (`i18n.jsx:468`), 9px "Shop Management" (`Login.jsx:20`), 11px chips/bottom-nav widespread; Orders KPI always 3-col (`Orders.jsx:286-295`); product-card Add+Details crowd 2-col grid (`Storefront.jsx:436-452`); platform tabs wrap many rows (`Platform.jsx:61-75`); up to 100 complex rows rendered at once (Products image managers) — scroll/perf burden; selected chips lack `aria-pressed` (`Storefront.jsx:361-373`, `Orders.jsx:161-176`, `ShopLayout.jsx:387-394`, `Platform.jsx:357-365`); search inputs placeholder-only labels (Storefront/Products/Orders/CentralCatalog/Customers/Platform/Assistant)
- **Explanation/Impact:** Mis-taps and cramped KPIs on small phones; selection state invisible to AT.
- **Solution:** ≥44px targets, ≥12px text floor, horizontal-scroll tab bar, list virtualization/pagination (with FE-05), `aria-pressed` + real labels.
- **Acceptance:** 360px-wide walkthrough: no overlap/truncation of primary actions.
- **Verification:** Device/emulator pass at 360×640 and 390×844.

### FE-25 P2 — Infra: CI unverified-pushed, logging/monitoring, backup
- **Loc:** `.github/workflows/ci.yml` exists locally (backend+frontend tests/build Node 20/22, manifest check, `permissions: contents:read`, no secrets/deploy) but file header + `README.md:94-99` + `docs/DEPLOYMENT.md:75-87` warn the GitHub App cannot push workflows — **pushed/green status unverifiable here (no `.git`)**; CI gaps: no lint, a11y, dependency audit, bundle budget, E2E smoke. Logging: console-only (`src/index.js:9`, `src/api/http.js:57`, `src/keepalive.js:20-27`, frontend ErrorBoundary `ui.jsx:146` console-only, no error reporting/request IDs); `/health` liveness-only, stale "DB-01..DB-09+API" label (`src/app.js:46-48`). Backup: `docs/DEPLOYMENT.md:161-187` honestly states RPO/RTO unverified, restore drill owed, retention undefined — still a launch gap. R2 docs say private bucket/signed URLs (`DEPLOYMENT.md:50,175-177`) while product images use public base URL — split public-images vs private-slips policy; no documented CORS/cache/lifecycle/orphan cleanup
- **Explanation/Impact:** Green-local ≠ green-CI; production incidents invisible; restore unproven.
- **Solution:** Owner pushes workflow, confirm Actions green, add audit+a11y jobs; structured logs + error tracking + readiness check; scheduled encrypted backup + restore drill.
- **Acceptance:** Actions tab shows green run on HEAD; restore drill documented with timing.
- **Verification:** GitHub UI; drill log.

### FE-26 P2 — Obsolete/duplicated/unused
- **Loc:** Dangerous `db:migrate`/`db:generate` drizzle-kit scripts (`package.json`) vs hand-written migrations + docs warning (`README.md:104-105`, `DEPLOYMENT.md:106-108`); `drizzle.config.js` likely vestigial; superseded docs `docs/ARCHITECTURE.md`, `docs/DB-SCHEMA.md` (README:197-198), slice/phase reports, 9 overlapping ERD/DB-architecture docs, auth/Firebase migration plans/reports (`docs/reviews/*`), replacement chars `docs/DATABASE-DICTIONARY.md:27`, `docs/COSMATIC-IMPLEMENTATION-SCOPE.md:10`; unused exports `ProductGallery` (`catalog-ui.jsx:100-102`), `getCsrfToken` (`api.js:19`); duplication: SectionHeading/SearchInput/status-label maps/copy-to-clipboard/assistant prompts repeated across pages; defensive snake/camel shape helpers (`lib/shape.js`, `lib/catalog.js`) now that contracts are known; stale comment `Members.jsx:13-18` ("assumed paths"); `scripts/seed-central-from-shop.js` undocumented one-off; frontend tests cover libs only (624 lines: money/slug/i18n/api/catalog/cart/empty-render) — no page/contract/a11y tests, which is how FE-02/FE-03 shipped
- **Explanation/Impact:** Wrong-tool migrations, doc archaeology, contract drift undetected.
- **Solution:** Remove/rename drizzle scripts; archive historical docs with banners; delete verified-unused exports; add FE↔BE contract tests for members/platform payloads.
- **Acceptance:** `npm run` shows no footgun; contract tests fail on FE-02/FE-03 payloads.
- **Verification:** Re-run greps; CI green.

## Env-var reconciliation (summary)
| Var | In code | In `.env.example` |
|---|---|---|
| NODE_ENV, PORT, DATABASE_URL, DATABASE_MIGRATION_URL, CORS_ALLOWED_ORIGINS, EMAIL_PROVIDER, APP_PUBLIC_URL | yes | yes |
| EMAIL_FROM, R2_ACCOUNT_ID/ACCESS_KEY_ID/SECRET_ACCESS_KEY/BUCKET/PUBLIC_BASE_URL/ENDPOINT | yes | commented |
| MFA_ENCRYPTION_KEY, AI_PROVIDER, KEEPALIVE_URL, KEEPALIVE_INTERVAL_MS | yes | **missing** |
| VITE_API_BASE_URL (frontend) | yes | yes (`frontend/.env.example`) |

## Verified good
- Cookie session HttpOnly; CSRF token memory-only, no auth tokens in localStorage (`auth.jsx:4-6`, `api.js:14-20`); `credentials:'include'` everywhere (`api.js:123`); CSRF header on mutations, `/public` exempt, one refresh+retry with same idempotency key (`api.js:91-98,152-162`); backend cookie `SameSite=None;Secure;HttpOnly` prod / `Lax` dev (`src/auth/session.js:48-85`); CSRF synchronizer + Origin check (`src/auth/csrf.js:5-56`).
- RequireAuth preserves destination; ErrorBoundary prevents blank app (`ui.jsx:142-168`); most pages have loading/empty/error states; `Field` gives implicit labels (`ui.jsx:63-70`); icons `aria-hidden` (`icons.jsx:14`); modal Escape + scroll-lock; variant/gallery `aria-pressed`; publish `role=switch` (`ShopProductItem.jsx:423-429`).
- Storefront: public no-auth, search debounce + pagination, variant/sold-out handling, per-shop cart persistence, checkout validation + payload idempotency + slip compression; central catalog duplicate-safe add (`ALREADY_ADDED`); image manager max-8/primary/reorder/delete, resize ≤1200px WebP/JPEG fallback, URL protocol validation.
- Orders: list pagination/load-more, fulfillment vs payment labels separated, COD wording correct, owner-only refunds. Assistant honestly discloses deterministic/no-provider + medical disclaimer (`Assistant.jsx:66-70,236-238`).
- i18n literal coverage 425/425; language persists, `document.lang` updates. Mobile bottom nav safe-area, responsive grids, `dvh` sheets. Money as integer minor units with tests; slug handles Burmese-only names.
- CI workflow file well-scoped if pushed; migration manifest lists all 17 migrations; docs honestly disclose email/monitoring/backup/free-tier blockers in places; no mock product/customer/order data found in frontend.
