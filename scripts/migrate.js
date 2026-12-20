#!/usr/bin/env node
/** DEPRECATED (BE-11): prefer scripts/migrate-ledger.js — this
 *  script has no ledger/checksum/incremental apply. Kept for
 *  fresh-empty-database bootstrap reference only. */
/** Apply migrations/*.sql in order via DATABASE_MIGRATION_URL (direct).
 *  Idempotent guard: refuses if public tables already exist (use --force
 *  only for a known-empty database). Never prints the connection string. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// minimal .env loader (no dependency)
try {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch {}
const url = process.env.DATABASE_MIGRATION_URL;
if (!url) { console.error('DATABASE_MIGRATION_URL not set'); process.exit(1); }

const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows: existing } = await client.query(
  `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'`);
console.log('existing public tables:', existing[0].n);
if (existing[0].n > 0 && !process.argv.includes('--force')) {
  console.error('Database not empty — refusing. Inspect first.');
  await client.end(); process.exit(2);
}
const files = readdirSync(join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort();
for (const f of files) {
  const sql = readFileSync(join(root, 'migrations', f), 'utf8');
  await client.query('BEGIN');
  try { await client.query(sql); await client.query('COMMIT'); console.log('applied', f); }
  catch (e) { await client.query('ROLLBACK'); console.error('FAILED', f, e.message); process.exit(3); }
}
// let the connecting owner SET ROLE to the app role at runtime
await client.query('GRANT cosmatic_app TO CURRENT_USER');
const { rows } = await client.query(
  `SELECT count(*)::int AS tables,
          (SELECT count(*) FROM currencies)::int AS currencies,
          (SELECT count(*) FROM subscription_plans)::int AS plans
   FROM pg_tables WHERE schemaname='public'`);
console.log('result:', rows[0]);
await client.end();
