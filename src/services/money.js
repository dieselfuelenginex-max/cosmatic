import { ServiceError } from './errors.js';

/**
 * Money / integer safety (spec §4.3, hardening brief §7 P1).
 *
 * Money is integer minor units stored in PostgreSQL BIGINT. The pg
 * driver returns BIGINT as a string; converting with Number() is
 * only safe inside ±Number.MAX_SAFE_INTEGER. Every BIGINT ->
 * Number conversion in the hardening-owned services goes through
 * toSafeInt(), and every multiplication/addition that produces a
 * money amount goes through mulMinor()/addMinor(), which compute
 * in BigInt and reject results outside the safe range instead of
 * silently rounding. API serialization stays JSON numbers, which
 * is exact precisely because unsafe values can never reach it.
 */

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

function overflow(field) {
  return new ServiceError(
    'VALIDATION',
    `${field} exceeds the safe integer range`,
  );
}

/**
 * Convert a PostgreSQL BIGINT (string), JS number, or BigInt to a
 * JS number, rejecting anything that is not an exactly
 * representable integer.
 */
export function toSafeInt(value, field = 'value') {
  let big;
  if (typeof value === 'bigint') {
    big = value;
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw overflow(field);
    return value;
  } else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    big = BigInt(value.trim());
  } else {
    throw new ServiceError('VALIDATION', `${field} must be an integer`);
  }
  if (big > MAX_SAFE || big < MIN_SAFE) throw overflow(field);
  return Number(big);
}

/** Money-named alias of toSafeInt for minor-unit amounts. */
export const toSafeMinor = (value, field = 'amountMinor') =>
  toSafeInt(value, field);

/** Assert a JS number is a safe integer (input boundary check). */
export function assertSafeInt(value, field = 'value') {
  if (!Number.isSafeInteger(value)) throw overflow(field);
  return value;
}

/** quantity * unitPriceMinor, exact; throws on overflow. */
export function mulMinor(quantity, unitPriceMinor, field = 'lineTotalMinor') {
  const result =
    BigInt(assertSafeInt(quantity, 'quantity')) *
    BigInt(assertSafeInt(unitPriceMinor, 'unitPriceMinor'));
  if (result > MAX_SAFE || result < MIN_SAFE) throw overflow(field);
  return Number(result);
}

/** a + b for minor units (b may be negative), exact. */
export function addMinor(a, b, field = 'amountMinor') {
  const result =
    BigInt(assertSafeInt(a, field)) + BigInt(assertSafeInt(b, field));
  if (result > MAX_SAFE || result < MIN_SAFE) throw overflow(field);
  return Number(result);
}

/** Sum a list of minor-unit amounts, exact; throws on overflow. */
export function sumMinor(values, field = 'amountMinor') {
  let total = 0n;
  for (const value of values) {
    total += BigInt(assertSafeInt(value, field));
    if (total > MAX_SAFE || total < MIN_SAFE) throw overflow(field);
  }
  return Number(total);
}
