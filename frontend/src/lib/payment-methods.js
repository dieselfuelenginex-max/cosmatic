// Payment methods (KBZPay / WavePay / bank transfer / COD) — pure
// helpers shared by the public checkout, owner settings and owner
// order verification. Backend contract:
//   GET/PUT /shops/:shopId/payment-methods
//     { paymentMethods: [{ id, method, enabled, accountHolderName,
//       accountNumber, bankName, qrImageUrl, instructions,
//       displayOrder }] }
//   Public shop view: paymentMethods (enabled only) + legacy
//     paymentInfo { kbzpay: {name, phone}|null, wavepay: … }.
//   GET /shops/:shopId/orders/:orderId/payment
//     { claim, claims, payments, allocations, refunds }
//   POST …/orders/:orderId/payment/verify   { verifiedAmountMinor,
//                                             note, overpaymentResolution }
//   POST …/orders/:orderId/payment/reject   { reason, requestResubmission }
//   POST …/orders/:orderId/payment/collect-cod { collectedAmountMinor }
// Field reads below are defensive (camelCase + snake_case) because
// order/payment rows elsewhere in this API are snake_case while the
// payment-methods contract is camelCase.
import { parseMajorToMinor } from './money.js';

export const PAYMENT_METHOD_TYPES = ['kbzpay', 'wavepay', 'bank_transfer', 'cod'];
export const TRANSFER_METHODS = ['kbzpay', 'wavepay', 'bank_transfer'];

/** Burmese source strings (i18n keys) per method type. */
export const PAYMENT_METHOD_LABEL_KEY = {
  kbzpay: 'KBZPay',
  wavepay: 'WavePay',
  bank_transfer: 'ဘဏ်ငွေလွှဲ',
  cod: 'ပစ္စည်းရောက်မှ ငွေချေ (COD)',
};

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const pick = (obj, ...keys) => {
  for (const k of keys) if (obj?.[k] !== undefined && obj?.[k] !== null) return obj[k];
  return undefined;
};
const intOrNull = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n)
    ? null : Math.trunc(n);
};

/** Normalize one raw payment-method row (either casing) or null. */
export function normalizePaymentMethod(raw, fallbackOrder = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const method = str(pick(raw, 'method', 'paymentMethod', 'payment_method', 'type'));
  if (!PAYMENT_METHOD_TYPES.includes(method)) return null;
  const displayOrder = intOrNull(pick(raw, 'displayOrder', 'display_order'));
  return {
    id: pick(raw, 'id') ?? null,
    method,
    // Public view only sends enabled rows; a missing flag means on.
    enabled: pick(raw, 'enabled', 'isEnabled', 'is_enabled') !== false,
    accountHolderName: str(pick(raw, 'accountHolderName', 'account_holder_name', 'name')),
    accountNumber: str(pick(raw, 'accountNumber', 'account_number', 'phone')),
    bankName: str(pick(raw, 'bankName', 'bank_name')),
    qrImageUrl: str(pick(raw, 'qrImageUrl', 'qr_image_url')),
    instructions: str(pick(raw, 'instructions')),
    displayOrder: displayOrder ?? fallbackOrder,
  };
}

export function normalizePaymentMethods(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((raw, i) => normalizePaymentMethod(raw, i))
    .filter(Boolean)
    .sort((a, b) => a.displayOrder - b.displayOrder
      || PAYMENT_METHOD_TYPES.indexOf(a.method) - PAYMENT_METHOD_TYPES.indexOf(b.method));
}

/** Blank card for a method type (settings always shows every type). */
export function blankPaymentMethod(method, displayOrder = 0) {
  return {
    id: null, method, enabled: false, accountHolderName: '',
    accountNumber: '', bankName: '', qrImageUrl: '', instructions: '',
    displayOrder,
  };
}

/** Legacy paymentInfo -> method rows (pre-contract shops / fallback).
 *  COD was always offered under the legacy scheme, so it is enabled. */
export function paymentMethodsFromLegacy(paymentInfo) {
  const info = paymentInfo || {};
  const rows = [];
  for (const method of ['kbzpay', 'wavepay']) {
    const account = info[method];
    if (account?.name && account?.phone) {
      rows.push({
        ...blankPaymentMethod(method, rows.length),
        enabled: true,
        accountHolderName: str(account.name),
        accountNumber: str(account.phone),
      });
    }
  }
  rows.push({ ...blankPaymentMethod('cod', rows.length), enabled: true });
  return rows;
}

/**
 * Methods for a public shop view. An explicit paymentMethods array
 * (even empty) is authoritative — only enabled rows may be offered,
 * and an empty array means checkout has no valid method. Only when
 * the field is absent do we fall back to legacy paymentInfo.
 */
export function paymentMethodsFromShop(shop) {
  const raw = shop?.paymentMethods ?? shop?.payment_methods;
  if (Array.isArray(raw)) {
    return { methods: normalizePaymentMethods(raw), source: 'api' };
  }
  return {
    methods: paymentMethodsFromLegacy(shop?.paymentInfo || shop?.payment_info),
    source: 'legacy',
  };
}

/** Can a customer actually pay with this row right now? */
export function isValidPaymentMethod(m) {
  if (!m || !m.enabled) return false;
  if (m.method === 'cod') return true;
  // Transfer needs somewhere to send money: an account number or a QR.
  return Boolean(str(m.accountNumber) || str(m.qrImageUrl));
}

export const enabledValidPaymentMethods = (methods) =>
  normalizePaymentMethods(methods).filter(isValidPaymentMethod);

/** Settings cards: every type present at least once, duplicates kept. */
export function ensurePaymentMethodCards(methods) {
  const rows = normalizePaymentMethods(methods);
  for (const method of PAYMENT_METHOD_TYPES) {
    if (!rows.some((m) => m.method === method)) {
      rows.push(blankPaymentMethod(method, rows.length));
    }
  }
  return rows;
}

const isHttpUrl = (v) => /^https?:\/\/\S+$/i.test(str(v));

/**
 * Settings validation. Returns [{ index, method, field, messageKey }]
 * where messageKey is a Burmese i18n source string. Disabled rows may
 * stay blank; enabled transfer rows need holder + number (+ bank
 * name for bank transfer). QR URL / display order are checked
 * whenever filled in.
 */
export function validatePaymentMethods(methods) {
  const errors = [];
  (methods || []).forEach((m, index) => {
    const add = (field, messageKey) => errors.push({ index, method: m.method, field, messageKey });
    if (m.enabled && TRANSFER_METHODS.includes(m.method)) {
      if (!str(m.accountHolderName)) add('accountHolderName', 'အကောင့်အမည် ထည့်ပါ');
      if (!str(m.accountNumber)) {
        add('accountNumber', m.method === 'bank_transfer'
          ? 'ဘဏ်အကောင့် နံပါတ် ထည့်ပါ' : 'ဖုန်းနံပါတ် ထည့်ပါ');
      }
      if (m.method === 'bank_transfer' && !str(m.bankName)) {
        add('bankName', 'ဘဏ်နာမည် ထည့်ပါ');
      }
    }
    if (str(m.qrImageUrl) && !isHttpUrl(m.qrImageUrl)) {
      add('qrImageUrl', 'QR ပုံ URL က http(s) ဖြစ်ရမယ်');
    }
    const order = Number(m.displayOrder);
    if (m.displayOrder === '' || !Number.isInteger(order) || order < 0 || order > 999) {
      add('displayOrder', 'ပြသမှု အစီအစဉ် က 0–999 ဂဏန်း ဖြစ်ရမယ်');
    }
    if (str(m.instructions).length > 1000) {
      add('instructions', 'ညွှန်ကြားချက် ရှည်လွန်းပါတယ် (အများဆုံး စာလုံး ၁၀၀၀)');
    }
  });
  return errors;
}

/** PUT body rows: trimmed, empty strings -> null, ids preserved. */
export function buildPaymentMethodsPayload(methods) {
  return {
    paymentMethods: (methods || []).map((m) => ({
      ...(m.id ? { id: m.id } : {}),
      method: m.method,
      enabled: Boolean(m.enabled),
      accountHolderName: str(m.accountHolderName) || null,
      accountNumber: str(m.accountNumber) || null,
      bankName: m.method === 'bank_transfer' ? (str(m.bankName) || null) : null,
      qrImageUrl: str(m.qrImageUrl) || null,
      instructions: str(m.instructions) || null,
      displayOrder: Number(m.displayOrder) || 0,
    })),
  };
}

/** Legacy paymentInfo mirror (settings PATCH compat): first enabled,
 *  complete KBZPay/WavePay row wins; otherwise null. */
export function legacyPaymentInfoFromMethods(methods) {
  const legacy = { kbzpay: null, wavepay: null };
  for (const method of ['kbzpay', 'wavepay']) {
    const row = (methods || []).find((m) => m.method === method
      && m.enabled && str(m.accountHolderName) && str(m.accountNumber));
    if (row) {
      legacy[method] = {
        name: str(row.accountHolderName), phone: str(row.accountNumber),
      };
    }
  }
  return legacy;
}

/**
 * Full amount due at checkout, after discounts. Loyalty: 1 point =
 * 10 MMK (shop rule shown in Promotions); a server-provided total
 * (promo preview) always wins over this local estimate.
 */
export function checkoutAmountDue({
  subtotalMinor = 0, promoDiscountMinor = 0, loyaltyPoints = 0,
  serverTotalMinor = null, currency = 'MMK',
} = {}) {
  const subtotal = Math.max(0, intOrNull(subtotalMinor) ?? 0);
  const promo = Math.min(subtotal, Math.max(0, intOrNull(promoDiscountMinor) ?? 0));
  const points = Math.max(0, intOrNull(loyaltyPoints) ?? 0);
  // 10 major units per point, in minor units for the currency.
  const perPointMinor = currency === 'JPY' ? 10 : 1000;
  const loyalty = Math.min(subtotal - promo, points * perPointMinor);
  const serverTotal = intOrNull(serverTotalMinor);
  const dueMinor = serverTotal !== null && serverTotal >= 0
    ? serverTotal : subtotal - promo - loyalty;
  return {
    subtotalMinor: subtotal, promoDiscountMinor: promo,
    loyaltyDiscountMinor: loyalty, dueMinor: Math.max(0, dueMinor),
  };
}

/** Flexible promo-preview read: discount + optional server total. */
export function promoPreviewAmounts(res) {
  if (!res || typeof res !== 'object') return null;
  const discountMinor = intOrNull(pick(res.promo || {}, 'discountMinor', 'discount_minor'))
    ?? intOrNull(pick(res, 'discountMinor', 'discount_minor', 'promoDiscountMinor'));
  const totalMinor = intOrNull(pick(res, 'totalMinor', 'total_minor',
    'dueMinor', 'amountDueMinor', 'amount_due_minor'));
  return {
    hasPromo: Boolean(res.promo) || (discountMinor ?? 0) > 0,
    discountMinor: discountMinor ?? 0,
    totalMinor,
    loyaltyPoints: intOrNull(pick(res, 'loyaltyPoints', 'loyalty_points')),
  };
}

/**
 * Transfer-claim fields for the checkout POST. COD needs none.
 * Returns { ok, fields, errors: [messageKey…] } — every claim input
 * is required in the UI for transfer methods.
 */
export function buildCheckoutClaim({
  method, claimedAmountInput, transactionReference, senderName,
  transferredAt, currency = 'MMK',
} = {}) {
  if (method === 'cod') return { ok: true, fields: {}, errors: [] };
  const errors = [];
  const claimedAmountMinor = parseMajorToMinor(claimedAmountInput ?? '', currency);
  if (!claimedAmountMinor || claimedAmountMinor <= 0) {
    errors.push('လွှဲထားတဲ့ ပမာဏ မှန်မှန် ထည့်ပါ');
  }
  if (!str(transactionReference)) errors.push('ငွေလွှဲ အကိုးအကား (transaction ID) ထည့်ပါ');
  if (!str(senderName)) errors.push('ငွေလွှဲသူ အမည် ထည့်ပါ');
  const when = transferredAt ? new Date(transferredAt) : null;
  if (!when || Number.isNaN(when.getTime())) {
    errors.push('ငွေလွှဲတဲ့ အချိန် ထည့်ပါ');
  }
  if (errors.length) return { ok: false, fields: {}, errors };
  return {
    ok: true,
    errors: [],
    fields: {
      claimedAmountMinor,
      transactionReference: str(transactionReference),
      senderName: str(senderName),
      transferredAt: when.toISOString(),
    },
  };
}

/** Owner payment action endpoints (verify / reject / collect-cod). */
export const paymentActionPath = (shopId, orderId, action) =>
  `/shops/${shopId}/orders/${orderId}/payment/${action}`;

/** One claim/payment/allocation/refund row, fields read defensively. */
export function normalizePaymentRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: pick(raw, 'id') ?? null,
    method: str(pick(raw, 'method', 'paymentMethod', 'payment_method',
      'refundMethod', 'refund_method')) || null,
    status: str(pick(raw, 'status', 'claimStatus', 'claim_status')) || null,
    amountMinor: intOrNull(pick(raw, 'amountMinor', 'amount_minor',
      'claimedAmountMinor', 'claimed_amount_minor',
      'verifiedAmountMinor', 'verified_amount_minor',
      'collectedAmountMinor', 'collected_amount_minor',
      'allocatedAmountMinor', 'allocated_amount_minor')),
    claimedAmountMinor: intOrNull(pick(raw, 'claimedAmountMinor', 'claimed_amount_minor')),
    verifiedAmountMinor: intOrNull(pick(raw, 'verifiedAmountMinor', 'verified_amount_minor')),
    transactionReference: str(pick(raw, 'transactionReference',
      'transaction_reference', 'reference')) || null,
    senderName: str(pick(raw, 'senderName', 'sender_name')) || null,
    transferredAt: pick(raw, 'transferredAt', 'transferred_at') || null,
    createdAt: pick(raw, 'createdAt', 'created_at') || null,
    note: str(pick(raw, 'note', 'verificationNote', 'verification_note')) || null,
    reason: str(pick(raw, 'reason', 'rejectionReason', 'rejection_reason')) || null,
    requestResubmission: pick(raw, 'requestResubmission',
      'request_resubmission', 'resubmissionRequested') === true,
    slipUrl: pick(raw, 'slipUrl', 'slip_url', 'paymentSlipUrl',
      'payment_slip_url') || null,
    overpaymentResolution: str(pick(raw, 'overpaymentResolution',
      'overpayment_resolution')) || null,
  };
}

const recordList = (list) => (Array.isArray(list)
  ? list.map(normalizePaymentRecord).filter(Boolean) : []);

/** GET …/orders/:orderId/payment, normalized for display. */
export function normalizePaymentHistory(data) {
  const body = data?.payment && typeof data.payment === 'object'
    && (data.payment.claims || data.payment.payments) ? data.payment : (data || {});
  const claims = recordList(body.claims);
  const claim = normalizePaymentRecord(body.claim)
    || claims.find((c) => ['pending', 'pending_verification', 'submitted']
      .includes(c.status)) || claims[0] || null;
  return {
    claim,
    claims,
    payments: recordList(body.payments),
    allocations: recordList(body.allocations),
    refunds: recordList(body.refunds),
  };
}

/** Claim summary possibly embedded on an order-list row. */
export function claimFromOrder(order) {
  if (!order || typeof order !== 'object') return null;
  const embedded = pick(order, 'paymentClaim', 'payment_claim', 'claim');
  if (embedded && typeof embedded === 'object') {
    return normalizePaymentRecord(embedded);
  }
  const flat = normalizePaymentRecord({
    method: pick(order, 'payment_method', 'paymentMethod'),
    status: pick(order, 'payment_claim_status', 'claim_status', 'claimStatus'),
    claimedAmountMinor: pick(order, 'claimed_amount_minor', 'claimedAmountMinor'),
    transactionReference: pick(order, 'transaction_reference', 'transactionReference'),
    senderName: pick(order, 'sender_name', 'senderName'),
    transferredAt: pick(order, 'transferred_at', 'transferredAt'),
  });
  return flat && (flat.claimedAmountMinor !== null
    || flat.transactionReference || flat.senderName) ? flat : null;
}
