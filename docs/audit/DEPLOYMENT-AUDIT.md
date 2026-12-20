# COSMATIC Deployment Audit (Part 1, read-only)

Date: 2026-12-20. Evidence: Render API GETs via `custom.render` surrogate helper pattern (services, env-var names only, deploys), public curl, local tree. No deploy/push/changes.

## Render — verified

| Service | Type | URL | Plan/region | Branch/autoDeploy | Live deploy |
|---|---|---|---|---|---|
| cosmatic-api | web_service, node, health `/health`, build `npm install`, start `node src/index.js` | https://cosmatic-api.onrender.com | free / singapore | main / yes | `77267b5`, status live, 2026-12-20T01:08:35Z (api trigger) |
| cosmatic-web | static_site, publish `frontend/dist` | https://cosmatic-web.onrender.com | — | main / yes | `77267b5`, status live, 2026-12-20T01:08:34Z (api trigger) |

- Both not suspended. Previous live commit `bfbc035` deactivated on both — **stated HEAD 77267b5 is what prod runs**, and migration 0018 is applied (DATABASE-AUDIT.md), so the P0 deploy sequence has in fact happened.
- Deploys are API-triggered (not git-push auto-deploy in recent history) despite `autoDeploy: yes`.
- Free plan API: sleep/cold-start and bandwidth limits apply (docs/DEPLOYMENT.md); keepalive env present (below). Not a production SLA.

## Live checks — verified

- `GET https://cosmatic-api.onrender.com/health` → 200 `{"status":"ok","service":"cosmatic",...}` 0.62s.
- `GET https://cosmatic-web.onrender.com/s/moon` → 200 SPA shell 0.74s.
- `GET https://cosmatic-api.onrender.com/public/shops/moon` → 200, Moon shop + products; `paymentInfo.kbzpay/wavepay = null` (**KBZPay/WavePay numbers still unset — transfer checkout cannot be used by customers yet**; COD only).

## Env var names — verified (values never read)

- cosmatic-api (13): APP_PUBLIC_URL, CORS_ALLOWED_ORIGINS, DATABASE_URL, EMAIL_PROVIDER, FIREBASE_PROJECT_ID, KEEPALIVE_URL, NODE_ENV, R2_ACCESS_KEY_ID, R2_ACCOUNT_ID, R2_BUCKET, R2_PUBLIC_BASE_URL, R2_SECRET_ACCESS_KEY, R2_SLIP_BUCKET.
  - **Missing vs code: `MFA_ENCRYPTION_KEY`** — `src/services/totp.js` requires it to enroll/verify MFA in production. With platform_admins=0 this is latent, but platform MFA cannot be enrolled until set. (P1)
  - Missing: `EMAIL_FROM` (email provider unconfigured anyway), `AI_PROVIDER` (intentionally disabled), `DATABASE_MIGRATION_URL` (correctly absent from runtime), `PORT` (Render-injected).
  - Stale: `FIREBASE_PROJECT_ID` — Firebase removed from code (grep: zero firebase in src/frontend/package.json); safe to delete after owner approval.
- cosmatic-web (5): VITE_API_BASE_URL + stale VITE_FIREBASE_API_KEY/APP_ID/AUTH_DOMAIN/PROJECT_ID (shipped in bundle historically; remove + rebuild after approval).

## CI / repo — verified locally, unverified on GitHub

- `.github/workflows/ci.yml` exists locally: backend+frontend tests/build on Node 20+22, migration-manifest check, `contents: read`, no secrets/deploys. Header notes the GitHub App cannot push workflow files (403) — **whether it is on GitHub and green is unverified** (no GitHub check in this audit; local tree has no `.git`, so `git status`/HEAD could not be run — HEAD evidence is the Render deploy commit).
- `npm audit` backend + frontend: **blocked** — registry policy denies the audit endpoint (403 `policy_denied` from the managed registry proxy). Vulnerability counts/severities therefore **unverified**, not zero. Dependency surface is small: backend 5 runtime deps (argon2, drizzle-orm, express, pg, zod), frontend 3 (react, react-dom, react-router-dom).
- Frontend bundle (existing `frontend/dist`, built 2026-12-20 00:48 MMT): JS 549,115 B (gzip ≈148,929 B), CSS 28,525 B, total dist 572K. Single chunk >500 kB — code-splitting opportunity (P3), acceptable for pilot.

## Findings summary

1. P1: `MFA_ENCRYPTION_KEY` absent on Render — prod MFA enrollment blocked.
2. P1 (product): KBZPay/WavePay numbers unset; slip path unexercised in prod.
3. P2: stale Firebase env names on both services; CI-on-GitHub unverified; npm audit blocked by registry policy (needs alternate vuln check, e.g. GitHub Dependabot).
4. P2: free-tier Render (sleep/bandwidth) + API-triggered deploys; rollback = redeploy previous commit via Render (bfbc035 deploy records retained).
