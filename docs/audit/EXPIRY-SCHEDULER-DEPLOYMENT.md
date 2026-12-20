# Reservation-Expiry Scheduler Deployment

What it does: every 15 min (min 60s, batch 1-500, default 100) releases
expired public-checkout reservations across shops: restores stock, cancels
order, writes status history + audit `order.reservation_expired`.

Safety:
- Only orders with reserved_until <= now AND (pending_verification transfer
  OR confirmed cod_pending). Paid/confirmed/completed orders never match —
  it cannot expire an active paid order. Subscription rows untouched.
- FOR UPDATE SKIP LOCKED + status predicate: idempotent, overlap-safe across
  instances and vs owner endpoint; no double stock restore.
- One platform-context transaction per sweep; failure logged, server survives;
  timer unref'd; in-process overlap guard.
- Timezone: timestamptz vs ISO now — no local-time dependence.
- Restart: stateless; next tick catches up (batch-capped, oldest first).
- Kill switch: RESERVATION_EXPIRY_SCHEDULER_ENABLED=false (default on in prod only).

Staging test plan: seed expired transfer + COD + paid orders; run sweep twice;
assert stock restored once, paid untouched, audit rows present; kill mid-sweep
and re-run; set env false and assert no timer.

Monitoring: log line per release/failure only. No alerting yet (P2).

Classification: VERIFIED local (unit + service tests), READY FOR PRODUCTION
with owner approval. First prod sweep effect: cancels any already-expired
pending reservations — expected, audit-logged.
