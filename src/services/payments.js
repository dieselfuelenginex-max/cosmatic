import { ServiceError, assertPositiveInt } from './errors.js';
import { PAYMENT_METHODS } from '../db/schema/orders.js';
import { toSafeMinor, addMinor } from './money.js';

/**
 * Recorded-only payments (Phase 1): allocation caps are enforced
 * under row locks because a CHECK constraint cannot see aggregates.
 *
 * Caps:
 * - allocations to an order <= order total_minor
 * - allocations from a payment <= payment amount_minor
 * - recorded refunds for an order <= allocated (paid) amount
 * Payment status is derived: net paid = allocated - refunded.
 * The derived value is also synced into orders.payment_status
 * (0015) after every allocation/refund so list/detail UIs read
 * one stored field; public-checkout states (pending_verification,
 * cod_pending) are only overwritten once recorded payment activity
 * exists. All functions assume a tenant-context transaction.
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
  return { ...rows[0], total_minor: toSafeMinor(rows[0].total_minor, 'totalMinor') };
}

async function sums(client, shopId, orderId) {
  const { rows } = await client.query(
    `SELECT
       COALESCE((SELECT SUM(amount_minor) FROM payment_allocations
                  WHERE shop_id = $1 AND order_id = $2), 0)::bigint AS allocated,
       COALESCE((SELECT SUM(amount_minor) FROM refunds
                  WHERE shop_id = $1 AND order_id = $2
                    AND status = 'recorded'), 0)::bigint AS refunded`,
    [shopId, orderId],
  );
  return {
    allocatedMinor: toSafeMinor(rows[0].allocated, 'allocatedMinor'),
    refundedMinor: toSafeMinor(rows[0].refunded, 'refundedMinor'),
  };
}

export async function allocatePayment(client, input) {
  const { shopId, paymentId, orderId, amountMinor } = input;
  assertPositiveInt(amountMinor, 'amountMinor');

  const order = await lockOrder(client, shopId, orderId);
  if (order.status === 'cancelled') {
    throw new ServiceError('INVALID_TRANSITION', 'cannot allocate to a cancelled order');
  }
  const { rows: payments } = await client.query(
    `SELECT id, status, currency_code, amount_minor::bigint AS amount_minor
       FROM payments
      WHERE shop_id = $1 AND id = $2
      FOR UPDATE`,
    [shopId, paymentId],
  );
  if (payments.length === 0) {
    throw new ServiceError('NOT_FOUND', 'payment not visible in this shop');
  }
  const payment = {
    ...payments[0],
    amount_minor: toSafeMinor(payments[0].amount_minor, 'amountMinor'),
  };
  if (payment.status !== 'recorded') {
    throw new ServiceError('INVALID_TRANSITION', 'payment is not recorded');
  }
  if (payment.currency_code !== order.currency_code) {
    throw new ServiceError(
      'CURRENCY_MISMATCH',
      `payment currency ${payment.currency_code} != order currency ${order.currency_code}`,
    );
  }

  const { allocatedMinor } = await sums(client, shopId, orderId);
  if (addMinor(allocatedMinor, amountMinor) > order.total_minor) {
    throw new ServiceError(
      'ALLOCATION_CAP',
      `allocation exceeds order total: allocated ${allocatedMinor} + ${amountMinor} > ${order.total_minor}`,
    );
  }
  const { rows: paymentSums } = await client.query(
    `SELECT COALESCE(SUM(amount_minor), 0)::bigint AS allocated
       FROM payment_allocations
      WHERE shop_id = $1 AND payment_id = $2`,
    [shopId, paymentId],
  );
  const paymentAllocated = toSafeMinor(paymentSums[0].allocated, 'allocatedMinor');
  if (addMinor(paymentAllocated, amountMinor) > payment.amount_minor) {
    throw new ServiceError(
      'ALLOCATION_CAP',
      `allocation exceeds payment amount: allocated ${paymentAllocated} + ${amountMinor} > ${payment.amount_minor}`,
    );
  }

  const inserted = await client.query(
    `INSERT INTO payment_allocations (shop_id, payment_id, order_id, amount_minor)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [shopId, paymentId, orderId, amountMinor],
  );
  await syncOrderPaymentStatus(client, { shopId, orderId });
  return { allocationId: inserted.rows[0].id };
}

export async function recordRefund(client, input) {
  const {
    shopId,
    orderId,
    paymentId = null,
    amountMinor,
    refundMethod,
    reason,
    recordedByUserId,
  } = input;
  assertPositiveInt(amountMinor, 'amountMinor');
  if (!PAYMENT_METHODS.includes(refundMethod)) {
    throw new ServiceError('VALIDATION', `unknown refund_method ${refundMethod}`);
  }
  if (!reason) {
    throw new ServiceError('VALIDATION', 'refund requires a reason');
  }

  const order = await lockOrder(client, shopId, orderId);
  if (paymentId) {
    const { rows } = await client.query(
      'SELECT id FROM payments WHERE shop_id = $1 AND id = $2',
      [shopId, paymentId],
    );
    if (rows.length === 0) {
      throw new ServiceError('NOT_FOUND', 'payment not visible in this shop');
    }
  }

  const { allocatedMinor, refundedMinor } = await sums(client, shopId, orderId);
  if (addMinor(refundedMinor, amountMinor) > allocatedMinor) {
    throw new ServiceError(
      'REFUND_CAP',
      `refund exceeds paid amount: refunded ${refundedMinor} + ${amountMinor} > paid ${allocatedMinor}`,
    );
  }

  const inserted = await client.query(
    `INSERT INTO refunds
       (shop_id, order_id, payment_id, amount_minor, currency_code,
        refund_method, reason, recorded_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      shopId,
      orderId,
      paymentId,
      amountMinor,
      order.currency_code,
      refundMethod,
      reason,
      recordedByUserId,
    ],
  );
  await syncOrderPaymentStatus(client, { shopId, orderId });
  return { refundId: inserted.rows[0].id };
}

/** Derived payment status: unpaid / partial / paid. */
export async function getOrderPaymentStatus(client, { shopId, orderId }) {
  const { rows } = await client.query(
    `SELECT total_minor::bigint AS total_minor FROM orders
      WHERE shop_id = $1 AND id = $2`,
    [shopId, orderId],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'order not visible in this shop');
  }
  const totalMinor = toSafeMinor(rows[0].total_minor, 'totalMinor');
  const { allocatedMinor, refundedMinor } = await sums(client, shopId, orderId);
  const netPaidMinor = addMinor(allocatedMinor, -refundedMinor, 'netPaidMinor');
  const status =
    netPaidMinor <= 0 ? 'unpaid' : netPaidMinor >= totalMinor ? 'paid' : 'partial';
  return { status, totalMinor, allocatedMinor, refundedMinor, netPaidMinor };
}

/**
 * Sync orders.payment_status from recorded allocations/refunds.
 * No recorded activity -> leave the stored state untouched (it may
 * be a public-checkout pending_verification / cod_pending).
 * Fully covered -> 'paid' and any stock reservation is cleared;
 * fully refunded -> 'refunded'; otherwise 'partial' (or 'unpaid'
 * when net is zero without refunds).
 */
export async function syncOrderPaymentStatus(client, { shopId, orderId }) {
  const { rows } = await client.query(
    `SELECT total_minor::bigint AS total_minor, payment_status
       FROM orders WHERE shop_id = $1 AND id = $2 FOR UPDATE`,
    [shopId, orderId],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'order not visible in this shop');
  }
  const totalMinor = toSafeMinor(rows[0].total_minor, 'totalMinor');
  const { allocatedMinor, refundedMinor } = await sums(client, shopId, orderId);
  if (allocatedMinor === 0 && refundedMinor === 0) {
    return { paymentStatus: rows[0].payment_status, changed: false };
  }
  const netPaidMinor = addMinor(allocatedMinor, -refundedMinor, 'netPaidMinor');
  const paymentStatus =
    allocatedMinor > 0 && refundedMinor >= allocatedMinor
      ? 'refunded'
      : netPaidMinor >= totalMinor
        ? 'paid'
        : netPaidMinor > 0
          ? 'partial'
          : 'unpaid';
  await client.query(
    `UPDATE orders
        SET payment_status = $3,
            reserved_until = CASE WHEN $3 = 'paid' THEN NULL
                                  ELSE reserved_until END,
            updated_at = now()
      WHERE shop_id = $1 AND id = $2`,
    [shopId, orderId, paymentStatus],
  );
  return { paymentStatus, changed: paymentStatus !== rows[0].payment_status };
}
