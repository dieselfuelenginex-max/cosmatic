#!/usr/bin/env node
/** DEPRECATED (BE-11): prefer scripts/migrate-ledger.js — this
 *  script has no ledger/checksum/incremental apply. Kept for
 *  fresh-empty-database bootstrap reference only. */
/** Apply migrations to Neon over its HTTPS SQL endpoint (for networks
 *  where direct 5432 is unavailable). Each file = one batch transaction.
 *  Splits statements respecting 'strings', -- comments and $tag$ bodies.
 *  Never prints the connection string. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch {}
const url = process.env.DATABASE_MIGRATION_URL;
if (!url) { console.error('DATABASE_MIGRATION_URL not set'); process.exit(1); }
const host = new URL(url).host;

async function sql(body) {
  const res = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': url, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code) throw new Error(data.message ?? `HTTP ${res.status}`);
  return data;
}
const query = (q, params = []) => sql({ query: q, params });

export function splitSql(text) {
  const out = []; let cur = ''; let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    if (rest.startsWith('--')) { const e = text.indexOf('\n', i); const end = e === -1 ? text.length : e; cur += text.slice(i, end); i = end; continue; }
    if (rest.startsWith('/*')) { const e = text.indexOf('*/', i); const end = e === -1 ? text.length : e + 2; cur += text.slice(i, end); i = end; continue; }
    if (text[i] === "'") { let j = i + 1; while (j < text.length) { if (text[j] === "'") { if (text[j+1] === "'") { j += 2; continue; } j++; break; } j++; } cur += text.slice(i, j); i = j; continue; }
    const dollar = rest.match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
    if (dollar) { const tag = dollar[0]; const e = text.indexOf(tag, i + tag.length); const end = e === -1 ? text.length : e + tag.length; cur += text.slice(i, end); i = end; continue; }
    if (text[i] === ';') { cur += ';'; if (cur.replace(/--.*$/gm, '').trim() !== ';') out.push(cur.trim()); cur = ''; i++; continue; }
    cur += text[i]; i++;
  }
  if (cur.replace(/--.*$/gm, '').trim()) out.push(cur.trim());
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const existing = await query(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'`);
  console.log('existing public tables:', existing.rows[0].n);
  if (existing.rows[0].n > 0 && !process.argv.includes('--force')) {
    console.error('Database not empty — refusing.'); process.exit(2);
  }
  const files = readdirSync(join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort();
  for (const f of files) {
    const stmts = splitSql(readFileSync(join(root, 'migrations', f), 'utf8'));
    try {
      await sql({ queries: stmts.map(q => ({ query: q, params: [] })) });
      console.log('applied', f, `(${stmts.length} statements)`);
    } catch (e) { console.error('FAILED', f, e.message); process.exit(3); }
  }
  await query('GRANT cosmatic_app TO CURRENT_USER');
  const r = await query(`SELECT (SELECT count(*) FROM pg_tables WHERE schemaname='public')::int AS tables,
    (SELECT count(*) FROM currencies)::int AS currencies,
    (SELECT count(*) FROM subscription_plans)::int AS plans`);
  console.log('result:', r.rows[0]);
}
