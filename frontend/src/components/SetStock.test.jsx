import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('exact stock setting UI', () => {
  it('SetStockControl posts the typed quantity to the stock endpoint', () => {
    const src = read('./SetStock.jsx');
    expect(src).toContain('/stock`');
    expect(src).toContain('Stock သတ်မှတ်မယ်');
    expect(src).toContain('type="number"');
  });

  it('wired into Inventory rows and the product detail sheet', () => {
    expect(read('../pages/Products.jsx')).toContain('<SetStockControl');
    expect(read('../pages/ShopProductItem.jsx')).toContain('<SetStockControl');
  });

  it('EN labels exist', () => {
    const i18n = read('../lib/i18n.jsx');
    expect(i18n).toContain("'Stock သတ်မှတ်မယ်': 'Set stock'");
  });
});
