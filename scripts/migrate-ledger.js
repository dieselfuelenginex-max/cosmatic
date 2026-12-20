#!/usr/bin/env node
/**
 * Migration ledger runner (audit BE-11).
 *
 * Applies only pending migrations/*.sql, in filename order, each
 * in its own transaction together with its schema_migrations row
 * (name + SHA-256 checksum + applied_at). An advisory lock
 * serializes concurrent runners. Already-applied files whose
 * checksum changed, and ledger rows with no matching file, abort
 * the run before anything is applied.
 *
 * Existing production DB (0001-0018 applied by hand, empty ledger):
 *   node scripts/migrate-ledger.js --baseline-through=0018
 * records 0001..0018 as applied WITHOUT executing them, then a
 * plain run applies 0019+. Baseline is explicit-only: a non-empty
 * database with an empty ledger is refused otherwise, so pending
 * migrations can never be silently skipped or re-applied.
 *
 * Uses DATABASE_MIGRATION_URL. Never prints the connection string.
 * DO NOT run against production without owner approval.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LEDGER_LOCK_KEY = 727001;

export function checksum(sql) {
  return createHash('sha256').update(sql).digest('hex');
}

/** Pure planning: files [{name, checksum}], applied [{name, checksum}]. */
export function planMigrations(files, applied) {
  const appliedByName = new Map(applied.map((r) => [r.name, r.checksum]));
  const fileNames = new Set(files.map((f) => f.name));
  const mismatches = files
    .filter((f) => appliedByName.has(f.name) && appliedByName.get(f.name) !== f.checksum)
    .map((f) => f.name);
  const unknownApplied = applied.filter((r) => !fileNames.has(r.name)).map((r) => r.name);
  const pending = files.filter((f) => !appliedByName.has(f.name));
  return { pending, mismatches, unknownApplied };
}

const BOOTSTRAP = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

/**
 * query(sql, params) -> {rows}; exec(sql) for multi-statement SQL
 * (defaults to query). files: [{name, sql}] sorted by name.
 * baselineThrough: record files with name <= `${baselineThrough}...`
 * prefix as applied without executing (explicit operator action).
 */
export async function applyMigrations({ query, exec, files, baselineThrough = null, logger = console }) {
  const run = exec ?? ((sql) => query(sql, []));
  await query(`SELECT pg_advisory_lock($1)`, [LEDGER_LOCK_KEY]);
  try {
    // Ledger RLS policy (0019) is platform-only; migration session
    // declares platform context so ledger reads/writes pass FORCE RLS.
    await query(`SELECT set_config('app.is_platform_admin', 'true', false)`, []);
    await run(BOOTSTRAP);
    const { rows: applied } = await query(
      `SELECT name, checksum FROM schema_migrations ORDER BY name`, [],
    );
    const withChecksums = files.map((f) => ({ ...f, checksum: checksum(f.sql) }));
    const plan = planMigrations(withChecksums, applied);
    if (plan.mismatches.length > 0) {
      throw new Error(`checksum mismatch for applied migration(s): ${plan.mismatches.join(', ')} — applied files must never be edited`);
    }
    if (plan.unknownApplied.length > 0) {
      throw new Error(`ledger rows with no migration file: ${plan.unknownApplied.join(', ')}`);
    }

    if (baselineThrough) {
      const toBaseline = plan.pending.filter((f) => f.name <= `${baselineThrough}\uffff`);
      for (const f of toBaseline) {
        await query(
          `INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)`,
          [f.name, f.checksum],
        );
        logger.log('baselined (not executed)', f.name);
      }
      return { baselined: toBaseline.map((f) => f.name), applied: [] };
    }

    if (applied.length === 0 && plan.pending.length > 0) {
      const { rows } = await query(
        `SELECT count(*)::int AS n FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`, [],
      );
      if (rows[0].n > 0) {
        throw new Error(
          'database is not empty but the migration ledger is empty — ' +
          'refusing to re-apply. If these migrations were already applied ' +
          'by hand, run once with --baseline-through=<last applied prefix>.',
        );
      }
    }

    const done = [];
    for (const f of plan.pending) {
      await run('BEGIN');
      try {
        await run(f.sql);
        await query(
          `INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)`,
          [f.name, f.checksum],
        );
        await run('COMMIT');
      } catch (err) {
        await run('ROLLBACK').catch(() => {});
        throw new Error(`migration ${f.name} failed: ${err.message}`);
      }
      logger.log('applied', f.name);
      done.push(f.name);
    }
    return { baselined: [], applied: done };
  } finally {
    await query(`SELECT pg_advisory_unlock($1)`, [LEDGER_LOCK_KEY]).catch(() => {});
  }
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {}
  const url = process.env.DATABASE_MIGRATION_URL;
  if (!url) { console.error('DATABASE_MIGRATION_URL not set'); process.exit(1); }
  const baselineArg = process.argv.find((a) => a.startsWith('--baseline-through='));
  const baselineThrough = baselineArg ? baselineArg.split('=')[1] : null;

  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const files = readdirSync(join(root, 'migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((name) => ({ name, sql: readFileSync(join(root, 'migrations', name), 'utf8') }));
    const result = await applyMigrations({
      query: (sql, params) => client.query(sql, params),
      exec: (sql) => client.query(sql),
      files,
      baselineThrough,
    });
    console.log('result:', result);
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err.message); process.exit(3); });
}
