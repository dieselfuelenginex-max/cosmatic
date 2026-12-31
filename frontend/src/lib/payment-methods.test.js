import { describe, expect, it } from 'vitest';
import {
  buildCheckoutClaim, buildPaymentMethodsPayload, checkoutAmountDue,
  claimFromOrder, enabledValidPaymentMethods, ensurePaymentMethodCards,
  legacyPaymentInfoFromMethods, normalizePaymentHistory,
  paymentActionPath, paymentMethodsFromShop, promoPreviewAmounts,
  validatePaymentMethods,
} from './payment-methods.js';

const kbz = {
  id: 'm1', method: 'kbzpay', enabled: true, accountHolderName: 'Aye Aye',
  accountNumber: '09123456789', bankName: null, qrImageUrl: 'https://x/qr.png',
  instructions: 'Note your name', displayOrder: 2,
};
const cod = {
  id: 'm2', method: 'cod', enabled: true, accountHolderName: null,
  accountNumber: null, bankName: null, qrImageUrl: null,
  instructions: 'Pay on delivery', displayOrder: 1,
};

describe('paymentMethodsFromShop', () => {
  it('uses explicit paymentMethods, sorted, enabled only offered', () => {
    const { methods, source } = paymentMethodsFromShop({
      paymentMethods: [kbz, cod, { ...kbz, id: 'm3', method: 'wavepay', enabled: false }],
      paymentInfo: { kbzpay: { name: 'Old', phone: '0900' } },
    });
    expect(source).toBe('api');
    expect(methods.map((m) => m.method)).toEqual(['cod', 'kbzpay', 'wavepay']);
    expect(enabledValidPaymentMethods(methods).map((m) => m.method))
      .toEqual(['cod', 'kbzpay']);
  });

  it('explicit empty array means no valid method (no legacy fallback)', () => {
    const { methods } = paymentMethodsFromShop({
      paymentMethods: [],
      paymentInfo: { kbzpay: { name: 'A', phone: '091' }, wavepay: null },
    });
    expect(methods).toEqual([]);
    expect(enabledValidPaymentMethods(methods)).toEqual([]);
  });

  it('falls back to legacy paymentInfo + COD when field is absent', () => {
    const { methods, source } = paymentMethodsFromShop({
      paymentInfo: { kbzpay: { name: 'A', phone: '091' }, wavepay: null },
    });
    expect(source).toBe('legacy');
    expect(methods.map((m) => m.method)).toEqual(['kbzpay', 'cod']);
    expect(methods[0]).toMatchObject({ accountHolderName: 'A', accountNumber: '091' });
  });

  it('transfer row without number or QR is not valid at checkout', () => {
    const rows = [{ ...kbz, accountNumber: '', qrImageUrl: '' }, cod];
    expect(enabledValidPaymentMethods(rows).map((m) => m.method)).toEqual(['cod']);
    const qrOnly = [{ ...kbz, accountNumber: '' }];
    expect(enabledValidPaymentMethods(qrOnly)).toHaveLength(1);
  });
});

describe('settings cards / validation / payload', () => {
  it('ensurePaymentMethodCards adds missing types, keeps duplicates', () => {
    const cards = ensurePaymentMethodCards([kbz, { ...kbz, id: 'm9' }]);
    expect(cards.filter((c) => c.method === 'kbzpay')).toHaveLength(2);
    for (const method of ['wavepay', 'bank_transfer', 'cod']) {
      expect(cards.some((c) => c.method === method && !c.enabled)).toBe(true);
    }
  });

  it('enabled bank transfer requires holder, number and bank name', () => {
    const errors = validatePaymentMethods([{
      method: 'bank_transfer', enabled: true, accountHolderName: '',
      accountNumber: '', bankName: '', qrImageUrl: 'not-a-url',
      instructions: '', displayOrder: -1,
    }]);
    expect(errors.map((e) => e.field)).toEqual([
      'accountHolderName', 'accountNumber', 'bankName', 'qrImageUrl', 'displayOrder',
    ]);
  });

  it('disabled blank rows and a valid COD row pass validation', () => {
    expect(validatePaymentMethods(ensurePaymentMethodCards([cod]))).toEqual([]);
  });

  it('payload trims, nulls empties, preserves ids, drops bankName off-bank', () => {
    const body = buildPaymentMethodsPayload([
      { ...kbz, accountHolderName: ' Aye ', bankName: 'Nope', instructions: ' ' },
      { method: 'cod', enabled: false, displayOrder: '3' },
    ]);
    expect(body.paymentMethods[0]).toMatchObject({
      id: 'm1', accountHolderName: 'Aye', bankName: null, instructions: null,
    });
    expect(body.paymentMethods[1]).toEqual({
      method: 'cod', enabled: false, accountHolderName: null,
      accountNumber: null, bankName: null, qrImageUrl: null,
      instructions: null, displayOrder: 3,
    });
  });

  it('legacy mirror picks first enabled complete wallet only', () => {
    expect(legacyPaymentInfoFromMethods([
      { ...kbz, enabled: false },
      { ...kbz, id: 'x', accountNumber: '0999' },
    ])).toEqual({ kbzpay: { name: 'Aye Aye', phone: '0999' }, wavepay: null });
  });
});

describe('checkout amount due + claim', () => {
  it('due is subtotal minus promo and loyalty (1pt = 10 MMK)', () => {
    expect(checkoutAmountDue({
      subtotalMinor: 5000000, promoDiscountMinor: 500000, loyaltyPoints: 100,
    })).toMatchObject({ dueMinor: 5000000 - 500000 - 100000, loyaltyDiscountMinor: 100000 });
  });

  it('server total wins and due never goes negative', () => {
    expect(checkoutAmountDue({ subtotalMinor: 1000, serverTotalMinor: 800 }).dueMinor).toBe(800);
    expect(checkoutAmountDue({ subtotalMinor: 1000, promoDiscountMinor: 99999 }).dueMinor).toBe(0);
  });

  it('promo preview reads discount/total defensively', () => {
    expect(promoPreviewAmounts({ promo: { discountMinor: 500 }, loyaltyPoints: 12 }))
      .toMatchObject({ hasPromo: true, discountMinor: 500, loyaltyPoints: 12 });
    expect(promoPreviewAmounts({ total_minor: 900 })).toMatchObject({ totalMinor: 900 });
    expect(promoPreviewAmounts(null)).toBeNull();
  });

  it('transfer claim requires amount, reference, sender and time', () => {
    const bad = buildCheckoutClaim({ method: 'bank_transfer' });
    expect(bad.ok).toBe(false);
    expect(bad.errors).toHaveLength(4);
    const good = buildCheckoutClaim({
      method: 'kbzpay', claimedAmountInput: '15000',
      transactionReference: ' TXN1 ', senderName: ' Aye ',
      transferredAt: '2027-01-01T10:30',
    });
    expect(good.ok).toBe(true);
    expect(good.fields).toMatchObject({
      claimedAmountMinor: 1500000, transactionReference: 'TXN1', senderName: 'Aye',
    });
    expect(good.fields.transferredAt).toMatch(/Z$/);
  });

  it('COD claim is empty and always ok', () => {
    expect(buildCheckoutClaim({ method: 'cod' }))
      .toEqual({ ok: true, fields: {}, errors: [] });
  });
});

describe('payment history / order claim / action paths', () => {
  it('normalizes camel + snake rows and picks the pending claim', () => {
    const h = normalizePaymentHistory({
      claim: null,
      claims: [
        { id: 'c1', status: 'rejected', claimed_amount_minor: 100, rejection_reason: 'blurry' },
        { id: 'c2', status: 'pending_verification', claimedAmountMinor: 200, senderName: 'Aye' },
      ],
      payments: [{ id: 'p1', payment_method: 'kbzpay', amount_minor: 200 }],
      allocations: [{ id: 'a1', amountMinor: 200 }],
      refunds: [{ id: 'r1', amount_minor: 50, refund_method: 'cash', reason: 'damaged' }],
    });
    expect(h.claim.id).toBe('c2');
    expect(h.claims[0]).toMatchObject({ claimedAmountMinor: 100, reason: 'blurry' });
    expect(h.payments[0]).toMatchObject({ method: 'kbzpay', amountMinor: 200 });
    expect(h.refunds[0]).toMatchObject({ method: 'cash', amountMinor: 50 });
  });

  it('claimFromOrder reads flat order-row fields, else null', () => {
    expect(claimFromOrder({
      payment_method: 'wavepay', claimed_amount_minor: 12300,
      transaction_reference: 'W1', sender_name: 'Bo',
    })).toMatchObject({ claimedAmountMinor: 12300, transactionReference: 'W1' });
    expect(claimFromOrder({ payment_method: 'cod' })).toBeNull();
  });

  it('action paths follow the payment resource', () => {
    expect(paymentActionPath('s1', 'o1', 'verify'))
      .toBe('/shops/s1/orders/o1/payment/verify');
    expect(paymentActionPath('s1', 'o1', 'collect-cod'))
      .toBe('/shops/s1/orders/o1/payment/collect-cod');
  });
});
