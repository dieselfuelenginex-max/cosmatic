-- COSMATIC DB-01 Foundation
-- Extension, DB roles, currencies + idempotent seed.
-- Run with the direct (migration) connection as cosmatic_migrator
-- or an admin role. Role passwords are set by ops outside migrations.

-- gen_random_uuid() is core PostgreSQL since v13; pgcrypto is
-- requested for parity but tolerated as unavailable (e.g. PGlite).
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pgcrypto unavailable, continuing with core gen_random_uuid()';
END
$$;

-- Roles (NOLOGIN here; ops grants LOGIN + password per environment).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cosmatic_app') THEN
    CREATE ROLE cosmatic_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cosmatic_migrator') THEN
    CREATE ROLE cosmatic_migrator NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cosmatic_readonly') THEN
    CREATE ROLE cosmatic_readonly NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE currencies (
  code char(3) PRIMARY KEY,
  name text NOT NULL,
  minor_unit_exponent smallint NOT NULL
    CONSTRAINT currencies_exponent_range CHECK (minor_unit_exponent BETWEEN 0 AND 3),
  is_active boolean NOT NULL DEFAULT true
);

-- Seed. MMK exponent 2 per ISO-4217 (approved 2026-12-12).
INSERT INTO currencies (code, name, minor_unit_exponent, is_active) VALUES
  ('MMK', 'Myanmar Kyat', 2, true),
  ('USD', 'US Dollar', 2, true),
  ('THB', 'Thai Baht', 2, true),
  ('SGD', 'Singapore Dollar', 2, true),
  ('JPY', 'Japanese Yen', 0, true)
ON CONFLICT (code) DO NOTHING;
