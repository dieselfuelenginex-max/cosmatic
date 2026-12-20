import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { createContext } from '../src/api/context.js';
import { registerRoutes } from '../src/api/routes.js';
import { registerPlatformRoutes } from '../src/api/platform-routes.js';
import {
  ALL_MIGRATIONS,
  applyMigrations,
  pglitePool,
  seedUserSession,
} from './helpers/auth.js';
// The exact payload builders the Platform UI posts with (FE-03).
import {
  buildCatalogCreatePayload,
  buildCatalogPatchPayload,
  buildPlanPatchPayload,
} from '../frontend/src/lib/platform-forms.js';

/**
 * FE-03 contract: payloads produced by the frontend builders must
 * be accepted by the real (strict) backend schemas for every
 * catalog kind create/edit and for plan edit.
 */

let db;
let app;
let adminHeaders;

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS,
    '0015_hardening.sql',
    '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql',
    '0018_mfa_lockout_recovery.sql',
  ]);
  const session = await seedUserSession(db, {
    email: 'admin@example.com',
    displayName: 'Admin',
  });
  adminHeaders = session.headers;
  await db.query(
    `INSERT INTO platform_admins (user_id, role, status)
     VALUES ($1, 'super_admin', 'active')`,
    [session.userId],
  );

  app = express();
  app.use(express.json());
  const ctx = createContext({
    pool: pglitePool(db),
    allowedOrigins: ['http://localhost:5173'],
  });
  registerRoutes(app, ctx);
  registerPlatformRoutes(app, ctx);
  app.use((req, res) =>
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found' } }),
  );
});

describe('platform form payloads vs strict backend schemas (FE-03)', () => {
  it('category create (auto slug) + edit + archive', async () => {
    const created = await request(app)
      .post('/platform/categories')
      .set(adminHeaders)
      .send(buildCatalogCreatePayload('categories', {
        name: 'Skin Care', nameMy: 'အသားအရေ', slug: '', description: 'desc',
      }))
      .expect(201);
    const id = created.body.category.id;
    expect(created.body.category.slug).toBe('skin-care');

    const patched = await request(app)
      .patch(`/platform/categories/${id}`)
      .set(adminHeaders)
      .send(buildCatalogPatchPayload('categories', {
        name: 'Skin Care', nameMy: 'အသားအရေ', slug: 'skin-care',
        description: 'desc2', descriptionMy: 'ဖော်ပြချက်', parentId: '',
        status: 'active',
      }))
      .expect(200);
    expect(patched.body.category.description).toBe('desc2');

    await request(app)
      .delete(`/platform/categories/${id}`)
      .set(adminHeaders)
      .expect(200);
  });

  it('brand create (manual slug for Burmese name) + edit', async () => {
    const created = await request(app)
      .post('/platform/brands')
      .set(adminHeaders)
      .send(buildCatalogCreatePayload('brands', {
        name: 'လမင်း', slug: 'la-min', description: '',
      }))
      .expect(201);
    const id = created.body.brand.id;
    await request(app)
      .patch(`/platform/brands/${id}`)
      .set(adminHeaders)
      .send(buildCatalogPatchPayload('brands', {
        name: 'လမင်း', slug: 'la-min', description: 'local brand', status: 'active',
      }))
      .expect(200);
  });

  it('product create with variant editor rows + edit without slug', async () => {
    const cat = await request(app)
      .post('/platform/categories')
      .set(adminHeaders)
      .send(buildCatalogCreatePayload('categories', { name: 'Serum', slug: '' }))
      .expect(201);
    const created = await request(app)
      .post('/platform/products')
      .set(adminHeaders)
      .send(buildCatalogCreatePayload('products', {
        name: 'Glow Serum', nameMy: '', description: 'Brightening',
        categoryId: cat.body.category.id, brandId: '',
        variants: [
          { name: '50ml', sku: 'GS-50', barcode: '' },
          { name: '', sku: '', barcode: '' },
        ],
      }))
      .expect(201);
    expect(created.body.variants).toHaveLength(1);
    expect(created.body.variants[0].name).toBe('50ml');
    const id = created.body.product.id;

    const patched = await request(app)
      .patch(`/platform/products/${id}`)
      .set(adminHeaders)
      .send(buildCatalogPatchPayload('products', {
        name: 'Glow Serum', nameMy: 'တောက်ပစီရမ်', description: 'Brightening',
        descriptionMy: '', categoryId: cat.body.category.id, brandId: '',
        status: 'active',
      }))
      .expect(200);
    expect(patched.body.product.status).toBe('active');

    // Default single variant (untouched row) also creates cleanly.
    const single = await request(app)
      .post('/platform/products')
      .set(adminHeaders)
      .send(buildCatalogCreatePayload('products', {
        name: 'Plain Cream', variants: [{ name: '', sku: '', barcode: '' }],
      }))
      .expect(201);
    expect(single.body.variants[0].name).toBe('Plain Cream');
  });

  it('ingredient create/edit without slug or status on create', async () => {
    const created = await request(app)
      .post('/platform/ingredients')
      .set(adminHeaders)
      .send(buildCatalogCreatePayload('ingredients', {
        name: 'Niacinamide', nameMy: '', description: 'Vitamin B3',
      }))
      .expect(201);
    const id = created.body.ingredient.id;
    await request(app)
      .patch(`/platform/ingredients/${id}`)
      .set(adminHeaders)
      .send(buildCatalogPatchPayload('ingredients', {
        name: 'Niacinamide', nameMy: '', description: 'Vitamin B3', status: 'archived',
      }))
      .expect(200);
  });

  it('plan edit with only editable fields, minor units + limits', async () => {
    const plans = await request(app).get('/platform/plans').set(adminHeaders).expect(200);
    const basic = plans.body.plans.find((p) => p.code === 'basic');
    expect(basic).toBeTruthy();
    const patched = await request(app)
      .patch(`/platform/plans/${basic.id}`)
      .set(adminHeaders)
      .send(buildPlanPatchPayload({
        name: 'Basic', price: '16000', billingPeriod: 'monthly', status: 'active',
        limits: {
          managers: '3', products: '200', orders_per_month: '',
          trial_days: '14', grace_days: '7',
        },
      }, 'MMK'))
      .expect(200);
    expect(Number(patched.body.plan.price_minor)).toBe(1600000);
    expect(patched.body.plan.limits.managers).toBe(3);
    expect(patched.body.plan.limits.orders_per_month).toBeNull();
  });
});
