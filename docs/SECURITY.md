# COSMATIC — Security Model

> Companion to `docs/DATABASE-SECURITY.md` (approved DB/RLS design,
> 2026-12-12) and `docs/reviews/MASTER-AUDIT.md` (verified baseline +
> findings). Where the older doc says "Firebase Auth", this document
> and the Master Implementation Spec supersede it: authentication is
> becoming first-party (Express + PostgreSQL), Firebase is removed.
> Items marked **planned** are agreed contracts being implemented by
> parallel workstreams — not yet claims about the live system.

## Assets and trust boundaries

- Tenant business data (products, prices, stock, customers, orders,
  payments, finance) — a shop must never read/modify another shop's.
- Customer PII (name, phone, address, payment-slip images).
- Account credentials, session/CSRF secrets, verification/reset
  tokens.
- Platform-admin capability (catalog, shops, plans, subscriptions).
- Money integrity (minor-unit amounts, allocations, refunds, stock).
- Secrets: `DATABASE_URL`, `DATABASE_MIGRATION_URL`, email/R2/AI
  provider keys (when configured). Never in source, frontend bundle,
  Git history, screenshots or logs. Frontend `VITE_*` values are
  public configuration only.

Boundaries: browser → Express API (HTTPS) → Neon PostgreSQL (RLS) →
(optional) R2 / email / AI providers. The frontend never connects to
Neon directly and never holds DB or provider secrets. Public
storefront endpoints are unauthenticated by design and are treated
as hostile input.

## Authentication (planned first-party; legacy Firebase at baseline)

Owner decisions (2026-12-19): open self-registration; no email
provider yet (production verification/reset delivery blocked);
cross-site cookie `SameSite=None; Secure; HttpOnly` + CSRF + Origin;
existing owner (Bernard / Moon) migrates via email attach +
password-setup token, preserving internal user id and memberships.

- Passwords: Argon2id, maintained `argon2` package, parameters
  benchmarked/documented in code; policy 12–128 chars, no arbitrary
  composition rules. Never plaintext, never reversible encryption,
  never logged. Unknown-email login performs a dummy-hash verify so
  timing/response do not enumerate accounts; login and
  forgot-password responses are generic.
- Sessions: opaque `crypto.randomBytes(32)` secret, SHA-256 hash
  stored in `user_sessions` (with CSRF-token hash, expiry,
  `last_seen_at`, revoked-at, bounded user-agent; no IP column in v1
  for privacy). Cookie `cosmatic_session`, `HttpOnly`, `Secure` in
  production, `SameSite=None` (frontend
  `cosmatic-web.onrender.com` and API `cosmatic-api.onrender.com`
  are cross-site), `Path=/`, no `Domain`, expiry ≤ DB session
  expiry, cleared with matching attributes on logout. No bearer
  tokens in `localStorage`/`sessionStorage` (cart/language prefs
  only). Rotate session id after login, privilege and sensitive
  account changes; idle + absolute expiry; revoke on logout,
  password reset/change (other sessions), suspension/deletion.
- Verification/reset tokens: single-use, expiring, hashed at rest,
  purpose-bound (`email_verification` / `password_reset`), consumed
  transactionally, superseded when a new token is issued. Never
  exposed in production API responses or logs. Dev mail sink/logger
  only outside production; production without an email provider
  fails safe (no silent auto-verify).
- Account status: `active` / `suspended` / `deleted`; non-active
  users cannot authenticate or use existing sessions. Unverified
  accounts cannot create shops or perform privileged actions.
- Rate limiting/abuse: shared (PostgreSQL-backed) limiter planned
  for register/login/verify/reset and public checkout/assistant;
  baseline public limiter is in-memory single-process only and must
  not be described as distributed protection. Login hashing cost on
  a small instance needs bounded concurrency.
- Dev/mock auth, if any, must be impossible to enable in production
  and must not bypass tenant authorization. Baseline
  `VITE_DEV_AUTH_TOKEN` mode and Firebase paths are removed by the
  migration; final grep gate: no runtime
  `firebase|FIREBASE_|verifyIdToken|Bearer` outside historical docs
  and legacy-identity test data.
- Platform admins: explicitly provisioned in `platform_admins`,
  never via public registration or a client-supplied role; distinct
  authorization policy; **MFA (TOTP or equivalent) required before
  production launch** (not implemented at baseline); no shared admin
  account; every privileged action audited; no hidden impersonation.

## CSRF, CORS and Origin

Because the session cookie is `SameSite=None`, it rides cross-site
requests, so CSRF defence is load-bearing:

- Synchronizer token: server issues CSRF token (login/register/me/
  `GET /auth/csrf`), frontend sends `X-CSRF-Token` on every
  state-changing request; server compares hashes (constant-time
  where applicable). Missing/invalid → reject.
- Origin validation: state-changing browser requests must carry an
  `Origin` exactly in `CORS_ALLOWED_ORIGINS`. CORS itself is exact-
  origin reflection with `Access-Control-Allow-Credentials: true`,
  allowed headers incl. `Content-Type`, `Idempotency-Key`,
  `X-CSRF-Token`; never `*` with credentials. CORS is not CSRF
  protection and not authorization.
- Public storefront POSTs have no session authority: handlers must
  ignore any session cookie sent by a logged-in owner's browser, and
  rely on rate limits + validation + tenant scoping instead.
- Revisit same-site topology (custom domain `app.`/`api.` or
  same-origin proxy → `SameSite=Lax`) before public launch; Safari /
  third-party-cookie restrictions are the known risk of the current
  cross-site choice and must be tested on real browsers.

## Authorization and tenant isolation

Three layers, none trusted alone (DATABASE-SECURITY.md):

1. **Application**: session → internal `users.id`; active
   `shop_members` check (OWNER/MANAGER) inside the tenant
   transaction for every shop operation; active `platform_admins`
   check for platform routes; subscription read-only/limit gates;
   OWNER-only: refunds, storefront settings (planned: member
   management). Non-member → non-disclosing `404`. Never trust
   client-supplied `shop_id`/`tenant_id`/role/admin flags — the path
   shop id only selects the resource, membership proves access.
2. **PostgreSQL RLS**: ENABLE + FORCE RLS on all 37 baseline tables;
   transaction-local context (`app.shop_id`, `app.user_id`,
   `app.is_platform_admin` via `set_config(..., true)`) set in the
   same transaction as the queries, together with
   `SET LOCAL ROLE cosmatic_app` (NOBYPASSRLS). Missing context
   denies (NULLIF fail-closed pattern). Session-global tenant
   settings are forbidden with pooled connections. Platform context
   is used only by trusted server flows (identity/session lookup,
   slug resolution, my-shops list, platform admin, idempotency
   claim) and must be re-established in full after any rollback —
   baseline bug: first-login retry re-set only the platform flag and
   lost the restricted role (audit P0, fix planned with regression
   test). New auth tables (`user_sessions`, `auth_tokens`) are
   platform-only RLS like `user_identities`.
3. **Constraints**: composite tenant-aware FKs `(shop_id, parent_id)`,
   XOR central/custom checks, unique/partial-unique (one active
   OWNER, one active subscription, slug, SKU), CHECKs on status/
   money/quantities, triggers (central-variant parent, price
   currency = shop currency, finance direction). Append-only tables
   (`inventory_movements`, `price_history`, `order_status_history`,
   `audit_logs`) get INSERT+SELECT grants only for the app role;
   corrections are reversal records.

DB roles: `cosmatic_app` (runtime, RLS-bound, not owner/superuser/
BYPASSRLS), `cosmatic_migrator` (DDL/migrations only, direct
connection), `cosmatic_readonly` (SELECT, RLS-bound). Runtime pool
may connect as the Neon owner only because each transaction drops to
`cosmatic_app` via `SET LOCAL ROLE`; the connecting user must be a
member of that role and this must be verified per environment.
Direct-SQL tests under the restricted role, two-tenant isolation,
pool-reuse context-leak and rollback-retry tests are release gates;
PGlite tests alone do not prove Neon pooled behaviour.

## Data and money integrity

- UUID PKs, `timestamptz` UTC, ISO 4217 currencies, integer minor
  units only; MMK exponent 2 (do not change silently). One currency
  per shop, immutable after creation except audited platform
  correction before financial activity.
- No floating-point money arithmetic. Baseline converts `bigint`
  minor units to JS `Number` in several services/routes without
  safe-integer checks (latent risk, audit P1): planned boundary
  validation/BigInt totals and a documented API safe range.
- Order items snapshot name/variant/SKU/unit price; totals computed
  server-side; multi-row order/payment/inventory operations are
  transactional with row locks/atomic updates (stock deduction,
  allocation/refund caps, idempotency claim). Negative stock
  disallowed. Public-order reservation expiry (planned): 48h
  transfer / 7d COD, release idempotent and race-safe against
  confirm/cancel.
- Idempotency keys are persisted, scoped (shop+user+operation;
  planned public scope shop+operation), request-hash checked,
  replay/conflict semantics, transactionally tied to the result.
  Baseline: owner order-create + payment-allocate only, optional;
  public checkout has none (audit P0).

## Input, output and application hardening

- Zod validation on params/query/body; explicit field mapping (no
  mass assignment); parameterized SQL only; pagination caps;
  request-size limits (4 MB JSON for slip interim); `x-powered-by`
  disabled; `trust proxy: 1` for per-IP limiting behind Render.
- Planned/owed: security headers, request IDs + structured
  secret-safe logs, timeouts, readiness endpoint, dependency
  vulnerability review in CI, API versioning plan. Error responses
  never leak SQL, stack traces, tokens or config; unknown errors are
  generic `500 INTERNAL` (server-side log must still avoid secrets/
  PII).
- Never log passwords, raw session/reset/verification tokens,
  cookies, authorization headers, full payment slips, or customer
  PII beyond necessity. Audit payloads reject secret-like keys
  recursively; audit records still must minimise PII (baseline
  includes customer name and shop payment phone numbers in some
  payloads — audit finding).
- File uploads (planned R2; interim base64 slip): server-side
  authorization against owning shop/resource, server-generated
  object keys, MIME + file-signature + size (+ image dimension)
  validation, private objects with short-lived signed URLs, no
  public bucket, no path traversal, deletion/retention + orphan
  cleanup defined. Baseline slip check is regex MIME + 2 MB decoded
  cap only, stored in PostgreSQL text — interim by owner decision
  (R2 unconfigured), not the target design. Slip images are returned
  only in owner-shop order detail (baseline: any member incl.
  MANAGER — review whether OWNER-only is required).
- Public storefront deliberately exposes shop payment account
  name/phone for manual transfer checkout; owners must understand
  this is public. Recorded payments (cash/KBZPay/WavePay/CB Pay/bank
  transfer) are records only — never claim gateway verification.
  Customer payments and SaaS subscription payments are separate.
- AI assistant: deterministic DB-grounded fallback is current
  behaviour; runtime provider disabled by owner decision, DeepSeek
  never runtime. Future provider use needs tenant-scoped grounding,
  quotas, prompt-injection/output validation, human-confirmed
  consequential actions, minimal PII (see `docs/API.md`).

## Threat model (summary)

| Threat | Primary controls | Residual / planned |
|---|---|---|
| Cross-tenant data access (guessed IDs, altered params/body, nested relations, exports) | Membership check + RLS + composite FKs; non-member 404; two-tenant tests | Export endpoints don't exist yet — must inherit tenant scope; pool-leak + direct-SQL RLS tests on Neon still owed |
| Credential stuffing / brute force / enumeration | Argon2id, generic errors + dummy verify, planned shared rate limits | Email provider absent; MFA only for platform admins (planned); login-hash DoS on small instance |
| Session theft / fixation / replay | HttpOnly Secure cookie, hashed server-side sessions, rotation, revocation, expiry | Cross-site cookie + Safari restrictions; XSS would still ride the session (CSRF token is readable by design) — keep CSP/headers work on the list |
| CSRF (cross-site cookie) | Synchronizer token + Origin allowlist + exact CORS | Must cover **every** mutation incl. auth endpoints; public endpoints ignore session identity |
| Privilege escalation (manager→owner, owner→platform admin) | Server-side role checks, `platform_admins` table, one-active-OWNER constraint | Member/platform management APIs planned — permission matrix tests required; admin MFA owed |
| Public checkout abuse (double-submit, stock locking, fake slips, scraping) | Rate limits, DB prices/stock locks, slip required for transfer, audit with NULL actor | Idempotency, past-due rejection, reservation expiry, slip signature/R2, shared limiter all planned |
| Money/stock race conditions | Transactions, `FOR UPDATE` locks, caps, append-only ledger, reversals | Real-Postgres concurrency tests owed (PGlite is single-connection); safe-integer money boundary owed |
| Secret/PII leakage (logs, errors, audit, AI prompts, slips) | Secret-key audit rejection, generic errors, slip only in detail, grounded assistant | Audit PII minimisation, structured-log redaction, R2 private storage, AI provider rules if enabled |
| Supply chain / dependency risk | Lockfiles committed, minimal deps, JS ESM only | CI + dependency audit planned (workflow push constraint — see DEPLOYMENT); argon2 native prebuild must be verified on Render |
| Availability / data loss (free-tier sleep, bandwidth, DB loss) | Keep-alive ping (owner-requested), Neon backups (unverified), additive migrations | Backup **restore drill**, staging, monitoring/alerts, RPO/RTO verification all owed; free tier is not a production guarantee |

## Incident response and rotation (minimum runbook)

1. Contain: revoke sessions (per user / all), suspend user/shop,
   disable platform admin, rotate the affected secret in the
   provider + Render env (never in chat/Git), redeploy.
2. Preserve evidence: audit logs, system events, provider logs;
   do not edit append-only records.
3. Assess tenant/PII exposure from audit + DB queries under
   platform context; notify owner before any external disclosure.
4. Recover: restore from verified Neon backup/branch if data is
   corrupted (see `docs/DEPLOYMENT.md` rollback/backup); re-run
   tenant-isolation and auth smoke tests.
5. Post-incident: record timeline, root cause, and a regression
   test or control for each gap. Credential rotation for DB roles,
   R2, email and AI providers must be documented per provider once
   configured; Firebase credentials are retired after cutover
   verification, not before.
