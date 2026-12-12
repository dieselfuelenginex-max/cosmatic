import {
  ServiceError,
  assertNonNegativeInt,
  assertPositiveInt,
} from './errors.js';
import { generateOrderNumber } from './order-number.js';
import { applyInventoryMovement } from './inventory.js';

/**
 * Order lifecycle (OD-08): draft -> confirmed -> completed,
 * draft/confirmed -> cancelled. Stock is deducted only at
 * confirmation (sale movements); cancelling a confirmed order
 * restores stock with reversal movements. Drafts never touch stock.
 * All functions assume a tenant-context transaction.
 */

async function lockOrder(client, shopId, orderId) {
  const { rows } = await client.query(
    `SELECT id, status, currency_code, total_minor::bigint AS total_minor
       FROM orders
      WHERE shop_id = $1 AND id = $2
      FOR UPDATE`,
    [shopId, orderId],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'order not visible in this shop');
  }
  return { ...rows[0], total_minor: Number(rows[0].total_minor) };
}

async function writeHistory(client, { shopId, orderId, from, to, userId, reason }) {
  await client.query(
    `INSERT INTO order_status_history
       (shop_id, order_id, from_status, to_status, changed_by_user_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [shopId, orderId, from, to, userId, reason ?? null],
  );
}

/**
 * Create a draft order with snapshot lines priced from current
 * product_prices. Items: [{ variantId, quantity, discountMinor? }].
 * Order number collisions retry with a fresh number (savepoint).
 */
export async function createDraftOrder(client, input) {
  const {
    shopId,
    customerId = null,
    items,
    discountMinor = 0,
    notes = null,
    createdByUserId,
  } = input;
  if (!Array.isArray(items) || items.length === 0) {
    throw new ServiceError('VALIDATION', 'order needs at least one item');
  }
  assertNonNegativeInt(discountMinor, 'discountMinor');

  const shop = await client.query(
    'SELECT currency_code FROM shops WHERE id = $1',
    [shopId],
  );
  if (shop.rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'shop not visible in this context');
  }
  const currencyCode = shop.rows[0].currency_code;

  const lines = [];
  for (const item of items) {
    assertPositiveInt(item.quantity, 'quantity');
    const lineDiscount = item.discountMinor ?? 0;
    assertNonNegativeInt(lineDiscount, 'item discountMinor');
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
        WHERE spv.shop_id = $1 AND spv.id = $2`,
      [shopId, item.variantId],
    );
    if (rows.length === 0) {
      throw new ServiceError('NOT_FOUND', `variant ${item.variantId} not in this shop`);
    }
    const r = rows[0];
    if (r.amount_minor === null) {
      throw new ServiceError('NO_PRICE', `variant ${item.variantId} has no price`);
    }
    const unitPrice = Number(r.amount_minor);
    const lineTotal = item.quantity * unitPrice - lineDiscount;
    if (lineTotal < 0) {
      throw new ServiceError('VALIDATION', 'line discount exceeds line amount');
    }
    lines.push({
      variantId: item.variantId,
      productName: r.display_name_override ?? r.custom_name ?? r.central_name,
      variantName: r.custom_variant_name ?? r.central_variant_name,
      sku: r.shop_sku ?? r.central_sku,
      quantity: item.quantity,
      unitPriceMinor: unitPrice,
      discountMinor: lineDiscount,
      lineTotalMinor: lineTotal,
    });
  }

  const subtotal = lines.reduce((s, l) => s + l.lineTotalMinor, 0);
  if (discountMinor > subtotal) {
    throw new ServiceError('VALIDATION', 'order discount exceeds subtotal');
  }
  const total = subtotal - discountMinor;

  let order = null;
  for (let attempt = 0; attempt < 5 && !order; attempt++) {
    const orderNumber = generateOrderNumber();
    await client.query('SAVEPOINT order_number_attempt');
    try {
      const inserted = await client.query(
        `INSERT INTO orders
           (shop_id, order_number, customer_id, status, currency_code,
            subtotal_minor, discount_minor, total_minor, notes,
            created_by_user_id)
         VALUES ($1, $2, $3, 'draft', $4, $5, $6, $7, $8, $9)
         RETURNING id, order_number`,
        [
          shopId,
          orderNumber,
          customerId,
          currencyCode,
          subtotal,
          discountMinor,
          total,
          notes,
          createdByUserId,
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
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        shopId,
        order.id,
        line.variantId,
        line.productName,
        line.variantName,
        line.sku,
        line.quantity,
        line.unitPriceMinor,
        line.discountMinor,
        line.lineTotalMinor,
      ],
    );
  }
  await writeHistory(client, {
    shopId,
    orderId: order.id,
    from: null,
    to: 'draft',
    userId: createdByUserId,
  });

  return {
    orderId: order.id,
    orderNumber: order.order_number,
    subtotalMinor: subtotal,
    discountMinor,
    totalMinor: total,
    currencyCode,
  };
}

export async function confirmOrder(client, { shopId, orderId, userId }) {
  const order = await lockOrder(client, shopId, orderId);
  if (order.status !== 'draft') {
    throw new ServiceError(
      'INVALID_TRANSITION',
      `cannot confirm order in status ${order.status}`,
    );
  }
  const { rows: items } = await client.query(
    `SELECT shop_product_variant_id, quantity::bigint AS quantity
       FROM order_items
      WHERE shop_id = $1 AND order_id = $2
        AND shop_product_variant_id IS NOT NULL
      ORDER BY shop_product_variant_id`,
    [shopId, orderId],
  );
  // Aggregate per variant so one sale movement per variant.
  const perVariant = new Map();
  for (const item of items) {
    perVariant.set(
      item.shop_product_variant_id,
      (perVariant.get(item.shop_product_variant_id) ?? 0) + Number(item.quantity),
    );
  }
  for (const [variantId, quantity] of perVariant) {
    await applyInventoryMovement(client, {
      shopId,
      variantId,
      movementType: 'sale',
      quantityDelta: -quantity,
      referenceType: 'order',
      referenceId: orderId,
      createdByUserId: userId,
    });
  }
  await client.query(
    `UPDATE orders
        SET status = 'confirmed', confirmed_at = now(), updated_at = now()
      WHERE shop_id = $1 AND id = $2`,
    [shopId, orderId],
  );
  await writeHistory(client, {
    shopId,
    orderId,
    from: 'draft',
    to: 'confirmed',
    userId,
  });
  return { orderId, status: 'confirmed' };
}

export async function completeOrder(client, { shopId, orderId, userId }) {
  const order = await lockOrder(client, shopId, orderId);
  if (order.status !== 'confirmed') {
    throw new ServiceError(
      'INVALID_TRANSITION',
      `cannot complete order in status ${order.status}`,
    );
  }
  await client.query(
    `UPDATE orders
        SET status = 'completed', completed_at = now(), updated_at = now()
      WHERE shop_id = $1 AND id = $2`,
    [shopId, orderId],
  );
  await writeHistory(client, {
    shopId,
    orderId,
    from: 'confirmed',
    to: 'completed',
    userId,
  });
  return { orderId, status: 'completed' };
}

export async function cancelOrder(client, { shopId, orderId, userId, reason }) {
  if (!reason) {
    throw new ServiceError('VALIDATION', 'cancel requires a reason');
  }
  const order = await lockOrder(client, shopId, orderId);
  if (order.status !== 'draft' && order.status !== 'confirmed') {
    throw new ServiceError(
      'INVALID_TRANSITION',
      `cannot cancel order in status ${order.status}`,
    );
  }
  if (order.status === 'confirmed') {
    // Restore stock: reversal movement per original sale movement.
    const { rows: sales } = await client.query(
      `SELECT id, shop_product_variant_id, quantity_delta::bigint AS quantity_delta
         FROM inventory_movements
        WHERE shop_id = $1 AND reference_type = 'order' AND reference_id = $2
          AND movement_type = 'sale'
        ORDER BY shop_product_variant_id`,
      [shopId, orderId],
    );
    for (const sale of sales) {
      await applyInventoryMovement(client, {
        shopId,
        variantId: sale.shop_product_variant_id,
        movementType: 'reversal',
        quantityDelta: -Number(sale.quantity_delta),
        reason: `order cancelled: ${reason}`,
        referenceType: 'order',
        referenceId: orderId,
        reversalOfMovementId: sale.id,
        createdByUserId: userId,
      });
    }
  }
  await client.query(
    `UPDATE orders
        SET status = 'cancelled', cancelled_at = now(), updated_at = now()
      WHERE shop_id = $1 AND id = $2`,
    [shopId, orderId],
  );
  await writeHistory(client, {
    shopId,
    orderId,
    from: order.status,
    to: 'cancelled',
    userId,
    reason,
  });
  return { orderId, status: 'cancelled' };
}
