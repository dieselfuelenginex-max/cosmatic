import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Routes, Route, Outlet } from 'react-router-dom';

const EMPTY = {
  products: { products: [] },
  orders: { orders: [], total: 0, limit: 20, offset: 0 },
  customers: { customers: [] },
};

vi.mock('../components/ui.jsx', async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    useLoad: (loader) => {
      // Resolve shape by inspecting loader source is fragile; instead
      // return a superset shape all pages tolerate.
      return {
        loading: false, error: null, reload: () => {},
        data: { ...EMPTY.products, ...EMPTY.orders, ...EMPTY.customers,
          products: [], orders: [], customers: [], transactions: [], categories: [], total: 0,
          members: [], invites: [], addresses: [], invoices: [], shops: [], plans: [],
          subscriptions: [], auditLogs: [], sessions: [],
          subscription: { readOnly: false, effectiveStatus: 'active', subscription: null, checks: {} } },
      };
    },
  };
});

// No session, auth check already finished (SSR runs no effects).
vi.mock('../lib/auth.jsx', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    user: null, ready: true, isPlatformAdmin: false,
    signIn: async () => {}, register: async () => ({}),
    signOut: async () => {}, refresh: async () => null, setUser: () => {},
  }),
}));

import Products, { Inventory } from './Products.jsx';
import { Orders } from './Orders.jsx';
import { I18nProvider } from '../lib/i18n.jsx';
import Customers from './Customers.jsx';
import Finance from './Finance.jsx';
import Assistant from './Assistant.jsx';
import Members from './Members.jsx';
import Login, { ForgotPassword, Register, ResetPassword, VerifyEmail } from './Login.jsx';
import Account from './Account.jsx';
import { SubscriptionPage } from './ShopLayout.jsx';
import PlatformLayout, {
  PlatformAudit, PlatformCatalog, PlatformInvoices, PlatformMfa,
  PlatformOverview, PlatformPlans, PlatformShops, PlatformSubscriptions,
} from './Platform.jsx';
import { AuthProvider } from '../lib/auth.jsx';
import { KpiCard } from '../components/ui.jsx';
import { IconBox } from '../components/icons.jsx';

const shop = { id: 's1', name: 'Test', slug: 'test', currency_code: 'MMK' };
function renderAt(path, element) {
  return renderToString(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops/:shopId" element={<Outlet context={{ shop, role: 'OWNER', readOnly: false }} />}>
            <Route path="products" element={element} />
            <Route path="orders" element={element} />
            <Route path="inventory" element={element} />
            <Route path="customers" element={element} />
            <Route path="finance" element={element} />
            <Route path="assistant" element={element} />
            <Route path="members" element={element} />
            <Route path="subscription" element={element} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
}

describe('KpiCard icon prop', () => {
  it('accepts element and component (blank-page regression)', () => {
    expect(renderToString(<KpiCard label="a" value={0} icon={<IconBox />} />)).toContain('<svg');
    expect(renderToString(<KpiCard label="a" value={0} icon={IconBox} />)).toContain('<svg');
  });
});
describe('empty-data render', () => {
  it('Products renders with 0 products', () => {
    const html = renderAt('/shops/s1/products', <Products />);
    expect(html.length).toBeGreaterThan(100);
  });
  it('Orders renders with 0 orders', () => {
    const html = renderAt('/shops/s1/orders', <Orders />);
    expect(html.length).toBeGreaterThan(100);
  });
  it('Customers/Finance/Assistant render empty', () => {
    expect(renderAt('/shops/s1/customers', <Customers />).length).toBeGreaterThan(100);
    expect(renderAt('/shops/s1/finance', <Finance />).length).toBeGreaterThan(100);
    expect(renderAt('/shops/s1/assistant', <Assistant />).length).toBeGreaterThan(100);
  });
  it('Inventory renders empty', () => {
    const html = renderAt('/shops/s1/inventory', <Inventory />);
    expect(html.length).toBeGreaterThan(100);
  });
  it('Members and Subscription (with invoices) render empty', () => {
    expect(renderAt('/shops/s1/members', <Members />).length).toBeGreaterThan(100);
    expect(renderAt('/shops/s1/subscription', <SubscriptionPage />).length).toBeGreaterThan(100);
  });
});

function renderStandalone(path, element) {
  return renderToString(
    <I18nProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
      </AuthProvider>
    </I18nProvider>,
  );
}

describe('auth + account empty render', () => {
  it('login/register/forgot/reset/verify/account render without a session', () => {
    expect(renderStandalone('/login', <Login />).length).toBeGreaterThan(100);
    expect(renderStandalone('/register', <Register />).length).toBeGreaterThan(100);
    expect(renderStandalone('/forgot-password', <ForgotPassword />).length).toBeGreaterThan(100);
    expect(renderStandalone('/reset-password', <ResetPassword />).length).toBeGreaterThan(100);
    expect(renderStandalone('/verify-email', <VerifyEmail />).length).toBeGreaterThan(100);
    expect(renderStandalone('/account', <Account />).length).toBeGreaterThan(10);
  });
});

describe('platform admin empty render', () => {
  it('layout and every section render with empty data', () => {
    const sections = [
      <PlatformOverview key="o" />, <PlatformShops key="s" />,
      <PlatformCatalog key="c" />, <PlatformPlans key="p" />,
      <PlatformSubscriptions key="sub" />, <PlatformInvoices key="i" />,
      <PlatformAudit key="a" />, <PlatformMfa key="m" />,
    ];
    for (const section of sections) {
      expect(renderStandalone('/platform', section).length).toBeGreaterThan(100);
    }
    const layout = renderToString(
      <I18nProvider>
        <MemoryRouter initialEntries={['/platform']}>
          <Routes>
            <Route path="/platform" element={<PlatformLayout />}>
              <Route index element={<PlatformOverview />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(layout.length).toBeGreaterThan(100);
  });
});
