/**
 * Transaction-local RLS context (DATABASE-SECURITY.md §5.1).
 *
 * Every tenant-scoped unit of work must run inside ONE transaction on
 * ONE connection, with app.shop_id / app.user_id /
 * app.is_platform_admin set via set_config(..., true) so the context
 * disappears at transaction end and cannot leak through a pool.
 *
 * shopId/userId must come from verified membership/session state,
 * never directly from client input.
 */
export async function withTenantContext(pool, context, fn) {
  const { shopId = null, userId = null, isPlatformAdmin = false } = context ?? {};
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Drop to the NOBYPASSRLS app role for this transaction only, so RLS
    // applies even when the pool connects as the database owner
    // (e.g. Neon neondb_owner). SET LOCAL reverts at COMMIT/ROLLBACK.
    await client.query('SET LOCAL ROLE cosmatic_app');
    await client.query(
      `SELECT set_config('app.shop_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.is_platform_admin', $3, true)`,
      [shopId ?? '', userId ?? '', isPlatformAdmin ? 'true' : 'false'],
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Drop platform-admin RLS bypass mid-transaction and continue as
 * a tenant-scoped context for a shop whose identity has already
 * been verified server-side (e.g. acceptInvite: platform flag is
 * used only for the token-hash invite lookup, then all writes run
 * under tenant RLS — audit P1-3). set_config(..., true) is
 * transaction-local, so re-setting it affects only subsequent
 * statements in this transaction and cannot leak via the pool.
 * shopId must come from a verified DB row, never client input.
 */
export async function downgradeToTenantContext(client, { shopId, userId = null }) {
  await client.query(
    `SELECT set_config('app.shop_id', $1, true),
            set_config('app.user_id', $2, true),
            set_config('app.is_platform_admin', 'false', true)`,
    [shopId, userId ?? ''],
  );
}
