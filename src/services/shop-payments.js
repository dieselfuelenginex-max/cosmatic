import { createHash } from 'node:crypto';
import { ServiceError, assertPositiveInt } from './errors.js';
import { toSafeMinor } from './money.js';
import { writeAuditLog } from './audit.js';
import { awardLoyaltyOnComplete } from './promotions.js';

export const SHOP_PAYMENT_METHODS = ['kbzpay', 'wavepay', 'bank_transfer', 'cod'];
const LEDGER_METHOD = { kbzpay: 'kbzpay', wavepay: 'wavepay', bank_transfer: 'bank_transfer', cod: 'cash' };

export function slipSha256(dataUrl) {
  if (!dataUrl) return null;
  const b64 = String(dataUrl).split(',')[1] ?? '';
  return createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex');
}

function view(r) {
  return {
    id: r.id, method: r.method, enabled: r.is_enabled,
    accountHolderName: r.account_holder_name, accountNumber: r.account_number,
    bankName: r.bank_name, qrImageUrl: r.qr_image_url,
    instructions: r.instructions, displayOrder: r.display_order,
  };
}

/** Seed defaults. New shops: all disabled (COD free but opt-in).
 * Legacy shops with no rows (pre-0023 / direct insert): preserve
 * prior behaviour — configured KBZ/Wave + COD enabled. */
export async function ensurePaymentMethods(client, shopId, { legacy = false, userId = null } = {}) {
  const { rows } = await client.query(
    'SELECT count(*)::int AS n FROM shop_payment_methods WHERE shop_id=$1', [shopId]);
  if (rows[0].n > 0) return;
  let kbz = null; let wave = null;
  if (legacy) {
    const s = await client.query('SELECT payment_info FROM shops WHERE id=$1', [shopId]);
    kbz = s.rows[0]?.payment_info?.kbzpay ?? null;
    wave = s.rows[0]?.payment_info?.wavepay ?? null;
  }
  const seed = [
    ['kbzpay', Boolean(legacy && kbz?.name && kbz?.phone), kbz?.name ?? null, kbz?.phone ?? null, 1],
    ['wavepay', Boolean(legacy && wave?.name && wave?.phone), wave?.name ?? null, wave?.phone ?? null, 2],
    ['bank_transfer', false, null, null, 3],
    ['cod', Boolean(legacy), null, null, 4],
  ];
  for (const [method, enabled, name, number, order] of seed) {
    await client.query(
      `INSERT INTO shop_payment_methods
         (shop_id, method, is_enabled, account_holder_name, account_number,
          display_order, created_by_user_id, updated_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7) ON CONFLICT (shop_id, method) DO NOTHING`,
      [shopId, method, enabled, name, number, order, userId]);
  }
}

export async function listPaymentMethods(client, shopId, { enabledOnly = false } = {}) {
  await ensurePaymentMethods(client, shopId, { legacy: true });
  const { rows } = await client.query(
    `SELECT * FROM shop_payment_methods WHERE shop_id=$1
       AND ($2::boolean IS NOT TRUE OR is_enabled)
     ORDER BY display_order, method`, [shopId, enabledOnly]);
  return rows.map(view);
}

export async function updatePaymentMethods(client, { shopId, userId, methods }) {
  await ensurePaymentMethods(client, shopId, { legacy: true, userId });
  for (const m of methods) {
    if (!SHOP_PAYMENT_METHODS.includes(m.method)) {
      throw new ServiceError('VALIDATION', `unknown payment method ${m.method}`);
    }
    if (m.enabled && m.method !== 'cod' && (!m.accountHolderName?.trim() || !m.accountNumber?.trim())) {
      throw new ServiceError('VALIDATION', `${m.method} requires account holder name and account number`);
    }
    if (m.enabled && m.method === 'bank_transfer' && !m.bankName?.trim()) {
      throw new ServiceError('VALIDATION', 'bank_transfer requires bank name');
    }
    await client.query(
      `INSERT INTO shop_payment_methods
         (shop_id, method, is_enabled, account_holder_name, account_number,
          bank_name, qr_image_url, instructions, display_order,
          created_by_user_id, updated_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
       ON CONFLICT (shop_id, method) DO UPDATE SET
         is_enabled=EXCLUDED.is_enabled,
         account_holder_name=EXCLUDED.account_holder_name,
         account_number=EXCLUDED.account_number, bank_name=EXCLUDED.bank_name,
         qr_image_url=EXCLUDED.qr_image_url, instructions=EXCLUDED.instructions,
         display_order=EXCLUDED.display_order,
         updated_by_user_id=EXCLUDED.updated_by_user_id, updated_at=now()`,
      [shopId, m.method, Boolean(m.enabled), m.accountHolderName ?? null,
       m.accountNumber ?? null, m.bankName ?? null, m.qrImageUrl ?? null,
       m.instructions ?? null, m.displayOrder ?? 0, userId]);
  }
  // Keep legacy payment_info in sync for old clients.
  const all = await listPaymentMethods(client, shopId);
  const legacy = { kbzpay: null, wavepay: null };
  for (const m of all) {
    if ((m.method === 'kbzpay' || m.method === 'wavepay') && m.accountHolderName && m.accountNumber) {
      legacy[m.method] = { name: m.accountHolderName, phone: m.accountNumber };
    }
  }
  await client.query('UPDATE shops SET payment_info=$2::jsonb, updated_at=now() WHERE id=$1',
    [shopId, JSON.stringify(legacy)]);
  await writeAuditLog(client, { shopId, actorUserId: userId, action: 'shop.payment_methods_update',
    entityType: 'shop', entityId: shopId,
    afterData: { methods: all.map((m) => ({ method: m.method, enabled: m.enabled })) } });
  return all;
}

/** Backend checkout enforcement + destination snapshot. */
export async function requireEnabledPaymentMethod(client, shopId, method) {
  if (!SHOP_PAYMENT_METHODS.includes(method)) {
    throw new ServiceError('VALIDATION', `unknown paymentMethod ${method}`);
  }
  const methods = await listPaymentMethods(client, shopId);
  const found = methods.find((m) => m.method === method);
  if (!found?.enabled) {
    throw new ServiceError('PAYMENT_METHOD_DISABLED',
      `${method} is not enabled for this shop`);
  }
  if (method !== 'cod' && (!found.accountHolderName || !found.accountNumber)) {
    throw new ServiceError('PAYMENT_METHOD_DISABLED',
      `${method} is not configured for this shop`);
  }
  return found;
}

export function destinationSnapshot(methodRow) {
  return {
    method: methodRow.method, accountHolderName: methodRow.accountHolderName,
    accountNumber: methodRow.accountNumber, bankName: methodRow.bankName,
    qrImageUrl: methodRow.qrImageUrl, instructions: methodRow.instructions,
  };
}

async function lockOrder(client, shopId, orderId) {
  const { rows } = await client.query(
    `SELECT id, status, payment_status, payment_method, currency_code,
            total_minor::bigint AS total_minor, payment_destination_snapshot
       FROM orders WHERE shop_id=$1 AND id=$2 FOR UPDATE`, [shopId, orderId]);
  if (!rows.length) throw new ServiceError('NOT_FOUND', 'order not visible in this shop');
  return { ...rows[0], total_minor: toSafeMinor(rows[0].total_minor, 'totalMinor') };
}

async function latestClaim(client, shopId, orderId, { lock = false } = {}) {
  const { rows } = await client.query(
    `SELECT * FROM order_payment_claims WHERE shop_id=$1 AND order_id=$2
     ORDER BY created_at DESC LIMIT 1 ${lock ? 'FOR UPDATE' : ''}`, [shopId, orderId]);
  return rows[0] ?? null;
}

export function claimView(r) {
  if (!r) return null;
  return {
    id: r.id, orderId: r.order_id, method: r.method, status: r.status,
    claimedAmountMinor: r.claimed_amount_minor === null ? null : Number(r.claimed_amount_minor),
    verifiedAmountMinor: r.verified_amount_minor === null ? null : Number(r.verified_amount_minor),
    currencyCode: r.currency_code, transactionReference: r.transaction_reference,
    senderName: r.sender_name, transferredAt: r.transferred_at,
    destinationSnapshot: r.destination_snapshot, isOverpayment: r.is_overpayment,
    overpaymentResolution: r.overpayment_resolution, decisionNote: r.decision_note,
    rejectionReason: r.rejection_reason, verifiedByUserId: r.verified_by_user_id,
    verifiedAt: r.verified_at, rejectedByUserId: r.rejected_by_user_id,
    rejectedAt: r.rejected_at, paymentId: r.payment_id, createdAt: r.created_at,
  };
}

/** Create claim at checkout. Full payment only: claimed < total rejected. */
export async function createPaymentClaim(client, {
  shopId, orderId, methodRow, totalMinor, currencyCode, body, storedSlip,
}) {
  const isCod = methodRow.method === 'cod';
  const claimed = body.claimedAmountMinor ?? null;
  if (claimed !== null) {
    assertPositiveInt(claimed, 'claimedAmountMinor');
    if (!isCod && claimed < totalMinor) {
      throw new ServiceError('UNDERPAYMENT',
        `full payment required: claimed ${claimed} < total ${totalMinor}`);
    }
  }
  try {
    const { rows } = await client.query(
      `INSERT INTO order_payment_claims
         (shop_id, order_id, shop_payment_method_id, method, status,
          claimed_amount_minor, currency_code, transaction_reference,
          sender_name, sender_account, transferred_at, slip_storage_key,
          slip_inline_url, slip_sha256, destination_snapshot, is_overpayment)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16)
       RETURNING *`,
      [shopId, orderId, methodRow.id, methodRow.method,
       isCod ? 'pending_collection' : 'pending_verification',
       claimed, currencyCode, body.transactionReference?.trim() || null,
       body.senderName ?? null, body.senderAccount ?? null,
       body.transferredAt ?? null, storedSlip?.storageKey ?? null,
       storedSlip?.inlineDataUrl ?? null,
       slipSha256(body.paymentSlip), JSON.stringify(destinationSnapshot(methodRow)),
       claimed !== null && claimed > totalMinor]);
    return claimView(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      throw new ServiceError('DUPLICATE_PAYMENT_CLAIM',
        'transaction reference or payment slip was already submitted');
    }
    throw err;
  }
}

/** Atomically create payments + allocation (unified ledger). Idempotent
 * by claim payment_id + external reference. */
async function createLedgerEntry(client, { shopId, order, claim, amountMinor, userId, reference }) {
  if (claim?.payment_id) return claim.payment_id;
  const existing = await client.query(
    `SELECT p.id FROM payments p
       JOIN payment_allocations pa ON pa.shop_id=p.shop_id AND pa.payment_id=p.id
      WHERE p.shop_id=$1 AND pa.order_id=$2 AND p.external_reference=$3`,
    [shopId, order.id, reference]);
  if (existing.rows.length) return existing.rows[0].id;
  const { rows } = await client.query(
    `INSERT INTO payments (shop_id, payment_method, amount_minor, currency_code,
       external_reference, notes, recorded_by_user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [shopId, LEDGER_METHOD[claim?.method ?? order.payment_method] ?? 'other',
     amountMinor, order.currency_code, reference,
     claim?.is_overpayment ? 'overpayment flagged for owner resolution' : null, userId]);
  const paymentId = rows[0].id;
  const allocated = await client.query(
    `SELECT COALESCE(SUM(amount_minor),0)::bigint AS s FROM payment_allocations
      WHERE shop_id=$1 AND order_id=$2`, [shopId, order.id]);
  const already = Number(allocated.rows[0].s);
  const alloc = Math.min(order.total_minor - already, amountMinor);
  if (alloc > 0) {
    await client.query(
      `INSERT INTO payment_allocations (shop_id, payment_id, order_id, amount_minor)
       VALUES ($1,$2,$3,$4)`, [shopId, paymentId, order.id, alloc]);
  }
  return paymentId;
}

async function ensureClaim(client, { shopId, order, userId }) {
  let claim = await latestClaim(client, shopId, order.id, { lock: true });
  if (claim) return claim;
  // Legacy order without a claim: synthesize from order snapshot.
  const method = order.payment_method ?? 'cod';
  const { rows } = await client.query(
    `INSERT INTO order_payment_claims
       (shop_id, order_id, method, status, claimed_amount_minor, currency_code,
        destination_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *`,
    [shopId, order.id, method,
     method === 'cod' ? 'pending_collection' : 'pending_verification',
     order.total_minor, order.currency_code,
     JSON.stringify(order.payment_destination_snapshot ?? { method })]);
  claim = rows[0];
  return claim;
}

/** Verify transfer payment. Full amount only; overpayment needs resolution. */
export async function verifyPayment(client, {
  shopId, orderId, userId, verifiedAmountMinor = null, note = null,
  overpaymentResolution = null,
}) {
  const order = await lockOrder(client, shopId, orderId);
  if (order.status === 'cancelled') throw new ServiceError('INVALID_TRANSITION', 'order is cancelled');
  if (order.payment_status === 'paid') {
    const claim = await latestClaim(client, shopId, orderId);
    return { orderId, paymentStatus: 'paid', claim: claimView(claim), alreadyVerified: true };
  }
  const claim = await ensureClaim(client, { shopId, order, userId });
  if (claim.status === 'verified') return { orderId, paymentStatus: 'paid', claim: claimView(claim), alreadyVerified: true };
  if (!['pending_verification'].includes(claim.status)) {
    throw new ServiceError('INVALID_TRANSITION', `cannot verify claim in status ${claim.status}`);
  }
  const claimed = claim.claimed_amount_minor === null ? null : Number(claim.claimed_amount_minor);
  const verified = verifiedAmountMinor ?? claimed ?? order.total_minor;
  assertPositiveInt(verified, 'verifiedAmountMinor');
  if (verified < order.total_minor) {
    throw new ServiceError('UNDERPAYMENT',
      `full payment required: verified ${verified} < total ${order.total_minor}`);
  }
  const over = verified > order.total_minor || claim.is_overpayment;
  if (over && !overpaymentResolution?.trim()) {
    throw new ServiceError('OVERPAYMENT_REVIEW',
      'overpayment must be flagged with an owner resolution before approval');
  }
  const paymentId = await createLedgerEntry(client, {
    shopId, order, claim, amountMinor: verified, userId,
    reference: claim.transaction_reference ?? `claim:${claim.id}`,
  });
  const { rows } = await client.query(
    `UPDATE order_payment_claims SET status='verified', verified_amount_minor=$3,
       is_overpayment=$4, overpayment_resolution=$5, decision_note=$6,
       verified_by_user_id=$7, verified_at=now(), payment_id=$8, updated_at=now()
     WHERE shop_id=$1 AND id=$2 RETURNING *`,
    [shopId, claim.id, verified, over, overpaymentResolution, note, userId, paymentId]);
  await client.query(
    `UPDATE orders SET payment_status='paid', reserved_until=NULL,
       status=CASE WHEN status='pending_verification' THEN 'confirmed' ELSE status END,
       confirmed_at=COALESCE(confirmed_at, now()), updated_at=now()
     WHERE shop_id=$1 AND id=$2`, [shopId, orderId]);
  await writeAuditLog(client, { shopId, actorUserId: userId, action: 'payment.verify',
    entityType: 'order', entityId: orderId,
    afterData: { claimId: claim.id, verifiedAmountMinor: verified, overpayment: over, paymentId } });
  return { orderId, paymentStatus: 'paid', claim: claimView(rows[0]) };
}

export async function rejectPayment(client, {
  shopId, orderId, userId, reason, requestResubmission = true,
}) {
  if (!reason?.trim()) throw new ServiceError('VALIDATION', 'rejection reason is required');
  const order = await lockOrder(client, shopId, orderId);
  const claim = await ensureClaim(client, { shopId, order, userId });
  if (claim.status !== 'pending_verification') {
    throw new ServiceError('INVALID_TRANSITION', `cannot reject claim in status ${claim.status}`);
  }
  const status = requestResubmission ? 'needs_resubmission' : 'rejected';
  const { rows } = await client.query(
    `UPDATE order_payment_claims SET status=$3, rejection_reason=$4,
       rejected_by_user_id=$5, rejected_at=now(), updated_at=now()
     WHERE shop_id=$1 AND id=$2 RETURNING *`,
    [shopId, claim.id, status, reason, userId]);
  await client.query(
    `UPDATE orders SET payment_status='payment_rejected', updated_at=now()
     WHERE shop_id=$1 AND id=$2`, [shopId, orderId]);
  await writeAuditLog(client, { shopId, actorUserId: userId, action: 'payment.reject',
    entityType: 'order', entityId: orderId,
    afterData: { claimId: claim.id, status, reason } });
  return { orderId, paymentStatus: 'payment_rejected', claim: claimView(rows[0]) };
}

/** Record full COD collection into the same ledger. Idempotent. */
export async function collectCod(client, {
  shopId, orderId, userId, collectedAmountMinor = null,
}) {
  const order = await lockOrder(client, shopId, orderId);
  if (order.payment_method !== 'cod') {
    throw new ServiceError('VALIDATION', 'order is not a COD order');
  }
  if (order.payment_status === 'paid') {
    const claim = await latestClaim(client, shopId, orderId);
    return { orderId, paymentStatus: 'paid', claim: claimView(claim), alreadyCollected: true };
  }
  if (order.status === 'cancelled') throw new ServiceError('INVALID_TRANSITION', 'order is cancelled');
  const collected = collectedAmountMinor ?? order.total_minor;
  assertPositiveInt(collected, 'collectedAmountMinor');
  if (collected !== order.total_minor) {
    throw new ServiceError(collected < order.total_minor ? 'UNDERPAYMENT' : 'OVERPAYMENT_REVIEW',
      `COD collection must equal full total ${order.total_minor}, got ${collected}`);
  }
  const claim = await ensureClaim(client, { shopId, order, userId });
  const paymentId = await createLedgerEntry(client, {
    shopId, order, claim, amountMinor: collected, userId,
    reference: `cod:${orderId}`,
  });
  const { rows } = await client.query(
    `UPDATE order_payment_claims SET status='verified', verified_amount_minor=$3,
       verified_by_user_id=$4, verified_at=now(), payment_id=$5, updated_at=now()
     WHERE shop_id=$1 AND id=$2 RETURNING *`,
    [shopId, claim.id, collected, userId, paymentId]);
  await client.query(
    `UPDATE orders SET payment_status='paid', reserved_until=NULL,
       cod_collected_amount_minor=$3, cod_collected_at=now(),
       cod_collected_by_user_id=$4, updated_at=now()
     WHERE shop_id=$1 AND id=$2`, [shopId, orderId, collected, userId]);
  await writeAuditLog(client, { shopId, actorUserId: userId, action: 'payment.cod_collect',
    entityType: 'order', entityId: orderId,
    afterData: { claimId: claim.id, collectedAmountMinor: collected, paymentId } });
  return { orderId, paymentStatus: 'paid', claim: claimView(rows[0]) };
}

/** Customer resubmission after rejection. Phone must match order. */
export async function resubmitPaymentClaim(client, {
  shopId, orderNumber, body, storedSlip,
}) {
  const { rows } = await client.query(
    `SELECT id, status, payment_status, payment_method, currency_code,
            total_minor::bigint AS total_minor, customer_phone,
            payment_destination_snapshot
       FROM orders WHERE shop_id=$1 AND order_number=$2 FOR UPDATE`,
    [shopId, orderNumber]);
  if (!rows.length || rows[0].customer_phone !== body.customerPhone) {
    throw new ServiceError('NOT_FOUND', 'order not found');
  }
  const order = { ...rows[0], total_minor: Number(rows[0].total_minor) };
  if (order.status === 'cancelled' || order.payment_status === 'paid') {
    throw new ServiceError('INVALID_TRANSITION', 'order cannot accept a new payment claim');
  }
  const claim = await latestClaim(client, shopId, order.id, { lock: true });
  if (!claim || !['rejected', 'needs_resubmission'].includes(claim.status)) {
    throw new ServiceError('INVALID_TRANSITION', 'no rejected payment claim to resubmit');
  }
  const methodRow = await requireEnabledPaymentMethod(client, shopId, claim.method)
    .catch(() => ({ id: claim.shop_payment_method_id, method: claim.method,
      ...claim.destination_snapshot, accountHolderName: claim.destination_snapshot?.accountHolderName,
      accountNumber: claim.destination_snapshot?.accountNumber }));
  const created = await createPaymentClaim(client, {
    shopId, orderId: order.id, methodRow, totalMinor: order.total_minor,
    currencyCode: order.currency_code, body, storedSlip,
  });
  await client.query(
    `UPDATE orders SET payment_status='pending_verification',
       payment_slip_url=$3, payment_slip_storage_key=$4, updated_at=now()
     WHERE shop_id=$1 AND id=$2`,
    [shopId, order.id, storedSlip?.inlineDataUrl ?? null, storedSlip?.storageKey ?? null]);
  await writeAuditLog(client, { shopId, actorUserId: null, action: 'payment.resubmit',
    entityType: 'order', entityId: order.id, afterData: { claimId: created.id } });
  return { orderId: order.id, orderNumber, paymentStatus: 'pending_verification', claim: created };
}

export async function getPaymentHistory(client, shopId, orderId) {
  await lockOrder(client, shopId, orderId).catch((e) => { throw e; });
  const claims = await client.query(
    `SELECT * FROM order_payment_claims WHERE shop_id=$1 AND order_id=$2
     ORDER BY created_at DESC`, [shopId, orderId]);
  const payments = await client.query(
    `SELECT p.id, p.payment_method, p.amount_minor::bigint AS amount_minor,
            p.currency_code, p.external_reference, p.status, p.recorded_at,
            pa.amount_minor::bigint AS allocated_minor
       FROM payment_allocations pa
       JOIN payments p ON p.shop_id=pa.shop_id AND p.id=pa.payment_id
      WHERE pa.shop_id=$1 AND pa.order_id=$2 ORDER BY p.recorded_at`,
    [shopId, orderId]);
  const refunds = await client.query(
    `SELECT id, amount_minor::bigint AS amount_minor, currency_code,
            refund_method, reason, status, recorded_at
       FROM refunds WHERE shop_id=$1 AND order_id=$2 ORDER BY recorded_at`,
    [shopId, orderId]);
  const num = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) =>
    [k, k.endsWith('_minor') && v !== null ? Number(v) : v]));
  return {
    claim: claimView(claims.rows[0] ?? null),
    claims: claims.rows.map(claimView),
    payments: payments.rows.map(num),
    allocations: payments.rows.map(num),
    refunds: refunds.rows.map(num),
  };
}
