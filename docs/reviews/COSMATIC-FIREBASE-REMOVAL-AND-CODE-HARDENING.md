# COSMATIC — Firebase Removal & Production-Grade Authentication / Code Hardening Plan

**Document ID:** COSMATIC-ENG-AUTH-MIGRATION-001  
**Target repository:** `dieselfuelenginex-max/cosmatic`  
**Target branch:** `main` (work must be performed on a new feature branch)  
**Prepared:** 2026-12-19  
**Status:** Implementation brief — requires repository-owner approval before code changes  
**Audience:** Muse App coding agent / professional full-stack engineer  
**Language:** Implementation identifiers and code in English; explanations and progress reports may be in Burmese.

---

## 0. Mission

Refactor the existing COSMATIC application so that Firebase Authentication is completely removed from the production runtime and replaced with first-party authentication owned by the COSMATIC backend and PostgreSQL.

At the same time, fix the confirmed high-priority code and security issues from the latest static repository review. Preserve the existing product scope and architecture. Do not rewrite the application or introduce unrelated features.

This is an engineering task, not a UI-only task. It includes database design, migrations, backend services, API contracts, frontend integration, security controls, automated tests, documentation, and deployment-readiness checks.

### Success criteria

1. No Firebase SDK or Firebase Admin dependency is required to build, test, or run COSMATIC.
2. Authentication is handled by Express and PostgreSQL.
3. Passwords are never stored in plaintext or reversibly encrypted.
4. Browser sessions use secure cookies; session secrets are never stored in browser local storage.
5. Every authenticated request resolves to an internal COSMATIC `users.id`.
6. Tenant membership, subscription checks, PostgreSQL RLS, and transaction-scoped tenant context remain enforced.
7. Existing business functionality continues to work.
8. All new security-critical behavior has automated regression tests.
9. Existing test suites and production builds pass.
10. No production database migration, deployment, or secret change is performed without explicit owner approval.

---

## 1. Verified repository baseline

The following paths were inspected on the repository's `main` branch while preparing this brief:

| Area | Current path | Observed implementation |
|---|---|---|
| Backend token verifier | `src/auth/verifier.js` | `createFirebaseVerifier()` lazily imports Firebase Admin and verifies Firebase ID tokens. |
| Request context | `src/api/context.js` | Reads Bearer token, resolves Firebase UID through `user_identities.provider = 'firebase'`, and provisions first-login users. |
| Frontend auth | `frontend/src/lib/auth.jsx` | Supports Firebase, a development-token mode, or no-auth mode. |
| Login UI | `frontend/src/pages/Login.jsx` | Email/password form currently calls Firebase sign-in/register functions. |
| API client | `frontend/src/lib/api.js` | Adds a Bearer token from a token provider. |
| Auth/tenancy schema | `migrations/0002_db02_auth_tenancy.sql` | Has `users`, `user_identities`, `shops`, `shop_members`, and `platform_admins`; no password or session tables. |
| Backend dependencies | `package.json` | Includes `firebase-admin`. |
| Frontend dependencies | `frontend/package.json` | Includes `firebase`. |
| Environment template | `.env.example` | Contains Firebase service-account variables. |

Important existing design constraints:

- JavaScript ES Modules only. Do not introduce TypeScript.
- Frontend: React + Vite.
- Backend: Node.js + Express.
- Database: Neon PostgreSQL.
- ORM/tooling: Drizzle ORM and existing SQL migration conventions.
- Validation: Zod.
- Tests: Vitest and existing test utilities.
- Multi-tenant isolation is mandatory.
- Keep the existing central product catalog and shop-specific product extension.
- Keep current currency rules: ISO 4217 and integer minor units.
- Customer payment records are separate from COSMATIC SaaS subscription billing.
- DeepSeek is a development-time coding assistant only; never add it to production runtime.
- Do not change unrelated product scope, pricing tiers, or business rules.

**Important:** The repository was reviewed statically. This document does not claim that the current code or database has been executed in a live environment.

---

## 2. Architecture decision

### 2.1 Adopt first-party server-side sessions

Use this architecture:

```text
React Browser
  |
  | HTTPS
  | HttpOnly + Secure + SameSite session cookie
  | CSRF token for state-changing requests
  v
Express API
  |
  +--> Authentication Service
  |      - register
  |      - login
  |      - logout
  |      - current session / me
  |      - password change
  |      - password reset
  |
  +--> Session Service
  |      - random opaque session token
  |      - SHA-256 token hash stored in PostgreSQL
  |      - expiry / revoke / rotate
  |
  +--> User / Authorization / Tenant Context
  |      - internal users.id
  |      - shop_members authorization
  |      - platform_admins authorization
  |      - subscription policy
  |      - RLS transaction context
  |
  v
Neon PostgreSQL
  - users
  - user_identities (legacy identity records retained during migration)
  - user_sessions
  - password reset / email verification token records
  - existing tenant and business tables
```

### 2.2 Why opaque database-backed sessions

Use a cryptographically random session secret generated by Node's `crypto.randomBytes(32)`. Return the raw secret only as a secure browser cookie. Store only a SHA-256 hash of the secret in PostgreSQL.

Do not use a self-contained JWT as the default browser session mechanism. Server-side sessions make logout, revocation, password-reset invalidation, and account suspension straightforward.

### 2.3 Password hashing

Use Argon2id with a maintained Node.js package (`argon2` is the preferred initial choice).

Requirements:

- Hash passwords with Argon2id.
- Use library-supported secure defaults; document the chosen memory/time/parallelism parameters.
- Never log passwords, password hashes, reset tokens, verification tokens, or raw session tokens.
- Never compare passwords manually or use plain SHA-256 for password hashing.
- Enforce a reasonable password length policy: minimum 12 characters, maximum 128 characters.
- Do not impose arbitrary composition rules that encourage weak predictable passwords.
- Validate input on the server with Zod.
- Use generic login errors that do not reveal whether an email address exists.

### 2.4 Cookie and CSRF policy

Production cookie requirements:

- `HttpOnly: true`
- `Secure: true` in production
- `SameSite: Lax` by default; use `Strict` only if the actual navigation and deployment model supports it.
- Narrow cookie `Path`, normally `/`.
- Set `Domain` only when required by the verified deployment topology; do not guess.
- Cookie expiry must not exceed the database session expiry.
- Clear the cookie with matching attributes during logout.

CSRF:

- Do not assume `SameSite` alone is a complete CSRF defense.
- Implement a synchronizer-token or equivalent robust CSRF defense for state-changing authenticated browser requests.
- Provide a CSRF-token endpoint or include a token in the authenticated session response.
- Validate the token on POST, PUT, PATCH, and DELETE requests.
- Validate `Origin` against the configured exact allowlist for browser state-changing requests.
- Keep CORS credentials restricted to exact trusted origins. Never use `Access-Control-Allow-Origin: *` with credentials.
- Ensure the frontend API client sends `credentials: 'include'`.

Development may use HTTP cookies only when `NODE_ENV=development`; production must fail closed if secure cookie configuration is invalid.

---

## 3. Database changes

Create a new additive migration. Do not edit historical migrations that may already have been applied.

Suggested filename: `migrations/0014_first_party_auth.sql` (confirm the next unused migration number before creating it).

### 3.1 Extend `users`

Add fields only after checking current schema and naming conventions:

- `email` — normalized lowercase email address; nullable only if required for legacy records during transition.
- `email_verified_at timestamptz` — nullable until verified.
- `password_hash` — nullable for legacy accounts that have not completed password setup.
- Optional `password_changed_at timestamptz`.
- Preserve existing `id`, `display_name`, `status`, timestamps, and foreign-key relationships.

Add a unique index on normalized email. Ensure case-insensitive uniqueness. Decide and document whether `citext` is already enabled; otherwise use a unique index on `lower(email)`.

Do not silently assign email addresses to existing users.

### 3.2 Add `user_sessions`

Suggested columns:

- `id uuid primary key default gen_random_uuid()`
- `user_id uuid not null references users(id) on delete cascade`
- `token_hash text not null unique`
- `csrf_token_hash text not null`
- `created_at timestamptz not null default now()`
- `last_seen_at timestamptz not null default now()`
- `expires_at timestamptz not null`
- `revoked_at timestamptz`
- Optional bounded metadata: `user_agent` and an appropriately minimized IP field, subject to privacy review.

Indexes:

- `user_id`
- `expires_at`
- Unique `token_hash`

Never store the raw cookie token or raw CSRF token.

### 3.3 Add verification and password-reset token storage

Use a shared token table or separate tables, whichever better matches existing conventions. Token requirements:

- Store only a cryptographic hash of each one-time token.
- Bind token to a user and purpose (`email_verification` or `password_reset`).
- Include expiry, consumed timestamp, and creation timestamp.
- Enforce one-time use transactionally.
- Revoke or consume old tokens when a new token is issued.
- Do not expose whether a user exists in password-reset responses.

### 3.4 RLS and database privileges

Review all existing RLS policies and grants before adding tables.

- `user_sessions` must not be publicly readable.
- Session lookup and mutation must happen only through trusted backend code using the restricted application database role.
- Add explicit grants and RLS policies consistent with the existing security model.
- Do not grant broad table access to the frontend (the frontend must never connect directly to Neon).
- Do not weaken `cosmatic_app` or tenant isolation.
- Use platform context only for narrowly scoped identity/session operations where required.
- All tenant-scoped work must continue to run through the existing transaction-scoped tenant context.
- Test behavior using the actual restricted database role, not only the migration owner.

---

## 4. Backend implementation

Inspect current code before changing it. Follow existing module style and error conventions.

### 4.1 New modules

Create small, single-responsibility modules as appropriate:

```text
src/
  auth/
    password.js          # Argon2id hash and verify
    session.js           # create, resolve, rotate, revoke sessions
    csrf.js              # CSRF token generation and verification
    email-service.js     # provider-neutral email interface
    auth-service.js      # register, login, logout, password operations
  api/
    auth-routes.js       # or mount auth routes using existing route conventions
    context.js           # updated authentication middleware
```

Do not create all files blindly. First inspect `src/app.js`, `src/index.js`, existing router conventions, and tests. Reuse existing architecture where appropriate.

### 4.2 Required endpoints

Implement and document the exact API contract:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/register` | Create a new account with email/password; issue verification workflow. |
| POST | `/auth/login` | Verify credentials and create a session. |
| POST | `/auth/logout` | Revoke current session and clear cookie. |
| GET | `/auth/me` | Return the current internal user and safe account state. |
| GET | `/auth/csrf` | Return or initialize the CSRF token for browser requests. |
| POST | `/auth/verify-email` | Consume one-time email verification token. |
| POST | `/auth/forgot-password` | Always return a generic accepted response. |
| POST | `/auth/reset-password` | Consume a one-time reset token and update password. |
| POST | `/auth/change-password` | Verify current password, update hash, revoke other sessions. |

Do not expose password hashes, session hashes, raw tokens, internal authorization secrets, or unnecessary identity metadata in API responses.

### 4.3 Registration and email verification

- Normalize email before lookup and storage.
- Enforce unique email at database level; handle unique conflicts cleanly.
- Hash password before persistence.
- Create user and verification token transactionally.
- Do not allow unverified accounts to create shops or perform privileged operations.
- Define a provider-neutral `EmailService` interface.
- Do not invent or hardcode an email vendor. The actual provider is an owner/deployment decision.
- In development, a verification link may be emitted to a local development logger only; never log it in production.
- In production, fail safely if email delivery is not configured. Do not silently mark email as verified.
- If the current product requires invite-only onboarding, preserve that policy rather than enabling public registration without approval. Inspect current PRD and code before deciding.

### 4.4 Login and session lifecycle

- Use generic invalid-credentials errors.
- Rate-limit login, registration, verification, and password-reset endpoints.
- Create a fresh random session token after successful login.
- Store only token hashes.
- Rotate session identifiers after authentication and privilege changes.
- Set cookie only after the database transaction succeeds.
- `GET /auth/me` must resolve the session from the cookie and return only safe user data.
- Logout must revoke the current session in the database and clear the cookie.
- Password reset and password change must revoke all other active sessions.
- Suspended or deleted users must not receive a valid session.
- Expired and revoked sessions must fail closed.
- Add bounded cleanup for expired session/token rows; cleanup must not be required for security correctness.

### 4.5 Update request authentication

Replace Bearer/Firebase token verification with cookie-backed session resolution.

- Remove `createFirebaseVerifier` usage.
- Remove Firebase UID lookup as the runtime identity mechanism.
- Resolve the internal `users.id` from the session's `user_id`.
- Keep `req.user` in a stable internal shape expected by existing route handlers.
- Preserve current `API_PREFIXES` or replace with a clearer route policy after checking every protected route.
- Public storefront routes must remain public as currently intended.
- Shop and platform routes must remain protected.
- A missing, invalid, expired, or revoked session must return 401.
- A valid session for a suspended/deleted user must be rejected.
- Never accept a user ID, tenant ID, shop ID, role, or platform-admin flag supplied by the browser as proof of authorization.

### 4.6 Preserve tenant and platform authorization

The session proves identity only. It does not prove shop membership or platform-admin status.

- Continue to verify active `shop_members` membership inside the tenant transaction.
- Continue to verify `platform_admins` from the database for platform routes.
- Continue to apply subscription write restrictions.
- Continue to run all tenant queries through `withTenantContext`.
- Never trust a `tenant_id` supplied by the frontend.
- Never infer a user's role from a frontend claim.
- Preserve 404 behavior where it prevents leaking shop existence to non-members.
- Keep platform-admin cross-tenant access behind the existing explicit platform context and audit controls.

---

## 5. Frontend implementation

### 5.1 Replace `frontend/src/lib/auth.jsx`

Remove Firebase imports and dynamic imports.

New `AuthProvider` should:

- Initialize by calling `/auth/me`.
- Expose `user`, `ready`, `signIn`, `register`, `signOut`, and `refreshUser`.
- Use cookie-based requests; do not read or store session secrets.
- Handle 401 by clearing the in-memory user state.
- Avoid treating a network error as a successful login.
- Avoid development-token bypasses in production.
- Never use `localStorage` or `sessionStorage` for session tokens.

### 5.2 Update `frontend/src/lib/api.js`

- Set `credentials: 'include'` on browser API requests.
- Add CSRF token handling for state-changing requests.
- Obtain/refresh CSRF token using the agreed backend contract.
- Remove `Authorization: Bearer ...` token injection after all callers have been migrated.
- Preserve existing error envelope and Burmese error-message mapping.
- Preserve idempotency-key support.
- Ensure public storefront requests continue to work without authentication cookies.

### 5.3 Update `frontend/src/pages/Login.jsx`

- Keep the existing visual design and Burmese-first UX unless a security requirement demands a change.
- Keep email/password login and registration flows.
- Add clear email-verification and password-reset states.
- Do not expose internal auth errors or server stack traces.
- Disable submit buttons while requests are in progress.
- Prevent duplicate submissions.
- Ensure form labels, validation, and keyboard accessibility remain correct.

### 5.4 Remove frontend Firebase

Remove the Firebase dependency from `frontend/package.json` after all imports are removed. Regenerate the lockfile with the repository's package manager. Search the entire repository for `firebase`, `firebase-admin`, `FIREBASE_`, `VITE_FIREBASE_`, `verifyIdToken`, and Firebase-specific comments/configuration.

Do not delete historical migration records or legacy identity rows merely because Firebase runtime support is removed.

---

## 6. Firebase data migration and backward compatibility

This is a critical decision point.

Existing `users` may be linked to `user_identities.provider = 'firebase'`. The database does not currently contain a password hash in the inspected auth migration.

Before removing Firebase from any environment containing real users:

1. Determine whether production/staging Firebase users actually exist.
2. If they exist, perform an approved one-time export of user email and email-verification state from Firebase before disabling the project or deleting credentials.
3. Match exported records to internal users through the existing Firebase UID mapping.
4. Do not assume that `provider_uid` is an email address.
5. Do not create passwords on behalf of users.
6. Require a secure password-setup/reset flow for migrated users.
7. Preserve internal user IDs, shop memberships, orders, audit records, and all foreign-key relationships.
8. Keep legacy `user_identities` records for audit/traceability during the transition. Do not use them for new runtime authentication.
9. Provide a migration report with counts: matched, unmatched, duplicate email, missing email, and accounts requiring manual review.
10. Do not run the migration against production without explicit approval and a verified backup/restore plan.

If no real Firebase users exist, document that finding and use a clean migration path without inventing a data export.

Do not keep Firebase as a hidden fallback. The target production runtime must not depend on Firebase.

---

## 7. Additional confirmed code-hardening work

The latest static review identified the following issues. Fix them in separate, testable work packages. Re-open the current source before editing because line numbers and code may have changed.

### P0 — Public checkout idempotency

Observed area: `src/api/routes.js`, public `POST /public/shops/:slug/orders`; frontend API client already has optional idempotency-key support.

Required:

- Add server-side idempotency for public checkout.
- Scope keys by shop and operation; public customers may not have an authenticated user ID, so design a safe public scope (shop + key + operation).
- Store request hash and response status/body.
- Same key + same request must replay the original response.
- Same key + different request must return a conflict.
- Concurrent duplicate requests must not create duplicate orders or deduct inventory twice.
- Add a database uniqueness constraint and transaction-safe claim/replay behavior.
- Frontend checkout must generate one key per checkout attempt and reuse that same key for retries of the same payload.
- Do not generate a new key on every network retry.

### P0 — RLS role restoration after transaction rollback

Observed area: `src/api/context.js`, first-login unique-conflict retry path.

The current retry path rolls back and starts a new transaction, then sets the platform flag, but the restricted `SET LOCAL ROLE cosmatic_app` state may have been lost by rollback.

Required:

- Refactor the retry so every new transaction re-establishes the complete trusted transaction context, including restricted role and required transaction-local settings.
- Prefer a shared helper that cannot omit role, tenant, or platform settings.
- Never allow a retry query to execute accidentally under the connection owner's broader role.
- Add a regression test that simulates the unique-conflict race and asserts effective role/settings after retry.
- Test with the real restricted database role where possible.

### P1 — Subscription policy for public storefront orders

Observed area: public order handler in `src/api/routes.js`.

Required:

- Define the business policy before implementation: what should a shop with `past_due`, `expired`, `suspended`, or no subscription do with an incoming public order?
- Do not invent this policy. Present the owner with a concise decision if PRD/code does not specify it.
- Implement the approved behavior on the server, not only in the frontend.
- Test each relevant subscription state.
- Ensure public product browsing behavior is considered separately from order placement.

### P1 — Separate payment status from fulfillment/order status

Observed areas: `migrations/0013_phase2a_storefront.sql`, `src/services/orders.js`, `frontend/src/pages/Orders.jsx`, public order route.

Problem identified: `cod`, `kbzpay`, and `wavepay` public orders can all enter `pending_verification`, while the UI describes that state as transfer-slip verification.

Required:

- Model order fulfillment state separately from payment verification state.
- COD must not be displayed as a bank-transfer verification task.
- Transfer payments with a slip must support pending verification.
- Define allowed transitions and audit events.
- Use additive migration(s); do not rewrite historical migration files.
- Backfill existing records conservatively and document any ambiguous legacy states.
- Add service, API, and UI tests for COD and transfer flows.

### P1 — Public checkout stock reservation lifecycle

Observed area: `src/services/storefront.js` and order/inventory services.

Required:

- Review immediate stock deduction at public order placement.
- Prevent abandoned pending orders from locking stock indefinitely.
- Define an owner-approved reservation expiry policy.
- If implementing expiry, make release idempotent and transactional.
- Ensure cancellation, expiry, and confirmation cannot double-release or double-deduct inventory.
- Add concurrency and race-condition tests.

### P1 — Payment slip storage

Observed areas: `migrations/0013_phase2a_storefront.sql`, public order route, storefront service.

Problem identified: payment slip content may be stored as a base64 data URL in PostgreSQL.

Required:

- Prefer Cloudflare R2 object storage and store an object key/reference in PostgreSQL.
- Implement a provider-neutral storage boundary if appropriate.
- Validate file MIME type, actual file signature, size, and allowed image formats.
- Do not trust browser-supplied MIME type.
- Use private objects and short-lived signed upload/download access.
- Prevent public access to private payment slips.
- Do not log or expose raw file contents.
- Keep the existing R2 architecture decision; do not introduce a different vendor without approval.
- If R2 credentials are not configured, fail safely and document setup requirements; do not silently store unlimited base64 payloads in production.

### P1 — Shared rate limiting

Observed area: in-memory `Map`-based limiter used by public order/assistant endpoints.

Required:

- Replace process-local-only limits for security-sensitive endpoints with a shared, bounded implementation.
- Since PostgreSQL is already required, evaluate an atomic PostgreSQL-backed rate-limit bucket implementation for the initial deployment.
- Ensure concurrent requests cannot bypass the limit.
- Define bucket expiry and cleanup.
- Avoid unbounded memory growth.
- Apply stricter policies to login, registration, password reset, public checkout, and assistant endpoints.
- Do not claim distributed protection if the implementation is process-local.

### P1 — Money precision

Observed areas: `migrations/0005_db04_shop_catalog_pricing.sql`, `src/services/storefront.js`, and other price/total calculations.

Required:

- Audit every conversion from PostgreSQL `BIGINT` to JavaScript `Number`.
- Prevent unsafe integer calculations.
- Use `BigInt` internally or enforce and validate `Number.isSafeInteger` at all boundaries.
- Serialize API values safely (document whether integer minor units are returned as decimal strings or safe JSON numbers).
- Keep ISO 4217 minor-unit rules and do not use floating-point money arithmetic.
- Add tests near and above the JavaScript safe-integer boundary.

### P2 — Assistant variant stock consistency

Observed area: assistant product aggregation in `src/services/storefront.js`.

Required:

- Ensure displayed availability corresponds to the exact selected variant.
- Do not aggregate stock across variants if the UI returns one specific variant ID and implies that the aggregate quantity is purchasable for that variant.
- Keep server-side stock validation authoritative.
- Add multi-variant regression tests.

### P1 — Missing reproducible Phase 2A backend test evidence

The previous repository review found that the Phase 2A report refers to `tests/phase2a-storefront.test.js`, but that file was not present in the inspected `main` branch tree.

Required:

- Inspect current test files and report before making assumptions.
- Restore or replace missing tests with committed reproducible tests.
- Reconcile the Phase 2A report with the actual `main` branch.
- Do not claim tests passed unless they were executed and the output was observed.
- Add public checkout tests for idempotency, stock, COD/transfer payment states, subscription policy, and auth boundaries.

### P2 — CI

The previous review found no GitHub Actions workflow files in the inspected repository tree.

Required:

- Add a CI workflow for backend tests, frontend tests, frontend build, and migration/static checks.
- Use supported Node versions consistent with `package.json`.
- Do not put secrets in workflow YAML.
- Do not make CI run production migrations.
- Keep workflow permissions minimal.
- Ensure the workflow itself is committed and verify its run status if the environment permits.

---

## 8. Security and quality requirements

The implementation must satisfy all of the following:

### Authentication

- Passwords use Argon2id.
- Session tokens are cryptographically random and stored hashed.
- Cookies are HttpOnly and Secure in production.
- CSRF protection is active for state-changing browser requests.
- Login/reset/register endpoints are rate-limited.
- Generic login and password-reset responses prevent account enumeration.
- Session expiry and revocation are enforced server-side.
- Suspended/deleted users cannot authenticate.
- Password reset invalidates other sessions.
- No token or password secrets appear in logs.

### Authorization

- Authentication and authorization remain separate.
- Internal user ID comes from a verified database session.
- Shop membership is checked from the database on every protected shop request.
- Platform-admin status is checked from the database.
- No frontend-supplied role or tenant ID is trusted.
- Subscription policy is enforced server-side.
- RLS remains enabled and tested under the restricted role.

### Application engineering

- JavaScript ES Modules only.
- No TypeScript conversion.
- Use Zod for request validation.
- Use parameterized SQL.
- Use transactions for multi-step auth and checkout operations.
- Avoid duplicated auth logic across route handlers.
- Keep modules focused and testable.
- Use existing error response conventions.
- Add structured, secret-safe logs.
- Add no unrelated features.

### Operational safety

- Do not print `.env` secrets.
- Do not commit secrets or real user data.
- Do not run destructive SQL.
- Do not apply migrations to Neon production.
- Do not change deployment secrets or DNS.
- Do not deploy.
- Do not push directly to `main`.
- Do not merge a PR.
- Do not remove legacy identity records before the owner approves the migration and retention plan.

---

## 9. Required implementation sequence

Do not attempt a single large rewrite. Work in independently reviewable phases.

### Phase 0 — Re-inspect and plan (no code changes)

1. Fetch the latest `main` branch and record its exact commit SHA.
2. Inspect the complete current auth flow, app bootstrap, DB context, schema, migrations, tests, package files, and deployment configuration.
3. Search the full repository for Firebase references and all Bearer-token assumptions.
4. Inspect PRD and architecture documents for account onboarding and email-verification decisions.
5. Identify every frontend API caller and every protected backend route.
6. Produce a file-by-file change plan and migration/rollback plan.
7. Report unknowns and owner decisions before proceeding.

**Gate:** Do not begin implementation until the plan is coherent and no critical requirement is guessed.

### Phase 1 — First-party auth foundation

1. Add additive auth migration.
2. Implement Argon2id password module.
3. Implement database-backed opaque sessions.
4. Implement cookie and CSRF handling.
5. Implement auth service and endpoints.
6. Replace Firebase middleware in `src/api/context.js`.
7. Add backend unit/integration tests.
8. Verify RLS and restricted-role behavior.

**Gate:** All auth tests pass before frontend migration.

### Phase 2 — Frontend migration and Firebase removal

1. Replace `frontend/src/lib/auth.jsx`.
2. Update `frontend/src/lib/api.js` for cookie credentials and CSRF.
3. Update login/register/logout/current-user flows.
4. Add email verification and password-reset UI states.
5. Remove Firebase frontend package and all imports.
6. Remove `firebase-admin` backend package and all imports.
7. Remove Firebase environment variables from `.env.example`.
8. Update README and architecture/auth documentation.
9. Regenerate lockfiles.
10. Search the repository again to confirm no runtime Firebase dependency remains.

**Gate:** Frontend build and all frontend tests pass; no Firebase runtime references remain.

### Phase 3 — Existing user migration readiness

1. Determine whether any real Firebase users exist in each environment.
2. If yes, prepare and test an approved one-time export/import process.
3. Preserve internal user IDs and all business relationships.
4. Provide migration counts and exception report.
5. Do not run production migration without owner approval.

**Gate:** Owner reviews the user migration report and approves production handling.

### Phase 4 — High-priority code fixes

Implement separate changes for:
1. Public checkout idempotency.
2. RLS role restoration after rollback/retry.
3. Owner-approved subscription enforcement for public order placement.
4. Separate payment and fulfillment statuses.
5. Stock reservation expiry/release.
6. Payment slip R2 storage.
7. Shared rate limiting.
8. Money precision.
9. Assistant variant stock consistency.
10. Reproducible Phase 2A tests and CI.

Each change must include tests and a short engineering note.

### Phase 5 — Staging verification

Only after explicit owner approval:

1. Create/verify a staging environment.
2. Verify Neon backup/restore and migration process.
3. Apply migrations to staging only.
4. Test registration, verification, login, logout, expiry, revocation, password reset, and session rotation.
5. Test tenant isolation using at least two independent users and shops.
6. Test platform-admin access boundaries.
7. Test RLS using the restricted application role.
8. Test public checkout, idempotency, payment states, stock concurrency, and subscription policy.
9. Test R2 upload and private access.
10. Run all backend/frontend tests and builds.
11. Record evidence and unresolved issues.

**Gate:** No production launch recommendation until staging evidence is complete.

---

## 10. Required tests

At minimum, add tests for:

### Authentication tests

- Successful registration.
- Duplicate normalized email rejection.
- Invalid email/password validation.
- Password is hashed and never stored in plaintext.
- Correct password succeeds.
- Incorrect password returns generic 401.
- Unknown email and wrong password return equivalent public error behavior.
- Unverified account restrictions.
- Email verification token is one-time and expires.
- Password-reset response does not reveal whether an account exists.
- Password-reset token is one-time and expires.
- Password reset revokes other sessions.
- Successful login creates a session cookie.
- Raw session token is not stored in the database.
- Expired session is rejected.
- Revoked session is rejected.
- Logout revokes session and clears cookie.
- Suspended/deleted user cannot authenticate.
- CSRF missing/invalid token is rejected.
- Invalid Origin is rejected for state-changing browser requests.
- Login and reset rate limits work across application instances when using the shared implementation.

### Authorization and tenant tests

- User A cannot access User B's shop.
- User cannot change tenant by editing request body/query/header.
- Shop membership is checked from DB.
- Removed/invited membership is rejected.
- Platform admin requires an active `platform_admins` record.
- Platform context does not leak into tenant context.
- Rollback/retry restores restricted database role and all transaction-local settings.
- RLS tests run using the restricted application role.

### Existing feature regression tests

- Shop creation and listing.
- Product/catalog operations.
- Inventory operations.
- Order creation and transitions.
- Customer/payment records.
- Subscription read-only behavior.
- Public storefront browsing.
- Public checkout.
- Public checkout idempotency and concurrent retry.
- COD vs transfer payment behavior.
- Stock release and expiry.
- Money precision.
- Assistant variant stock consistency.

---

## 11. Documentation updates

Update the relevant existing documentation rather than creating conflicting architecture documents.

Required documentation:

- Authentication architecture and threat model.
- API endpoint contract.
- Database migration and RLS policy notes.
- Environment variables.
- Local development setup.
- Email provider configuration contract.
- Session cookie and CSRF configuration.
- Existing Firebase user migration procedure.
- Staging verification checklist.
- Known limitations and unresolved owner decisions.

Update `.env.example` with placeholders only. Suggested new configuration names should be finalized after inspecting existing configuration conventions. Do not add real secrets.

---

## 12. Deliverables

Muse must produce:

1. `docs/reviews/AUTH-MIGRATION-PLAN.md` — final file-by-file implementation plan and decisions.
2. Additive SQL migration(s) for first-party auth.
3. Backend auth/session/CSRF implementation.
4. Updated frontend auth and API client.
5. Removal of Firebase runtime dependencies.
6. Regression tests for auth, tenant isolation, and affected business flows.
7. Fixes for approved high-priority code findings.
8. Updated `.env.example`.
9. Updated README and relevant architecture docs.
10. `docs/reviews/AUTH-MIGRATION-REPORT.md` — changed files, migration details, tests run, exact commands, observed results, unresolved issues, and rollback steps.

The report must distinguish:
- Tests actually executed and passed.
- Tests added but not executed.
- Tests blocked by missing secrets/services.
- Runtime behavior not verified.
- Owner decisions still pending.

Never fabricate test output, deployment status, database state, or security verification.

---

## 13. Git workflow and change control

- Create a branch such as `feat/first-party-auth-and-hardening`.
- Do not work directly on `main`.
- Make small logical commits.
- Keep auth migration and unrelated checkout fixes in separate commits where practical.
- Do not force-push.
- Do not merge or deploy.
- Open a pull request only if the owner explicitly asks.
- Before every database migration, show the SQL and explain its effect.
- Never run production migrations without explicit approval.
- Preserve unrelated user changes.

---

## 14. Owner decisions Muse must not guess

Before implementing affected behavior, identify and ask only the necessary unresolved questions:

1. Is account registration open to anyone, invite-only, or platform-admin provisioned?
2. Which email provider should deliver verification and password-reset emails? Keep the code provider-neutral until selected.
3. What should happen to public order placement when a shop subscription is past due or expired?
4. What is the approved expiry duration for unpaid/pending public orders and stock reservations?
5. Are there real Firebase accounts in staging/production that must be migrated?
6. What are the exact production frontend/API origins for cookie, CORS, and CSRF configuration?

Do not block unrelated implementation work on a decision that is not yet needed. Do not invent an answer.

---

## 15. Final acceptance checklist

- [ ] Firebase SDK and Admin SDK removed from runtime dependencies.
- [ ] No Firebase environment variables required.
- [ ] No Firebase token verification path remains.
- [ ] No development-token bypass can be enabled in production.
- [ ] Argon2id password hashing implemented.
- [ ] Opaque server-side sessions implemented.
- [ ] Raw session tokens never stored.
- [ ] HttpOnly/Secure cookie policy implemented.
- [ ] CSRF and Origin validation implemented.
- [ ] Session revocation, expiry, and rotation tested.
- [ ] Email verification and reset flows implemented with provider-neutral interface.
- [ ] Existing internal user IDs and tenant relationships preserved.
- [ ] RLS and tenant-context security preserved and tested.
- [ ] RLS retry-role restoration fixed and tested.
- [ ] Public checkout idempotency implemented and tested.
- [ ] Subscription policy for public orders approved and enforced.
- [ ] COD and transfer payment states separated.
- [ ] Stock reservation expiry/release policy implemented and tested.
- [ ] Payment slips stored privately through R2 or an approved secure design.
- [ ] Shared rate limiting implemented for sensitive endpoints.
- [ ] Money arithmetic is safe and tested.
- [ ] Assistant variant stock display is accurate.
- [ ] Phase 2A test evidence reconciled.
- [ ] CI workflow added and verified.
- [ ] Backend tests pass.
- [ ] Frontend tests pass.
- [ ] Frontend production build passes.
- [ ] Staging verification completed.
- [ ] No production migration or deployment occurred without approval.
- [ ] Final report contains real evidence and rollback steps.

---

# 16. Exact instruction to Muse App

Use the following as the task instruction:

> Act as a senior full-stack engineer and application security engineer working in the existing COSMATIC repository.
>
> Read `docs/reviews/COSMATIC-FIREBASE-REMOVAL-AND-CODE-HARDENING.md` completely before making changes.
>
> Your task is to replace Firebase Authentication with first-party Express + PostgreSQL authentication using Argon2id passwords and opaque database-backed sessions. Use secure HttpOnly cookies and robust CSRF protection. Preserve the existing React + Vite, Node.js + Express, Neon PostgreSQL, Drizzle, Zod, Vitest, JavaScript ES Modules, and multi-tenant RLS architecture.
>
> This is an existing application. Do not scaffold a new project, rewrite unrelated modules, change product scope, or weaken security to make tests pass.
>
> Start with Phase 0 only: inspect the latest repository state, record the current commit SHA, trace every Firebase/Bearer-token dependency, inspect the current database schema and RLS grants, identify all protected routes and frontend API callers, and produce a file-by-file implementation plan plus migration/rollback plan. Do not edit code during Phase 0.
>
> Present unresolved owner decisions explicitly. Do not guess registration policy, email provider, public-order subscription policy, stock reservation expiry, or Firebase user migration requirements.
>
> After the owner approves the plan, implement one phase at a time. Add migrations; never edit historical migrations. Keep internal user IDs and all shop/order/audit relationships stable. Do not store raw passwords, raw session tokens, or raw reset tokens. Do not use localStorage for authentication secrets. Do not accept tenant IDs, roles, or platform-admin claims from the browser.
>
> Also address the confirmed code-hardening findings in Section 7 as separate, testable work packages. Re-read the latest source before each change; do not rely on stale line numbers.
>
> Add meaningful unit, integration, authorization, RLS, concurrency, and regression tests. Run the actual test and build commands. Report exact commands and observed outputs. Clearly label anything not executed or blocked by missing services.
>
> Work on a new feature branch, not `main`. Do not push directly to `main`, merge, deploy, change production secrets, or run production migrations. Do not perform destructive database operations.
>
> Maintain a professional engineering standard: small modules, clear boundaries, parameterized SQL, Zod validation, safe error handling, structured secret-safe logging, additive migrations, explicit rollback steps, and no fabricated verification.
>
> At the end of each phase, provide a Burmese summary containing: what changed, why it changed, files affected, tests run and results, security impact, unresolved decisions, and the next approval required.
>
> Do not proceed beyond Phase 0 until the owner approves the implementation plan.

---

**End of document**
