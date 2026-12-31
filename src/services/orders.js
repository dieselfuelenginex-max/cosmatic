import { awardLoyaltyOnComplete, reverseOrderPromotions } from './promotions.js';
import {
  ServiceError,
  assertNonNegativeInt,
  assertPositiveInt,
} from './errors.js';
import { generateOrderNumber } from './order-number.js';
import { applyInventoryMovement } from './inventory.js';
import { toSafeInt, toSafeMinor, mulMinor, sumMinor, addMinor } from './money.js';
import { writeAuditLog } from './audit.js';
import { verifyPayment, collectCod } from './shop-payments.js';

/**
 * Order lifecycle (OD-08): draft -> confirmed -> completed,
 * draft/confirmed -> cancelled. Stock is deducted only at
 * confirmation (sale movements); cancelling a confirmed order
 * restores stock with reversal movements. Drafts never touch stock.
 *
 * Phase 2A public orders have stock ALREADY deducted at placement.
 * Hardening (0015) separates payment_status from fulfillment
 * status: transfer (kbzpay/wavepay) orders enter fulfillment
 * 'pending_verification' + payment 'pending_verification' with a
 * 48h stock reservation; COD orders enter fulfillment 'confirmed'
 * + payment 'cod_pending' with a 7-day reservation (nothing to
 * verify). Owner transitions keep both coherent:
 *   - advancing a pending_verification payment to
 *     confirmed/delivering/completed means the slip was verified
 *     -> payment 'paid', reservation cleared;
 *   - completing a cod_pending order means cash was collected
 *     -> payment 'paid', reservation cleared;
 *   - cancelling an unpaid/pending/cod_pending order -> payment
 *     'unpaid', reservation cleared, stock restored once;
 *   - cancelling a paid/partial order leaves payment_status to
 *     the recorded-refund flow (payments.js), which syncs it to
 *     'refunded'/'partial' from allocations.
 * transitionOrderStatus() is the general machine; confirmOrder /
 * completeOrder / cancelOrder keep their original narrow guards for
 * the existing POST routes.
 * All functions assume a tenant-context transaction.
 */

async function lockOrder(client, shopId, orderId) {
  const { rows } = await client.query(
    `SELECT id, status, payment_status, payment_method, reserved_until,
            currency_code, total_minor::bigint AS total_minor
       FROM orders
      WHERE shop_id = $1 AND id = $2
      FOR UPDATE`,
    [shopId, orderId],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'order not visible in this shop');
  }
  return { ...rows[0], total_minor: toSafeMinor(rows[0].total_minor, 'totalMinor') };
}

/**
 * Payment state after a fulfillment transition (see header).
 * Returns { paymentStatus, clearReservation }.
 */
export function paymentStatusForTransition(order, toStatus) {
  const payment = order.payment_status ?? 'unpaid';
  if (toStatus === 'cancelled') {
    if (['pending_verification', 'cod_pending', 'unpaid'].includes(payment)) {
      return { paymentStatus: 'unpaid', clearReservation: true };
    }
    return { paymentStatus: payment, clearReservation: true };
  }
  if (payment === 'pending_verification' &&
      ['confirmed', 'delivering', 'completed'].includes(toStatus)) {
    return { paymentStatus: 'paid', clearReservation: true };
  }
  if (payment === 'cod_pending' && toStatus === 'completed') {
    return { paymentStatus: 'paid', clearReservation: true };
  }
  return { paymentStatus: payment, clearReservation: false };
}

async function applyStatusUpdate(client, { shopId, orderId, order, toStatus }) {
  const { paymentStatus, clearReservation } =
    paymentStatusForTransition(order, toStatus);
  await client.query(
    `UPDATE orders
        SET status = $3,
            payment_status = $4,
            reserved_until = CASE WHEN $5 THEN NULL ELSE reserved_until END,
            confirmed_at = CASE
              WHEN $3 IN ('confirmed', 'delivering', 'completed')
              THEN COALESCE(confirmed_at, now()) ELSE confirmed_at END,
            completed_at = CASE
              WHEN $3 = 'completed'
              THEN COALESCE(completed_at, now()) ELSE completed_at END,
            cancelled_at = CASE
              WHEN $3 = 'cancelled'
              THEN COALESCE(cancelled_at, now()) ELSE cancelled_at END,
            updated_at = now()
      WHERE shop_id = $1 AND id = $2`,
    [shopId, orderId, toStatus, paymentStatus, clearReservation],
  );
  if (toStatus === 'completed') await awardLoyaltyOnComplete(client, { shopId, orderId });
  if (toStatus === 'cancelled') await reverseOrderPromotions(client, { shopId, orderId });
  return paymentStatus;
}

async function writeHistory(client, { shopId, orderId, from, to, userId, reason }) {
  await client.query(
    `INSERT INTO order_status_history
       (shop_id, order_id, from_status, to_status, changed_by_user_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [shopId, orderId, from, to, userId ?? null, reason ?? null],
  );
}

/** Deduct stock for every order line (one sale movement per variant). */
async function deductOrderStock(client, { shopId, orderId, userId }) {
  const { rows: items } = await client.query(
    `SELECT shop_product_variant_id, quantity::bigint AS quantity
       FROM order_items
      WHERE shop_id = $1 AND order_id = $2
        AND shop_product_variant_id IS NOT NULL
      ORDER BY shop_product_variant_id`,
    [shopId, orderId],
  );
  const perVariant = new Map();
  for (const item of items) {
    perVariant.set(
      item.shop_product_variant_id,
      (perVariant.get(item.shop_product_variant_id) ?? 0) +
        toSafeInt(item.quantity, 'quantity'),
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
      createdByUserId: userId ?? null,
    });
  }
}

/**
 * Restore stock for an order's sale movements that have not already
 * been reversed — so a repeated cancel path can never double-restore.
 */
async function restoreOrderStock(client, { shopId, orderId, userId, reason }) {
  const { rows: sales } = await client.query(
    `SELECT s.id, s.shop_product_variant_id,
            s.quantity_delta::bigint AS quantity_delta
       FROM inventory_movements s
      WHERE s.shop_id = $1 AND s.reference_type = 'order'
        AND s.reference_id = $2 AND s.movement_type = 'sale'
        AND NOT EXISTS (
          SELECT 1 FROM inventory_movements r
           WHERE r.shop_id = s.shop_id
             AND r.reversal_of_movement_id = s.id
             AND r.movement_type = 'reversal'
        )
      ORDER BY s.shop_product_variant_id`,
    [shopId, orderId],
  );
  for (const sale of sales) {
    await applyInventoryMovement(client, {
      shopId,
      variantId: sale.shop_product_variant_id,
      movementType: 'reversal',
      quantityDelta: -toSafeInt(sale.quantity_delta, 'quantityDelta'),
      reason: `order cancelled: ${reason}`,
      referenceType: 'order',
      referenceId: orderId,
      reversalOfMovementId: sale.id,
      createdByUserId: userId ?? null,
    });
  }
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
    const unitPrice = toSafeMinor(r.amount_minor, 'unitPriceMinor');
    const lineTotal = addMinor(
      mulMinor(item.quantity, unitPrice),
      -lineDiscount,
      'lineTotalMinor',
    );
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

  const subtotal = sumMinor(lines.map((l) => l.lineTotalMinor), 'subtotalMinor');
  if (discountMinor > subtotal) {
    throw new ServiceError('VALIDATION', 'order discount exceeds subtotal');
  }
  const total = addMinor(subtotal, -discountMinor, 'totalMinor');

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
  await deductOrderStock(client, { shopId, orderId, userId });
  const paymentStatus = await applyStatusUpdate(client, {
    shopId, orderId, order, toStatus: 'confirmed',
  });
  await writeHistory(client, {
    shopId,
    orderId,
    from: 'draft',
    to: 'confirmed',
    userId,
  });
  return { orderId, status: 'confirmed', paymentStatus };
}

export async function completeOrder(client, { shopId, orderId, userId }) {
  const order = await lockOrder(client, shopId, orderId);
  if (order.status !== 'confirmed') {
    throw new ServiceError(
      'INVALID_TRANSITION',
      `cannot complete order in status ${order.status}`,
    );
  }
  if (order.payment_status === 'cod_pending') {
    await collectCod(client, { shopId, orderId, userId });
  }
  const paymentStatus = await applyStatusUpdate(client, {
    shopId, orderId, order: { ...order, payment_status: order.payment_status === 'cod_pending' ? 'paid' : order.payment_status }, toStatus: 'completed',
  });
  await writeHistory(client, {
    shopId,
    orderId,
    from: 'confirmed',
    to: 'completed',
    userId,
  });
  return { orderId, status: 'completed', paymentStatus };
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
    await restoreOrderStock(client, { shopId, orderId, userId, reason });
  }
  const paymentStatus = await applyStatusUpdate(client, {
    shopId, orderId, order, toStatus: 'cancelled',
  });
  await writeHistory(client, {
    shopId,
    orderId,
    from: order.status,
    to: 'cancelled',
    userId,
    reason,
  });
  return { orderId, status: 'cancelled', paymentStatus };
}

const ALLOWED_TRANSITIONS = {
  draft: ['confirmed', 'cancelled'],
  pending_verification: ['confirmed', 'delivering', 'completed', 'cancelled'],
  confirmed: ['delivering', 'completed', 'cancelled'],
  delivering: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

/**
 * General status transition (Phase 2A PATCH route).
 * Stock rules: draft -> confirmed deducts (like confirmOrder);
 * pending_verification orders already deducted at placement, so
 * confirming/delivering/completing them never re-deducts; cancelling
 * from pending_verification/confirmed/delivering restores stock once
 * (reversals only for not-yet-reversed sale movements); cancelling a
 * draft touches no stock. Already-cancelled/completed orders reject
 * every transition with INVALID_TRANSITION.
 */
export async function transitionOrderStatus(
  client,
  { shopId, orderId, userId, toStatus, reason = null },
) {
  const order = await lockOrder(client, shopId, orderId);
  const from = order.status;
  if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(toStatus)) {
    throw new ServiceError(
      'INVALID_TRANSITION',
      `cannot move order from ${from} to ${toStatus}`,
    );
  }
  const effectiveReason =
    reason ?? (toStatus === 'cancelled' ? 'cancelled by shop' : null);

  if (from === 'draft' && toStatus === 'confirmed') {
    await deductOrderStock(client, { shopId, orderId, userId });
  }
  if (toStatus === 'cancelled' && from !== 'draft') {
    await restoreOrderStock(client, {
      shopId,
      orderId,
      userId,
      reason: effectiveReason,
    });
  }

  // Unified ledger: advancing a pending transfer = verification;
  // completing COD = collection. Both create payment+allocation.
  let effectiveOrder = order;
  if (order.payment_status === 'pending_verification' &&
      ['confirmed', 'delivering', 'completed'].includes(toStatus)) {
    await verifyPayment(client, { shopId, orderId, userId });
    effectiveOrder = { ...order, payment_status: 'paid' };
  }
  if (order.payment_status === 'cod_pending' && toStatus === 'completed') {
    await collectCod(client, { shopId, orderId, userId });
    effectiveOrder = { ...order, payment_status: 'paid' };
  }
  const paymentStatus = await applyStatusUpdate(client, {
    shopId, orderId, order: effectiveOrder, toStatus,
  });
  await writeHistory(client, {
    shopId,
    orderId,
    from,
    to: toStatus,
    userId,
    reason: effectiveReason,
  });
  return { orderId, status: toStatus, fromStatus: from, paymentStatus };
}

/**
 * Release expired public-checkout stock reservations (owner
 * policy: unpaid transfer pending_verification 48h, COD
 * cod_pending 7 days — reserved_until is stamped at placement).
 * Expired orders are cancelled and their stock restored exactly
 * once: candidates are locked FOR UPDATE SKIP LOCKED, the status
 * check is re-evaluated under the lock, and restoreOrderStock only
 * reverses not-yet-reversed sale movements, so concurrent or
 * repeated calls (and a race with owner confirm/cancel) can never
 * double-release. Idempotent: a second call releases nothing.
 * Invoked by the reservation-expiry scheduler
 * (src/jobs/reservation-expiry.js, cross-shop) and the owner
 * endpoint POST /shops/:shopId/orders/release-expired. With shopId null the
 * caller must run in platform context (cross-shop sweep); the
 * owner endpoint always passes its shopId.
 */
export async function releaseExpiredReservations(
  client,
  { shopId = null, userId = null, now = new Date(), limit = 100 } = {},
) {
  const { rows: candidates } = await client.query(
    `SELECT id, shop_id, status, payment_status
       FROM orders
      WHERE reserved_until IS NOT NULL
        AND reserved_until <= $1::timestamptz
        AND (($2::uuid IS NULL) OR shop_id = $2)
        AND ((status = 'pending_verification'
              AND payment_status = 'pending_verification')
             OR (status = 'confirmed'
                 AND payment_status = 'cod_pending'))
      ORDER BY reserved_until
      LIMIT $3
      FOR UPDATE SKIP LOCKED`,
    [now.toISOString(), shopId, Math.min(500, Math.max(1, Math.floor(limit) || 100))],
  );

  const released = [];
  for (const order of candidates) {
    await restoreOrderStock(client, {
      shopId: order.shop_id,
      orderId: order.id,
      userId,
      reason: 'reservation expired',
    });
    await client.query(
      `UPDATE orders
          SET status = 'cancelled', payment_status = 'unpaid',
              reserved_until = NULL,
              cancelled_at = COALESCE(cancelled_at, now()),
              updated_at = now()
        WHERE shop_id = $1 AND id = $2`,
      [order.shop_id, order.id],
    );
    await writeHistory(client, {
      shopId: order.shop_id,
      orderId: order.id,
      from: order.status,
      to: 'cancelled',
      userId,
      reason: 'reservation expired',
    });
    await writeAuditLog(client, {
      shopId: order.shop_id,
      actorUserId: userId,
      action: 'order.reservation_expired',
      entityType: 'order',
      entityId: order.id,
      afterData: { fromStatus: order.status, paymentStatus: 'unpaid' },
    });
    released.push(order.id);
  }
  return { released, count: released.length };
}
