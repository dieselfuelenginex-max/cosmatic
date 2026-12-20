# Remediation Plan (2026-12-20)

## Done locally (pending prod approval)
1. Migration ledger 0019 + scripts/migrate-ledger.js (baseline-through=0018, then apply 0019).
2. Reservation-expiry scheduler (auto-on in prod; RESERVATION_EXPIRY_SCHEDULER_ENABLED=false to opt out).
3. Security headers, query caps, URL scheme validation, env example sync.

## Owner decisions / prod steps
1. Approve prod: ledger baseline+0019, deploy fixes.
2. Email provider choice (verification/reset/invite).
3. KBZPay/WavePay numbers in Storefront settings; test slip order e2e.
4. MFA_ENCRYPTION_KEY + platform admin provisioning.
5. Narrow cosmatic_readonly grants (migration) before any readonly login; consider dedicated runtime LOGIN role (not owner).
6. Backup restore drill on Neon branch; record RPO/RTO.
7. Push CI workflow via browser; branch protection.
8. Remove stale Firebase env names on Render.

## P1 code follow-ups
Suspended-shop mutations, subscription limits/billing, refund cap, safe-integer gaps, R2-in-transaction, public reservation abuse, RLS platform-flag trust, force MFA for super_admin, frontend FE-05/06/07/09/10/12.
