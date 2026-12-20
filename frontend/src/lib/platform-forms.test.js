import { describe, expect, it } from 'vitest';
import {
  buildCatalogCreatePayload,
  buildCatalogPatchPayload,
  buildPlanPatchPayload,
  FormValidationError,
  resolveSlug,
} from './platform-forms.js';

// Contract tests (FE-03): payloads must match the strict backend
// Zod schemas exactly — key sets below mirror
// src/api/platform-routes.js (patch/ingredient/plan, .strict())
// and src/api/routes.js (category/brand/product create).

const keys = (obj) => Object.keys(obj).sort();

describe('catalog create payloads', () => {
  it('category: slug auto-slugified from name, no status/descriptionMy', () => {
    const body = buildCatalogCreatePayload('categories', {
      name: 'Skin Care', nameMy: 'အသားအရေ', slug: '', description: 'desc',
      status: 'active', descriptionMy: 'ဖော်ပြချက်',
    });
    expect(body).toEqual({
      name: 'Skin Care', nameMy: 'အသားအရေ', description: 'desc', slug: 'skin-care',
    });
  });

  it('category: parentId only when chosen', () => {
    const parentId = '11111111-1111-4111-8111-111111111111';
    expect(buildCatalogCreatePayload('categories', { name: 'Serum', parentId }))
      .toMatchObject({ slug: 'serum', parentId });
    expect(buildCatalogCreatePayload('categories', { name: 'Serum', parentId: '' }))
      .not.toHaveProperty('parentId');
  });

  it('brand: typed slug validated, Burmese-only name needs manual slug', () => {
    expect(buildCatalogCreatePayload('brands', { name: 'Moon', slug: 'Moon-Glow' }))
      .toEqual({ name: 'Moon', slug: 'moon-glow' });
    expect(() => buildCatalogCreatePayload('brands', { name: 'လမင်း', slug: '' }))
      .toThrow(FormValidationError);
    expect(buildCatalogCreatePayload('brands', { name: 'လမင်း', slug: 'la-min' }))
      .toEqual({ name: 'လမင်း', slug: 'la-min' });
    expect(() => buildCatalogCreatePayload('brands', { name: 'Moon', slug: 'a' }))
      .toThrow(FormValidationError);
    expect(() => buildCatalogCreatePayload('brands', { name: 'Moon', slug: 'bad slug!' }))
      .toThrow(FormValidationError);
  });

  it('product: variants min 1, no slug/status keys ever', () => {
    const body = buildCatalogCreatePayload('products', {
      name: 'Glow Serum', slug: 'glow-serum', status: 'active',
      description: 'Brightening',
      categoryId: '11111111-1111-4111-8111-111111111111', brandId: '',
      variants: [
        { name: '50ml', sku: 'GS-50', barcode: '' },
        { name: '100ml', sku: '', barcode: '8850001' },
        { name: '', sku: '', barcode: '' },
      ],
    });
    expect(keys(body)).toEqual(['categoryId', 'description', 'name', 'variants']);
    expect(body.variants).toEqual([
      { name: '50ml', sku: 'GS-50' },
      { name: '100ml', barcode: '8850001' },
    ]);
  });

  it('product: untouched variant row defaults to product name', () => {
    const body = buildCatalogCreatePayload('products', {
      name: 'Glow Serum', variants: [{ name: '', sku: '', barcode: '' }],
    });
    expect(body.variants).toEqual([{ name: 'Glow Serum' }]);
    expect(buildCatalogCreatePayload('products', { name: 'Glow Serum' }).variants)
      .toEqual([{ name: 'Glow Serum' }]);
  });

  it('product: variant with sku but no name is a Burmese validation error', () => {
    expect(() => buildCatalogCreatePayload('products', {
      name: 'Glow Serum', variants: [{ name: '', sku: 'GS-50', barcode: '' }],
    })).toThrow('Variant နာမည် ထည့်ပါ');
  });

  it('ingredient: no slug/status even if form carries them', () => {
    const body = buildCatalogCreatePayload('ingredients', {
      name: 'Niacinamide', nameMy: 'နီယာစီနာမိုက်', slug: 'niacinamide',
      status: 'active', description: 'Vitamin B3',
    });
    expect(body).toEqual({
      name: 'Niacinamide', nameMy: 'နီယာစီနာမိုက်', description: 'Vitamin B3',
    });
  });

  it('blank name is rejected for every kind', () => {
    for (const kind of ['categories', 'brands', 'products', 'ingredients']) {
      expect(() => buildCatalogCreatePayload(kind, { name: '  ' }))
        .toThrow(FormValidationError);
    }
  });
});

describe('catalog patch payloads', () => {
  it('product edit: no slug, nullable clears, status allowed', () => {
    const body = buildCatalogPatchPayload('products', {
      name: 'Glow Serum', slug: 'glow-serum', nameMy: '', description: 'd',
      descriptionMy: '', categoryId: '', brandId: '', status: 'archived',
      variants: [{ name: '50ml' }],
    });
    expect(keys(body)).toEqual([
      'brandId', 'categoryId', 'description', 'descriptionMy',
      'name', 'nameMy', 'status',
    ]);
    expect(body).toMatchObject({
      nameMy: null, descriptionMy: null, categoryId: null,
      brandId: null, status: 'archived',
    });
  });

  it('ingredient edit: no slug key', () => {
    const body = buildCatalogPatchPayload('ingredients', {
      name: 'Niacinamide', slug: 'niacinamide', status: 'active',
    });
    expect(keys(body)).toEqual(['description', 'name', 'nameMy', 'status']);
  });

  it('category/brand edit: slug kept and validated', () => {
    expect(buildCatalogPatchPayload('categories', {
      name: 'Serum', slug: 'serum', parentId: '', status: 'active',
    })).toMatchObject({ slug: 'serum', parentId: null, status: 'active' });
    expect(buildCatalogPatchPayload('brands', { name: 'Moon', slug: '' }))
      .toMatchObject({ slug: 'moon' });
    expect(() => buildCatalogPatchPayload('brands', { name: 'Moon', slug: 'NO!' }))
      .toThrow(FormValidationError);
  });

  it('invalid status for the kind is rejected', () => {
    expect(() => buildCatalogPatchPayload('brands', {
      name: 'Moon', slug: 'moon', status: 'draft',
    })).toThrow(FormValidationError);
    expect(buildCatalogPatchPayload('products', { name: 'Serum', status: 'draft' }))
      .toMatchObject({ status: 'draft' });
  });
});

describe('plan patch payload', () => {
  it('only editable fields; price converted to minor units', () => {
    const body = buildPlanPatchPayload({
      name: 'Basic', price: '15000', code: 'basic', currencyCode: 'MMK',
      description: 'x', billingPeriod: 'monthly', status: 'active',
      limits: {
        managers: '3', products: '200', orders_per_month: '',
        trial_days: '14', grace_days: '7',
      },
    }, 'MMK');
    expect(keys(body)).toEqual(['billingPeriod', 'limits', 'name', 'priceMinor', 'status']);
    expect(body.priceMinor).toBe(1500000);
    expect(body.limits).toEqual({
      managers: 3, products: 200, orders_per_month: null,
      trial_days: 14, grace_days: 7,
    });
  });

  it('yearly + archived + zero price allowed; bad inputs rejected', () => {
    expect(buildPlanPatchPayload({
      name: 'Trial', price: '0', billingPeriod: 'yearly', status: 'archived',
      limits: {},
    }, 'MMK')).toMatchObject({ priceMinor: 0, billingPeriod: 'yearly', status: 'archived' });
    expect(() => buildPlanPatchPayload({ name: 'Basic', price: 'abc' }, 'MMK'))
      .toThrow('ဈေးနှုန်း မမှန်ပါ');
    expect(() => buildPlanPatchPayload({ name: 'Basic', price: '-5' }, 'MMK'))
      .toThrow(FormValidationError);
    expect(() => buildPlanPatchPayload({
      name: 'Basic', price: '15000', limits: { managers: '1.5' },
    }, 'MMK')).toThrow(FormValidationError);
    expect(() => buildPlanPatchPayload({
      name: 'Basic', price: '15000', billingPeriod: 'weekly',
    }, 'MMK')).toThrow(FormValidationError);
  });
});

describe('resolveSlug', () => {
  it('pads one-character auto slugs to the backend minimum', () => {
    expect(resolveSlug('categories', { name: 'A', slug: '' })).toBe('a-category');
    expect(resolveSlug('brands', { name: 'B', slug: '' })).toBe('b-brand');
  });
});
