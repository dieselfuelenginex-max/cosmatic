import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
describe('GLOVERA v3 design system', () => {
  it('line-height 1.6 and 48px controls', () => {
    expect(read('../index.css')).toContain('line-height: 1.6');
    expect(read('./ui.jsx')).toContain('h-12 min-h-12');
  });
  it('summary panel, profile, plan card, bottom sheet exist', () => {
    const ui = read('./ui.jsx');
    for (const n of ['SummaryPanel', 'ProfileCard', 'PlanCard', 'BottomSheet']) {
      expect(ui).toContain(`export function ${n}`);
    }
  });
  it('dashboard uses summary panel, settings shows profile+plan', () => {
    const layout = read('../pages/ShopLayout.jsx');
    expect(layout).toContain('<SummaryPanel');
    expect(layout).toContain('<ProfileCard');
    expect(layout).toContain('<PlanCard');
  });
});
