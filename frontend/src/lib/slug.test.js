import { describe, expect, it } from 'vitest';
import { fallbackSlug, isValidSlug, slugForName, slugify } from './slug.js';

describe('shop slug', () => {
  it('slugifies English names as before', () => {
    expect(slugify('My Beauty Shop')).toBe('my-beauty-shop');
    expect(slugForName('My Beauty Shop')).toBe('my-beauty-shop');
  });

  it('falls back to a generated slug for Burmese-only names', () => {
    expect(slugify('အလှဆိုင်')).toBe('');
    const slug = slugForName('အလှဆိုင်');
    expect(slug).toMatch(/^shop-[a-z0-9]{6}$/);
    expect(isValidSlug(slug)).toBe(true);
  });

  it('keeps the generated fallback stable while typing', () => {
    const first = slugForName('အ', '');
    expect(slugForName('အလှ', first)).toBe(first);
    expect(slugForName('အလှဆိုင်', first)).toBe(first);
  });

  it('uses the name again once it contains Latin letters', () => {
    expect(slugForName('အလှ Beauty', 'shop-abc123')).toBe('beauty');
  });

  it('fallbackSlug always matches the backend pattern', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(isValidSlug(fallbackSlug())).toBe(true);
    }
    expect(fallbackSlug(() => 0)).toBe('shop-000000');
  });
});
