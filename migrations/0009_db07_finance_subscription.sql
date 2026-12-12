-- COSMATIC Slice 3 — DB-07 finance + subscription
-- (DATABASE-DICTIONARY.md §11-12, OD-06 approved plan values).
-- Money is bigint minor units; MMK exponent 2, so
-- 15,000 MMK = 1,500,000 minor and 30,000 MMK = 3,000,000 minor.

CREATE TABLE financial_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  name text NOT NULL,
  direction text NOT NULL
    CONSTRAINT financial_categories_direction_check
    CHECK (direction IN ('income', 'expense')),
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT financial_categories_status_check
    CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_categories_shop_id_unique UNIQUE (shop_id, id),
  CONSTRAINT financial_categories_shop_direction_name_unique
    UNIQUE (shop_id, direction, name)
);

CREATE TABLE financial_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  category_id uuid,
  direction text NOT NULL
    CONSTRAINT financial_transactions_direction_check
    CHECK (direction IN ('income', 'expense')),
  amount_minor bigint NOT NULL
    CONSTRAINT financial_transactions_amount_check CHECK (amount_minor > 0),
  currency_code char(3) NOT NULL
    REFERENCES currencies(code) ON DELETE RESTRICT,
  description text,
  source_type text,
  source_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_transactions_category_fk
    FOREIGN KEY (shop_id, category_id)
    REFERENCES financial_categories (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX financial_transactions_shop_occurred_idx
  ON financial_transactions (shop_id, occurred_at);
CREATE INDEX financial_transactions_shop_direction_idx
  ON financial_transactions (shop_id, direction, occurred_at);

-- Direction must match the category direction (cross-table
-- invariant, DATABASE-SECURITY.md §6) — trigger, not app-only.
CREATE OR REPLACE FUNCTION financial_transaction_direction_matches()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  cat_direction text;
BEGIN
  IF NEW.category_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT direction INTO cat_direction
    FROM financial_categories
   WHERE shop_id = NEW.shop_id AND id = NEW.category_id;
  IF cat_direction IS NOT NULL AND cat_direction <> NEW.direction THEN
    RAISE EXCEPTION
      'financial transaction direction % does not match category direction %',
      NEW.direction, cat_direction
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER financial_transactions_direction_trigger
  BEFORE INSERT OR UPDATE OF direction, category_id, shop_id
  ON financial_transactions
  FOR EACH ROW EXECUTE FUNCTION financial_transaction_direction_matches();

CREATE TABLE subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  price_minor bigint NOT NULL
    CONSTRAINT subscription_plans_price_check CHECK (price_minor >= 0),
  currency_code char(3) NOT NULL
    REFERENCES currencies(code) ON DELETE RESTRICT,
  billing_period text NOT NULL
    CONSTRAINT subscription_plans_billing_period_check
    CHECK (billing_period IN ('monthly', 'yearly')),
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT subscription_plans_status_check
    CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- OD-06 approved seed (idempotent). null limit = unlimited.
-- grace_days 7: past_due read-only grace for paid plans.
INSERT INTO subscription_plans
  (code, name, price_minor, currency_code, billing_period, limits)
VALUES
  ('trial', 'Trial', 0, 'MMK', 'monthly',
   '{"managers":1,"products":50,"orders_per_month":100,"trial_days":14,"grace_days":0}'::jsonb),
  ('basic', 'Basic', 1500000, 'MMK', 'monthly',
   '{"managers":1,"products":200,"orders_per_month":300,"grace_days":7}'::jsonb),
  ('pro', 'Pro', 3000000, 'MMK', 'monthly',
   '{"managers":5,"products":null,"orders_per_month":null,"grace_days":7}'::jsonb)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL
    REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT subscriptions_status_check
    CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
  started_at timestamptz NOT NULL DEFAULT now(),
  current_period_start timestamptz NOT NULL,
  current_period_end timestamptz NOT NULL,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscriptions_shop_id_unique UNIQUE (shop_id, id),
  CONSTRAINT subscriptions_period_check
    CHECK (current_period_end > current_period_start)
);
CREATE UNIQUE INDEX subscriptions_one_active_per_shop
  ON subscriptions (shop_id)
  WHERE status IN ('trialing', 'active', 'past_due');
CREATE INDEX subscriptions_shop_status_idx
  ON subscriptions (shop_id, status);

CREATE TABLE subscription_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  invoice_number text NOT NULL,
  amount_minor bigint NOT NULL
    CONSTRAINT subscription_invoices_amount_check CHECK (amount_minor >= 0),
  currency_code char(3) NOT NULL
    REFERENCES currencies(code) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'issued'
    CONSTRAINT subscription_invoices_status_check
    CHECK (status IN ('issued', 'paid', 'void', 'overdue')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_invoices_subscription_fk
    FOREIGN KEY (shop_id, subscription_id)
    REFERENCES subscriptions (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT subscription_invoices_shop_id_unique UNIQUE (shop_id, id),
  CONSTRAINT subscription_invoices_shop_number_unique
    UNIQUE (shop_id, invoice_number)
);
CREATE INDEX subscription_invoices_shop_status_idx
  ON subscription_invoices (shop_id, status);

CREATE TABLE subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  subscription_invoice_id uuid NOT NULL,
  amount_minor bigint NOT NULL
    CONSTRAINT subscription_payments_amount_check CHECK (amount_minor > 0),
  currency_code char(3) NOT NULL
    REFERENCES currencies(code) ON DELETE RESTRICT,
  payment_method text NOT NULL
    CONSTRAINT subscription_payments_method_check
    CHECK (payment_method IN
      ('cash', 'kbzpay', 'wavepay', 'cb_pay', 'bank_transfer', 'other')),
  external_reference text,
  recorded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_payments_invoice_fk
    FOREIGN KEY (shop_id, subscription_invoice_id)
    REFERENCES subscription_invoices (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX subscription_payments_invoice_idx
  ON subscription_payments (shop_id, subscription_invoice_id);
