# COSMATIC Deployment Runbook

Topology [verified 2026-12-20]: Render cosmatic-api (free, singapore, `node src/index.js`, health `/health`) + cosmatic-web (static, `frontend/dist`), Neon PostgreSQL ap-southeast-1, Cloudflare R2 images+slips. Live commit at audit: 77267b5 on both. Production migration/deploy/env changes require explicit owner approval every time.

## Preconditions

- [ ] Owner approval for this exact change (migration? env? code?).
- [ ] Local tests green with exact counts recorded (backend `npm test`, frontend `npm test && npm run build`). CI workflow exists locally (`.github/workflows/ci.yml`) but GitHub-green is unverified — do not claim CI until observed.
- [ ] Migration manifest current (`npm run db:manifest`, commit result). Never edit an applied migration.
- [ ] Recovery point confirmed (Neon PITR/branch snapshot) before any prod migration. Restore drill still outstanding — see DISASTER-RECOVERY.md.

## Order of operations

1. **Additive migration first** (if any): apply only the new file(s) via direct connection (`DATABASE_MIGRATION_URL`, `scripts/migrate-http.js` HTTPS path when 5432 unavailable). No ledger in prod yet (0019 pending): record file + checksum + timestamp manually in the change log. Never `--force` re-run all files on prod.
2. **Verify schema**: table count, RLS ENABLE+FORCE on all tables, policies present, grants for `cosmatic_app` (append-only tables INSERT+SELECT only), spot columns, row counts shops/products/orders/users unchanged.
3. **Env changes** (if any) on Render before/with deploy; remember env change triggers redeploy. Required names: ENVIRONMENT-CONFIGURATION.md. Known gap at audit: `MFA_ENCRYPTION_KEY` missing (blocks prod MFA enrollment).
4. **Deploy API, then web** (Render API trigger or dashboard; recent deploys were API-triggered). Same commit both services.
5. **Smoke test**: `GET /health` 200; `GET /public/shops/moon` 200 with products; web `/s/moon` 200; owner login; dashboard products/orders load; image upload if touched; COD test order path if checkout touched. Transfer checkout additionally needs KBZPay/WavePay numbers set (currently null) + private slip bucket confirmed.
6. **Watch**: Render logs/errors for 15–30 min; keep previous deploy (commit recorded) ready.

## Rollback

- Code: redeploy previous commit on both services (Render retains deploy records, e.g. bfbc035). Additive schema stays; code must tolerate it.
- Env: restore previous values (record names changed; values from vault/dashboard history).
- Data/migration: no down-migrations exist. Use Neon PITR branch restore per DISASTER-RECOVERY.md §B. Destructive/contract migrations need expand-contract + separate approval.

## Known constraints

- Render free tier sleeps; keepalive self-ping (`KEEPALIVE_URL`) mitigates, consumes instance hours, no SLA. Cross-site cookies (separate onrender.com subdomains): session/MFA cookies `SameSite=None; Secure` in prod; CORS allowlist exact origins, never `*`.
- `npm run db:migrate` (drizzle-kit) does **not** apply hand-written migrations — do not use as deploy path.
- GitHub App cannot push `.github/workflows/*` (403); owner/browser must add CI file.
- npm audit endpoint blocked by registry policy in this environment — use GitHub Dependabot/alternate for vuln counts.
