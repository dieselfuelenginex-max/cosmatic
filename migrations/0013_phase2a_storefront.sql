-- COSMATIC Phase 2A — public storefront.
-- Additive only. Existing RLS policies and table-level grants cover
-- the new columns (shops/orders are already tenant tables).
--
-- shops.payment_info: NOT NULL DEFAULT '{}'::jsonb (chosen over
-- nullable so readers never branch on NULL). Shape validated in the
-- application layer:
--   { "kbzpay": {"name": text, "phone": text} | null,
--     "wavepay": {"name": text, "phone": text} | null }
-- Missing keys are normalized to null by the API.
--
-- Public (unauthenticated customer) orders have no internal user, so
-- the actor columns on orders / order_status_history /
-- inventory_movements become nullable: NULL actor = public customer.
-- audit_logs.actor_user_id is already nullable (0010).

ALTER TABLE shops
  ADD COLUMN payment_info jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE orders
  ADD COLUMN customer_name text,
  ADD COLUMN customer_phone text,
  ADD COLUMN shipping_address text,
  ADD COLUMN customer_note text,
  ADD COLUMN payment_method text
    CONSTRAINT orders_payment_method_check
    CHECK (payment_method IS NULL
           OR payment_method IN ('kbzpay', 'wavepay', 'cod')),
  ADD COLUMN payment_slip_url text,
  ADD CONSTRAINT orders_payment_slip_check
    CHECK (payment_method IS NULL
           OR payment_method = 'cod'
           OR payment_slip_url IS NOT NULL);

-- Storefront lifecycle: pending_verification (public order placed,
-- stock already deducted, slip awaiting owner check) and delivering
-- join the existing draft/confirmed/completed/cancelled.
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_status_check
  CHECK (status IN ('draft', 'pending_verification', 'confirmed',
                    'delivering', 'completed', 'cancelled'));

ALTER TABLE orders ALTER COLUMN created_by_user_id DROP NOT NULL;
ALTER TABLE order_status_history
  ALTER COLUMN changed_by_user_id DROP NOT NULL;
ALTER TABLE inventory_movements
  ALTER COLUMN created_by_user_id DROP NOT NULL;

-- Owner order list: newest first per shop + status filter.
-- (shops.slug already has a UNIQUE constraint/index — no duplicate.)
CREATE INDEX orders_shop_status_created_idx
  ON orders (shop_id, status, created_at DESC);
