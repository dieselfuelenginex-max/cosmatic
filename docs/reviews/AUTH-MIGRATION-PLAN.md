# COSMATIC — Auth Migration Plan (Phase 0)

> Brief: `docs/reviews/COSMATIC-FIREBASE-REMOVAL-AND-CODE-HARDENING.md`
> (COSMATIC-ENG-AUTH-MIGRATION-001). Phase 0 = inspection + plan only.
> No code changed, nothing pushed/deployed/migrated in this phase.

## 1. Baseline

- Repo: `dieselfuelenginex-max/cosmatic`, branch `main`.
- Baseline SHA: **`b16c8ed31acc85a6674b826ea9df4af778aa8abd`**
  (Phase 2A storefront, pushed + deployed 2026-12-16; local tree inspected
  2026-12-19 matches it — `tests/phase2a-storefront.test.js` **exists
  locally and in that commit**, 22 tests; the brief's "missing test file"
  finding is stale, see §8).
- Stack confirmed: JS ESM only, Express 4, Zod 3, Drizzle, `pg`, Vitest 3,
  PGlite + supertest (backend devDeps); React 19 + Vite 6 + Tailwind 4
  (frontend). Node engines `>=20` (local node v24.22.1).
- Migrations: 0001–0013 applied to Neon (0012 product metadata, 0013
  Phase 2A). Next migration number: **0014**.
- Tests at baseline (counted statically, not re-run in Phase 0):
  backend 9 files / 137 `it()` (app 5, assistant-demo 9, db 21, db09 5,
  phase2a 22, slice2 25, slice3 22, slice4 18, slice6 10);
  frontend 5 files / 25 `it()` (i18n 2, money 7, slug 5, cart 6,
  empty-render 5).
- Deployment topology (live since 2026-12-13, free Render, Singapore):
  frontend static site `https://cosmatic-web.onrender.com`,
  API `https://cosmatic-api.onrender.com` (different subdomains of
  `onrender.com` → **cross-site** for cookies, see §5).
  Neon PostgreSQL 18 (Singapore), pooled runtime / direct migration.
  Firebase project `cosmatic-5bccf`, Email/Password only, Spark plan.
- Production data: **1 real user** (Bernard), shop **Moon** (slug `moon`,
  MMK, active), 100 imported products. `users` has **no email column**, so
  Bernard's email is not in the DB; it exists only in Firebase Auth.

## 2. Firebase / Bearer dependency trace (verified by grep)

Runtime code (must all go):

| File | Dependency |
|---|---|
| `package.json` | `firebase-admin ^14.6.0` |
| `frontend/package.json` | `firebase ^12.0.0` |
| `src/auth/verifier.js` | `createFirebaseVerifier()`, lazy `import('firebase-admin/app'\|'firebase-admin/auth')`, `verifyIdToken` → `{uid,email,name}`; fail-closed `AUTH_NOT_CONFIGURED` when `FIREBASE_PROJECT_ID` unset; project-id-only mode (service account optional) |
| `src/app.js` | imports verifier, injects into `createContext({pool, verifier})` (DI seam tests use) |
| `src/api/context.js` | `requireAuth`: parses `Authorization: Bearer`, `verifier.verifyIdToken`, `resolveUser()` maps uid via `user_identities provider='firebase'`, **auto-provisions** users+identity on first login (platform context), suspended/deleted → 403. `API_PREFIXES = ['/shops','/categories','/brands','/products','/platform']` |
| `src/config/env.js` | `FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY` optional in Zod env schema |
| `src/api/cors.js` | comment assumes Bearer, **no `Access-Control-Allow-Credentials`**, allowed headers `Authorization, Content-Type, Idempotency-Key` |
| `frontend/src/lib/auth.jsx` | 3 modes: `firebase` (dynamic `firebase/app`+`firebase/auth`, `onAuthStateChanged`, `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signOut`, `getIdToken`), `dev` (`VITE_DEV_AUTH_TOKEN` as Bearer), `none`. `setTokenProvider` wiring |
| `frontend/src/lib/api.js` | `tokenProvider()` → `Authorization: Bearer …`; no `credentials:'include'`; `setOnUnauthorized`; idempotency-key support already present |
| `frontend/src/pages/Login.jsx` | branches on `mode` (`none`/`dev`/`firebase`); email/password + register toggle |
| `.env.example`, `frontend/.env.example` | `FIREBASE_*`, `VITE_FIREBASE_*`, `VITE_DEV_AUTH_TOKEN` placeholders |

Non-runtime references (update docs, keep history): `README.md`,
`src/db/schema/auth.js` comment, `migrations/0004` comment (historical,
never edit), slice reports / PRD / DATABASE-SECURITY docs.

Tests coupled to Bearer/fake verifier (all must be reworked to cookie
sessions): `tests/slice4-api.test.js` (fake verifier + `Bearer` helper +
fail-closed test), `tests/slice6.test.js`, `tests/assistant-demo.test.js`,
`tests/phase2a-storefront.test.js` (same pattern), `tests/db.test.js`
(seeds `user_identities provider='firebase'` rows — schema-level, may stay
as legacy-identity coverage).

Frontend auth consumers: `Login.jsx` and `Shops.jsx` use `useAuth`
(signOut lives in Shops); `App.jsx` `RequireAuth` gates on `{user, ready}`;
all other pages call `api.*` only (~35 call sites, all `/shops/…` except
Storefront's 3 `/public/…` calls). No page reads tokens directly — good:
frontend migration surface is `auth.jsx` + `api.js` + `Login.jsx` (+ small
`App.jsx`/`Shops.jsx` adjustments).

## 3. Current auth flow (as-is)

1. Browser: Firebase email/password → ID token (1h, auto-refresh).
2. `api.js` sends `Authorization: Bearer <idToken>` cross-origin to API.
3. `requireAuth` (prefix-gated) verifies via Firebase Admin (Google public
   certs, aud/iss = project), then `resolveUser` in **platform context**
   (`isPlatformAdmin:true` + `SET LOCAL ROLE cosmatic_app`): lookup
   `user_identities(provider='firebase', provider_uid=uid)`; if absent,
   insert `users(display_name)` + identity in one txn (unique-conflict
   retry — see §8 P0). `req.user = {id, displayName}`.
4. `shopRoute`: one tenant txn (`withTenantContext`: BEGIN →
   `SET LOCAL ROLE cosmatic_app` → `set_config app.shop_id/app.user_id/
   app.is_platform_admin` transaction-local), active `shop_members` check
   (non-member → 404), optional OWNER-only, subscription read-only gate
   for mutations. `platformRoute`: active `platform_admins` check in
   platform context. `userRoute`: user context for `/shops` list/create
   neighbours and central-catalog reads (`/categories`,`/brands`,
   `/products` are auth-required global reads).
5. Public (no auth): `GET /health`, `GET /public/shops/:slug`,
   `POST /public/shops/:slug/orders`, `POST /public/shops/:slug/assistant`
   (in-memory IP rate limits 20/10min orders, 60/10min assistant).

Route inventory (36 routes in `src/api/routes.js`, 1,403 lines):
protected — `POST/GET /shops`, `GET /shops/:id`, `PATCH
/shops/:id/settings`, `GET /categories|brands|products`, shop-scoped
products/demo-seed/assistant/variant price+movements+quantity/customers/
orders (list/create/detail/status)/payments(+allocate)/refunds/finance
categories+transactions/subscription, `POST /platform/categories|brands|
products`. Public — the 3 storefront routes + `/health`.

DB auth schema today (0002): `users(id, display_name, status
active|suspended|deleted, timestamps)` — **no email, no password**;
`user_identities(user_id, provider, provider_uid, UNIQUE(provider,
provider_uid))`; `shop_members(shop_id, user_id, role OWNER|MANAGER,
status active|invited|removed, one-active-owner partial unique)`;
`platform_admins(user_id, role, status active|revoked, one-active partial
unique)`. RLS (0004): `users` SELF-or-platform; `user_identities` +
`platform_admins` platform-only; shops/members/settings tenant-or-platform;
FORCE RLS everywhere; `cosmatic_app` gets SELECT/INSERT/UPDATE/DELETE on
auth tables, `cosmatic_readonly` SELECT, `cosmatic_migrator` ALL; PUBLIC
revoked. 0008/0011 same pattern for tenant/platform tables
(`idempotency_keys`, `system_events` platform-only; append-only tables
INSERT+SELECT for app role).

## 4. Migration 0014 design (`0014_first_party_auth.sql`, additive)

```sql
ALTER TABLE users
  ADD COLUMN email text,                       -- normalized lowercase, nullable (legacy)
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN password_hash text,               -- Argon2id PHC string, nullable (legacy)
  ADD COLUMN password_changed_at timestamptz;
CREATE UNIQUE INDEX users_email_lower_unique
  ON users (lower(email)) WHERE email IS NOT NULL;
-- citext NOT enabled (only plpgsql/pgcrypto/vector present) -> lower() index.

CREATE TABLE user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,             -- SHA-256 hex of raw secret
  csrf_token_hash text NOT NULL,               -- SHA-256 hex
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text                              -- truncated; NO ip column in v1 (privacy)
);
CREATE INDEX user_sessions_user_idx ON user_sessions(user_id);
CREATE INDEX user_sessions_expires_idx ON user_sessions(expires_at);

CREATE TABLE auth_tokens (                     -- verification + reset, shared
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('email_verification','password_reset')),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX auth_tokens_user_purpose_idx ON auth_tokens(user_id, purpose);
```

RLS/grants for both new tables: ENABLE+FORCE RLS, `platform_only` policy
(same shape as `user_identities` — session/token ops run in platform
context from trusted server code only), `GRANT SELECT,INSERT,UPDATE,DELETE
TO cosmatic_app`, SELECT to readonly, ALL to migrator, REVOKE from PUBLIC.
`users` policy unchanged (SELF-or-platform already covers new columns;
email/password lookups run in platform context like identity lookup today).
Drizzle schema: extend `src/db/schema/auth.js` (+ comment fix), regenerate
`docs/MIGRATION-MANIFEST.md`. No data backfill in 0014 (email assignment is
Phase 3, owner-approved). Session lifetime proposal: 30 days absolute,
`last_seen_at` touched at most hourly, no sliding extension past absolute
expiry (owner decision, §9).

## 5. Cookie / CSRF topology analysis (critical)

Frontend `cosmatic-web.onrender.com` and API `cosmatic-api.onrender.com`
are different sites (public suffix `onrender.com`). A cookie set by the API
for the frontend's cross-site `fetch` therefore requires
**`SameSite=None; Secure; HttpOnly`** + CORS
`Access-Control-Allow-Credentials: true` with exact-origin reflection
(already the CORS model) + frontend `credentials:'include'`.
`SameSite=Lax` (brief default) would **not** be sent on cross-site POST
fetch — login would appear to work, every mutation would 401. Options:

- **A. Cross-site cookie now** (`SameSite=None; Secure`): works on current
  topology, zero infra change. Cost: cookie rides every cross-site
  request → CSRF defense is load-bearing (synchronizer token + Origin
  allowlist check on all mutations, both already planned). Some browsers
  (Safari ITP, Chrome third-party-cookie phase-out for *embedded*
  contexts) can still restrict; first-party `fetch` with
  `credentials:'include'` to a cross-site API is the standard SPA pattern
  and currently works in Chrome/Firefox; Safari is the risk to test.
- **B. Same-site via custom domain** (e.g. `app.<domain>` +
  `api.<domain>`): allows `SameSite=Lax`, strongest posture. Cost: domain
  purchase + DNS + Render custom-domain setup (free tier allows custom
  domains), owner decision + money (no card on file — domain purchase
  needs a payment method).
- **C. Same-origin proxy**: serve frontend and `/api` from one origin
  (e.g. Render static-site rewrite proxying `/api/*` to the API service,
  or move frontend onto the API service). Cookie becomes first-party,
  `SameSite=Lax` works, CORS mostly disappears. Cost: verify Render
  static rewrite proxying behavior/limits; API latency path changes;
  `VITE_API_BASE_URL` becomes relative. Needs a staging spike to confirm
  rewrites proxy POST + Set-Cookie correctly.

Recommendation: **A for Phase 1–2** (unblocks, CSRF token + Origin checks
mandatory), revisit B/C before public launch. Whichever is chosen, cookie
name `cosmatic_session`, `Path=/`, no `Domain` attribute, expiry = session
expiry, clear with identical attributes on logout. CSRF: token returned by
`GET /auth/csrf` and in login/register/me responses, sent as
`X-CSRF-Token` header, hash compared server-side; CORS allowed-headers
gains `X-CSRF-Token`, drops `Authorization` after migration. Origin check:
state-changing `/auth/*` + protected mutations must carry an allowlisted
`Origin` (public storefront POSTs exempt — no cookie auth — but keep rate
limits; note a logged-in owner's browser will also send the cookie to
public endpoints under option A, so public handlers must ignore session
identity entirely).

## 6. File-by-file change plan

### Phase 1 — backend auth foundation (branch `feat/first-party-auth-and-hardening`)
- NEW `migrations/0014_first_party_auth.sql` (§4) + manifest regen.
- NEW `src/auth/password.js` — Argon2id hash/verify (§7), policy 12–128.
- NEW `src/auth/session.js` — create/resolve/rotate/revoke, SHA-256 hashes,
  cookie serialize/clear helpers.
- NEW `src/auth/csrf.js` — token issue/verify + Origin guard middleware.
- NEW `src/auth/email-service.js` — provider-neutral interface; dev logger
  impl; production no-provider = fail-safe (no silent verify).
- NEW `src/auth/auth-service.js` — register/login/logout/me/verify/
  forgot/reset/change-password, generic errors, dummy-hash verify on
  unknown email (timing), rate-limit hooks.
- NEW `src/api/auth-routes.js` — the 9 `/auth/*` endpoints (brief §4.2),
  mounted before `requireAuth`; Zod bodies; cookie set only post-commit.
- EDIT `src/api/context.js` — `requireAuth` resolves cookie session →
  internal user (platform-context lookup), 401 missing/expired/revoked,
  403 suspended/deleted; keep `req.user={id,displayName}`, shop/platform/
  user route wrappers unchanged; **fix RLS retry** (§8) via shared
  context-establishing helper in `src/db/tenant-context.js` (export
  `establishContext(client, ctx)` used by `withTenantContext` and any
  rollback-retry; first-login provisioning disappears with Firebase, but
  the helper removes the whole bug class).
- EDIT `src/app.js` — drop verifier DI, wire auth routes + CSRF/Origin
  middleware; keep DI seam for tests (`{pool}` + optional email service /
  clock). EDIT `src/api/cors.js` — credentials + `X-CSRF-Token`.
- EDIT `src/config/env.js` — remove `FIREBASE_*`; add session/cookie/email
  config (names finalized in Phase 1, placeholders in `.env.example`).
- EDIT `src/db/schema/auth.js`; DELETE `src/auth/verifier.js` (Phase 2
  gate: after tests migrated).
- NEW tests `tests/auth.test.js` (brief §10 auth list), rework fake-verifier
  setup in slice4/slice6/assistant-demo/phase2a tests to seed users +
  sessions and send cookies (shared helper `tests/helpers/auth.js`).

### Phase 2 — frontend + Firebase removal
- REWRITE `frontend/src/lib/auth.jsx` (`/auth/me` bootstrap, signIn/
  register/signOut/refreshUser, no token storage, no dev-token mode).
- EDIT `frontend/src/lib/api.js` (`credentials:'include'`, CSRF header on
  mutations + refresh on 403-CSRF once, drop Bearer; keep error mapping +
  idempotency).
- EDIT `frontend/src/pages/Login.jsx` (keep design/i18n; add verify/reset
  states, forgot-password link, generic errors), `App.jsx` (reset/verify
  routes), `Shops.jsx` (signOut unchanged interface).
- Remove `firebase` + `firebase-admin` deps, regen both lockfiles, scrub
  `.env.example` files, README + `docs/DATABASE-SECURITY.md` +
  `docs/ARCHITECTURE.md` auth sections. Final grep gate: zero runtime
  `firebase|FIREBASE_|verifyIdToken|Bearer` outside historical docs/tests
  for legacy identities.

### Phase 3 — existing-user migration (1 user)
See §9/§10. Script (one-off, not runtime): set Bernard's email +
`email_verified_at` on his existing `users` row (matched via
`user_identities` firebase uid), issue password-setup token, he sets a
password via reset flow; `user_identities` row retained. Report counts
(matched 1 / unmatched 0 expected — verify before cutover).

### Phase 4 — hardening packages (separate commits, §8 order)
Public-checkout idempotency → RLS retry (done in Phase 1) → subscription
policy (owner decision) → payment/fulfillment status split (migration
0015+) → reservation expiry (owner decision) → slip storage R2 → shared
rate limiting (Postgres buckets; also covers auth endpoints) → money
precision → assistant variant stock → CI workflow
(`.github/workflows/ci.yml`: backend tests, frontend tests+build, manifest
check; minimal permissions; note: GitHub App here cannot push workflow
files — owner/browser push needed, see §10).

## 7. Password hashing: argon2 vs scrypt

- `argon2` npm latest **0.45.3**, engines node `>=16.17`. It is a native
  addon but ships **prebuilt binaries** for common platforms (linux x64
  glibc incl. Render's environment; node-gyp fallback needs python3/make/
  g++ which Render free build image may not guarantee). Risk: install-time
  native build failure on Render free = deploy break; also PGlite test env
  is plain Node so tests are unaffected. Mitigation: Phase 1 spike —
  install in a throwaway branch, deploy to a *separate* free Render
  service (not production) or verify prebuild resolution for Render's
  Node version before committing to it.
- Fallback: Node built-in `crypto.scrypt` (no dependency, no native build
  risk; OWASP-acceptable with N=2^17,r=8,p=1, ~128MB — note Render free
  512MB RAM: concurrent logins must be bounded; scrypt `maxmem` must be
  raised explicitly). Store PHC-style encoded params either way so the
  algorithm can be swapped later (`$argon2id$…` / `$scrypt$…` prefix
  dispatch in `password.js`).
- Recommendation: try argon2 (brief preference) behind the Phase 1 spike;
  if prebuild/deploy verification fails, ship scrypt with documented
  params rather than blocking the migration. Owner decision only if the
  spike fails.

## 8. Section 7 findings — verified against current code

| Finding | Verdict | Evidence |
|---|---|---|
| P0 public checkout idempotency | **Confirmed** | `POST /public/shops/:slug/orders` (routes.js:383) never calls `beginIdempotency`; Storefront.jsx checkout sends no key. Infra exists: `idempotency_keys` + `claim/completeIdempotencyKey` (scope+key unique, hash, replay, 24h TTL) used by owner order-create + payment-allocate. Fix = scope `shop:<id>:public:order.create`, platform-flag flip inside tenant txn (pattern exists in `beginIdempotency`), frontend one key per checkout attempt. |
| P0 RLS role after rollback | **Confirmed** | context.js `resolveUser` retry: `ROLLBACK; BEGIN; set_config(is_platform_admin)` — `SET LOCAL ROLE cosmatic_app` from `withTenantContext` is gone after ROLLBACK, so retry SELECT runs as pool owner (Neon `neondb_owner`, RLS-bypassing). Read-only, narrow, but real. Fix in Phase 1 (§6) + regression test asserting `current_user`/settings after forced unique conflict. |
| P1 subscription policy, public orders | **Confirmed gap** | `placePublicOrder` + public routes never check subscription; owner mutations are read-only-gated, public orders are not (also ignore orders/month limit). Policy = owner decision (§9). |
| P1 payment vs fulfillment status | **Confirmed** | storefront.js inserts every public order as `pending_verification` incl. COD; Orders.jsx labels it slip-verification. Needs status split (e.g. `orders.payment_status` pending_verification/verified/cod_due/paid + fulfillment status), additive migration + backfill (legacy COD pending → cod_due; transfer pending → pending_verification). |
| P1 stock reservation lifecycle | **Confirmed** | Stock deducted at placement (`sale` movement), restored only on owner cancel; no expiry — abandoned pending orders lock stock forever. Expiry duration = owner decision. |
| P1 slip storage | **Confirmed** | Base64 data URL ≤2MB decoded in `orders.payment_slip_url` (text), MIME checked by regex only (no magic-byte sniff), JSON body limit raised to 4mb for it. R2 was the original architecture choice (Group B) but never configured; no R2 credentials exist yet. |
| P1 shared rate limiting | **Confirmed** | `rateLimitBuckets` in-memory Map (routes.js:119), single-process, unbounded key growth (expired hits filtered per-key but keys never evicted). Fine for 1 instance, not a distributed control; auth endpoints will need the shared version. |
| P1 money precision | **Confirmed (latent)** | Money columns are `bigint` minor units; conversions to JS `Number` in routes.js (611, 869–871, 1034, 1109, 1288), storefront.js (131, 175, 299, `quantity*unitPriceMinor`, subtotal reduce), orders.js (35, 169). No `isSafeInteger` checks. Realistic MMK amounts are far below 2^53 minor units, so risk is theoretical today; fix = boundary validation + BigInt totals in storefront/orders, API stays JSON numbers with documented safe range. |
| P2 assistant variant stock | **Confirmed** | `fetchAssistantProducts` sums stock across variants (`product.stock += stock`, storefront.js:189) while returning one cheapest-in-stock `variantId`; displayed stock can exceed that variant's stock. Server checkout still validates per-variant. |
| P1 missing Phase 2A tests | **Stale / not confirmed** | `tests/phase2a-storefront.test.js` exists locally and in baseline commit b16c8ed (22 tests). Brief reviewed a tree without it. No restore needed; keep coverage, add idempotency/COD/subscription cases in Phase 4. |
| P2 CI | **Confirmed** | No `.github/` directory at all. Note push constraint in §10. |

## 9. Owner decisions needed (do not guess)

1. **Registration policy**: open self-registration (current Firebase
   behavior: anyone can register + auto-provision + create shop),
   invite-only, or admin-provisioned? PRD/baseline docs state no policy
   (grep found none) — current behavior is effectively open.
2. **Email provider** for verification/reset (none configured; no card on
   file limits paid options; free tiers exist but need account setup).
   Until chosen: provider-neutral interface + dev logger; production
   registration/reset cannot complete verification — decide whether
   unverified users may log in/create shops in the interim.
3. **Cookie topology**: A cross-site `SameSite=None` now (recommended),
   B custom domain, or C same-origin proxy (§5).
4. **Public-order subscription policy**: past_due/expired/suspended/no
   subscription → accept orders, accept-but-flag, or reject (and does
   storefront browsing stay up)? Also orders/month limit for public orders.
5. **Reservation expiry**: how long a pending public order holds stock
   before auto-cancel + release (e.g. 24h/48h/never-manual-only).
6. **Session lifetime** (proposal 30d absolute) + password policy confirm
   (12–128, brief).
7. **Bernard's account cutover**: confirm the email to attach to his
   existing user (Moon owner) and password-setup path (§10); confirm no
   other real Firebase users exist (known: 1 user).
8. **Production origins** confirm: `https://cosmatic-web.onrender.com`
   (frontend) / `https://cosmatic-api.onrender.com` (API) for CORS/CSRF/
   cookie config; any custom domain planned?

## 10. Risks & rollback

- **Bernard lockout (highest)**: cutover removes his only login path.
  Mitigation order: apply 0014 (additive, Firebase still works) → deploy
  backend with both? No — brief forbids hidden Firebase fallback in final
  runtime, but a *time-boxed dual-accept window* during cutover is an
  owner decision; safer sequence without it: (1) set his email on the
  user row + issue setup token, (2) deploy new auth, (3) he immediately
  sets password via token link and logs in, (4) verify Moon access before
  removing Firebase env/deps in the following deploy. Keep Firebase
  project alive until verified; rollback = redeploy previous commit +
  restore `FIREBASE_*` env (0014 columns/tables are additive and harmless
  to old code).
- **Cross-site cookie** (option A): Safari/third-party-cookie restrictions
  may break login on some browsers; test on Bernard's Android Chrome +
  desktop before cutover; B/C remain escape hatches.
- **argon2 native build** on Render free (§7 spike; scrypt fallback).
- **Email delivery**: without a provider, verification/reset are dead
  ends in production; do not silently auto-verify.
- **CI workflow push**: the Muse GitHub App installation cannot push
  `.github/workflows/*` (403, known from TRI/Shopora); workflow file must
  be pushed via browser by owner or another route.
- **Rate-limit/argon2 DoS**: login hashing is CPU/RAM-expensive on
  512MB free instance; shared rate limit + bounded concurrency needed.
- **Rollback generally**: every phase is additive-migration + revertable
  deploy; never edit 0001–0013; `user_identities` retained; no destructive
  SQL. Neon backup/restore is **unverified** (Group B RPO/RTO targets
  only) — verify branch-restore before production migration (Phase 5).

## 11. Test plan (per phase, brief §10 mapped)

- Phase 1: new `tests/auth.test.js` — register/duplicate-normalized-email/
  validation, hash-not-plaintext, login ok/wrong/unknown (generic +
  timing dummy), unverified restrictions, verification+reset token
  one-time/expiry/no-enumeration, reset revokes sessions, cookie flags,
  raw token absent from DB, expired/revoked/suspended rejected, logout
  revokes+clears, CSRF missing/invalid + Origin rejection, RLS
  platform-only on new tables under `cosmatic_app`, rollback-retry role
  regression. Reworked slice4/6/assistant/phase2a suites green.
- Phase 2: frontend tests + build; grep gate; manual login/register/
  logout on staging origins.
- Phase 4: idempotency replay/conflict/concurrent-duplicate, subscription
  states × public order, COD vs transfer transitions, reservation
  expiry/release races, slip signature/size/private access, shared
  rate-limit atomicity, money boundary (>2^53 minor), assistant
  multi-variant stock.
- Phase 5 staging: two-user tenant isolation, platform-admin boundary,
  restricted-role RLS, full auth lifecycle, checkout concurrency — only
  with owner approval; production migration/deploy separately approved.

## 12. Phase 0 conclusion

Plan is coherent; no critical requirement needs guessing except the §9
owner decisions (1–3 block Phase 1/2 design choices; 4–5 block their
Phase 4 packages only). **Do not start Phase 1 until owner approves this
plan and answers decisions 1–3 (and 7 for cutover timing).**
