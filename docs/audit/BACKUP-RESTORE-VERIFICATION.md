# Backup / Restore Verification

Verified read-only via Neon API (2026-12-20):
- Project cosmatic, branch production (primary, created 2026-12-12), PG 18.
- history_retention_seconds = 21600 = 6 hours. That is the entire PITR window.
- No other branches exist. No restore has ever been drilled.

Implication: a bad migration or deletion noticed >6h later is UNRECOVERABLE
from Neon history. Current RPO ≈ up to 6h window only; RTO unknown (undrilled).

## Isolated restore procedure (owner approval to execute)
1. Neon console/API: create branch `restore-drill-YYYYMMDD` from production
   at a chosen timestamp within 6h. Non-destructive; prod untouched.
2. Connect read-only; verify table count, shop/product/order counts vs prod,
   spot-check Moon products and latest order.
3. Time the drill end-to-end = measured RTO. Record result here.
4. Delete drill branch after verification (owner approval).

## Recommendations before public launch
- Scheduled logical backup (pg_dump via direct connection from a host that
  can reach Neon, stored in private R2 bucket) — daily minimum.
- Or Neon paid plan with longer history retention.
- Repeat restore drill quarterly.

Classification: BLOCKED — recovery unverified; 6h retention is a P1 risk.
Do not claim backup readiness.
