import { randomBytes } from 'node:crypto';

// ORD-YYYYMMDD-XXXXXX, X = random base32 (migration plan, approved).
// The (shop_id, order_number) unique constraint is authoritative;
// callers retry on conflict.
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateOrderNumber(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const bytes = randomBytes(6);
  let suffix = '';
  for (const b of bytes) suffix += BASE32[b % 32];
  return `ORD-${y}${m}${d}-${suffix}`;
}
