# COSMATIC — Catalog Improvements Report

**Date:** 2026-12-19 · **Status:** Implemented + tested locally.
**Not done:** production migration 0017, push, deploy, central seed on prod,
R2 live verification — all need explicit owner approval / credentials.

## Implemented

### Migration `0017_catalog_images_visibility.sql`
- `shop_products.is_published boolean NOT NULL DEFAULT true` + index.
- `shop_product_images`: composite tenant FK, url/object_key, alt,
  display_order, one-primary partial unique, dimensions/content-type/size,
  status draft|published, ENABLE+FORCE RLS tenant isolation, readonly revoked.
- `product_images` (central): url + metadata + status columns, object_key
  nullable (URL-added images).
- pg_trgm trigram indexes (guarded — created where extension exists, e.g.
  Neon; skipped with NOTICE on PGlite), brand/category indexes.

### Backend
- Central discovery `GET /products?search&brandId&categoryId&shopId`
  (alreadyAdded flag, membership-validated), `GET /products/:id` detail.
- Duplicate selection → friendly `409 ALREADY_ADDED`.
- Listing `PATCH/DELETE /shops/:shopId/products/:id` (publish toggle,
  overrides, archive). Shop list gains source/brand/category/images.
- Image CRUD shop + platform (max 8, primary, reorder, delete-promote,
  cross-tenant 404). URL-add always works.
- Upload `POST .../images/upload`: magic-byte + size (≤5MB) + dimension
  validation, then R2 SigV4 PUT (no new dependency), metadata+URL only in
  DB — never base64. Unconfigured R2 → `503 STORAGE_NOT_CONFIGURED`.
  Keys: `platform/catalog/{productId}/{imageId}.{ext}`,
  `shops/{shopId}/products/{shopProductId}/{imageId}.{ext}`.
- Storefront: published only, sold-out included with availability flag,
  images/brand/category, public detail endpoint with gallery; assistant
  and public orders respect `is_published`. Image resolution: shop →
  central → legacy `image_url`.

### Frontend
- Central catalog browse page (search/filter/detail/add, already-added).
- Products: publish toggle, sold-out badge, archive, image manager
  (URL add, canvas-resize upload ≤1200px, primary/reorder/delete, max 8).
- Storefront: sold-out cards, product detail modal with gallery/variants.
- i18n EN/MM for all new strings, design tokens/icons.

### Seed script
`scripts/seed-central-from-shop.js --shop-slug moon` (dry-run default,
`--apply` writes): brands/categories by slug, central products idempotent
by variant SKU/name, from the shop's custom products. Source listings
untouched. Parent runs on prod only after owner approval + migration 0017.

## Tests actually run
- Backend: **218/218, 13 files** (17 new catalog-image tests).
- Frontend: **54/54, 8 files**; production build passes.
- Not verified: real R2 PUT, live API end-to-end, Neon pg_trgm index
  creation, production anything.

## R2 setup (owner)
1. Cloudflare dashboard → R2 → create bucket e.g. `cosmatic-images`.
2. R2 → Manage API Tokens → create token with Object Read & Write on that
   bucket only. Copy Access Key ID + Secret Access Key + Account ID.
3. Bucket → Settings → Public access: connect a custom domain
   (e.g. `images.yourdomain.com`) or enable the r2.dev subdomain for
   testing. Payment slips must NOT use this bucket/domain.
4. Bucket CORS: allow `GET` from `https://cosmatic-web.onrender.com`
   (uploads go server-side, so no browser PUT CORS needed).
5. Render backend env vars:
   - `R2_ACCOUNT_ID=<account id>`
   - `R2_ACCESS_KEY_ID=<key id>`
   - `R2_SECRET_ACCESS_KEY=<secret>` (server only, never frontend)
   - `R2_BUCKET=cosmatic-images`
   - `R2_PUBLIC_BASE_URL=https://images.yourdomain.com`
   - optional `R2_ENDPOINT=https://<account>.r2.cloudflarestorage.com`
6. Redeploy backend; test one product image upload from the dashboard.

Until then: image URL adding works; file upload returns a clear
"storage not configured" message in the UI.

## Remaining blockers
- Owner approval: prod migration 0017 + deploy + central seed `--apply`.
- R2 credentials/domain (above) for live uploads.
- Thumbnail/medium/large variants: client canvas resize only for now;
  server-side variant generation deferred (no sharp native dependency).
