import { withTenantContext } from '../db/tenant-context.js';
import { ServiceError, assertPositiveInt } from './errors.js';
import { generateOrderNumber } from './order-number.js';
import { applyInventoryMovement } from './inventory.js';
import { writeAuditLog } from './audit.js';

/**
 * Phase 2A public storefront.
 *
 * Trust boundary: everything here is reachable without auth, so
 *  - shop resolution runs in platform context and only ever returns
 *    { id, name, slug, currency_code, payment_info } for an ACTIVE
 *    shop (unknown/inactive slug is indistinguishable: null);
 *  - product listing and order placement then run inside that shop's
 *    tenant context, so RLS scopes every row to the resolved shop;
 *  - prices and stock always come from the database — client-sent
 *    prices are never read;
 *  - public orders carry NULL actor ids (no internal user).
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
 * { id, name, slug, currency_code, payment_info } or null.
 */
export async function resolvePublicShop(pool, slug) {
  return withTenantContext(pool, { isPlatformAdmin: true }, async (client) => {
    const { rows } = await client.query(
      `SELECT id, name, slug, currency_code, payment_info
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
 * Public catalog: one row per VARIANT, in-stock + priced + active
 * product/variant only. Assumes a tenant-context transaction for
 * shopId. Returns { products, total, page, limit }.
 */
export async function listPublicProducts(
  client,
  { shopId, search = null, category = null, page = 1, limit = 50 },
) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const safePage = Math.max(page, 1);
  const pattern = search ? `%${escapeLike(search)}%` : null;

  const where = `
    WHERE sp.shop_id = $1 AND sp.status = 'active'
      AND spv.status = 'active'
      AND ib.quantity_on_hand > 0
      AND ($2::text IS NULL OR sp.category = $2)
      AND ($3::text IS NULL
           OR COALESCE(sp.display_name_override, sp.custom_name, cp.name)
                ILIKE $3 ESCAPE '\\'
           OR sp.custom_name ILIKE $3 ESCAPE '\\'
           OR cp.name ILIKE $3 ESCAPE '\\'
           OR COALESCE(spv.sku, cv.sku) ILIKE $3 ESCAPE '\\')`;
  const joins = `
      FROM shop_products sp
      JOIN shop_product_variants spv
        ON spv.shop_id = sp.shop_id AND spv.shop_product_id = sp.id
      JOIN product_prices pp
        ON pp.shop_id = spv.shop_id
       AND pp.shop_product_variant_id = spv.id
      JOIN inventory_balances ib
        ON ib.shop_id = spv.shop_id
       AND ib.shop_product_variant_id = spv.id
      LEFT JOIN products cp ON cp.id = sp.central_product_id
      LEFT JOIN product_variants cv ON cv.id = spv.central_variant_id`;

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
            pp.amount_minor::bigint AS price_minor,
            ib.quantity_on_hand::bigint AS stock
       ${joins} ${where}
      ORDER BY name, variant_name NULLS LAST, spv.created_at
      LIMIT $4 OFFSET $5`,
    [shopId, category, pattern, safeLimit, (safePage - 1) * safeLimit],
  );

  return {
    products: rows.map((r) => ({
      id: r.product_id,
      variantId: r.variant_id,
      name: r.name,
      variantName: r.variant_name,
      sku: r.sku,
      category: r.category,
      imageUrl: r.image_url,
      skinTypes: r.skin_types ?? [],
      targetConcerns: r.target_concerns ?? [],
      keyIngredients: r.key_ingredients ?? [],
      description: r.description,
      howToUse: r.how_to_use,
      avoidWarnings: r.avoid_warnings,
      priceMinor: Number(r.price_minor),
      stock: Number(r.stock),
    })),
    total: count.rows[0].total,
    page: safePage,
    limit: safeLimit,
  };
}

/**
 * Assistant product rows for a shop (shared by owner + public
 * assistant routes). One row per product: stock summed across
 * variants; priceMinor/variantId from the cheapest IN-STOCK priced
 * variant (so add-to-cart buys what the reply quoted), falling back
 * to the cheapest priced variant when nothing is in stock.
 * Assumes a tenant-context transaction.
 */
export async function fetchAssistantProducts(client, shopId) {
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
       LEFT JOIN product_prices pp
         ON pp.shop_id = spv.shop_id
        AND pp.shop_product_variant_id = spv.id
       LEFT JOIN inventory_balances ib
         ON ib.shop_id = spv.shop_id
        AND ib.shop_product_variant_id = spv.id
      WHERE sp.shop_id = $1 AND sp.status = 'active'
      ORDER BY sp.created_at, spv.created_at
      LIMIT 200`,
    [shopId],
  );
  const byId = new Map();
  for (const r of rows) {
    const priceMinor = r.price_minor === null ? null : Number(r.price_minor);
    const stock = Number(r.stock);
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
    product.stock += stock;
    if (priceMinor === null || !r.variant_id) continue;
    const inStock = stock > 0;
    const better =
      product.variantId === null ||
      (inStock && !product._chosenInStock) ||
      (inStock === product._chosenInStock && priceMinor < product.priceMinor);
    if (better) {
      product.priceMinor = priceMinor;
      product.variantId = r.variant_id;
      product._chosenInStock = inStock;
    }
  }
  return [...byId.values()].map(({ _chosenInStock, ...product }) => product);
}

/**
 * Place a public storefront order. Assumes a tenant-context
 * transaction for shop.id. Stock is deducted immediately (sale
 * movements, NULL actor); the order waits in pending_verification
 * for the owner to check the payment slip. Prices come from the DB.
 *
 * body: { customerName, customerPhone, shippingAddress,
 *         customerNote?, paymentMethod, paymentSlip?, items }
 * items: [{ variantId, quantity }] (duplicates aggregated).
 */
export async function placePublicOrder(client, { shop, body }) {
  const shopId = shop.id;
  const currencyCode = shop.currency_code ?? shop.currencyCode;
  const {
    customerName,
    customerPhone,
    shippingAddress,
    customerNote = null,
    paymentMethod,
    paymentSlip = null,
    items,
  } = body;
  if (!Array.isArray(items) || items.length === 0) {
    throw new ServiceError('VALIDATION', 'order needs at least one item');
  }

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
              pp.amount_minor::bigint AS amount_minor
         FROM shop_product_variants spv
         JOIN shop_products sp
           ON sp.shop_id = spv.shop_id AND sp.id = spv.shop_product_id
         LEFT JOIN products cp ON cp.id = sp.central_product_id
         LEFT JOIN product_variants cv ON cv.id = spv.central_variant_id
         LEFT JOIN product_prices pp
           ON pp.shop_id = spv.shop_id
          AND pp.shop_product_variant_id = spv.id
        WHERE spv.shop_id = $1 AND spv.id = $2
          AND spv.status = 'active' AND sp.status = 'active'`,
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
    const onHand = Number(balance.rows[0].quantity_on_hand);
    const quantity = perVariant.get(variantId);
    if (onHand < quantity) {
      throw new ServiceError(
        'OUT_OF_STOCK',
        `${productName} is out of stock (available ${onHand}, requested ${quantity})`,
      );
    }
    const unitPriceMinor = Number(r.amount_minor);
    lines.push({
      variantId,
      productName,
      variantName: r.custom_variant_name ?? r.central_variant_name,
      sku: r.shop_sku ?? r.central_sku,
      quantity,
      unitPriceMinor,
      lineTotalMinor: quantity * unitPriceMinor,
    });
  }
  const subtotal = lines.reduce((s, l) => s + l.lineTotalMinor, 0);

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

  // Order number collisions retry with a fresh number (savepoint),
  // same pattern as createDraftOrder.
  let order = null;
  for (let attempt = 0; attempt < 5 && !order; attempt++) {
    const orderNumber = generateOrderNumber();
    await client.query('SAVEPOINT order_number_attempt');
    try {
      const inserted = await client.query(
        `INSERT INTO orders
           (shop_id, order_number, customer_id, status, currency_code,
            subtotal_minor, discount_minor, total_minor, notes,
            customer_name, customer_phone, shipping_address,
            customer_note, payment_method, payment_slip_url,
            created_by_user_id)
         VALUES ($1, $2, $3, 'pending_verification', $4,
                 $5, 0, $5, $6, $7, $8, $9, $6, $10, $11, NULL)
         RETURNING id, order_number`,
        [
          shopId,
          orderNumber,
          customerId,
          currencyCode,
          subtotal,
          customerNote,
          customerName,
          customerPhone,
          shippingAddress,
          paymentMethod,
          paymentSlip,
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
     VALUES ($1, $2, NULL, 'pending_verification', NULL,
             'public storefront order')`,
    [shopId, order.id],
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
      totalMinor: subtotal,
      paymentMethod,
    },
  });

  return {
    orderId: order.id,
    orderNumber: order.order_number,
    status: 'pending_verification',
    subtotalMinor: subtotal,
    totalMinor: subtotal,
    currencyCode,
    paymentMethod,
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
