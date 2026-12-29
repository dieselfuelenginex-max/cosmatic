import { z } from 'zod';
import { parse, created, HttpError, handler } from './http.js';
import { withTenantContext } from '../db/tenant-context.js';
import { resolvePublicShop } from '../services/storefront.js';
import { previewPromoCode, expiryState } from '../services/promotions.js';
import { assertPublicRateLimit } from '../services/rate-limit.js';

const uuid = z.string().uuid();
const promoBody = z.object({
  code: z.string().min(2).max(64).regex(/^[A-Za-z0-9_-]+$/),
  kind: z.enum(['percent', 'fixed']),
  percent: z.number().int().min(1).max(100).optional(),
  fixedMinor: z.number().int().positive().optional(),
  minSubtotalMinor: z.number().int().min(0).default(0),
  maxDiscountMinor: z.number().int().positive().optional(),
  active: z.boolean().default(true),
  validUntil: z.string().datetime().optional(),
  usageLimit: z.number().int().positive().optional(),
}).refine((b) => (b.kind === 'percent') === (b.percent != null)
  && (b.kind === 'fixed') === (b.fixedMinor != null),
{ message: 'percent kind needs percent only; fixed kind needs fixedMinor only' });

const promoView = (r) => ({
  id: r.id, code: r.code, kind: r.kind, percent: r.percent,
  fixedMinor: r.fixed_minor == null ? null : Number(r.fixed_minor),
  minSubtotalMinor: Number(r.min_subtotal_minor),
  maxDiscountMinor: r.max_discount_minor == null ? null : Number(r.max_discount_minor),
  active: r.active, validUntil: r.valid_until,
  usageLimit: r.usage_limit, usedCount: r.used_count,
});

export function registerPromoRoutes(app, ctx) {
  const { shopRoute, pool } = ctx;

  app.get('/shops/:shopId/promo-codes', shopRoute(async (client, c) => {
    const { rows } = await client.query(
      'SELECT * FROM promo_codes WHERE shop_id=$1 ORDER BY created_at DESC', [c.shopId]);
    return { promoCodes: rows.map(promoView) };
  }));

  app.post('/shops/:shopId/promo-codes', shopRoute(async (client, c) => {
    const b = parse(promoBody, c.req.body);
    try {
      const { rows } = await client.query(
        `INSERT INTO promo_codes (shop_id, code, kind, percent, fixed_minor,
           min_subtotal_minor, max_discount_minor, active, valid_until, usage_limit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [c.shopId, b.code.toUpperCase(), b.kind, b.percent ?? null, b.fixedMinor ?? null,
         b.minSubtotalMinor, b.maxDiscountMinor ?? null, b.active,
         b.validUntil ?? null, b.usageLimit ?? null]);
      return created({ promoCode: promoView(rows[0]) });
    } catch (e) {
      if (e.code === '23505') throw new HttpError('DUPLICATE', 'promo code already exists');
      throw e;
    }
  }, { mutation: true, ownerOnly: true }));

  app.patch('/shops/:shopId/promo-codes/:id', shopRoute(async (client, c) => {
    const id = parse(uuid, c.req.params.id);
    const b = parse(z.object({ active: z.boolean() }), c.req.body);
    const { rows } = await client.query(
      'UPDATE promo_codes SET active=$3, updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING *',
      [c.shopId, id, b.active]);
    if (!rows[0]) throw new HttpError('NOT_FOUND', 'promo code not found');
    return { promoCode: promoView(rows[0]) };
  }, { mutation: true, ownerOnly: true }));

  app.delete('/shops/:shopId/promo-codes/:id', shopRoute(async (client, c) => {
    const id = parse(uuid, c.req.params.id);
    const { rows } = await client.query(
      'SELECT used_count FROM promo_codes WHERE shop_id=$1 AND id=$2', [c.shopId, id]);
    if (!rows[0]) throw new HttpError('NOT_FOUND', 'promo code not found');
    if (rows[0].used_count > 0) {
      await client.query(
        'UPDATE promo_codes SET active=false, updated_at=now() WHERE shop_id=$1 AND id=$2',
        [c.shopId, id]);
      return { deleted: false, deactivated: true };
    }
    await client.query('DELETE FROM promo_codes WHERE shop_id=$1 AND id=$2', [c.shopId, id]);
    return { deleted: true };
  }, { mutation: true, ownerOnly: true }));

  // Variant expiry/barcode edit.
  app.patch('/shops/:shopId/variants/:variantId/meta', shopRoute(async (client, c) => {
    const variantId = parse(uuid, c.req.params.variantId);
    const b = parse(z.object({
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      barcode: z.string().min(3).max(64).nullable().optional(),
    }), c.req.body);
    try {
      const { rows } = await client.query(
        `UPDATE shop_product_variants SET
           expiry_date = CASE WHEN $3::boolean THEN $4::date ELSE expiry_date END,
           barcode = CASE WHEN $5::boolean THEN $6 ELSE barcode END,
           updated_at = now()
         WHERE shop_id=$1 AND id=$2
         RETURNING id, expiry_date, barcode`,
        [c.shopId, variantId, b.expiryDate !== undefined, b.expiryDate ?? null,
         b.barcode !== undefined, b.barcode ?? null]);
      if (!rows[0]) throw new HttpError('NOT_FOUND', 'variant not found');
      return { variant: rows[0] };
    } catch (e) {
      if (e.code === '23505') throw new HttpError('DUPLICATE', 'barcode already used in this shop');
      throw e;
    }
  }, { mutation: true }));

  // Expiry alerts (expired / <=7d / <=30d) with stock.
  app.get('/shops/:shopId/expiry-alerts', shopRoute(async (client, c) => {
    const { rows } = await client.query(
      `SELECT spv.id AS variant_id, spv.expiry_date, spv.barcode,
              COALESCE(sp.display_name_override, sp.custom_name, cp.name) AS name,
              COALESCE(spv.custom_variant_name, cv.name) AS variant_name,
              COALESCE(ib.quantity_on_hand,0)::bigint AS stock
         FROM shop_product_variants spv
         JOIN shop_products sp ON sp.shop_id=spv.shop_id AND sp.id=spv.shop_product_id
         LEFT JOIN products cp ON cp.id=sp.central_product_id
         LEFT JOIN product_variants cv ON cv.id=spv.central_variant_id
         LEFT JOIN inventory_balances ib ON ib.shop_id=spv.shop_id
           AND ib.shop_product_variant_id=spv.id
        WHERE spv.shop_id=$1 AND spv.status='active' AND sp.status='active'
          AND spv.expiry_date IS NOT NULL
          AND spv.expiry_date <= CURRENT_DATE + 30
        ORDER BY spv.expiry_date`, [c.shopId]);
    return { alerts: rows.map((r) => ({
      variantId: r.variant_id, name: r.name, variantName: r.variant_name,
      expiryDate: r.expiry_date instanceof Date ? r.expiry_date.toISOString().slice(0,10) : String(r.expiry_date).slice(0,10), barcode: r.barcode,
      stock: Number(r.stock), ...expiryState(r.expiry_date),
    })) };
  }));

  // Public marketplace directory.
  app.get('/public/marketplace', handler(async (req) => {
    const q = parse(z.object({
      search: z.string().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    }), req.query);
    return withTenantContext(pool, { isPlatformAdmin: true }, async (client) => {
      const pattern = q.search ? `%${q.search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null;
      const { rows } = await client.query(
        `SELECT s.name, s.slug, s.logo_url, s.banner_url, s.currency_code,
                (SELECT count(*)::int FROM shop_products sp
                  WHERE sp.shop_id=s.id AND sp.status='active' AND sp.is_published) AS product_count
           FROM shops s
          WHERE s.status='active'
            AND ($1::text IS NULL OR s.name ILIKE $1 ESCAPE '\\' OR s.slug ILIKE $1 ESCAPE '\\')
          ORDER BY s.name LIMIT $2 OFFSET $3`,
        [pattern, q.limit, q.offset]);
      return { shops: rows.map((r) => ({
        name: r.name, slug: r.slug, logoUrl: r.logo_url, bannerUrl: r.banner_url,
        currencyCode: r.currency_code, productCount: r.product_count,
      })) };
    });
  }));

  // Public promo preview + loyalty balance by phone (rate-limited).
  app.post('/public/shops/:slug/promo-preview', handler(async (req) => {
    await assertPublicRateLimit(pool, req, 'publicOrders');
    const shop = await resolvePublicShop(pool, req.params.slug);
    if (!shop) throw new HttpError('NOT_FOUND', 'shop not found');
    const b = parse(z.object({
      code: z.string().min(2).max(64),
      subtotalMinor: z.number().int().min(0),
      customerPhone: z.string().min(5).max(50).optional(),
    }), req.body);
    return withTenantContext(pool, { shopId: shop.id }, async (client) => {
      const promo = await previewPromoCode(client, {
        shopId: shop.id, code: b.code, subtotalMinor: b.subtotalMinor });
      // Loyalty balance is NOT disclosed by phone alone (audit M-1):
      // anyone knowing a phone number could enumerate balances.
      return { promo, loyaltyPoints: null };
    });
  }));
}
