import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';

const mockData = vi.hoisted(() => ({ current: null }));

vi.mock('../components/ui.jsx', async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    useLoad: () => ({
      loading: false, error: null, reload: () => {}, data: mockData.current,
    }),
  };
});

import { I18nProvider } from '../lib/i18n.jsx';
import { OrderDetail } from './Orders.jsx';
import StorefrontSettings from './StorefrontSettings.jsx';

const shop = {
  id: 's1', name: 'Moon', slug: 'moon', currency_code: 'MMK',
  paymentInfo: { kbzpay: { name: 'Aye Aye', phone: '09123456789' }, wavepay: null },
};

function renderShopPage(path, routePath, element) {
  return renderToString(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops/:shopId"
            element={(
              <Outlet context={{
                shop, role: 'OWNER', readOnly: false, reloadShop: async () => {},
              }} />
            )}>
            <Route path={routePath} element={element} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
}

describe('payment settings render', () => {
  it('shows grouped KBZPay/WavePay/bank/COD cards with FREE label', () => {
    const html = renderShopPage('/shops/s1/storefront', 'storefront',
      <StorefrontSettings />);
    for (const text of ['KBZPay', 'WavePay', 'ဘဏ်ငွေလွှဲ', 'COD', 'FREE',
      '09123456789', 'QR ပုံ URL', 'ပြသမှု အစီအစဉ်']) {
      expect(html, text).toContain(text);
    }
  });
});

describe('order detail payment render', () => {
  it('transfer order shows claim, verify/reject forms and history', () => {
    mockData.current = {
      order: {
        id: 'o1', order_number: 'ORD-1', status: 'pending_verification',
        payment_method: 'bank_transfer', payment_status: 'pending_verification',
        total_minor: 1500000, subtotal_minor: 1500000, discount_minor: 0,
        customer_name: 'Aye', customer_phone: '091', created_at: '2027-01-01T00:00:00Z',
      },
      items: [],
      payment: { status: 'pending_verification', netPaidMinor: 0 },
      res: {
        claim: {
          id: 'c1', status: 'pending_verification', claimedAmountMinor: 1500000,
          transactionReference: 'TXN1', senderName: 'Aye',
          transferredAt: '2027-01-01T00:00:00Z',
        },
        claims: [], payments: [], allocations: [], refunds: [],
      },
      loadError: null,
    };
    const html = renderShopPage('/shops/s1/orders/o1', 'orders/:orderId',
      <OrderDetail />);
    for (const text of ['ငွေလွှဲ စစ်ဆေးမှု', 'TXN1', 'ငွေလွှဲ အတည်ပြုမယ်',
      'ငွေလွှဲ ငြင်းပယ်မယ်', 'ဝယ်သူကို ပြန်တင်ခိုင်းမယ်', 'ငွေပေးချေမှု မှတ်တမ်း']) {
      expect(html, text).toContain(text);
    }
  });

  it('COD order shows collect-full-amount panel, no verify form', () => {
    mockData.current = {
      order: {
        id: 'o2', order_number: 'ORD-2', status: 'delivering',
        payment_method: 'cod', payment_status: 'unpaid',
        total_minor: 2000000, subtotal_minor: 2000000, discount_minor: 0,
        customer_name: 'Bo', customer_phone: '092', created_at: '2027-01-01T00:00:00Z',
      },
      items: [],
      payment: { status: 'unpaid', netPaidMinor: 0 },
      res: { claim: null, claims: [], payments: [], allocations: [], refunds: [] },
      loadError: null,
    };
    const html = renderShopPage('/shops/s1/orders/o2', 'orders/:orderId',
      <OrderDetail />);
    expect(html).toContain('COD ငွေ ကောက်ခံမယ်');
    expect(html).toContain('အပြည့်အဝ ကောက်ခံမယ်');
    expect(html).not.toContain('ငွေလွှဲ ငြင်းပယ်မယ်');
  });
});
