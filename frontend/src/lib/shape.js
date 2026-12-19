// Tolerant readers for API payloads: backend rows mix snake_case
// (DB columns) and camelCase (service DTOs) depending on endpoint.
// Pages use these instead of assuming one exact shape, and render
// loading/empty/error states when a field is absent — never fake data.

/** data[key] / data.items / data itself -> array (else []). */
export function asList(data, ...keys) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key];
  }
  if (Array.isArray(data.items)) return data.items;
  return [];
}

/** First defined, non-empty value among obj[key] for keys. */
export function pick(obj, ...keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
  }
  return undefined;
}

/** Minor-unit amount from any of the usual field spellings. */
export function pickMinor(obj, ...keys) {
  const value = pick(obj, ...keys);
  return typeof value === 'number' ? value : undefined;
}

export function fmtDate(value, lang) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'my-MM');
}

export function fmtDateTime(value, lang) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(lang === 'en' ? 'en-GB' : 'my-MM');
}
