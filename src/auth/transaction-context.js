/**
 * Transaction context for trusted auth/platform work, with the
 * P0 RLS-retry fix (brief §7): EVERY transaction — including one
 * restarted after a ROLLBACK — re-establishes the complete context
 * (restricted role + transaction-local settings) through the single
 * establishContext() helper, so a retry can never run queries under
 * the pool owner's broader, RLS-bypassing role.
 *
 * Semantics mirror src/db/tenant-context.js (used by tenant routes):
 * BEGIN -> SET LOCAL ROLE cosmatic_app -> set_config app.shop_id /
 * app.user_id / app.is_platform_admin (transaction-local) -> fn ->
 * COMMIT. SET LOCAL state dies at COMMIT/ROLLBACK, which is exactly
 * why re-establishing after a rollback is mandatory.
 */

export async function establishContext(client, context = {}) {
  const { shopId = null, userId = null, isPlatformAdmin = false } = context;
  await client.query('SET LOCAL ROLE cosmatic_app');
  await client.query(
    `SELECT set_config('app.shop_id', $1, true),
            set_config('app.user_id', $2, true),
            set_config('app.is_platform_admin', $3, true)`,
    [shopId ?? '', userId ?? '', isPlatformAdmin ? 'true' : 'false'],
  );
}

export async function withAuthContext(pool, context, fn, options = {}) {
  const client = await pool.connect();
  try {
    for (let attempt = 0; ; attempt += 1) {
      await client.query('BEGIN');
      try {
        await establishContext(client, context);
        const result = await fn(client, attempt);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        const retryable =
          options.retryOnUniqueConflict && err?.code === '23505' && attempt === 0;
        if (!retryable) throw err;
        // Loop: fresh BEGIN + establishContext() re-applies the
        // restricted role and settings lost by the ROLLBACK.
      }
    }
  } finally {
    client.release();
  }
}

/** Platform context: narrow identity/session/token operations only. */
export function withPlatformContext(pool, fn, options) {
  return withAuthContext(pool, { isPlatformAdmin: true }, fn, options);
}
