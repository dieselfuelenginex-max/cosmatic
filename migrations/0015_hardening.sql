-- COSMATIC hardening (workstream B) — spec §4-5, brief §7.
-- Additive only; historical migrations are not rewritten.
-- (0014 belongs to the parallel auth workstream.)
--
-- 1. orders.payment_status: payment state modelled separately
--    from fulfillment state (orders.status). Values:
--      unpaid               internal draft/confirmed, or cancelled
--                           before any payment was verified
--      pending_verification kbzpay/wavepay slip awaiting owner check
--      cod_pending          COD placed, cash due on delivery
--      partial              allocations cover part of the total
--      paid                 verified transfer, COD collected, or
--                           allocations cover the total
--      refunded             recorded refunds returned the paid amount
--    Fulfillment (orders.status) stays
--    draft/pending_verification/confirmed/delivering/completed/
--    cancelled. Transfer orders keep fulfillment
--    'pending_verification' for compatibility, but payment_status
--    is what the UI keys on; COD orders are fulfillment
--    'confirmed' from placement (nothing to verify).
--
-- 2. orders.reserved_until: public-checkout stock reservation
--    expiry. Stock is deducted at placement; unpaid transfer
--    orders hold it 48h, COD orders 7 days. Expiry release is
--    idempotent (service + owner endpoint; no scheduler yet).
--    NULL = no live reservation (internal orders, paid orders,
--    completed/cancelled).
--
-- 3. orders.payment_slip_storage_key: future R2 object key.
--    BLOCKER: R2 is not configured, so slips stay base64 in
--    payment_slip_url behind strict magic-byte + <=2MB validation
--    (src/storage/slip-storage.js). The slip CHECK accepts either.
--
-- 4. Public checkout idempotency reuses idempotency_keys (0010):
--    scope 'shop:<shopId>:public:public_order.create', unique
--    (scope, idempotency_key) + request hash + stored response.
--    No schema change needed there.
--
-- Existing RLS policies and table-level grants already cover the
-- new columns (orders is a tenant table since 0008).

ALTER TABLE orders
  ADD COLUMN payment_status text NOT NULL DEFAULT 'unpaid'
    CONSTRAINT orders_payment_status_check
    CHECK (payment_status IN ('unpaid', 'pending_verification',
                              'cod_pending', 'partial', 'paid',
                              'refunded')),
  ADD COLUMN reserved_until timestamptz,
  ADD COLUMN payment_slip_storage_key text;

ALTER TABLE orders DROP CONSTRAINT orders_payment_slip_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_payment_slip_check
  CHECK (payment_method IS NULL
         OR payment_method = 'cod'
         OR payment_slip_url IS NOT NULL
         OR payment_slip_storage_key IS NOT NULL);

-- Backfill, allocation-derived first (recorded payments are the
-- most authoritative signal), then public-method rules for the
-- remainder. Ambiguous legacy state: a cancelled transfer order
-- with no allocations is 'unpaid' (slip may or may not have been
-- genuine; no money was recorded as received).
UPDATE orders o
   SET payment_status = CASE
         WHEN agg.allocated > 0 AND agg.refunded >= agg.allocated
           THEN 'refunded'
         WHEN agg.allocated - agg.refunded >= o.total_minor
           THEN 'paid'
         WHEN agg.allocated - agg.refunded > 0
           THEN 'partial'
         ELSE o.payment_status
       END
  FROM (
    SELECT o2.id,
           COALESCE((SELECT SUM(amount_minor) FROM payment_allocations pa
                      WHERE pa.shop_id = o2.shop_id
                        AND pa.order_id = o2.id), 0) AS allocated,
           COALESCE((SELECT SUM(amount_minor) FROM refunds rf
                      WHERE rf.shop_id = o2.shop_id
                        AND rf.order_id = o2.id
                        AND rf.status = 'recorded'), 0) AS refunded
      FROM orders o2
  ) agg
 WHERE agg.id = o.id
   AND (agg.allocated > 0 OR agg.refunded > 0);

-- Transfer orders still awaiting slip verification: 48h hold
-- counted from placement (already-expired holds release on the
-- first release-expired call).
UPDATE orders
   SET payment_status = 'pending_verification',
       reserved_until = created_at + interval '48 hours'
 WHERE payment_method IN ('kbzpay', 'wavepay')
   AND status = 'pending_verification'
   AND payment_status = 'unpaid';

-- Transfer orders the owner already advanced: slip was verified.
UPDATE orders
   SET payment_status = 'paid'
 WHERE payment_method IN ('kbzpay', 'wavepay')
   AND status IN ('confirmed', 'delivering', 'completed')
   AND payment_status = 'unpaid';

-- Legacy COD orders sat in pending_verification although there is
-- no slip to verify: fulfillment becomes 'confirmed', payment
-- 'cod_pending', 7-day reservation from placement.
UPDATE orders
   SET status = 'confirmed',
       payment_status = 'cod_pending',
       confirmed_at = COALESCE(confirmed_at, created_at),
       reserved_until = created_at + interval '7 days'
 WHERE payment_method = 'cod'
   AND status = 'pending_verification'
   AND payment_status = 'unpaid';

UPDATE orders
   SET payment_status = 'cod_pending',
       reserved_until = created_at + interval '7 days'
 WHERE payment_method = 'cod'
   AND status = 'confirmed'
   AND payment_status = 'unpaid';

UPDATE orders
   SET payment_status = 'cod_pending'
 WHERE payment_method = 'cod'
   AND status = 'delivering'
   AND payment_status = 'unpaid';

-- Completed COD: cash was collected on delivery.
UPDATE orders
   SET payment_status = 'paid'
 WHERE payment_method = 'cod'
   AND status = 'completed'
   AND payment_status = 'unpaid';

-- Expiry sweep lookup: only live reservations matter.
CREATE INDEX orders_reserved_until_idx
  ON orders (reserved_until)
  WHERE reserved_until IS NOT NULL
    AND status IN ('pending_verification', 'confirmed');
