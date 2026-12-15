// Shop slug helpers. Slugs must match the backend rule:
// lowercase kebab-case ([a-z0-9]+(-[a-z0-9]+)*), unique across shops.
// A Burmese-only shop name slugifies to '' — without a fallback the
// required slug field stays empty and shop creation silently does
// nothing, so fall back to a generated `shop-xxxxxx` slug the owner
// can still edit before submitting.

const FALLBACK_RE = /^shop-[a-z0-9]{6}$/;

export function slugify(name) {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function fallbackSlug(random = Math.random) {
  let suffix = '';
  while (suffix.length < 6) {
    suffix += Math.floor(random() * 36).toString(36);
  }
  return `shop-${suffix.slice(0, 6)}`;
}

// Slug to show while the owner types the shop name. Keeps an existing
// generated fallback stable across keystrokes instead of regenerating
// a new random suffix for every Burmese character typed.
export function slugForName(name, currentSlug = '', random = Math.random) {
  const fromName = slugify(name);
  if (fromName) return fromName;
  if (FALLBACK_RE.test(currentSlug)) return currentSlug;
  return fallbackSlug(random);
}

export function isValidSlug(slug) {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
}
