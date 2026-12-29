import { ServiceError } from './errors.js';
import { toSafeMinor } from './money.js';

// Loyalty economics (MMK minor = kyat*100): earn 1 pt per 1,000 MMK
// of paid total; redeem 1 pt = 10 MMK, capped at 20% of the
// post-promo subtotal (DeepSeek review: cap AFTER promo).
export const LOYALTY_EARN_MINOR_PER_POINT = 100_000;
export const LOYALTY_REDEEM_MINOR_PER_POINT = 1_000;
export const LOYALTY_MAX_REDEEM_RATIO = 0.2;

export function promoDiscountMinor(promo, subtotalMinor) {
  let d = promo.kind === 'percent'
    ? Math.floor((subtotalMinor * promo.percent) / 100)
    : Number(promo.fixed_minor);
  if (promo.max_discount_minor != null) d = Math.min(d, Number(promo.max_discount_minor));
  return Math.max(0, Math.min(d, subtotalMinor));
}

/**
 * Atomically claim one promo use. Single conditional UPDATE so
 * concurrent checkouts cannot exceed usage_limit. Returns
 * { promo, discountMinor } or throws PROMO_INVALID.
 */
export async function claimPromoCode(client, { shopId, code, subtotalMinor }) {
  const { rows } = await client.query(
    `UPDATE promo_codes SET used_count = used_count + 1, updated_at = now()
      WHERE shop_id = $1 AND lower(code) = lower($2) AND active
        AND (valid_from IS NULL OR valid_from <= now())
        AND (valid_until IS NULL OR valid_until >= now())
        AND (usage_limit IS NULL OR used_count < usage_limit)
        AND min_subtotal_minor <= $3
      RETURNING *`,
    [shopId, code, subtotalMinor],
  );
  if (rows.length === 0) {
    throw new ServiceError('PROMO_INVALID', 'promo code is not valid for this order');
  }
  const promo = rows[0];
  return { promo, discountMinor: promoDiscountMinor(promo, subtotalMinor) };
}

/** Preview without claiming (checkout UI). */
export async function previewPromoCode(client, { shopId, code, subtotalMinor }) {
  const { rows } = await client.query(
    `SELECT * FROM promo_codes
      WHERE shop_id = $1 AND lower(code) = lower($2) AND active
        AND (valid_from IS NULL OR valid_from <= now())
        AND (valid_until IS NULL OR valid_until >= now())
        AND (usage_limit IS NULL OR used_count < usage_limit)
        AND min_subtotal_minor <= $3`,
    [shopId, code, subtotalMinor],
  );
  if (rows.length === 0) return null;
  return { code: rows[0].code, discountMinor: promoDiscountMinor(rows[0], subtotalMinor) };
}

/**
 * Redeem points with a conditional debit (no double-spend).
 * requestedPoints is clamped to balance and the 20% cap.
 * Returns { points, discountMinor }.
 */
export async function redeemLoyaltyPoints(client, { shopId, customerId, requestedPoints, capBaseMinor }) {
  if (!requestedPoints || requestedPoints <= 0) return { points: 0, discountMinor: 0 };
  const capMinor = Math.floor(capBaseMinor * LOYALTY_MAX_REDEEM_RATIO);
  const maxPointsByCap = Math.floor(capMinor / LOYALTY_REDEEM_MINOR_PER_POINT);
  const want = Math.min(Math.floor(requestedPoints), maxPointsByCap);
  if (want <= 0) return { points: 0, discountMinor: 0 };
  const { rows } = await client.query(
    `SELECT loyalty_points FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
    [shopId, customerId],
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'customer not found');
  const points = Math.min(want, rows[0].loyalty_points);
  if (points <= 0) return { points: 0, discountMinor: 0 };
  const upd = await client.query(
    `UPDATE customers SET loyalty_points = loyalty_points - $3
      WHERE shop_id=$1 AND id=$2 AND loyalty_points >= $3
      RETURNING loyalty_points`,
    [shopId, customerId, points],
  );
  if (upd.rows.length === 0) throw new ServiceError('LOYALTY_INSUFFICIENT', 'not enough loyalty points');
  return { points, discountMinor: points * LOYALTY_REDEEM_MINOR_PER_POINT, balanceAfter: upd.rows[0].loyalty_points };
}

export async function writeLoyaltyLedger(client, { shopId, customerId, orderId, kind, delta, balanceAfter }) {
  await client.query(
    `INSERT INTO loyalty_ledger (shop_id, customer_id, order_id, kind, delta, balance_after)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
    [shopId, customerId, orderId ?? null, kind, delta, balanceAfter ?? null],
  );
}

/** Earn on completion; idempotent via unique earn index + flag. */
export async function awardLoyaltyOnComplete(client, { shopId, orderId }) {
  const { rows } = await client.query(
    `SELECT customer_id, total_minor::bigint AS total_minor, loyalty_points_earned
       FROM orders WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
    [shopId, orderId],
  );
  if (rows.length === 0 || !rows[0].customer_id) return 0;
  if (rows[0].loyalty_points_earned > 0) return rows[0].loyalty_points_earned;
  const total = toSafeMinor(rows[0].total_minor, 'totalMinor');
  const points = Math.floor(total / LOYALTY_EARN_MINOR_PER_POINT);
  if (points <= 0) return 0;
  const upd = await client.query(
    `UPDATE customers SET loyalty_points = loyalty_points + $3
      WHERE shop_id=$1 AND id=$2 RETURNING loyalty_points`,
    [shopId, rows[0].customer_id, points],
  );
  if (upd.rows.length === 0) return 0;
  await client.query(
    `UPDATE orders SET loyalty_points_earned=$3 WHERE shop_id=$1 AND id=$2`,
    [shopId, orderId, points],
  );
  await writeLoyaltyLedger(client, {
    shopId, customerId: rows[0].customer_id, orderId, kind: 'earn',
    delta: points, balanceAfter: upd.rows[0].loyalty_points,
  });
  return points;
}

/** Refund redeemed points + release promo use on cancellation. */
export async function reverseOrderPromotions(client, { shopId, orderId }) {
  const { rows } = await client.query(
    `SELECT customer_id, promo_code, loyalty_points_redeemed, loyalty_points_earned
       FROM orders WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
    [shopId, orderId],
  );
  if (rows.length === 0) return;
  const o = rows[0];
  if (o.promo_code) {
    await client.query(
      `UPDATE promo_codes SET used_count = GREATEST(used_count - 1, 0), updated_at=now()
        WHERE shop_id=$1 AND lower(code)=lower($2)`,
      [shopId, o.promo_code],
    );
    await client.query(`UPDATE orders SET promo_code=NULL WHERE shop_id=$1 AND id=$2`, [shopId, orderId]);
  }
  const net = (o.loyalty_points_redeemed || 0) - (o.loyalty_points_earned || 0);
  if (o.customer_id && net !== 0) {
    const before = await client.query(
      `SELECT loyalty_points FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
      [shopId, o.customer_id]);
    const upd = await client.query(
      `UPDATE customers SET loyalty_points = GREATEST(loyalty_points + $3, 0)
        WHERE shop_id=$1 AND id=$2 RETURNING loyalty_points`,
      [shopId, o.customer_id, net],
    );
    const applied = (upd.rows[0]?.loyalty_points ?? 0)
      - (before.rows[0]?.loyalty_points ?? 0);
    await writeLoyaltyLedger(client, {
      shopId, customerId: o.customer_id, orderId, kind: 'refund',
      delta: applied, balanceAfter: upd.rows[0]?.loyalty_points ?? null,
    });
    await client.query(
      `UPDATE orders SET loyalty_points_redeemed=0, loyalty_points_earned=0
        WHERE shop_id=$1 AND id=$2`, [shopId, orderId]);
  }
}

export function expiryState(expiryDate, today = new Date()) {
  if (!expiryDate) return null;
  const iso = expiryDate instanceof Date ? expiryDate.toISOString().slice(0,10) : String(expiryDate).slice(0,10);
  const exp = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(exp.getTime())) return { state: 'invalid', days: null };
  const days = Math.floor((exp - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86400000);
  if (days < 0) return { state: 'expired', days };
  if (days <= 7) return { state: 'critical', days };
  if (days <= 30) return { state: 'warning', days };
  return { state: 'ok', days };
}
