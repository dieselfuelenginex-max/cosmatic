-- COSMATIC 0020 — Profile phone number (UI/UX audit slice 5).
-- Additive only: nullable column, COD contact value.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_phone_check'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_phone_check
      CHECK (phone IS NULL OR length(phone) BETWEEN 5 AND 20);
  END IF;
END $$;
