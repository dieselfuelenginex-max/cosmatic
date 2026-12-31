import { withTenantContext } from '../db/tenant-context.js';
import { ServiceError, assertPositiveInt } from './errors.js';
import { generateOrderNumber } from './order-number.js';
import { applyInventoryMovement } from './inventory.js';
import { writeAuditLog } from './audit.js';
import { toSafeInt, toSafeMinor, mulMinor, sumMinor } from './money.js';
import { getSubscriptionStatus } from './subscriptions.js';
import { getSlipStorage } from '../storage/slip-storage.js';
import { resolveProductImages, primaryImageUrl } from './catalog-images.js';
import { claimPromoCode, redeemLoyaltyPoints, writeLoyaltyLedger } from './promotions.js';
import { requireEnabledPaymentMethod, destinationSnapshot, createPaymentClaim } from './shop-payments.js';

/**
 * Phase 2A public storefront.
 *
 * Trust boundary: everything here is reachable without auth, so
 *  - shop resolution runs in platform context and only ever returns
 *    { id, name, slug, currency_code, payment_info, logo_url,
 *    banner_url } for an ACTIVE
 *    shop (unknown/inactive slug is indistinguishable: null);
 *  - product listing and order placement then run inside that shop's
 *    tenant context, so RLS scopes every row to the resolved shop;
 *  - prices and stock always come from the database — client-sent
 *    prices are never read;
 *  - public orders carry NULL actor ids (no internal user).
 *
 * Hardening (0015): payment_status is separate from fulfillment
 * status — transfer orders are pending_verification /
 * pending_verification with a 48h stock reservation, COD orders
 * are confirmed / cod_pending with a 7-day reservation. Owner
 * subscription policy: past_due / suspended / expired / none
 * rejects NEW public orders (browsing stays allowed).
 */

function paymentAccount(value) {
  if (!value || typeof value !== 'object') return null;
  const name = typeof value.name === 'string' ? value.name : null;
  const phone = typeof value.phone === 'string' ? value.phone : null;
  return name && phone ? { name, phone } : null;
}

/** Stored payment_info jsonb -> { kbzpay: {name,phone}|null, wavepay: ... } */
export function normalizePaymentInfo(value) {
  const info = value && typeof value === 'object' ? value : {};
  return {
    kbzpay: paymentAccount(info.kbzpay),
    wavepay: paymentAccount(info.wavepay),
  };
}

/**
 * Resolve a public shop by slug. Returns
 * { id, name, slug, currency_code, payment_info, logo_url,
 * banner_url } or null.
 */
export async function resolvePublicShop(pool, slug) {
  return withTenantContext(pool, { isPlatformAdmin: true }, async (client) => {
    const { rows } = await client.query(
      `SELECT id, name, slug, currency_code, payment_info, logo_url, banner_url
         FROM shops
        WHERE slug = $1 AND status = 'active'`,
      [slug],
    );
    return rows[0] ?? null;
  });
}

function escapeLike(term) {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Public catalog: one row per VARIANT. Visible = shop product
 * active AND is_published (0017) AND variant active AND priced.
 * Sold-out priced variants ARE included with
 * availability 'sold_out' (stock 0); unpriced variants are not.
 * Images resolve shop gallery -> central published -> image_url.
 * Assumes a tenant-context transaction for shopId.
 * Returns { products, total, page, limit }.
 */
const PUBLIC_IMAGE_LATERALS = `
      LEFT JOIN LATERAL (
        SELECT COALESCE(json_agg(
                 json_build_object(
                   'id', spi.id, 'url', spi.url, 'altText', spi.alt_text,
                   'displayOrder', spi.display_order,
                   'isPrimary', spi.is_primary,
                   'width', spi.width, 'height', spi.height)
                 ORDER BY spi.display_order, spi.created_at), '[]') AS images
          FROM shop_product_images spi
         WHERE spi.shop_id = sp.shop_id AND spi.shop_product_id = sp.id
           AND spi.status = 'published'
      ) shop_img ON true
      LEFT JOIN LATERAL (
        SELECT COALESCE(json_agg(
                 json_build_object(
                   'id', pi.id, 'url', pi.url, 'altText', pi.alt_text,
                   'displayOrder', pi.display_order,
                   'isPrimary', pi.is_primary,
                   'width', pi.width, 'height', pi.height)
                 ORDER BY pi.display_order, pi.created_at), '[]') AS images
          FROM product_images pi
         WHERE pi.product_id = sp.central_product_id
           AND pi.status = 'published' AND pi.url IS NOT NULL
      ) central_img ON true`;

function publicBrandCategory(r) {
  return {
    brand: r.brand_id
      ? { id: r.brand_id, name: r.brand_name, slug: r.brand_slug }
      : null,
    brandName: r.brand_name ?? null,
    categoryName: r.central_category_name ?? r.category ?? null,
  };
}

export async function listPublicProducts(
  client,
  { shopId, search = null, category = null, page = 1, limit = 50 },
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const pattern = search ? `%${escapeLike(search)}%` : null;

  const where = `
    WHERE sp.shop_id = $1 AND sp.status = 'active' AND sp.is_published
      AND spv.status = 'active'
      AND (spv.expiry_date IS NULL OR spv.expiry_date >= CURRENT_DATE)
      AND ($2::text IS NULL OR sp.category = $2
           OR cat.slug = $2 OR cat.name = $2)
      AND ($3::text IS NULL
           OR COALESCE(sp.display_name_override, sp.custom_name, cp.name)
                ILIKE $3 ESCAPE '\\'
           OR sp.custom_name ILIKE $3 ESCAPE '\\'
           OR cp.name ILIKE $3 ESCAPE '\\'
           OR b.name ILIKE $3 ESCAPE '\\'
           OR COALESCE(spv.sku, cv.sku) ILIKE $3 ESCAPE '\\')`;
  const joins = `
      FROM shop_products sp
      JOIN shop_product_variants spv
        ON spv.shop_id = sp.shop_id AND spv.shop_product_id = sp.id
      JOIN product_prices pp
        ON pp.shop_id = spv.shop_id
       AND pp.shop_product_variant_id = spv.id
      LEFT JOIN inventory_balances ib
        ON ib.shop_id = spv.shop_id
       AND ib.shop_product_variant_id = spv.id
      LEFT JOIN products cp ON cp.id = sp.central_product_id
      LEFT JOIN product_variants cv ON cv.id = spv.central_variant_id
      LEFT JOIN brands b ON b.id = cp.brand_id
      LEFT JOIN categories cat ON cat.id = cp.category_id`;

  const count = await client.query(
    `SELECT count(*)::int AS total ${joins} ${where}`,
    [shopId, category, pattern],
  );
  const { rows } = await client.query(
    `SELECT sp.id AS product_id, spv.id AS variant_id,
            COALESCE(sp.display_name_override, sp.custom_name, cp.name) AS name,
            COALESCE(spv.custom_variant_name, cv.name) AS variant_name,
            COALESCE(spv.sku, cv.sku) AS sku,
            sp.category, sp.image_url, sp.skin_types,
            sp.target_concerns, sp.key_ingredients,
            COALESCE(sp.description_override, sp.custom_description,
                     cp.description) AS description,
            sp.how_to_use, sp.avoid_warnings,
            b.id AS brand_id, b.name AS brand_name, b.slug AS brand_slug,
            cat.name AS central_category_name,
            shop_img.images AS shop_images,
            central_img.images AS central_images,
            pp.amount_minor::bigint AS price_minor,
            COALESCE(ib.quantity_on_hand, 0)::bigint AS stock
       ${joins} ${PUBLIC_IMAGE_LATERALS} ${where}
      ORDER BY name, variant_name NULLS LAST, spv.created_at
      LIMIT $4 OFFSET $5`,
    [shopId, category, pattern, safeLimit, (safePage - 1) * safeLimit],
  );

  return {
    products: rows.map((r) => {
      const stock = toSafeInt(r.stock, 'stock');
      const images = resolveProductImages({
        shopImages: r.shop_images,
        centralImages: r.central_images,
        legacyImageUrl: r.image_url,
      });
      return {
        id: r.product_id,
        variantId: r.variant_id,
        name: r.name,
        variantName: r.variant_name,
        sku: r.sku,
        category: r.category,
        ...publicBrandCategory(r),
        imageUrl: primaryImageUrl(images),
        images,
        skinTypes: r.skin_types ?? [],
        targetConcerns: r.target_concerns ?? [],
        keyIngredients: r.key_ingredients ?? [],
        description: r.description,
        howToUse: r.how_to_use,
        avoidWarnings: r.avoid_warnings,
        priceMinor: toSafeMinor(r.price_minor, 'priceMinor'),
        stock,
        availability: stock > 0 ? 'in_stock' : 'sold_out',
      };
    }),
    total: count.rows[0].total,
    page: safePage,
    limit: safeLimit,
  };
}

/**
 * Public product detail for one shop listing. Returns null when the
 * product is unknown, belongs to another shop, is not
 * active+published, or has no priced active variant (route maps
 * null to 404). No private fields: no shop/tenant ids beyond the
 * product id, no created_by, no object keys, no draft images.
 * Assumes a tenant-context transaction for shopId.
 */
export async function getPublicProductDetail(client, { shopId, productId }) {
  const { rows } = await client.query(
    `SELECT sp.id,
            COALESCE(sp.display_name_override, sp.custom_name, cp.name) AS name,
            sp.category, sp.image_url, sp.skin_types,
            sp.target_concerns, sp.key_ingredients,
            COALESCE(sp.description_override, sp.custom_description,
                     cp.description) AS description,
            sp.how_to_use, sp.avoid_warnings,
            b.id AS brand_id, b.name AS brand_name, b.slug AS brand_slug,
            cat.name AS central_category_name,
            shop_img.images AS shop_images,
            central_img.images AS central_images
       FROM shop_products sp
       LEFT JOIN products cp ON cp.id = sp.central_product_id
       LEFT JOIN brands b ON b.id = cp.brand_id
       LEFT JOIN categories cat ON cat.id = cp.category_id
       ${PUBLIC_IMAGE_LATERALS}
      WHERE sp.shop_id = $1 AND sp.id = $2
        AND sp.status = 'active' AND sp.is_published`,
    [shopId, productId],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  const variants = await client.query(
    `SELECT spv.id AS variant_id,
            COALESCE(spv.custom_variant_name, cv.name) AS variant_name,
            COALESCE(spv.sku, cv.sku) AS sku,
            pp.amount_minor::bigint AS price_minor,
            COALESCE(ib.quantity_on_hand, 0)::bigint AS stock
       FROM shop_product_variants spv
       JOIN product_prices pp
         ON pp.shop_id = spv.shop_id
        AND pp.shop_product_variant_id = spv.id
       LEFT JOIN inventory_balances ib
         ON ib.shop_id = spv.shop_id
        AND ib.shop_product_variant_id = spv.id
       LEFT JOIN product_variants cv ON cv.id = spv.central_variant_id
      WHERE spv.shop_id = $1 AND spv.shop_product_id = $2
        AND spv.status = 'active'
        AND (spv.expiry_date IS NULL OR spv.expiry_date >= CURRENT_DATE)
      ORDER BY spv.created_at`,
    [shopId, productId],
  );
  if (variants.rows.length === 0) return null;
  const images = resolveProductImages({
    shopImages: r.shop_images,
    centralImages: r.central_images,
    legacyImageUrl: r.image_url,
  });
  const variantList = variants.rows.map((v) => {
    const stock = toSafeInt(v.stock, 'stock');
    return {
      variantId: v.variant_id,
      variantName: v.variant_name,
      sku: v.sku,
      priceMinor: toSafeMinor(v.price_minor, 'priceMinor'),
      stock,
      availability: stock > 0 ? 'in_stock' : 'sold_out',
    };
  });
  const totalStock = variantList.reduce((n, v) => n + v.stock, 0);
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    ...publicBrandCategory(r),
    imageUrl: primaryImageUrl(images),
    images,
    skinTypes: r.skin_types ?? [],
    targetConcerns: r.target_concerns ?? [],
    keyIngredients: r.key_ingredients ?? [],
    description: r.description,
    howToUse: r.how_to_use,
    avoidWarnings: r.avoid_warnings,
    priceMinor: Math.min(...variantList.map((v) => v.priceMinor)),
    stock: totalStock,
    availability: totalStock > 0 ? 'in_stock' : 'sold_out',
    variants: variantList,
  };
}

/**
 * Assistant product rows for a shop (shared by owner + public
 * assistant routes). One row per product; priceMinor/variantId/
 * stock all come from the SAME chosen variant — the cheapest
 * IN-STOCK priced variant (so add-to-cart buys what the reply
 * quoted), falling back to the cheapest priced variant when
 * nothing is in stock. Stock is that exact variant's quantity,
 * never summed across variants (hardening §7 P2: an aggregate
 * would imply units of other variants are purchasable as this
 * one). No priced variant -> variantId null, stock 0.
 * Assumes a tenant-context transaction.
 */
export async function fetchAssistantProducts(client, shopId, { publishedOnly = false } = {}) {
  const { rows } = await client.query(
    `SELECT sp.id,
            COALESCE(sp.display_name_override, sp.custom_name, cp.name) AS name,
            sp.category, sp.image_url, sp.skin_types,
            sp.target_concerns, sp.key_ingredients,
            spv.id AS variant_id,
            pp.amount_minor::bigint AS price_minor,
            COALESCE(ib.quantity_on_hand, 0)::bigint AS stock
       FROM shop_products sp
       LEFT JOIN products cp ON cp.id = sp.central_product_id
       LEFT JOIN shop_product_variants spv
         ON spv.shop_id = sp.shop_id AND spv.shop_product_id = sp.id
        AND spv.status = 'active'
        AND (spv.expiry_date IS NULL OR spv.expiry_date >= CURRENT_DATE)
       LEFT JOIN product_prices pp
         ON pp.shop_id = spv.shop_id
        AND pp.shop_product_variant_id = spv.id
       LEFT JOIN inventory_balances ib
         ON ib.shop_id = spv.shop_id
        AND ib.shop_product_variant_id = spv.id
      WHERE sp.shop_id = $1 AND sp.status = 'active'
        AND ($2::boolean IS NOT TRUE OR sp.is_published)
      ORDER BY sp.created_at, spv.created_at
      LIMIT 200`,
    [shopId, publishedOnly],
  );
  const byId = new Map();
  for (const r of rows) {
    const priceMinor =
      r.price_minor === null ? null : toSafeMinor(r.price_minor, 'priceMinor');
    const stock = toSafeInt(r.stock, 'stock');
    let product = byId.get(r.id);
    if (!product) {
      product = {
        id: r.id, name: r.name, category: r.category,
        imageUrl: r.image_url, skinTypes: r.skin_types ?? [],
        targetConcerns: r.target_concerns ?? [],
        keyIngredients: r.key_ingredients ?? [],
        priceMinor: null, variantId: null, stock: 0,
        _chosenInStock: false,
      };
      byId.set(r.id, product);
    }
    if (priceMinor === null || !r.variant_id) continue;
    const inStock = stock > 0;
    const better =
      product.variantId === null ||
      (inStock && !product._chosenInStock) ||
      (inStock === product._chosenInStock && priceMinor < product.priceMinor);
    if (better) {
      product.priceMinor = priceMinor;
      product.variantId = r.variant_id;
      product.stock = stock;
      product._chosenInStock = inStock;
    }
  }
  return [...byId.values()].map(({ _chosenInStock, ...product }) => product);
}

export const TRANSFER_RESERVATION_MS = 48 * 60 * 60 * 1000;
export const COD_RESERVATION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Owner subscription policy for public checkout: only trialing /
 * active shops accept NEW public orders. past_due, suspended,
 * expired, cancelled, or no subscription rejects the order;
 * browsing (resolvePublicShop / listPublicProducts / assistant)
 * is unaffected. The public message does not disclose billing
 * state. Assumes a tenant-context transaction for the shop.
 */
export async function assertShopAcceptsPublicOrders(client, shopId) {
  const { effectiveStatus } = await getSubscriptionStatus(client, { shopId });
  if (!['trialing', 'active'].includes(effectiveStatus)) {
    throw new ServiceError(
      'SUBSCRIPTION_READ_ONLY',
      'this shop is not accepting orders right now',
    );
  }
  return effectiveStatus;
}

/**
 * Place a public storefront order. Assumes a tenant-context
 * transaction for shop.id. Stock is deducted immediately (sale
 * movements, NULL actor) and held as a reservation until
 * reserved_until: transfer orders wait in pending_verification
 * (fulfillment + payment) for the owner to check the slip (48h);
 * COD orders are fulfillment 'confirmed', payment 'cod_pending'
 * (7 days). Prices come from the DB.
 *
 * body: { customerName, customerPhone, shippingAddress,
 *         customerNote?, paymentMethod, paymentSlip?, items }
 * items: [{ variantId, quantity }] (duplicates aggregated).
 * options: { now?, slipStorage?, storedSlip? } — injectable for
 * tests. The checkout route uploads the slip BEFORE opening the
 * order transaction and passes `storedSlip` (the adapter result);
 * it then owns compensating delete if the transaction fails or
 * the request turns out to be an idempotent replay. Direct
 * callers that omit storedSlip get the same guarantee here: the
 * slip is stored first and deleted again if order placement
 * throws. COD slips are optional but, when present, are validated
 * and stored exactly like transfer slips.
 */
export async function placePublicOrder(
  client,
  { shop, body, now = new Date(), slipStorage = getSlipStorage(), storedSlip },
) {
  if (storedSlip !== undefined) {
    return placePublicOrderInTx(client, { shop, body, now, storedSlip });
  }
  if (!['kbzpay', 'wavepay', 'bank_transfer', 'cod'].includes(body.paymentMethod)) {
    throw new ServiceError('VALIDATION', `unknown paymentMethod ${body.paymentMethod}`);
  }
  if (body.paymentMethod !== 'cod' && !body.paymentSlip) {
    throw new ServiceError(
      'VALIDATION',
      `paymentSlip is required for ${body.paymentMethod}`,
    );
  }
  // Upload before any order writes; a storage failure (503)
  // propagates and no order is created.
  const stored = body.paymentSlip
    ? await slipStorage.store({ shopId: shop.id, dataUrl: body.paymentSlip })
    : null;
  try {
    return await placePublicOrderInTx(client, { shop, body, now, storedSlip: stored });
  } catch (err) {
    if (stored?.storageKey) await slipStorage.delete(stored.storageKey);
    throw err;
  }
}

async function placePublicOrderInTx(client, { shop, body, now, storedSlip }) {
  const shopId = shop.id;
  const currencyCode = shop.currency_code ?? shop.currencyCode;
  const {
    customerName,
    customerPhone,
    shippingAddress,
    customerNote = null,
    paymentMethod,
    items,
  } = body;
  if (!Array.isArray(items) || items.length === 0) {
    throw new ServiceError('VALIDATION', 'order needs at least one item');
  }
  if (!['kbzpay', 'wavepay', 'bank_transfer', 'cod'].includes(paymentMethod)) {
    throw new ServiceError('VALIDATION', `unknown paymentMethod ${paymentMethod}`);
  }

  // Subscription policy gate before any stock/customer writes.
  await assertShopAcceptsPublicOrders(client, shopId);
  // Backend payment-method enforcement (never frontend-only):
  // COD/transfer must be enabled+configured by the shop owner.
  const methodRow = await requireEnabledPaymentMethod(client, shopId, paymentMethod);
  const destSnapshot = destinationSnapshot(methodRow);

  // Slip was stored before this transaction (see placePublicOrder
  // / checkout route): private R2 key XOR inline base64, never a
  // public URL. Transfer orders must carry one (DB CHECK enforces
  // the same); COD may carry one optionally.
  if (paymentMethod !== 'cod' && !storedSlip) {
    throw new ServiceError(
      'VALIDATION',
      `paymentSlip is required for ${paymentMethod}`,
    );
  }
  const slipStorageKey = storedSlip?.storageKey ?? null;
  const slipInline = storedSlip?.inlineDataUrl ?? null;
  const isCod = paymentMethod === 'cod';
  const fulfillmentStatus = isCod ? 'confirmed' : 'pending_verification';
  const paymentStatus = isCod ? 'cod_pending' : 'pending_verification';
  const reservedUntil = new Date(
    now.getTime() + (isCod ? COD_RESERVATION_MS : TRANSFER_RESERVATION_MS),
  );

  // Aggregate duplicates; sorted variant order keeps balance-row
  // locking deterministic across concurrent orders.
  const perVariant = new Map();
  for (const item of items) {
    assertPositiveInt(item.quantity, 'quantity');
    perVariant.set(
      item.variantId,
      (perVariant.get(item.variantId) ?? 0) + item.quantity,
    );
  }
  const variantIds = [...perVariant.keys()].sort();

  // Verify variants belong to this shop, are active and priced;
  // lock balances and check stock up front for a clear OUT_OF_STOCK.
  const lines = [];
  for (const variantId of variantIds) {
    const { rows } = await client.query(
      `SELECT sp.display_name_override, sp.custom_name,
              cp.name AS central_name,
              spv.custom_variant_name, spv.sku AS shop_sku,
              cv.name AS central_variant_name, cv.sku AS central_sku,
              pp.amount_minor::bigint AS amount_minor, spv.expiry_date
         FROM shop_product_variants spv
         JOIN shop_products sp
           ON sp.shop_id = spv.shop_id AND sp.id = spv.shop_product_id
         LEFT JOIN products cp ON cp.id = sp.central_product_id
         LEFT JOIN product_variants cv ON cv.id = spv.central_variant_id
         LEFT JOIN product_prices pp
           ON pp.shop_id = spv.shop_id
          AND pp.shop_product_variant_id = spv.id
        WHERE spv.shop_id = $1 AND spv.id = $2
          AND spv.status = 'active' AND sp.status = 'active'
          AND sp.is_published`,
      [shopId, variantId],
    );
    if (rows.length === 0) {
      // Cross-shop / inactive / unknown variant: not available here.
      throw new ServiceError(
        'NOT_FOUND',
        'a selected product is not available in this shop',
      );
    }
    const r = rows[0];
    if (r.expiry_date && new Date(r.expiry_date) < new Date(new Date().toDateString())) {
      throw new ServiceError('EXPIRED', 'a selected product has expired and cannot be sold');
    }
    const productName =
      r.display_name_override ?? r.custom_name ?? r.central_name;
    if (r.amount_minor === null) {
      throw new ServiceError('NO_PRICE', `${productName} has no price`);
    }
    await client.query(
      `INSERT INTO inventory_balances (shop_id, shop_product_variant_id)
       VALUES ($1, $2)
       ON CONFLICT (shop_id, shop_product_variant_id) DO NOTHING`,
      [shopId, variantId],
    );
    const balance = await client.query(
      `SELECT quantity_on_hand::bigint AS quantity_on_hand
         FROM inventory_balances
        WHERE shop_id = $1 AND shop_product_variant_id = $2
        FOR UPDATE`,
      [shopId, variantId],
    );
    const onHand = toSafeInt(balance.rows[0].quantity_on_hand, 'quantityOnHand');
    const quantity = perVariant.get(variantId);
    if (onHand < quantity) {
      throw new ServiceError(
        'OUT_OF_STOCK',
        `${productName} is out of stock (available ${onHand}, requested ${quantity})`,
      );
    }
    const unitPriceMinor = toSafeMinor(r.amount_minor, 'unitPriceMinor');
    lines.push({
      variantId,
      productName,
      variantName: r.custom_variant_name ?? r.central_variant_name,
      sku: r.shop_sku ?? r.central_sku,
      quantity,
      unitPriceMinor,
      lineTotalMinor: mulMinor(quantity, unitPriceMinor),
    });
  }
  const subtotal = sumMinor(lines.map((l) => l.lineTotalMinor), 'subtotalMinor');

  // Find-or-create the shop customer by phone. Advisory lock keeps
  // concurrent first orders from the same phone from duplicating.
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `cosmatic:customer:${shopId}:${customerPhone}`,
  ]);
  const existing = await client.query(
    `SELECT id FROM customers
      WHERE shop_id = $1 AND phone = $2 AND status = 'active'
      ORDER BY created_at
      LIMIT 1`,
    [shopId, customerPhone],
  );
  let customerId;
  if (existing.rows.length > 0) {
    customerId = existing.rows[0].id;
  } else {
    const inserted = await client.query(
      `INSERT INTO customers (shop_id, name, phone)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [shopId, customerName, customerPhone],
    );
    customerId = inserted.rows[0].id;
  }

  // Promo first, then loyalty capped at 20% of post-promo total.
  let promoDiscount = 0; let appliedPromoCode = null;
  if (body.promoCode) {
    const claimed = await claimPromoCode(client, { shopId, code: body.promoCode, subtotalMinor: subtotal });
    promoDiscount = claimed.discountMinor; appliedPromoCode = claimed.promo.code;
  }
  const loyalty = await redeemLoyaltyPoints(client, {
    shopId, customerId, requestedPoints: body.loyaltyPointsRedeem ?? 0,
    capBaseMinor: subtotal - promoDiscount,
  });
  const discountMinor = Math.min(subtotal, promoDiscount + loyalty.discountMinor);
  const totalMinor = subtotal - discountMinor;

  // Order number collisions retry with a fresh number (savepoint),
  // same pattern as createDraftOrder.
  let order = null;
  for (let attempt = 0; attempt < 5 && !order; attempt++) {
    const orderNumber = generateOrderNumber();
    await client.query('SAVEPOINT order_number_attempt');
    try {
      const inserted = await client.query(
        `INSERT INTO orders
           (shop_id, order_number, customer_id, status, payment_status,
            reserved_until, confirmed_at, currency_code,
            subtotal_minor, discount_minor, total_minor, notes,
            customer_name, customer_phone, shipping_address,
            customer_note, payment_method, payment_slip_url,
            payment_slip_storage_key, created_by_user_id,
            promo_code, loyalty_points_redeemed, payment_destination_snapshot)
         VALUES ($1, $2, $3, $4, $5, $6,
                 CASE WHEN $4 = 'confirmed' THEN now() ELSE NULL END,
                 $7, $8, $16, $17, $9, $10, $11, $12, $9, $13, $14, $15, NULL, $18, $19, $20::jsonb)
         RETURNING id, order_number`,
        [
          shopId,
          orderNumber,
          customerId,
          fulfillmentStatus,
          paymentStatus,
          reservedUntil.toISOString(),
          currencyCode,
          subtotal,
          customerNote,
          customerName,
          customerPhone,
          shippingAddress,
          paymentMethod,
          slipInline,
          slipStorageKey,
          discountMinor,
          totalMinor,
          appliedPromoCode,
          loyalty.points,
          JSON.stringify(destSnapshot),
        ],
      );
      await client.query('RELEASE SAVEPOINT order_number_attempt');
      order = inserted.rows[0];
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT order_number_attempt');
      await client.query('RELEASE SAVEPOINT order_number_attempt');
      if (err.code !== '23505' || attempt === 4) throw err;
    }
  }

  const paymentClaim = await createPaymentClaim(client, {
    shopId, orderId: order.id, methodRow, totalMinor,
    currencyCode, body, storedSlip,
  });
  if (loyalty.points > 0) {
    await writeLoyaltyLedger(client, { shopId, customerId, orderId: order.id,
      kind: 'redeem', delta: -loyalty.points, balanceAfter: loyalty.balanceAfter });
  }
  for (const line of lines) {
    await client.query(
      `INSERT INTO order_items
         (shop_id, order_id, shop_product_variant_id, product_name_snapshot,
          variant_name_snapshot, sku_snapshot, quantity, unit_price_minor,
          discount_minor, line_total_minor)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9)`,
      [
        shopId,
        order.id,
        line.variantId,
        line.productName,
        line.variantName,
        line.sku,
        line.quantity,
        line.unitPriceMinor,
        line.lineTotalMinor,
      ],
    );
    await applyInventoryMovement(client, {
      shopId,
      variantId: line.variantId,
      movementType: 'sale',
      quantityDelta: -line.quantity,
      reason: 'public storefront order',
      referenceType: 'order',
      referenceId: order.id,
      createdByUserId: null,
    });
  }

  await client.query(
    `INSERT INTO order_status_history
       (shop_id, order_id, from_status, to_status, changed_by_user_id, reason)
     VALUES ($1, $2, NULL, $3, NULL, 'public storefront order')`,
    [shopId, order.id, fulfillmentStatus],
  );
  // audit_logs.actor_user_id is nullable; never log slip/phone/address.
  await writeAuditLog(client, {
    shopId,
    actorUserId: null,
    action: 'order.public_create',
    entityType: 'order',
    entityId: order.id,
    afterData: {
      orderNumber: order.order_number,
      totalMinor,
      discountMinor,
      promoCode: appliedPromoCode,
      loyaltyPointsRedeemed: loyalty.points,
      paymentMethod,
      paymentStatus,
    },
  });

  return {
    orderId: order.id,
    orderNumber: order.order_number,
    status: fulfillmentStatus,
    paymentStatus,
    reservedUntil: reservedUntil.toISOString(),
    subtotalMinor: subtotal,
    discountMinor,
    promoDiscountMinor: promoDiscount,
    loyaltyDiscountMinor: loyalty.discountMinor,
    loyaltyPointsRedeemed: loyalty.points,
    promoCode: appliedPromoCode,
    totalMinor,
    currencyCode,
    paymentMethod,
    paymentClaim,
    paymentDestination: destSnapshot,
    items: lines.map((l) => ({
      variantId: l.variantId,
      productName: l.productName,
      variantName: l.variantName,
      quantity: l.quantity,
      unitPriceMinor: l.unitPriceMinor,
      lineTotalMinor: l.lineTotalMinor,
    })),
  };
}
