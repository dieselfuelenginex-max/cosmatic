// Money is integer minor units in the API (MMK exponent 2, JPY 0 —
// matches the currencies seed in migration 0001).
export const CURRENCY_EXPONENTS = { MMK: 2, USD: 2, THB: 2, SGD: 2, JPY: 0 };
export const CURRENCIES = Object.keys(CURRENCY_EXPONENTS);

export function exponentOf(currencyCode) {
  return CURRENCY_EXPONENTS[currencyCode] ?? 2;
}

/** 1500000 minor MMK -> "15,000 MMK"; 15050 -> "150.50 MMK" */
export function formatMinor(minor, currencyCode = 'MMK') {
  if (minor === null || minor === undefined) return '—';
  const exp = exponentOf(currencyCode);
  const major = minor / 10 ** exp;
  const text = major.toLocaleString('en-US', {
    minimumFractionDigits: exp > 0 && minor % 10 ** exp !== 0 ? exp : 0,
    maximumFractionDigits: exp,
  });
  return `${text} ${currencyCode}`;
}

/** Minor units -> editable major string, e.g. 1500000 -> "15000" */
export function minorToMajorInput(minor, currencyCode = 'MMK') {
  if (minor === null || minor === undefined) return '';
  const exp = exponentOf(currencyCode);
  return String(minor / 10 ** exp);
}

/**
 * Parse a user-typed major amount ("15000", "150.50") to integer
 * minor units. Returns null when invalid (empty, negative, too many
 * decimals for the currency, non-numeric).
 */
export function parseMajorToMinor(input, currencyCode = 'MMK') {
  if (typeof input !== 'string') input = String(input ?? '');
  const text = input.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const exp = exponentOf(currencyCode);
  const [whole, frac = ''] = text.split('.');
  if (frac.length > exp) return null;
  const minor = Number(whole) * 10 ** exp + Number(frac.padEnd(exp, '0') || 0);
  return Number.isSafeInteger(minor) ? minor : null;
}
