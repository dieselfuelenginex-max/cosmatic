# COSMATIC Master Implementation — Report (2026-12-19, local only)

Baseline: `b16c8ed` (Phase 2A). No production migration, deploy, push, or
secret change was performed. Migrations 0014–0016 are local files only,
pending owner approval + backup before Neon apply.

## Implemented

### Auth (Firebase removed)
- Migration `0014_first_party_auth.sql`: users.email/password_hash/
  email_verified_at/password_changed_at, unique lower(email),
  `user_sessions`, `auth_tokens`, `rate_limit_buckets`, RLS platform-only,
  readonly role narrowed (no password_hash/session hashes).
- Argon2id (`argon2@0.45.3`, m=19456KiB t=2 p=1; scrypt N=32768 r=8 p=1
  runtime fallback). Opaque sessions (32B random, SHA-256 stored, idle
  7d/absolute 30d, rotation, revocation). Cookie `cosmatic_session`
  HttpOnly; prod SameSite=None;Secure, dev Lax. CSRF synchronizer
  (HMAC of session secret, DB hash-checked) + Origin allowlist.
- Endpoints: register/login/logout/me/csrf/verify-email/
  resend-verification/forgot-password/reset-password/change-password/
  sessions list+revoke/profile. Open registration; login unverified
  allowed; shop creation requires verified email only in production.
- Email: provider-neutral adapter + dev mail sink; **production delivery
  blocked** (no provider), tokens never logged in prod, never fake-verified.
- Legacy `user_identities` retained; Bernard/Moon preserved via
  reset-token password setup (same internal user id, tested).
- PG-backed rate limits (login/register/forgot/resend/verify/reset/change).
- RLS rollback-retry role restoration fixed via shared establishContext.
- Frontend cookie auth, CSRF-aware API client, register/forgot/reset/
  verify/account/sessions UI. `firebase` + `firebase-admin` removed from
  package.json/lockfiles; runtime grep clean (historical docs only).

### Hardening
- Migration `0015_hardening.sql`: orders.payment_status + reserved_until
  + slip storage key, conservative backfill (COD pending → confirmed +
  cod_pending + 7d; transfer pending → pending_verification + 48h).
- Public checkout idempotency (shop+key scope, request hash, replay,
  409 conflict, concurrent-safe in one transaction); frontend
  per-attempt key reused on retry.
- Subscription policy: past_due/suspended/expired/none reject new public
  orders (403), browsing allowed.
- Reservation expiry release service + owner endpoint
  `POST /shops/:shopId/orders/release-expired` (idempotent, restock once;
  no scheduler yet).
- Money safe-integer guards (BigInt math, VALIDATION on overflow).
- Assistant variant-level stock; AiProvider interface disabled +
  deterministic rule-based fallback; no DeepSeek runtime.
- Slip magic-byte validation ≤2MB; storage adapter fail-safe —
  **R2 unconfigured, validated base64 remains in Postgres (blocker)**.
- PG rate limiter for public orders (20/10m) + assistant (60/10m).

### Members / platform / extras
- Migration `0016_members_platform.sql`: shop_invites (hashed token),
  platform MFA columns, shop_ai_settings, audit indexes, RLS.
- Members invite/accept/role/remove, plan manager limit, one-owner
  invariant, permission matrix. Invite email delivery blocked (token
  returned only non-production).
- Platform admin API+UI: overview, shops status, catalog CRUD/archive,
  plans edit (no invented values), subscriptions change/extend/suspend
  (suspend→past_due), invoices + manual payments, audit search, system
  events, admin provision/revoke, TOTP MFA enroll/verify/challenge
  (RFC 6238; prod enrollment requires MFA_ENCRYPTION_KEY; destructive
  actions require MFA when enabled).
- Customer addresses CRUD, finance report, subscription invoices,
  AI settings/usage (provider disabled state honest).
- Frontend: Members, Platform, Account pages; customers addresses;
  finance report; subscription invoices; AI settings; orders
  payment_status vs fulfillment split (COD not slip verification);
  EN/MM i18n for new strings.

### Docs/CI
- docs/reviews/MASTER-AUDIT.md (traceability + checklist),
  docs/API.md, docs/SECURITY.md, docs/DEPLOYMENT.md, README rewrite,
  .github/workflows/ci.yml (backend+frontend tests/build, manifest
  check; **not pushed — GitHub App cannot push workflows**).

## Tests actually run (2026-12-19, this machine)
- Backend `npm test`: **201/201 pass, 12 files** (auth 23, hardening 16,
  members-platform 25, phase2a 22, existing suites).
- Frontend `npm test`: **38/38 pass, 6 files**. `npm run build`: pass
  (JS 489.83 kB / gzip 134.07 kB).
- Migration manifest regenerated (16 migrations).
- Not run: live Neon migration, staging, E2E browser, CI green run,
  real email/R2/AI provider, Render deploy of this code.

## Blockers / owner decisions pending
1. Email provider (verification/reset/invite delivery in production).
2. R2 credentials (private slip storage; base64 interim).
3. AI provider selection (disabled; deterministic fallback live).
4. MFA_ENCRYPTION_KEY + platform admin provisioning/MFA enrollment.
5. Bernard email assignment + password setup at cutover (lockout risk).
6. Production migration 0014–0016 + deploy approval, backup/restore
   drill, staging verification, CI workflow push via browser.
7. Reservation expiry scheduler (endpoint exists; cron not wired).
8. Argon2 native module on Render free — verify at staging; scrypt
   fallback exists if it cannot load.

## Rollback
Code: revert to b16c8ed (Firebase auth). DB: migrations are additive;
0014–0016 can remain unused if code reverts, except orders.payment_status
backfill changed legacy COD status pending_verification→confirmed
(documented in 0015; reversible by targeted UPDATE if ever applied).
