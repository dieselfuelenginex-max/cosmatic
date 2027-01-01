import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('dark theme (UI/UX audit + owner request)', () => {
  it('theme provider persists cosmatic-theme and defaults to system', () => {
    const s = read('./theme.jsx');
    expect(s).toContain("localStorage.getItem('cosmatic-theme')");
    expect(s).toContain("localStorage.setItem('cosmatic-theme'");
    expect(s).toContain('prefers-color-scheme: dark');
    expect(s).toContain('document.documentElement.dataset.theme = theme');
    expect(s).toContain('aria-pressed={dark}');
  });
  it('index.html applies theme before first paint', () => {
    const html = read('../../index.html');
    expect(html).toContain('cosmatic-theme');
    expect(html).toContain('dataset.theme');
  });
  it('dark palette overrides tokens, light contrast is AA', () => {
    const css = read('../index.css');
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toContain('--color-muted: #5f554e');
    expect(css).toContain('--color-warning: #7a4b00');
    expect(css).toContain(':focus-visible');
  });
  it('toggle is wired in header, sidebar, account and storefront', () => {
    for (const f of ['../pages/ShopLayout.jsx', '../pages/Account.jsx', '../pages/Storefront.jsx',
      '../pages/Shops.jsx', '../pages/Platform.jsx']) {
      expect(read(f)).toContain('<HeaderControls');
    }
  });
  it('header controls are one aligned 44px group pinned top-right on auth pages', () => {
    const theme = read('./theme.jsx');
    expect(theme).toContain('export function HeaderControls');
    expect(theme).toContain('inline-flex shrink-0 items-center gap-1.5');
    expect(theme).toContain('fixed right-4 top-4 z-30');
    expect(theme).toContain('h-11 w-11 shrink-0 items-center justify-center rounded-full');
    const i18n = read('./i18n.jsx');
    expect(i18n).toContain('inline-flex h-11 shrink-0 items-center gap-0.5 rounded-full border border-line bg-surface p-0.5');
    expect(i18n).toContain('IconGlobe className="ml-1.5 hidden h-4 w-4');
    expect(i18n).not.toContain('h-10 items-center whitespace-nowrap');
    for (const f of ['../pages/Login.jsx', '../pages/Members.jsx', '../pages/Storefront.jsx']) {
      expect(read(f)).toContain('<HeaderControls corner />');
    }
  });
});

describe('avatar menu (audit U4)', () => {
  it('avatar is a button opening account/switch/language/theme/logout', () => {
    const s = read('../pages/ShopLayout.jsx');
    expect(s).toContain('function AvatarMenu');
    expect(s).toContain('aria-haspopup="menu"');
    expect(s).toContain("t('ဆိုင်ပြောင်းမယ်')");
    expect(s).toContain('await signOut()');
    expect(s).toContain("api.get('/shops')");
  });
  it('no h-9 button overrides remain', () => {
    for (const f of ['../pages/ShopProductItem.jsx', '../pages/Storefront.jsx']) {
      expect(read(f)).not.toContain('h-9 min-h-9');
    }
  });
  it('KPI grids use the shared KpiGrid (Customers gains lg)', () => {
    expect(read('../components/ui.jsx')).toContain('export function KpiGrid');
    expect(read('../pages/Customers.jsx')).toContain('sm:grid-cols-2'); // v3 kpi-row
    expect(read('../pages/Orders.jsx')).not.toContain('grid-cols-3');
  });
});
