# COSMATIC — Deployment, Configuration, Rollback and Backup

> Live topology below is from the approved plan/memory (Render free +
> Neon, since 2026-12-13) and was **not** re-verified live in the
> 2026-12-19 audit workstream. Production migration/deploy/secret
> changes require explicit owner approval every time. Items marked
> **blocked/planned** are not configured yet — do not claim deployed.

## Topology

| Piece | Service | Notes |
|---|---|---|
| Frontend | Render static site `https://cosmatic-web.onrender.com` | React + Vite build (`frontend/dist`), SPA rewrite must serve deep links incl. `/s/:slug`, `/shops/:shopId/...` |
| API | Render web service `https://cosmatic-api.onrender.com` | Node + Express, `npm start` (`node src/index.js`), `PORT` from Render. Different `onrender.com` subdomain from frontend → **cross-site cookies** |
| Database | Neon PostgreSQL (Singapore) | Pooled connection for runtime, direct connection for migrations. RLS + `SET LOCAL ROLE cosmatic_app` per transaction |
| Object storage | Cloudflare R2 | **Unconfigured (blocked)** — payment slips are base64 in PostgreSQL as interim (owner decision) |
| Email | — | **No provider (blocked)** — production verification/reset delivery cannot work until owner chooses/configures one |
| Runtime AI | — | **Disabled (owner decision)** — deterministic DB-grounded assistant only; DeepSeek is development-time help, never runtime |
| Auth (target) | First-party Express + PostgreSQL | Argon2id + opaque cookie sessions replacing Firebase; owner account (Bernard/Moon) migrates via email attach + password-setup token |

Free-tier reality (owner has no card): Render free sleeps after
idle, has bandwidth/hour limits, and a previous free workspace was
suspended for bandwidth. A keep-alive self-ping
(`KEEPALIVE_URL`, default 10 min) runs at owner request; it does not
make free tier a production guarantee and consumes instance hours.
Re-check current free-tier rules before relying on them; paid
hosting cost must be weighed against subscription pricing when real
shops depend on it.

## Configuration (environment variables)

Placeholders only in `.env.example` / `frontend/.env.example`; real
values live in Render/Neon/provider dashboards and the secure vault,
never in Git/chat/logs. Validate at startup and fail closed on
unsafe production config (baseline `loadEnv` validates shape; full
production fail-closed checks are part of the auth hardening).

### Backend (Render web service / local `.env`)

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | yes | `development` / `test` / `production`; production requires Secure cookies and no dev auth/mail sink |
| `PORT` | Render sets | API listen port (default 3000 local) |
| `DATABASE_URL` | yes (runtime) | Neon **pooled** URL; connecting user must be able to `SET LOCAL ROLE cosmatic_app`. Never expose to browser |
| `DATABASE_MIGRATION_URL` | migrations only | Neon **direct** URL for `scripts/migrate.js` / `migrate-http.js`; not needed by the running API |
| `CORS_ALLOWED_ORIGINS` | yes in prod | Comma-separated exact frontend origins, e.g. `https://cosmatic-web.onrender.com`. Never `*`. Unset defaults to `http://localhost:5173` (dev only — must not ship as-is). Also the Origin allowlist for CSRF checks |
| `APP_PUBLIC_URL` | planned auth | Public frontend base URL for verification/reset links (landed env name in parallel auth work) |
| Session/cookie config | planned auth | Cookie name `cosmatic_session`; `HttpOnly; Secure; SameSite=None; Path=/` cross-site (owner decision). Any session secret/config names must match merged code and `.env.example` |
| `EMAIL_PROVIDER` (+ `EMAIL_FROM`) | **blocked** | `none` = dev mail sink outside production, delivery blocked in production. Provider-neutral adapter; API key/from-address/domain (SPF/DKIM) once owner chooses a provider |
| R2 config | **blocked** | Account id, bucket, access key/secret (server-side only) once owner creates R2; private bucket, signed URLs for slips/images |
| AI provider config | disabled | Provider selection + key only after explicit owner approval; absent = deterministic fallback |
| `KEEPALIVE_URL` / `KEEPALIVE_INTERVAL_MS` | optional | Self-ping target (e.g. `https://cosmatic-api.onrender.com/health`) and interval; unset = disabled (local/tests) |
| `FIREBASE_*` | legacy, remove | Baseline Firebase Admin config; deleted at auth cutover after verification — keep Firebase project alive until owner login on new auth is verified |

### Frontend (Render static site / local `frontend/.env.local`)

Only public configuration; anything in `VITE_*` ships in the bundle.

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | API origin, no trailing slash (local `http://localhost:3000`) |
| `VITE_FIREBASE_*`, `VITE_DEV_AUTH_TOKEN` | Legacy baseline only; removed by first-party auth. Dev token must never be set in production |

## Local run (summary; full setup in README)

```bash
npm ci && npm test                 # backend: Vitest + PGlite + Supertest
cd frontend && npm ci && npm test && npm run build
```

Local API against a real database needs `DATABASE_URL` (+ auth
config once merged); `/health` and tests run without one. Frontend
dev server: `npm run dev` (http://localhost:5173).

## CI

`.github/workflows/ci.yml`: backend tests and frontend tests+build on
Node 20 and 22, plus a migration-manifest check
(`npm run db:manifest` + `git diff --exit-code`), minimal
`contents: read` permission, no secrets, no production migrations,
no deploy.

> **Push constraint:** the Muse GitHub App installation for this
> repo cannot push `.github/workflows/*` files (403). The owner (or
> parent agent via browser) must add/commit the workflow file.
> Until it is on GitHub and a run is observed green, CI is
> **not** verified — local test passes are not CI evidence.

## Database migrations

- Hand-numbered additive SQL in `migrations/` (0001–0013 at baseline;
  0014+ for first-party auth/hardening). Applied migrations are
  immutable; never edit one — add a new migration. Expand-contract
  for destructive changes, owner approval required.
- `docs/MIGRATION-MANIFEST.md` (SHA-256 per file) is regenerated with
  `npm run db:manifest` and checked in CI + `tests/db09.test.js`.
- Apply with the **direct** connection: `scripts/migrate.js`
  (pg) or `scripts/migrate-http.js` (Neon HTTPS SQL endpoint when
  port 5432 is unavailable). Both refuse a non-empty database without
  `--force` and grant `cosmatic_app` to the connecting user.
  **Known gap:** there is no applied-migrations tracking table;
  `--force` re-runs every file and is only for a known-empty
  database. Incremental production application (e.g. only 0014) is a
  manual, reviewed step: show the SQL, confirm backup/recovery
  point, apply that file, run verification queries, record it.
  `npm run db:migrate` (drizzle-kit) does **not** apply these
  hand-written migrations and must not be used as the deploy path
  until reconciled.
- Order matters: apply additive schema **before** deploying code
  that reads new columns/tables; deploy code that tolerates the old
  schema first when contracting.
- Post-migration verification (minimum): table count, RLS enabled +
  forced on every table with a policy, grants for `cosmatic_app`
  (append-only tables INSERT+SELECT), seed rows (currencies,
  subscription plans), manifest checksums, tenant-isolation smoke
  under the restricted role, `/health`, owner login, shop Moon data
  intact (products/orders counts) after auth cutover.
- Clean-install and upgrade paths are tested locally on PGlite
  (`tests/db09.test.js`); Neon pooled-connection RLS, real-Postgres
  concurrency and backup restore remain staging gates.

## Deploy procedure (owner-approved only)

1. Confirm scope + approval; record current commit, Render deploy
   ids, Neon branch/backup state. No force-push, no DNS/billing/
   secret changes without separate approval.
2. CI green (once workflow is pushed) or full local suite + frontend
   build recorded with exact counts.
3. Staging first when available: apply migrations to staging/Neon
   branch, run auth lifecycle, two-tenant isolation, platform-admin
   boundary, public checkout (idempotency/COD/transfer/subscription/
   reservation), RLS restricted-role checks.
4. Production: verified recovery point → apply additive migration →
   verification queries → deploy API → deploy frontend (env
   `VITE_API_BASE_URL`, CORS origin, cookie config consistent) →
   smoke tests (health, login/logout, Moon shop, storefront
   `/s/moon`, test order path without real payment, assistant).
5. Watch logs/errors; keep previous deploy ready for rollback.
   Auth cutover special order: attach owner email + issue
   password-setup token, deploy new auth, owner sets password and
   verifies Moon access immediately, only then remove Firebase env/
   deps in a following deploy. Never leave the owner locked out.

## Rollback

- Code: redeploy previous Render deploy/commit. Additive migrations
  (new columns/tables) are harmless to old code, so code rollback
  normally needs no DB rollback.
- Auth cutover rollback: redeploy previous commit + restore
  `FIREBASE_*` env while Firebase project still exists; new auth
  tables/columns stay (additive). Do not delete legacy
  `user_identities` rows.
- Data/schema incident: stop writes if needed, restore Neon
  branch/PITR to the verified recovery point (owner approval),
  re-run verification + smoke tests, record data-loss window
  honestly. Destructive down-migrations are not the default path.
- Frontend-only issue: redeploy previous static build; API/DB
  untouched. Config issue: fix env in dashboard + redeploy; never
  commit secrets to fix config.

## Backup and recovery

- Targets (OD-12, owner-approved as targets): RPO 24h, RTO 4h.
  These are **unverified** against the actual Neon plan — confirm
  PITR/branch retention on the real account and record it here.
- A backup that has never been restored is not a backup: run a
  restore drill to a Neon branch (or local Postgres), verify table
  counts/RLS/owner login/shop data, and record date + duration.
  Repeat before production migrations and periodically after.
- Consider a periodic logical export (`pg_dump`) stored outside
  Neon once real shop data grows; dumps are gitignored and must be
  encrypted/access-controlled (they contain PII and password
  hashes). Define retention for backups, audit logs, slips and
  session/token cleanup (expired rows) with the owner.
- R2 (when configured): private bucket, versioning/retention and
  orphan-cleanup policy; slip retention period is an owner/privacy
  decision.

## Observability (owed)

Baseline: `console` logs, `/health` liveness, keep-alive ping log.
Owed before public launch: structured logs with request/correlation
IDs (secret/PII-safe), error tracking, API latency/error and DB-pool
metrics, auth-failure/admin-action/RLS-failure/AI-usage alerts,
email-delivery and job-failure visibility, readiness endpoint
(DB check without leaking config), uptime monitoring that does not
depend on the keep-alive self-ping.

## Production blockers checklist

- [ ] First-party auth merged, tested, cut over; owner (Bernard/Moon)
      password set and verified; Firebase removed from runtime/deps/
      env/docs
- [ ] Email provider chosen/configured (verification/reset delivery)
      — currently **none**
- [ ] Cross-site cookie tested on real browsers (incl. Safari);
      CSRF + Origin enforced on every mutation
- [ ] Platform-admin MFA; admin provisioning runbook
- [ ] Public checkout: idempotency, past-due rejection, reservation
      expiry 48h transfer / 7d COD, payment-vs-fulfilment split,
      shared rate limiting, money safe-integer boundary, assistant
      per-variant stock
- [ ] R2 configured for slips/images (or explicit interim risk
      acceptance for base64 slips with signature validation)
- [ ] CI workflow pushed by owner/browser and observed green
- [ ] Staging verification (Neon pooled RLS, concurrency, auth
      lifecycle, tenant isolation) + backup restore drill
- [ ] Monitoring/alerts, structured logs, readiness, incident
      runbook rehearsed
- [ ] Render/Neon free-tier limits accepted or paid hosting decided;
      custom domain decision (cookie topology) recorded
- [ ] Owner KBZPay/WavePay numbers entered for Moon storefront
      transfer checkout (COD works without)
