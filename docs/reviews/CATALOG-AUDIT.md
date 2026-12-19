# COSMATIC — Central Catalog / Shop Catalog / Storefront Audit

**Date:** 2026-12-19 · **Baseline:** `294c028` (first-party auth, production)
**Scope:** Audit only. No code, migration, push, or deploy performed for this brief.
**Production facts (owner-confirmed, not re-queried here):** Moon shop live with
100 custom products, public storefront `/s/moon` live, central catalog empty in
production, R2 not configured, email provider not configured, runtime AI disabled
(rule-based assistant fallback only).

---

## 1. Current architecture (what actually exists)

The three ownership layers in the brief **already exist** in schema and largely
in API/UI. This is not a greenfield catalog build; it is a completion/hardening
job concentrated on images, visibility semantics, and central-catalog discovery.

```text
Platform Admin ── products / product_variants / brands / categories /
│                 ingredients / product_ingredients / product_images (0003)
│                 platform CRUD API + Platform.jsx Catalog tab (master build)
│
Shop (tenant) ─── shop_products (XOR: central_product_id | custom_name, 0005)
│                 shop_product_variants (XOR: central_variant_id | custom name)
│                 product_prices + price_history (per shop variant, minor units)
│                 inventory_balances + inventory_movements (0006)
│                 metadata columns on shop_products (0012: category enum,
│                 image_url, skin_types, target_concerns, key_ingredients, …)
│
Public ────────── GET /public/shops/:slug (search/category/page/limit)
                  POST /public/shops/:slug/orders (+ idempotency, slip, COD)
                  POST /public/shops/:slug/assistant (deterministic fallback)
                  Storefront.jsx: grid, cart drawer, checkout, AI widget
```

Auth: first-party cookie sessions (0014), CSRF + Origin, shop membership
checked server-side, platform-admin path separate with optional TOTP MFA gate
on destructive actions. Tenant context is transaction-scoped
(`withTenantContext`, `SET LOCAL ROLE cosmatic_app` + `app.shop_id`).

## 2. Schema table map (catalog-relevant)

| Table | Migration | Role | Notes |
|---|---|---|---|
| `categories` | 0003 | Central, hierarchical (`parent_id`), slug unique per parent, active/archived | `name_my` Burmese name |
| `brands` | 0003 | Central, slug unique, active/archived | |
| `products` | 0003 | **Central product** (= brief's `platform_products`) | status draft/active/archived; category/brand FK RESTRICT |
| `product_variants` | 0003 | Central variants, sku/barcode globally unique (partial), attributes jsonb | |
| `ingredients`, `product_ingredients` | 0003 | Central ingredient taxonomy | display_order |
| `product_images` | 0003 | Central images: `object_key` UNIQUE, alt, display_order, one-primary partial unique index, variant FK composite | **Table exists; no API/UI writes or reads it** (see §4) |
| `shop_products` | 0005+0012 | Shop listing XOR custom product | `shop_products_xor_check`; unique `(shop_id, central_product_id)` = duplicate-selection prevention; status active/inactive/archived; 0012 adds category enum (6 values), single `image_url`, skin/concern/ingredient arrays, how_to_use, avoid_warnings |
| `shop_product_variants` | 0005 | Shop variant XOR central variant | trigger `check_shop_variant_central_parent`; unique `(shop_id, central_variant_id)`, unique `(shop_id, sku)`; `attributes_override` |
| `product_prices`, `price_history` | 0005 | Per-shop-variant price, minor units, currency=shop currency trigger | history append-style |
| `inventory_balances`, `inventory_movements` | 0006 | Per-shop-variant stock ledger | no negative stock; movements append-only |
| `orders`, `order_items` | 0007+0013+0015 | Public + owner orders, snapshots, payment_status split | slip base64 interim |

RLS: enabled + FORCED on catalog and tenant tables (0004/0008). Central catalog:
`global_read` SELECT + `platform_write` policies — shop users can read central
rows, only platform context writes. Tenant tables: `tenant_isolation` on
`app.shop_id`; missing context fails closed. Drizzle schema mirrors this in
`src/db/schema/catalog.js` + `shop-catalog.js`.

Naming decision: keep existing names (`products` = platform products,
`central_product_id` = brief's `platform_product_id`). Renaming would churn
every query, RLS policy, and test for zero functional gain. Document the
mapping instead (this file).

## 3. What already satisfies the brief

**Central catalog (A)**
- Platform-admin CRUD: create category/brand/product+variants (`routes.js`
  `/platform/*`), list/search/status-filter/patch/archive for
  categories/brands/products/ingredients, product detail, variant
  create/patch/archive, ingredient link/unlink (`platform-routes.js`,
  `services/platform-admin.js`), Platform.jsx Catalog tab UI.
- Shop users cannot mutate central rows: platform routes require platform
  admin; RLS `platform_write` backstops it.
- Archived central product: cannot be newly selected (selection requires
  `status='active'`), and archiving **inactivates existing shop listings**
  (OD-02, `deactivateShopListingsForProduct`). Order snapshots unaffected.

**Shop catalog (B)**
- Selection creates association only (`central_product_id` + variant links);
  no central data copied. Duplicate selection prevented by unique indexes at
  product and variant level.
- Independent per-shop price (`product_prices`), stock (inventory ledger),
  shop SKU (`shop_product_variants.sku`), display/description overrides.
- Same central product in two shops with different price/stock: supported by
  design (tenant-scoped rows). Explicit two-shop test: **missing** (see §7).
- Browse/select UI: `AddCentral` in Products.jsx — client-side name search
  over first 100 central products, variant checkboxes, add button.

**Custom products (C)**
- Full create flow (name, variant, category, price, stock, image URL,
  skincare metadata), tenant-isolated, publishable on storefront (Moon's 100
  production products are exactly this), never auto-promoted to central.

**Storefront**
- Only that shop's `status='active'` product+variant, priced, in-stock rows;
  search (name/SKU ILIKE, escaped), category filter, pagination (limit ≤100),
  rate-limited public endpoints, subscription policy on checkout, idempotent
  orders, DB-priced, stock deducted transactionally.
- No tenant IDs/secrets leaked beyond shop id/name/slug/currency/payment info;
  other shops unreachable (slug resolution + tenant context + RLS).

**Images (partial)**
- `product_images` table design is sound (object_key, ordering, primary).
- Slip storage adapter exists (`src/storage/slip-storage.js`): magic-byte
  validation, 2MB cap, R2-configured-but-unimplemented fails loudly rather
  than silently falling back. Reusable validation for product images.

## 4. Gaps vs brief

1. **Product images are a single external `image_url` text field** on
   `shop_products` (0012). No upload, no gallery, no `shop_product_images`
   table, central `product_images` never read/written by API or UI, storefront
   shows `image_url` only — a shop selecting a central product gets **no image
   at all** unless it pastes a URL. Brief's "never Base64 in PostgreSQL" is
   currently violated only by payment slips (documented interim, R2 pending),
   not product images.
2. **No R2 client at all**: no S3 SDK dependency, no signed URLs, no product
   image upload endpoint, no thumbnail/medium/large generation, no lifecycle
   (reorder/primary/delete/replace/orphan cleanup).
3. **No publish/visibility flag separate from status.** Storefront visibility
   = `shop_products.status='active'` AND variant active AND priced AND
   in-stock. A shop cannot hide a product from the storefront while keeping
   it sellable in-shop, nor show an out-of-stock product as "sold out"
   (brief wants availability display; today out-of-stock = invisible).
4. **Custom products have no brand/category FK** — brand is free text inside
   the name (Moon import: "COSRX — …"), category is a 6-value enum, not the
   central `categories` tree. Storefront category pills use the enum; central
   category/brand never surface publicly (no brand field in public API).
5. **Central discovery is thin**: `GET /products` (shop-facing) has no
   search/brand/category/status filters (active only, limit/offset), no
   images, no detail endpoint for shop users; AddCentral filters client-side
   over ≤100 rows, no pagination, no already-added indicator (re-adding hits
   the unique index → raw conflict error), no removal of a selected product
   (no PATCH/DELETE on `/shops/:shopId/products/:id` at all — listings also
   cannot be edited/deactivated from API/UI today).
6. **No public product detail endpoint/page or gallery** — storefront is
   list + cart only; description/how-to-use render inline on cards.
7. **Search indexes**: no trigram/GIN index on product names; ILIKE search is
   seq-scan at scale. Fine at current size, needed before "large catalog".
8. **Central catalog is empty in production** — the whole central layer is
   implemented+tested locally but has zero production data or seed source.
9. Image dimension validation, 5MB/8-per-product limits, draft-private vs
   published-public serving: none exist yet (no upload path to attach them to).

## 5. Proposed ERD (additive only, sketch — not applied)

```text
products ──< product_images            (exists; add: width, height,
  │                                      content_type, byte_size, status
  │                                      draft|published, variant keys
  │                                      thumb_key/medium_key/large_key
  │                                      OR derive keys by convention)
  │
shop_products ──< shop_product_images   (NEW: id, shop_id, shop_product_id
  │                composite FK (shop_id, shop_product_id), object_key UNIQUE,
  │                alt_text, display_order, is_primary partial-unique,
  │                width/height/content_type/byte_size, status, timestamps;
  │                RLS tenant_isolation like other shop tables)
  │
shop_products += storefront_visible boolean NOT NULL DEFAULT true
                 brand_id uuid NULL REFERENCES brands (custom products;
                 central-linked rows read brand via products.brand_id)
                 category_id uuid NULL REFERENCES categories
                 (keep 0012 enum during transition; backfill map
                 cleanser/serum/… to seeded central categories, then
                 deprecate enum in a later contract migration)
```

Image resolution rule for storefront/detail (single source of truth):
shop images if any → else central `product_images` (published only) → else
legacy `image_url` → else placeholder. Central image file is referenced,
never copied into shop storage.

## 6. Ownership rules, R2 design, API additions

**Ownership:** central rows writable only in platform context; shop listing
references central by ID; overrides limited to display name/description/price/
stock/SKU/visibility/shop images; custom rows fully shop-owned; archiving
central inactivates listings (existing OD-02) and blocks new selection;
removing a listing = status archived (soft), never hard delete (order history
FKs). Explicit `source` column unnecessary — XOR constraint already encodes
platform vs custom unambiguously; expose `source: 'platform'|'custom'` in API
serialization only.

**R2 keys** (server-generated, UUID image id, no client filename):
- `platform/catalog/{product_id}/{image_id}/{thumb|medium|large}.webp`
- `shops/{shop_id}/products/{shop_product_id}/{image_id}/{size}.webp`
- Slips stay in a **separate private bucket/prefix** `private/slips/…`,
  never on the public image domain; signed GET only, owner-scoped.
- Draft images: private bucket or unpublished status + signed URL; published:
  public custom domain. Upload flow: API authorizes → server validates
  magic bytes/size/dimensions → PUT to R2 → DB row in same request; on DB
  failure delete object (compensating), on delete failure queue orphan
  cleanup (retry table/job), replace = new key + delete old after commit.
- Processing: WebP thumb 200 / medium 600 / large 1200. `sharp` is a native
  module — same Render-build risk class as argon2 (which did deploy); spike
  on staging first. Fallback: client-side canvas resize (already used for
  slip compression) uploading 3 sizes, server validates each. Owner decision.

**API additions** (extend, don't duplicate):
- Platform: `POST/PATCH/DELETE /platform/products/:id/images[/:imageId]`
  (upload, reorder, primary, delete), same shape for shop:
  `/shops/:shopId/products/:id/images[/:imageId]`.
- Shop discovery: extend `GET /products` with `search, brandId, categoryId,
  status` + images + `alreadyAdded` flag; `GET /products/:id` detail.
- Shop listing: `PATCH /shops/:shopId/products/:id`
  (status, storefront_visible, overrides), `DELETE` = archive.
- Public: `GET /public/shops/:slug/products/:id` detail + gallery + variants;
  list gains brand, category name, image set (thumb), availability state.
  Visibility rule becomes: active + storefront_visible + priced
  (+ stock>0 unless owner chooses sold-out display).

**Security/RLS:** new table gets ENABLE+FORCE RLS, tenant_isolation policy,
grants matching 0008 pattern, readonly role excluded from private metadata;
upload endpoints behind session+CSRF+Origin, membership check, rate limit;
signed URLs short-lived; object keys never client-chosen; cross-shop image
access impossible because keys embed shop_id and API resolves via tenant rows.

## 7. Migration plan, test plan, checklist

**Migration (additive, one file `0017_catalog_images_visibility.sql`):**
create `shop_product_images`, extend `product_images` metadata columns,
add `storefront_visible`/`brand_id`/`category_id` to `shop_products`,
trigram index on central + shop product names (`pg_trgm`), RLS+grants.
Backfill: none required (defaults preserve current behavior); optional
category-enum→category_id mapping after seeding central categories.
Rollback: drop new table/columns (no existing data touched). Production
apply only with explicit owner approval + Neon restore point.

**Tests to add:** two-shop same-central-product independence; duplicate
selection friendly 409; archived central blocked + listings inactivated
(exists partially); shop user cannot write central (exists via platform
tests — verify); custom isolation; image upload valid/invalid-type/oversize/
unauthorized/cross-tenant/primary/reorder/delete/orphan-compensation (mock
R2 adapter); storefront visibility flag, sold-out policy, brand/category in
public payload, no private leakage; central search filters server-side.

**Existing coverage:** db.test.js (product_images constraints, XOR, RLS),
slice2/slice4 (shop catalog, pricing, inventory), phase2a-storefront
(public fetch/search/pagination/checkout/isolation), members-platform
(catalog CRUD/archive), assistant-demo (metadata). No image-upload,
visibility, two-shop-central, or gallery tests — because features don't exist.

**Checklist:** ☐ owner decisions (§8) ☐ migration 0017 ☐ R2 adapter +
image service ☐ platform/shop image APIs ☐ discovery filters + detail ☐
listing PATCH/archive ☐ storefront detail/gallery/brand ☐ Products.jsx
gallery manager + AddCentral filters ☐ tests ☐ staging verify ☐ prod approval.

## 8. Owner decisions needed

1. **R2**: account/bucket/credentials + public custom domain — without these,
   uploads cannot go live (code can be built against adapter + mock).
2. **Visibility semantics**: separate `storefront_visible` flag (recommended)
   and show sold-out products or keep hiding out-of-stock?
3. **Image processing**: `sharp` server-side (native risk, spike first) vs
   client canvas resize (no native dep, less control)?
4. **Central catalog seed source**: who populates it — manual platform-admin
   entry, import Moon's 100 products upward into central, or supplier feed?
   Until seeded, central layer is empty in production.
5. Custom-product brand/category: FK to central brands/categories
   (recommended) vs keep free-text/enum?

## 9. Honest status

| Area | Implemented | Tested | Production-verified |
|---|---|---|---|
| Central schema + admin CRUD | ✅ | ✅ local | ❌ empty catalog |
| Shop select/custom/price/stock | ✅ | ✅ local | ✅ custom (Moon 100); central select ❌ |
| Storefront list/cart/checkout | ✅ | ✅ | ✅ live `/s/moon` |
| Product images (upload/gallery/R2) | ❌ URL field only | ❌ | ❌ |
| Visibility flag / sold-out display | ❌ | ❌ | ❌ |
| Central discovery filters/detail | ⚠️ basic | ⚠️ | ❌ |
