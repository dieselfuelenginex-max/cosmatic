# Production Deployment Readiness — local fixes (2026-12-20)

Verdict: LIMITED PILOT READY. Nothing deployed/migrated in this prep.

## Verified this session
- Backend `npm test`: 259/259 (17 files) — reproduced.
- Frontend `npm test`: 73/73 (9 files); `npm run build` pass (JS 549 kB / gzip 149 kB, chunk warning only).
- Prod read-only: Neon PG 18.7, 44 tables, RLS ENABLE+FORCE 44/44, `schema_migrations` absent (0019 not applied), 3 shops, 112 shop_products, 2 orders, 0 platform_admins.
- Local repo is not a git checkout; diff vs HEAD 77267b5 by file mtime/inventory.

## Local changes awaiting production
| Change | Files | DB impact | Classification |
|---|---|---|---|
| Migration ledger 0019 + runner | migrations/0019, scripts/migrate-ledger.js, migrate.js/http | additive table only | READY FOR PRODUCTION (owner approval) |
| Reservation-expiry scheduler | src/jobs/reservation-expiry.js, src/index.js | cancels expired reservations, restores stock | READY FOR PRODUCTION (owner approval; env kill-switch) |
| Security headers | src/api/security-headers.js, src/app.js | none | READY FOR PRODUCTION |
| Query caps (limit max 100) | platform/routes/shop-extras routes | none | VERIFIED local |
| URL validation / env sync | members/platform-admin, .env.example | none | VERIFIED local |

Note: scheduler is reservation expiry, NOT subscription expiry. Subscription
effective-expiry is computed read-time (subscriptions.js) and needs no job.

## Blockers (not in this package)
- Email provider absent: verification/reset/invite dead in prod. BLOCKED (owner choice).
- KBZPay/WavePay numbers unset: transfer checkout unusable. REQUIRES OWNER ACTION.
- MFA_ENCRYPTION_KEY absent on Render + 0 platform admins. REQUIRES OWNER APPROVAL to set.
- Stale Firebase env names on both Render services (values unused). Cleanup REQUIRES OWNER APPROVAL.
- Backup restore never drilled; Neon history retention only 6h. See BACKUP-RESTORE-VERIFICATION.md.
