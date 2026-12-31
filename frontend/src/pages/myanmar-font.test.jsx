import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

describe('Myanmar font scale (lang=my only, EN unchanged)', () => {
  it('named sizes drop 1-2px via theme variables', () => {
    expect(css).toContain(':root[lang="my"] {');
    expect(css).toContain('--text-sm: 0.8125rem'); // 13px, was 14
    expect(css).toContain('--text-base: 0.9375rem'); // 15px, was 16
    expect(css).toContain('--text-meta: 0.75rem'); // 12px, was 13
    expect(css).toContain('--text-eyebrow: 0.625rem'); // 10px, was 11
    expect(css).toContain(':root[lang="my"] body { font-size: 15px;');
  });
  it('arbitrary px sizes shrink, responsive variants stay in their breakpoint', () => {
    expect(css).toContain(':root[lang="my"] .text-\\[13px\\] { font-size: 12px; }');
    expect(css).toContain(':root[lang="my"] .text-\\[21px\\] { font-size: 19px; }');
    expect(css).toContain('@media (min-width: 640px)');
    expect(css).toContain(':root[lang="my"] .sm\\:text-\\[28px\\] { font-size: 25px; }');
  });
  it('line-height keeps stacked Burmese marks unclipped, tracking normal', () => {
    expect(css).toContain(':root[lang="my"] button { line-height: 1.45; letter-spacing: 0; }');
    expect(css).toContain(':root[lang="my"] [class*="tracking-"] { letter-spacing: 0; }');
  });
  it('overflow guards: flex/grid children shrink, labels wrap, buttons capped', () => {
    expect(css).toContain(':root[lang="my"] .flex > *, :root[lang="my"] .grid > * { min-width: 0; }');
    expect(css).toContain('overflow-wrap: break-word;');
    expect(css).toContain(':root[lang="my"] td, :root[lang="my"] th { overflow-wrap: anywhere; }');
  });
  it('i18n sets document lang my/en so the scale actually applies', () => {
    const i18n = readFileSync(new URL('../lib/i18n.jsx', import.meta.url), 'utf8');
    expect(i18n).toContain("document.documentElement.lang = lang === 'en' ? 'en' : 'my';");
  });
});
