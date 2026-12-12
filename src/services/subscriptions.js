import { randomBytes } from 'node:crypto';
import { ServiceError, assertPositiveInt } from './errors.js';
import { PAYMENT_METHODS } from '../db/schema/orders.js';

/**
 * Manual subscription billing (OD-06). No automated charge:
 * invoices are issued, payment is recorded after manual
 * KBZPay/WavePay verification, and a covered invoice is marked
 * paid. All functions assume a tenant-context transaction
 * (plan reads are GLOBAL_READ).
 */

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// INV-YYYYMMDD-XXXXXX, same shape as order numbers; the
// (shop_id, invoice_number) unique constraint is authoritative.
export function generateInvoiceNumber(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const bytes = randomBytes(6);
  let suffix = '';
  for (const b of bytes) suffix += BASE32[b % 32];
  return `INV-${y}${m}${d}-${suffix}`;
}

async function getPlanByCode(client, code) {
  const { rows } = await client.query(
    `SELECT id, code, name, price_minor::bigint AS price_minor,
            currency_code, billing_period, limits, status
       FROM subscription_plans WHERE code = $1`,
    [code],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', `subscription plan not found: ${code}`);
  }
  return { ...rows[0], price_minor: Number(rows[0].price_minor) };
}

export async function startTrialSubscription(client, input) {
  const { shopId, now = new Date() } = input;
  const plan = await getPlanByCode(client, 'trial');
  const trialDays = plan.limits?.trial_days ?? 14;
  const periodEnd = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
  try {
    const { rows } = await client.query(
      `INSERT INTO subscriptions
         (shop_id, plan_id, status, started_at,
          current_period_start, current_period_end)
       VALUES ($1, $2, 'trialing', $3, $3, $4)
       RETURNING *`,
      [shopId, plan.id, now.toISOString(), periodEnd.toISOString()],
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') {
      throw new ServiceError(
        'SUBSCRIPTION_EXISTS',
        'shop already has an active subscription',
      );
    }
    throw err;
  }
}

/**
 * Start (or switch to) a paid plan subscription in past_due until
 * its first invoice is paid. Cancels any trialing subscription in
 * the same transaction so the one-active partial unique holds.
 */
export async function startPaidSubscription(client, input) {
  const { shopId, planCode, now = new Date() } = input;
  if (planCode === 'trial') {
    throw new ServiceError('VALIDATION', 'use startTrialSubscription for trial');
  }
  const plan = await getPlanByCode(client, planCode);
  await client.query(
    `UPDATE subscriptions
        SET status = 'cancelled', cancelled_at = $2, updated_at = now()
      WHERE shop_id = $1 AND status = 'trialing'`,
    [shopId, now.toISOString()],
  );
  const periodEnd = new Date(now);
  periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
  try {
    const { rows } = await client.query(
      `INSERT INTO subscriptions
         (shop_id, plan_id, status, started_at,
          current_period_start, current_period_end)
       VALUES ($1, $2, 'past_due', $3, $3, $4)
       RETURNING *`,
      [shopId, plan.id, now.toISOString(), periodEnd.toISOString()],
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') {
      throw new ServiceError(
        'SUBSCRIPTION_EXISTS',
        'shop already has an active subscription',
      );
    }
    throw err;
  }
}

export async function createSubscriptionInvoice(client, input) {
  const { shopId, subscriptionId, dueAt = null, now = new Date() } = input;
  const { rows: subs } = await client.query(
    `SELECT s.id, s.status, p.price_minor::bigint AS price_minor,
            p.currency_code
       FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.shop_id = $1 AND s.id = $2
      FOR UPDATE OF s`,
    [shopId, subscriptionId],
  );
  if (subs.length === 0) {
    throw new ServiceError('NOT_FOUND', 'subscription not visible in this shop');
  }
  const sub = subs[0];
  if (['cancelled', 'expired'].includes(sub.status)) {
    throw new ServiceError(
      'INVALID_TRANSITION',
      `cannot invoice a ${sub.status} subscription`,
    );
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await client.query('SAVEPOINT invoice_number');
      const { rows } = await client.query(
        `INSERT INTO subscription_invoices
           (shop_id, subscription_id, invoice_number, amount_minor,
            currency_code, due_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *, amount_minor::bigint AS amount_minor`,
        [
          shopId,
          subscriptionId,
          generateInvoiceNumber(now),
          Number(sub.price_minor),
          sub.currency_code,
          dueAt,
        ],
      );
      await client.query('RELEASE SAVEPOINT invoice_number');
      return { ...rows[0], amount_minor: Number(rows[0].amount_minor) };
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT invoice_number').catch(() => {});
      if (err.code !== '23505' || attempt === 4) throw err;
    }
  }
  throw new ServiceError('VALIDATION', 'could not generate invoice number');
}

export async function recordSubscriptionPayment(client, input) {
  const {
    shopId,
    invoiceId,
    amountMinor,
    paymentMethod,
    externalReference = null,
    recordedByUserId,
    now = new Date(),
  } = input;
  assertPositiveInt(amountMinor, 'amountMinor');
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    throw new ServiceError('VALIDATION', `unknown payment method: ${paymentMethod}`);
  }
  const { rows: invoices } = await client.query(
    `SELECT id, subscription_id, amount_minor::bigint AS amount_minor,
            currency_code, status
       FROM subscription_invoices
      WHERE shop_id = $1 AND id = $2
      FOR UPDATE`,
    [shopId, invoiceId],
  );
  if (invoices.length === 0) {
    throw new ServiceError('NOT_FOUND', 'invoice not visible in this shop');
  }
  const invoice = {
    ...invoices[0],
    amount_minor: Number(invoices[0].amount_minor),
  };
  if (invoice.status === 'paid') {
    throw new ServiceError('INVALID_TRANSITION', 'invoice already paid');
  }
  if (invoice.status === 'void') {
    throw new ServiceError('INVALID_TRANSITION', 'invoice is void');
  }

  const { rows: payments } = await client.query(
    `INSERT INTO subscription_payments
       (shop_id, subscription_invoice_id, amount_minor, currency_code,
        payment_method, external_reference, recorded_by_user_id, recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *, amount_minor::bigint AS amount_minor`,
    [
      shopId,
      invoiceId,
      amountMinor,
      invoice.currency_code,
      paymentMethod,
      externalReference,
      recordedByUserId,
      now.toISOString(),
    ],
  );

  const { rows: sums } = await client.query(
    `SELECT COALESCE(SUM(amount_minor), 0)::bigint AS paid
       FROM subscription_payments
      WHERE shop_id = $1 AND subscription_invoice_id = $2`,
    [shopId, invoiceId],
  );
  const paidMinor = Number(sums[0].paid);
  let invoicePaid = false;
  if (paidMinor >= invoice.amount_minor) {
    invoicePaid = true;
    await client.query(
      `UPDATE subscription_invoices
          SET status = 'paid', paid_at = $3, updated_at = now()
        WHERE shop_id = $1 AND id = $2`,
      [shopId, invoiceId, now.toISOString()],
    );
    // A paid invoice reactivates a past_due subscription and
    // extends the period by one month from the later of now/end.
    await client.query(
      `UPDATE subscriptions
          SET status = 'active',
              current_period_end =
                GREATEST(current_period_end, $3::timestamptz)
                + interval '1 month',
              updated_at = now()
        WHERE shop_id = $1 AND id = $2 AND status = 'past_due'`,
      [shopId, invoice.subscription_id, now.toISOString()],
    );
  }
  return {
    payment: { ...payments[0], amount_minor: Number(payments[0].amount_minor) },
    paidMinor,
    invoicePaid,
  };
}

/**
 * Effective subscription state + usage vs plan limits.
 * past_due is read-only during the grace window (OD-06: 7 days);
 * trialing/active past period end and past_due past grace are
 * effectively expired (read-only). Status rows themselves are
 * transitioned by billing jobs/flows, not here.
 */
export async function getSubscriptionStatus(client, input) {
  const { shopId, now = new Date() } = input;
  const { rows } = await client.query(
    `SELECT s.id, s.status, s.current_period_start, s.current_period_end,
            p.code AS plan_code, p.name AS plan_name,
            p.price_minor::bigint AS price_minor, p.currency_code, p.limits
       FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.shop_id = $1
        AND s.status IN ('trialing', 'active', 'past_due')
      ORDER BY s.created_at DESC
      LIMIT 1`,
    [shopId],
  );
  if (rows.length === 0) {
    return { subscription: null, effectiveStatus: 'none', readOnly: true };
  }
  const sub = rows[0];
  const limits = sub.limits ?? {};
  const graceDays = limits.grace_days ?? 0;
  const periodEnd = new Date(sub.current_period_end);
  const graceEnd = new Date(periodEnd.getTime() + graceDays * 24 * 60 * 60 * 1000);

  let effectiveStatus = sub.status;
  let readOnly = false;
  if (sub.status === 'past_due') {
    readOnly = true;
    if (now > graceEnd) effectiveStatus = 'expired';
  } else if (now > periodEnd) {
    effectiveStatus = 'expired';
    readOnly = true;
  }

  const { rows: usageRows } = await client.query(
    `SELECT
       (SELECT COUNT(*) FROM shop_members
         WHERE shop_id = $1 AND role = 'MANAGER' AND status = 'active')::int
         AS managers,
       (SELECT COUNT(*) FROM shop_products
         WHERE shop_id = $1 AND status = 'active')::int AS products,
       (SELECT COUNT(*) FROM orders
         WHERE shop_id = $1
           AND created_at >= date_trunc('month', $2::timestamptz)
           AND created_at < date_trunc('month', $2::timestamptz)
                              + interval '1 month')::int AS orders_this_month`,
    [shopId, now.toISOString()],
  );
  const usage = {
    managers: usageRows[0].managers,
    products: usageRows[0].products,
    orders_per_month: usageRows[0].orders_this_month,
  };
  const checks = {};
  for (const kind of ['managers', 'products', 'orders_per_month']) {
    const limit = limits[kind] ?? null;
    checks[kind] = {
      used: usage[kind],
      limit,
      exceeded: limit !== null && usage[kind] >= limit,
    };
  }
  return {
    subscription: {
      id: sub.id,
      status: sub.status,
      planCode: sub.plan_code,
      planName: sub.plan_name,
      priceMinor: Number(sub.price_minor),
      currencyCode: sub.currency_code,
      currentPeriodStart: sub.current_period_start,
      currentPeriodEnd: sub.current_period_end,
    },
    effectiveStatus,
    readOnly,
    graceEndsAt: sub.status === 'past_due' ? graceEnd : null,
    limits,
    usage,
    checks,
  };
}

export function assertWithinLimit(status, kind) {
  if (!status?.subscription) {
    throw new ServiceError('LIMIT_EXCEEDED', 'no active subscription');
  }
  if (status.readOnly) {
    throw new ServiceError(
      'LIMIT_EXCEEDED',
      `subscription is read-only (${status.effectiveStatus})`,
    );
  }
  const check = status.checks?.[kind];
  if (check?.exceeded) {
    throw new ServiceError(
      'LIMIT_EXCEEDED',
      `${kind} limit reached: ${check.used}/${check.limit}`,
    );
  }
}
