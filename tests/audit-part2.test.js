/**
 * Audit Part 2 regression tests: security headers (BE-27),
 * reservation-expiry scheduler (BE-10), migration ledger (BE-11),
 * .env.example sync (BE-17/FE-13). Local only; no production DB.
 */
import { readFile, readdir } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';
import {
  clampBatch,
  clampIntervalMs,
  schedulerEnabled,
  startReservationExpiryScheduler,
} from '../src/jobs/reservation-expiry.js';
import {
  applyMigrations,
  checksum,
  planMigrations,
} from '../scripts/migrate-ledger.js';

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

describe('security headers', () => {
  it('sets nosniff/frame/referrer/permissions, no HSTS outside production', async () => {
    await withServer(createApp(), async (base) => {
      const res = await fetch(`${base}/health`);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('permissions-policy')).toContain('camera=()');
      expect(res.headers.get('strict-transport-security')).toBeNull();
      expect(res.headers.get('x-powered-by')).toBeNull();
    });
  });

  it('production: HSTS on, auth surface is no-store (even on 401)', async () => {
    const app = createApp({ auth: { nodeEnv: 'production' } });
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/auth/me`);
      expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    });
  });
});

describe('reservation-expiry scheduler', () => {
  it('env gate: default on in production only, explicit override wins', () => {
    expect(schedulerEnabled({ NODE_ENV: 'production' })).toBe(true);
    expect(schedulerEnabled({ NODE_ENV: 'development' })).toBe(false);
    expect(schedulerEnabled({ NODE_ENV: 'production', RESERVATION_EXPIRY_SCHEDULER_ENABLED: 'false' })).toBe(false);
    expect(schedulerEnabled({ NODE_ENV: 'test', RESERVATION_EXPIRY_SCHEDULER_ENABLED: 'true' })).toBe(true);
  });

  it('clamps interval and batch', () => {
    expect(clampIntervalMs(undefined)).toBe(15 * 60 * 1000);
    expect(clampIntervalMs(1000)).toBe(60 * 1000);
    expect(clampBatch(99999)).toBe(500);
    expect(clampBatch(0)).toBe(100);
  });

  it('disabled / no pool returns null and sets no timer', () => {
    const setIntervalImpl = vi.fn();
    const logger = { log: vi.fn(), warn: vi.fn() };
    expect(startReservationExpiryScheduler({ pool: {}, env: { NODE_ENV: 'test' }, logger, setIntervalImpl })).toBeNull();
    expect(startReservationExpiryScheduler({ pool: null, env: { NODE_ENV: 'production' }, logger, setIntervalImpl })).toBeNull();
    expect(setIntervalImpl).not.toHaveBeenCalled();
  });

  it('tick sweeps once, unrefs timer, overlap-guards and survives errors', async () => {
    let tickFn;
    const timer = { unref: vi.fn() };
    const setIntervalImpl = (fn) => { tickFn = fn; return timer; };
    let release;
    const sweepImpl = vi.fn(() => new Promise((r) => { release = r; }));
    const logger = { log: vi.fn(), warn: vi.fn() };
    const handle = startReservationExpiryScheduler({
      pool: {}, env: { NODE_ENV: 'production' }, logger, setIntervalImpl, sweepImpl,
    });
    expect(timer.unref).toHaveBeenCalled();
    const first = tickFn();
    const second = tickFn(); // overlap: must not start a second sweep
    release({ count: 2 });
    await Promise.all([first, second]);
    expect(sweepImpl).toHaveBeenCalledTimes(1);
    expect(sweepImpl).toHaveBeenCalledWith({}, { batch: 100 });

    sweepImpl.mockRejectedValueOnce(new Error('db down'));
    await tickFn(); // must not throw
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('db down'));
    handle.stop();
  });
});

describe('migration ledger', () => {
  const files = [
    { name: '0001_a.sql', sql: 'CREATE TABLE a (id int);' },
    { name: '0002_b.sql', sql: 'CREATE TABLE b (id int);' },
  ];

  it('plan: pending, mismatch and unknown-applied detection', () => {
    const plan = planMigrations(
      files.map((f) => ({ ...f, checksum: checksum(f.sql) })),
      [
        { name: '0001_a.sql', checksum: 'f'.repeat(64) },
        { name: '0009_gone.sql', checksum: 'e'.repeat(64) },
      ],
    );
    expect(plan.pending.map((f) => f.name)).toEqual(['0002_b.sql']);
    expect(plan.mismatches).toEqual(['0001_a.sql']);
    expect(plan.unknownApplied).toEqual(['0009_gone.sql']);
  });

  it('applies pending once, records checksums, re-run is a no-op', async () => {
    const db = new PGlite();
    const io = { query: (s, p) => db.query(s, p), exec: (s) => db.exec(s) };
    const logger = { log: vi.fn() };
    const first = await applyMigrations({ ...io, files, logger });
    expect(first.applied).toEqual(['0001_a.sql', '0002_b.sql']);
    const { rows } = await db.query('SELECT name, checksum, applied_at FROM schema_migrations ORDER BY name');
    expect(rows).toHaveLength(2);
    expect(rows[0].checksum).toBe(checksum(files[0].sql));
    expect(rows[0].applied_at).toBeTruthy();
    const second = await applyMigrations({ ...io, files, logger });
    expect(second.applied).toEqual([]);
  });

  it('refuses when an applied file was edited', async () => {
    const db = new PGlite();
    const io = { query: (s, p) => db.query(s, p), exec: (s) => db.exec(s) };
    await applyMigrations({ ...io, files, logger: { log: vi.fn() } });
    const edited = [{ ...files[0], sql: 'CREATE TABLE a (id int, x int);' }, files[1]];
    await expect(applyMigrations({ ...io, files: edited, logger: { log: vi.fn() } }))
      .rejects.toThrow(/checksum mismatch/);
  });

  it('non-empty DB + empty ledger refuses; explicit baseline records without executing', async () => {
    const db = new PGlite();
    await db.exec('CREATE TABLE a (id int);'); // as if applied by hand
    const io = { query: (s, p) => db.query(s, p), exec: (s) => db.exec(s) };
    await expect(applyMigrations({ ...io, files, logger: { log: vi.fn() } }))
      .rejects.toThrow(/baseline-through/);
    const base = await applyMigrations({ ...io, files, baselineThrough: '0001', logger: { log: vi.fn() } });
    expect(base.baselined).toEqual(['0001_a.sql']);
    const rest = await applyMigrations({ ...io, files, logger: { log: vi.fn() } });
    expect(rest.applied).toEqual(['0002_b.sql']);
  });

  it('0019 ledger migration is additive and idempotent on a fresh DB with roles', async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE ROLE cosmatic_app NOLOGIN NOBYPASSRLS;
      CREATE ROLE cosmatic_migrator NOLOGIN NOBYPASSRLS;
      CREATE ROLE cosmatic_readonly NOLOGIN NOBYPASSRLS;`);
    const sql = await readFile(new URL('../migrations/0019_migration_ledger.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql); // second run must not fail
    const { rows } = await db.query(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'schema_migrations'`,
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });
});

describe('.env.example sync', () => {
  it('documents every env var read in src/ and scripts/', async () => {
    const example = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
    const documented = new Set(
      [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]),
    );
    const used = new Set();
    for (const dir of ['../src', '../scripts']) {
      const walk = async (url) => {
        for (const entry of await readdir(url, { withFileTypes: true })) {
          const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, url);
          if (entry.isDirectory()) await walk(child);
          else if (entry.name.endsWith('.js')) {
            const text = await readFile(child, 'utf8');
            for (const m of text.matchAll(/(?:process\.env|\benv)\.([A-Z][A-Z0-9_]+)/g)) {
              used.add(m[1]);
            }
            // Vars read via destructuring/defaults (storage, totp).
            for (const m of text.matchAll(/\b(R2_[A-Z_]+|MFA_ENCRYPTION_KEY|KEEPALIVE_[A-Z_]+)\b/g)) {
              used.add(m[1]);
            }
          }
        }
      };
      await walk(new URL(`${dir}/`, import.meta.url));
    }
    // Known non-env identifiers matching the prefixes above.
    for (const noise of ['AI_UNAVAILABLE', 'DATABASE_URLS']) used.delete(noise);
    const missing = [...used].filter((v) => !documented.has(v));
    expect(missing).toEqual([]);
  });
});
