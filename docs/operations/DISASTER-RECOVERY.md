# COSMATIC Disaster Recovery

Status key: [verified 2026-12-20] / [assumed] / [unverified] / [blocked]. Nothing here was executed during the audit.

## Assets to recover

1. **Neon PostgreSQL** (`neondb`, ap-southeast-1, 12 MB, 44 tables) — shops/products/orders/users, RLS policies, roles/grants. [verified state]
2. **Cloudflare R2** — public image bucket (r2.dev) + slip bucket (`R2_SLIP_BUCKET` set on Render). DB holds keys/URLs, not bytes (except legacy inline base64 slips; currently 0 slip orders). [verified names; bucket privacy unverified]
3. **Render services** cosmatic-api (free, singapore) + cosmatic-web (static), commit 77267b5 live. [verified]
4. **Secrets** (values in Render/Neon/Cloudflare dashboards + owner vault only): DATABASE_URL, R2 keys, future MFA_ENCRYPTION_KEY/EMAIL keys. Losing MFA_ENCRYPTION_KEY = enrolled MFA secrets unrecoverable (re-enroll). [assumed vault exists — unverified]
5. **GitHub repo** dieselfuelenginex-max/cosmatic + local tree (no `.git` in audit tree). [assumed]

## Backup posture — mostly unverified

- Neon PITR/branching retention window: **[unverified]** — check plan + history retention in Neon console; record RPO here once known.
- No scheduled `pg_dump` / export job found in repo or Render services (only 2 services exist). [verified absence in Render list; repo grep assumed]
- R2 versioning/lifecycle: [unverified]. Render deploy history retains prior deploys (bfbc035 etc.) for rollback. [verified]
- **Restore drill: never performed** [per CURRENT/P0 audits, still true]. This is the top DR gap.

## Recovery procedures (to be rehearsed, owner-approved)

### A. Bad deploy (code only)
1. Render dashboard/API: redeploy previous live commit (deploy records retained). 2. Verify `/health`, `/s/moon`, `/public/shops/moon`. 3. If migration was applied with the bad deploy, code rollback must tolerate new schema (additive-only migrations make this normally true).

### B. Bad migration / data corruption
1. Stop writes (suspend cosmatic-api on Render) to freeze state. 2. Neon: create branch/restore to timestamp before the incident (PITR) — do not overwrite prod branch until verified. 3. Verify on restored branch: 44 tables, RLS FORCE 44/44, row counts (shops/products/orders/users), Moon storefront data. 4. Point `DATABASE_URL` at restored branch (owner approval; env change triggers redeploy), smoke test, then decide permanent cutover vs data merge. Note: no migration ledger in prod yet — record applied files manually until 0019 lands.

### C. Neon project/branch loss
1. Recreate Neon project (ap-southeast-1), run migrations 0001→latest in order with direct connection (`scripts/migrate-http.js`/`migrate.js`), re-grant `cosmatic_app` to connecting user. 2. Restore data from latest dump/PITR export if any; otherwise reseed catalog (scripts/seed-central-from-shop.js) and accept order/user loss — state this honestly to shops. 3. Known rebuild drift: `vector` extension exists in prod but not migrations. 4. Update Render `DATABASE_URL`, redeploy, smoke test.

### D. R2 loss / bucket misconfiguration
1. Images: DB URLs break; re-upload from shop source images (9 shop_product_images rows currently). 2. Slips: keys in `orders.payment_slip_storage_key` dangle; affected orders need customer re-send. 3. Recreate buckets: image bucket public (r2.dev/custom domain = R2_PUBLIC_BASE_URL), **slip bucket private, no public access**, update Render R2_* env, redeploy. 4. Rotate R2 token if compromise suspected.

### E. Credential compromise
Rotate in order: Neon owner password (invalidates DATABASE_URL + migration URL — update Render + local .env), R2 access key, Render API key, GitHub tokens. Remember runtime DB credential is BYPASSRLS owner (DATABASE-SECURITY.md) — treat leak as full DB compromise, audit `audit_logs`/orders after.

## Targets & next steps (proposed, not committed)

- RPO/RTO: undefined. For pilot (3 shops, 2 orders) propose RPO ≤24h, RTO ≤4h once PITR window confirmed.
- TODO owner-approved: confirm Neon PITR retention; run one restore-to-branch drill and time it; confirm slip bucket private; set MFA_ENCRYPTION_KEY and back it up in vault; consider weekly `pg_dump` to R2 private bucket; land migration ledger (0019) so rebuild state is provable.
