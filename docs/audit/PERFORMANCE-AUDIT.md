# COSMATIC Performance Audit — Part 2 (2026-12-20)

Static audit only; no load test, no production metrics — all
runtime performance claims are UNVERIFIED.

## Verified (code)
- List endpoints paginate with `limit` ≤ 100; public product list
  clamps limit ≤ 100 and caps assistant product fetch (LIMIT 200).
- Part 2 caps: pagination `offset` ≤ 10000 (deep-offset scans
  bounded); LIMIT on financial categories (500), customer
  addresses (100), platform product variants (500), subscription
  plans (100), pending invites (200); reservation sweep batch
  clamped 1..500 with SKIP LOCKED.
- Known remaining unbounded-by-design lists (bounded by parent
  entity, acceptable): order items per order, images per product
  (max 8 enforced), variants per shop product (≤50 at create).
- N+1 patterns: per-item loops in order create/confirm, storefront
  checkout, catalog reorder — each bounded by validated array caps
  (≤50 items) and inside one transaction with row locks; correct
  under concurrency, linear in cart size. No unbounded N+1 found.
- Indexes: FK/lookup indexes in migrations; RLS predicates use
  shop_id leading columns. No EXPLAIN verification (no prod DB).

## Risks / open
- pg Pool: no max/timeouts configured (`src/db/client.js` only
  connectionString) — P2, tune with prod metrics.
- `/health` is liveness-only (no DB check) — by design for
  keepalive; readiness unknown.
- Frontend bundle: build passes with >500kB chunk warning
  (pre-existing); no code-splitting audit done.
- R2 image ops inside DB transaction, no timeout (BE-13).
- Render free-tier cold starts + keepalive dependency; Neon
  pooled connection behaviour unverified under load.
- No caching layer; public storefront hits DB per request
  (fine at pilot scale, unverified beyond).
