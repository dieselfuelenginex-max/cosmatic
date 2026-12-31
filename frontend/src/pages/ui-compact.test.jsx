import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('compact mobile UI (2027-01-01 screenshots)', () => {
  it('storefront header: 44px controls, eyebrow/tagline hidden on mobile, name truncates', () => {
    const s = read('./Storefront.jsx');
    expect(s).toContain('min-h-[60px]');
    expect(s).toContain('hidden items-center gap-1.5'); // GLOVERA eyebrow sm+
    expect(s).toContain('truncate text-lg font-extrabold'); // shop name mobile
    expect(s).toContain('h-11 w-11 shrink-0'); // cart 44px
    expect(s).not.toContain('flex min-h-[72px] max-w-6xl');
    const lang = read('../lib/i18n.jsx');
    expect(lang).toContain('inline-flex h-11 shrink-0'); // LangToggle 44px
    const theme = read('../lib/theme.jsx');
    expect(theme).toContain('inline-flex h-11 w-11 shrink-0'); // ThemeToggle
  });
  it('buttons: 44px, 14px text, compact leading for Burmese glyphs', () => {
    const ui = read('../components/ui.jsx');
    expect(ui).toContain('h-11 min-h-11');
    expect(ui).toContain('px-4 text-sm font-bold leading-[1.35]');
    const css = read('../index.css');
    expect(css).toContain('button { line-height: 1.35; }');
    expect(css).toContain('Noto Sans Myanmar');
  });
  it('order detail + card have order-ID copy icon with feedback', () => {
    const s = read('./Orders.jsx');
    expect(s).toContain('OrderIdCopy');
    expect(s).toContain('navigator.clipboard.writeText(orderNumber)');
    expect(s).toContain("t('ကူးပြီးပြီ')");
    expect(s).toContain('<OrderIdCopy orderNumber={order.order_number}');
    expect(s).toContain('<OrderIdCopy orderNumber={o.order_number}');
  });
  it('order search fetches across all statuses, not just active tab', () => {
    const s = read('./Orders.jsx');
    expect(s).toContain('if (status && !searching) qs.set');
    expect(s).toContain("value={searching ? '' : status}");
  });
});
