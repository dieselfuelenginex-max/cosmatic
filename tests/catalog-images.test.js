import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pglitePool, seedUserSession } from './helpers/auth.js';
import { validateProductImage } from '../src/storage/product-images.js';

/**
 * Catalog images + visibility (migration 0017): duplicate select
 * 409, two-shop independence, archived central blocked, storefront
 * visibility/sold-out, public detail no-leak, image gallery
 * max-8/primary/reorder/delete/cross-tenant, upload validation
 * (400) before storage check (503 unconfigured), platform image
 * CRUD auth.
 */

const MIGRATIONS = [
  '0001_db01_foundation.sql',
  '0002_db02_auth_tenancy.sql',
  '0003_db03_central_catalog.sql',
  '0004_rls_grants.sql',
  '0005_db04_shop_catalog_pricing.sql',
  '0006_db05_inventory.sql',
  '0007_db06_customers_orders_payments.sql',
  '0008_rls_grants_slice2.sql',
  '0009_db07_finance_subscription.sql',
  '0010_db08_audit_ops.sql',
  '0011_rls_grants_slice3.sql',
  '0012_product_metadata.sql',
  '0013_phase2a_storefront.sql',
  '0014_first_party_auth.sql', '0020_user_phone.sql', '0021_shop_branding.sql',
  '0022_competitor_features.sql',
  '0015_hardening.sql',
  '0016_members_platform.sql',
  '0017_catalog_images_visibility.sql',
  '0023_full_payment_cod.sql',
  '0018_mfa_lockout_recovery.sql',
];

// 1x1 transparent PNG.
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

let db;
let app;
let ADMIN;
let OWNER_A;
let OWNER_B;
let shopA;
let shopB;
let brandId;
let categoryId;
let centralId;
let centralVariant30;
let centralVariant50;
let listingA;
let listingB;
let soldOutId;
let hiddenId;

beforeAll(async () => {
  // Uploads must be unconfigured for the 503 tests.
  for (const key of [
    'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET', 'R2_PUBLIC_BASE_URL', 'R2_ENDPOINT',
  ]) {
    delete process.env[key];
  }
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }
  ADMIN = (await seedUserSession(db, {
    email: 'admin@example.com', platformAdmin: true,
  })).headers;
  OWNER_A = (await seedUserSession(db, { email: 'a@example.com' })).headers;
  OWNER_B = (await seedUserSession(db, { email: 'b@example.com' })).headers;
  app = createApp({ pool: pglitePool(db) });

  const brand = await request(app).post('/platform/brands').set(ADMIN)
    .send({ name: 'GlowLab', slug: 'glowlab' }).expect(201);
  brandId = brand.body.brand.id;
  const category = await request(app).post('/platform/categories').set(ADMIN)
    .send({ name: 'Serums', slug: 'serums' }).expect(201);
  categoryId = category.body.category.id;
  const product = await request(app).post('/platform/products').set(ADMIN)
    .send({
      name: 'Central Serum',
      description: 'Central description',
      brandId,
      categoryId,
      variants: [
        { name: '30ml', sku: 'CS-30' },
        { name: '50ml', sku: 'CS-50' },
      ],
    }).expect(201);
  centralId = product.body.product.id;
  [centralVariant30, centralVariant50] = product.body.variants.map((v) => v.id);

  // Central gallery: first image auto-primary.
  const img1 = await request(app)
    .post(`/platform/products/${centralId}/images`).set(ADMIN)
    .send({ url: 'https://cdn.example.com/central-1.jpg', altText: 'front' })
    .expect(201);
  expect(img1.body.image.isPrimary).toBe(true);
  await request(app)
    .post(`/platform/products/${centralId}/images`).set(ADMIN)
    .send({ url: 'https://cdn.example.com/central-2.jpg', altText: 'back' })
    .expect(201);

  shopA = (await request(app).post('/shops').set(OWNER_A)
    .send({ name: 'Shop A', slug: 'catalog-a', currencyCode: 'MMK' })
    .expect(201)).body.shop.id;
  shopB = (await request(app).post('/shops').set(OWNER_B)
    .send({ name: 'Shop B', slug: 'catalog-b', currencyCode: 'MMK' })
    .expect(201)).body.shop.id;

  const selectA = await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
    .send({
      centralProductId: centralId,
      variants: [{ centralVariantId: centralVariant30, priceMinor: 1000000, stockQuantity: 5 }],
    }).expect(201);
  listingA = selectA.body.product.id;
  expect(selectA.body.product.is_published).toBe(true);

  const selectB = await request(app).post(`/shops/${shopB}/products`).set(OWNER_B)
    .send({
      centralProductId: centralId,
      variants: [{ centralVariantId: centralVariant30, priceMinor: 2000000, stockQuantity: 0 }],
    }).expect(201);
  listingB = selectB.body.product.id;
});

describe('central discovery', () => {
  it('search/brand/category filters + alreadyAdded + primary image', async () => {
    const res = await request(app)
      .get(`/products?search=central&brandId=${brandId}&categoryId=${categoryId}&shopId=${shopA}`)
      .set(OWNER_A).expect(200);
    expect(res.body.total).toBe(1);
    const [p] = res.body.products;
    expect(p.alreadyAdded).toBe(true);
    expect(p.shopProductId).toBe(listingA);
    expect(p.brand).toMatchObject({ name: 'GlowLab' });
    expect(p.category).toMatchObject({ name: 'Serums' });
    expect(p.primaryImage.url).toBe('https://cdn.example.com/central-1.jpg');
    expect(p.imageUrl).toBe('https://cdn.example.com/central-1.jpg');

    const noMatch = await request(app)
      .get('/products?search=no-such-thing').set(OWNER_A).expect(200);
    expect(noMatch.body.total).toBe(0);
  });

  it('alreadyAdded shopId requires membership (404 for non-member)', async () => {
    await request(app).get(`/products?shopId=${shopA}`).set(OWNER_B).expect(404);
    await request(app).get(`/products/${centralId}?shopId=${shopA}`)
      .set(OWNER_B).expect(404);
  });

  it('GET /products/:id detail with variants/images/brand/category', async () => {
    const res = await request(app).get(`/products/${centralId}?shopId=${shopB}`)
      .set(OWNER_B).expect(200);
    expect(res.body.product).toMatchObject({
      name: 'Central Serum',
      alreadyAdded: true,
      shopProductId: listingB,
    });
    expect(res.body.product.variants).toHaveLength(2);
    expect(res.body.product.images).toHaveLength(2);
    expect(res.body.product.brand.name).toBe('GlowLab');
    expect(res.body.product.category.name).toBe('Serums');
  });
});

describe('duplicate select + two-shop independence', () => {
  it('duplicate select is a friendly 409 ALREADY_ADDED', async () => {
    const res = await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
      .send({
        centralProductId: centralId,
        variants: [{ centralVariantId: centralVariant50, priceMinor: 1 }],
      }).expect(409);
    expect(res.body.error.code).toBe('ALREADY_ADDED');
  });

  it('same central product in two shops keeps independent price/stock', async () => {
    const pubA = await request(app).get('/public/shops/catalog-a').expect(200);
    const rowA = pubA.body.products.find((p) => p.id === listingA);
    expect(rowA).toMatchObject({ priceMinor: 1000000, stock: 5, availability: 'in_stock' });
    // Central image fallback (shop A has no gallery yet), brand/category.
    expect(rowA.imageUrl).toBe('https://cdn.example.com/central-1.jpg');
    expect(rowA.images).toHaveLength(2);
    expect(rowA.brandName).toBe('GlowLab');
    expect(rowA.categoryName).toBe('Serums');

    const pubB = await request(app).get('/public/shops/catalog-b').expect(200);
    const rowB = pubB.body.products.find((p) => p.id === listingB);
    // Sold out but priced: still listed, as sold_out.
    expect(rowB).toMatchObject({ priceMinor: 2000000, stock: 0, availability: 'sold_out' });
  });

  it('archived central product cannot be newly selected', async () => {
    const old = await request(app).post('/platform/products').set(ADMIN)
      .send({ name: 'Old Cream', variants: [{ name: 'Jar' }] }).expect(201);
    await request(app).delete(`/platform/products/${old.body.product.id}`)
      .set(ADMIN).expect(200);
    await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
      .send({
        centralProductId: old.body.product.id,
        variants: [{ centralVariantId: old.body.variants[0].id, priceMinor: 100 }],
      }).expect(404);
    // And it disappears from discovery/detail.
    await request(app).get(`/products/${old.body.product.id}`)
      .set(OWNER_A).expect(404);
  });
});

describe('visibility + sold-out + public detail', () => {
  beforeAll(async () => {
    const soldOut = await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
      .send({
        customName: 'Sold Out Custom',
        category: 'moisturizer',
        imageUrl: 'https://example.com/soldout.jpg',
        howToUse: 'Use daily',
        variants: [{ customVariantName: 'Jar', priceMinor: 500000, stockQuantity: 0 }],
      }).expect(201);
    soldOutId = soldOut.body.product.id;

    const hidden = await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
      .send({
        customName: 'Hidden Custom',
        variants: [{ customVariantName: 'Jar', priceMinor: 500000, stockQuantity: 9 }],
      }).expect(201);
    hiddenId = hidden.body.product.id;
    const patched = await request(app)
      .patch(`/shops/${shopA}/products/${hiddenId}`).set(OWNER_A)
      .send({ isPublished: false }).expect(200);
    expect(patched.body.product.isPublished).toBe(false);
    expect(patched.body.product.status).toBe('active');
  });

  it('public list: sold-out shown, unpublished hidden', async () => {
    const res = await request(app).get('/public/shops/catalog-a').expect(200);
    const names = res.body.products.map((p) => p.name);
    expect(names).toContain('Sold Out Custom');
    expect(names).not.toContain('Hidden Custom');
    const row = res.body.products.find((p) => p.id === soldOutId);
    expect(row).toMatchObject({ availability: 'sold_out', stock: 0 });
    // Legacy image_url fallback.
    expect(row.imageUrl).toBe('https://example.com/soldout.jpg');
    expect(row.images).toHaveLength(1);
  });

  it('public detail: gallery/variants, 404 unpublished/other shop, no leak', async () => {
    const res = await request(app)
      .get(`/public/shops/catalog-a/products/${listingA}`).expect(200);
    expect(res.body.product).toMatchObject({
      id: listingA,
      name: 'Central Serum',
      brandName: 'GlowLab',
      categoryName: 'Serums',
      availability: 'in_stock',
    });
    expect(res.body.product.images).toHaveLength(2);
    expect(res.body.product.variants).toHaveLength(1);
    const raw = JSON.stringify(res.body);
    for (const leaked of [
      'object_key', 'objectKey', 'created_by', 'shop_id', 'central_product_id',
    ]) {
      expect(raw).not.toContain(leaked);
    }

    await request(app).get(`/public/shops/catalog-a/products/${hiddenId}`).expect(404);
    // Shop B's listing under shop A's slug.
    await request(app).get(`/public/shops/catalog-a/products/${listingB}`).expect(404);
    await request(app).get('/public/shops/catalog-a/products/not-a-uuid').expect(404);

    const soldOut = await request(app)
      .get(`/public/shops/catalog-a/products/${soldOutId}`).expect(200);
    expect(soldOut.body.product).toMatchObject({
      availability: 'sold_out',
      howToUse: 'Use daily',
    });
    expect(soldOut.body.product.variants[0].availability).toBe('sold_out');
  });

  it('PATCH listing fields; customName on central listing rejected', async () => {
    const res = await request(app)
      .patch(`/shops/${shopA}/products/${listingA}`).set(OWNER_A)
      .send({ displayNameOverride: 'Serum (A)', category: 'serum' }).expect(200);
    expect(res.body.product).toMatchObject({
      displayNameOverride: 'Serum (A)',
      category: 'serum',
      source: 'platform',
      isPublished: true,
    });
    await request(app).patch(`/shops/${shopA}/products/${listingA}`).set(OWNER_A)
      .send({ customName: 'Nope' }).expect(400);
    // Cross-tenant patch is 404.
    await request(app).patch(`/shops/${shopB}/products/${listingA}`).set(OWNER_B)
      .send({ isPublished: false }).expect(404);
  });
});

describe('shop image gallery', () => {
  let imageIds = [];

  it('URL add, primary uniqueness, reorder, patch, shop overrides central', async () => {
    const first = await request(app)
      .post(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A)
      .send({ url: 'https://cdn.example.com/a-1.jpg', altText: 'a1' }).expect(201);
    expect(first.body.image.isPrimary).toBe(true);
    const second = await request(app)
      .post(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A)
      .send({ url: 'https://cdn.example.com/a-2.jpg', isPrimary: true }).expect(201);
    expect(second.body.image.isPrimary).toBe(true);
    imageIds = [first.body.image.id, second.body.image.id];

    let list = await request(app)
      .get(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A).expect(200);
    expect(list.body.images.filter((i) => i.isPrimary)).toHaveLength(1);
    expect(list.body.images.find((i) => i.isPrimary).id).toBe(imageIds[1]);

    // Shop gallery now wins over central on the storefront.
    const pub = await request(app).get('/public/shops/catalog-a').expect(200);
    const row = pub.body.products.find((p) => p.id === listingA);
    expect(row.imageUrl).toBe('https://cdn.example.com/a-2.jpg');
    expect(row.images.map((i) => i.url)).toEqual([
      'https://cdn.example.com/a-1.jpg',
      'https://cdn.example.com/a-2.jpg',
    ]);

    // Bulk reorder + patch alt/primary.
    const reordered = await request(app)
      .post(`/shops/${shopA}/products/${listingA}/images/reorder`).set(OWNER_A)
      .send({ order: [imageIds[1], imageIds[0]] }).expect(200);
    expect(reordered.body.images.map((i) => i.id)).toEqual([imageIds[1], imageIds[0]]);

    const patched = await request(app)
      .patch(`/shops/${shopA}/products/${listingA}/images/${imageIds[0]}`)
      .set(OWNER_A)
      .send({ altText: 'new alt', isPrimary: true }).expect(200);
    expect(patched.body.image).toMatchObject({ altText: 'new alt', isPrimary: true });
    list = await request(app)
      .get(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A).expect(200);
    expect(list.body.images.filter((i) => i.isPrimary)).toHaveLength(1);
  });

  it('max 8 images, delete promotes primary', async () => {
    for (let n = 3; n <= 8; n++) {
      const res = await request(app)
        .post(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A)
        .send({ url: `https://cdn.example.com/a-${n}.jpg` }).expect(201);
      imageIds.push(res.body.image.id);
    }
    const ninth = await request(app)
      .post(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A)
      .send({ url: 'https://cdn.example.com/a-9.jpg' }).expect(409);
    expect(ninth.body.error.code).toBe('IMAGE_LIMIT_EXCEEDED');

    // Delete the primary (imageIds[0]); another becomes primary.
    await request(app)
      .delete(`/shops/${shopA}/products/${listingA}/images/${imageIds[0]}`)
      .set(OWNER_A).expect(200);
    const list = await request(app)
      .get(`/shops/${shopA}/products/${listingA}/images`).set(OWNER_A).expect(200);
    expect(list.body.images).toHaveLength(7);
    expect(list.body.images.filter((i) => i.isPrimary)).toHaveLength(1);
  });

  it('cross-tenant image access is 404', async () => {
    // Owner B using shop B's id with shop A's product/image.
    await request(app).get(`/shops/${shopB}/products/${listingA}/images`)
      .set(OWNER_B).expect(404);
    await request(app)
      .patch(`/shops/${shopB}/products/${listingA}/images/${imageIds[1]}`)
      .set(OWNER_B).send({ altText: 'x' }).expect(404);
    await request(app)
      .delete(`/shops/${shopB}/products/${listingA}/images/${imageIds[1]}`)
      .set(OWNER_B).expect(404);
    // Owner A is not a member of shop B at all.
    await request(app).get(`/shops/${shopB}/products/${listingB}/images`)
      .set(OWNER_A).expect(404);
  });
});

describe('upload validation + storage not configured', () => {
  it('valid image -> 503 STORAGE_NOT_CONFIGURED (shop + platform)', async () => {
    const res = await request(app)
      .post(`/shops/${shopA}/products/${soldOutId}/images/upload`).set(OWNER_A)
      .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(503);
    expect(res.body.error.code).toBe('STORAGE_NOT_CONFIGURED');

    const platform = await request(app)
      .post(`/platform/products/${centralId}/images/upload`).set(ADMIN)
      .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(503);
    expect(platform.body.error.code).toBe('STORAGE_NOT_CONFIGURED');
  });

  it('invalid type/content -> 400 before the storage check', async () => {
    await request(app)
      .post(`/shops/${shopA}/products/${soldOutId}/images/upload`).set(OWNER_A)
      .send({ contentType: 'image/gif', dataBase64: PNG_1X1 }).expect(400);
    // Declared jpeg, actual png bytes.
    await request(app)
      .post(`/shops/${shopA}/products/${soldOutId}/images/upload`).set(OWNER_A)
      .send({ contentType: 'image/jpeg', dataBase64: PNG_1X1 }).expect(400);
    await request(app)
      .post(`/shops/${shopA}/products/${soldOutId}/images/upload`).set(OWNER_A)
      .send({ contentType: 'image/png', dataBase64: 'not-base64!!' }).expect(400);
  });

  it('validateProductImage parses dimensions and rejects oversize', () => {
    const ok = validateProductImage({ contentType: 'image/png', dataBase64: PNG_1X1 });
    expect(ok).toMatchObject({ width: 1, height: 1, contentType: 'image/png' });
    const big = Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64');
    expect(() =>
      validateProductImage({ contentType: 'image/png', dataBase64: big }),
    ).toThrow(/5MB/);
  });
});

describe('platform image CRUD auth', () => {
  it('non-admin cannot write central images; admin can patch/delete', async () => {
    await request(app).post(`/platform/products/${centralId}/images`).set(OWNER_A)
      .send({ url: 'https://cdn.example.com/nope.jpg' }).expect(403);
    await request(app).get(`/platform/products/${centralId}/images`)
      .set(OWNER_A).expect(403);

    const list = await request(app).get(`/platform/products/${centralId}/images`)
      .set(ADMIN).expect(200);
    expect(list.body.images).toHaveLength(2);
    const second = list.body.images[1];
    const patched = await request(app)
      .patch(`/platform/products/${centralId}/images/${second.id}`).set(ADMIN)
      .send({ isPrimary: true, altText: 'now primary' }).expect(200);
    expect(patched.body.image.isPrimary).toBe(true);

    const added = await request(app)
      .post(`/platform/products/${centralId}/images`).set(ADMIN)
      .send({ url: 'https://cdn.example.com/central-3.jpg' }).expect(201);
    await request(app)
      .delete(`/platform/products/${centralId}/images/${added.body.image.id}`)
      .set(ADMIN).expect(200);
    // Wrong product scope -> 404.
    await request(app)
      .delete(`/platform/products/${centralId}/images/${added.body.image.id}`)
      .set(ADMIN).expect(404);
  });
});

describe('archive listing', () => {
  it('DELETE archives; public gone; re-add is 409 ALREADY_ADDED', async () => {
    const cream = await request(app).post('/platform/products').set(ADMIN)
      .send({ name: 'Central Cream', variants: [{ name: 'Jar' }] }).expect(201);
    const select = await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
      .send({
        centralProductId: cream.body.product.id,
        variants: [{
          centralVariantId: cream.body.variants[0].id,
          priceMinor: 300000, stockQuantity: 2,
        }],
      }).expect(201);
    const listingId = select.body.product.id;

    const archived = await request(app)
      .delete(`/shops/${shopA}/products/${listingId}`).set(OWNER_A).expect(200);
    expect(archived.body).toMatchObject({ archived: true });
    expect(archived.body.product).toMatchObject({
      status: 'archived', isPublished: false,
    });

    const pub = await request(app).get('/public/shops/catalog-a').expect(200);
    expect(pub.body.products.map((p) => p.id)).not.toContain(listingId);
    await request(app).get(`/public/shops/catalog-a/products/${listingId}`).expect(404);

    const reAdd = await request(app).post(`/shops/${shopA}/products`).set(OWNER_A)
      .send({
        centralProductId: cream.body.product.id,
        variants: [{ centralVariantId: cream.body.variants[0].id, priceMinor: 1 }],
      }).expect(409);
    expect(reAdd.body.error.code).toBe('ALREADY_ADDED');
  });
});
