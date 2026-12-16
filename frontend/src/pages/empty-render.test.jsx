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
          products: [], orders: [], customers: [], transactions: [], categories: [], total: 0 },
      };
    },
  };
});

import Products, { Inventory } from './Products.jsx';
import { Orders } from './Orders.jsx';
import { I18nProvider } from '../lib/i18n.jsx';
import Customers from './Customers.jsx';
import Finance from './Finance.jsx';
import Assistant from './Assistant.jsx';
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
});
