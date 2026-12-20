# Production Rollback Plan — local-fix package

Package: ledger 0019 (additive), scheduler, headers, query caps.
No business-data migration; backward compatible with current prod code.

## Rollback per change
- Code (scheduler/headers/caps): redeploy previous commit 77267b5 on Render
  (manual deploy; auto-deploy off). Scheduler also killable instantly via
  RESERVATION_EXPIRY_SCHEDULER_ENABLED=false + restart, no redeploy.
- Ledger: leave schema_migrations in place (harmless); or DROP TABLE to
  return to pre-package state. Baseline rows are metadata only.
- Data effects to accept, not roll back: reservations cancelled by scheduler
  stay cancelled (audit-logged, stock restored) — re-creating them would
  corrupt stock. Review audit log before any manual compensation.

## Triggers
Health check fail, storefront 5xx, checkout regression, unexpected mass
reservation cancellations, ledger checksum abort.

## Order of operations (deploy)
1. Backup check (6h window) -> 2. baseline ledger -> 3. apply 0019 ->
4. push + manual Render deploy api+web -> 5. verify /health, /s/moon,
public API, headers present, scheduler log line -> 6. watch 1h.

Classification: READY FOR PRODUCTION, REQUIRES OWNER APPROVAL for each step.
