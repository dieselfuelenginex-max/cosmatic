import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('responsive layout guards (390px)', () => {
  it('storefront cards are equal-height with actions pinned to bottom', () => {
    const s = read('./Storefront.jsx');
    expect(s).toContain('grid-cols-2 items-stretch');
    expect(s).toContain('flex h-full flex-col p-3');
    expect(s).toContain('mt-auto pt-2');
    expect(s).toContain('aspect-square w-full');
    expect(s).toContain('pb-32'); // room for floating AI button
  });
  it('orders KPI grid never squeezes 3 cards on mobile', () => {
    const s = read('./Orders.jsx');
    expect(s).not.toContain('grid grid-cols-3 gap-3');
    expect(s).toContain('<KpiGrid cols={3}>');
    const ui = read('../components/ui.jsx');
    expect(ui).toContain('grid-cols-2 items-stretch gap-3 [&>*:last-child]:col-span-2');
    expect(s).toContain('overflow-x-auto'); // filter chips scroll
  });
  it('global CSS prevents horizontal page overflow', () => {
    const css = read('../index.css');
    expect(css).toContain('overflow-x: clip');
  });
  it('buttons meet 44px tap target', () => {
    const ui = read('../components/ui.jsx');
    expect(ui).toContain('h-11 min-h-11');
    expect(ui).not.toContain('h-10 min-h-10');
  });
});
