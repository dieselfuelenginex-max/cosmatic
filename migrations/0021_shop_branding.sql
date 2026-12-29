-- COSMATIC 0021 — Shop branding (logo + banner images).
-- Additive only: nullable columns on shops. logo_url/banner_url are
-- the public display URLs (R2 public bucket or an owner-supplied
-- http(s) URL fallback); *_object_key records the R2 object for
-- uploaded images so a replaced/removed image can be cleaned up.
-- NULL url = no image; the UI falls back to the shop initial letter.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS banner_url text;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS logo_object_key text;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS banner_object_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shops_logo_url_check'
  ) THEN
    ALTER TABLE shops ADD CONSTRAINT shops_logo_url_check
      CHECK (logo_url IS NULL OR (length(logo_url) <= 2048 AND logo_url ~ '^https?://'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shops_banner_url_check'
  ) THEN
    ALTER TABLE shops ADD CONSTRAINT shops_banner_url_check
      CHECK (banner_url IS NULL OR (length(banner_url) <= 2048 AND banner_url ~ '^https?://'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shops_logo_object_key_check'
  ) THEN
    ALTER TABLE shops ADD CONSTRAINT shops_logo_object_key_check
      CHECK (logo_object_key IS NULL OR length(logo_object_key) <= 512);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shops_banner_object_key_check'
  ) THEN
    ALTER TABLE shops ADD CONSTRAINT shops_banner_object_key_check
      CHECK (banner_object_key IS NULL OR length(banner_object_key) <= 512);
  END IF;
END $$;
