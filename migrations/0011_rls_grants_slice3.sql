-- COSMATIC Slice 3 — RLS policies + grants for DB-07..DB-08 tables
-- (DATABASE-SECURITY.md). Same transaction-local context and NULLIF
-- fail-closed pattern as 0004/0008.
-- TENANT: financial_*, subscriptions, subscription_invoices,
--   subscription_payments.
-- GLOBAL_READ: subscription_plans (platform-context writes only).
-- audit_logs: append-only; SELECT own-shop scope or platform;
--   platform rows (shop_id NULL) visible only in platform context;
--   INSERT own-shop scope, platform rows only in platform context.
-- PLATFORM: system_events, idempotency_keys.

ALTER TABLE financial_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_categories FORCE ROW LEVEL SECURITY;
ALTER TABLE financial_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_payments FORCE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE system_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_events FORCE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON financial_categories
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON financial_transactions
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON subscriptions
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON subscription_invoices
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON subscription_payments
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY global_read ON subscription_plans
  FOR SELECT USING (true);

CREATE POLICY platform_write ON subscription_plans
  FOR INSERT
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY platform_update ON subscription_plans
  FOR UPDATE
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY platform_delete ON subscription_plans
  FOR DELETE
  USING (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY audit_select ON audit_logs
  FOR SELECT
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY audit_insert ON audit_logs
  FOR INSERT
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY platform_only ON system_events
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY platform_only ON idempotency_keys
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  financial_categories, financial_transactions, subscription_plans,
  subscriptions, subscription_invoices, subscription_payments,
  system_events, idempotency_keys
TO cosmatic_app;

-- Append-only: no UPDATE/DELETE for the app role.
GRANT SELECT, INSERT ON audit_logs TO cosmatic_app;

GRANT SELECT ON
  financial_categories, financial_transactions, subscription_plans,
  subscriptions, subscription_invoices, subscription_payments,
  audit_logs, system_events, idempotency_keys
TO cosmatic_readonly;

GRANT ALL ON
  financial_categories, financial_transactions, subscription_plans,
  subscriptions, subscription_invoices, subscription_payments,
  audit_logs, system_events, idempotency_keys
TO cosmatic_migrator;
