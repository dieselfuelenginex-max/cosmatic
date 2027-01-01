import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

/* Mobile-first redesign 2027-01-01: structural guards for the
   360/375/390/414/430 + 768/1024/1280 widths. These assert the
   CSS/layout mechanisms; they are not browser visual tests. */
describe('mobile-first redesign guards', () => {
  it('bottom nav is Home/Orders/Products/Finance/More, AI in More+dashboard', () => {
    const s = read('./ShopLayout.jsx');
    const nav = s.slice(s.indexOf('const NAV'), s.indexOf('const MORE_PATHS'));
    expect(nav.indexOf("'orders'")).toBeLessThan(nav.indexOf("'products'"));
    expect(nav).toContain("'finance'");
    expect(nav).not.toContain("'assistant'");
    expect(s).toContain("/assistant`, 'AI အကူ'"); // More entry + quick action
    expect(s).toContain('env(safe-area-inset-bottom)');
    expect(s).toContain('grid-cols-5');
  });
  it('tokens include info/secondary/safe-area/reduced-motion', () => {
    const css = read('../index.css');
    for (const token of ['--color-info', '--color-secondary', '--safe-bottom', '--tap-min: 44px',
      'prefers-reduced-motion', '.table-scroll', '--breakpoint-xs: 22.5rem']) {
      expect(css).toContain(token);
    }
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain(':root[lang="my"]');
  });
  it('reusable primitives exist with 44px targets', () => {
    const ui = read('../components/ui.jsx');
    for (const name of ['StatusBadge', 'SearchInput', 'ConfirmDialog', 'MetricCard']) {
      expect(ui).toContain(`export ${name === 'MetricCard' ? 'const' : 'function'} ${name}`);
    }
    expect(ui).toContain('role="alertdialog"');
  });
  it('no page forces fixed wide containers', () => {
    for (const f of ['./Storefront.jsx', './Orders.jsx', './Products.jsx', './Platform.jsx', './Assistant.jsx']) {
      const s = read(f);
      expect(s).not.toMatch(/w-\[(?:[5-9]\d\d|\d{4,})px\]/);
    }
  });
});
