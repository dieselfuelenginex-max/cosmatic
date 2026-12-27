import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createEmailService, createDevMailSink } from '../src/auth/email-service.js';
import { RATE_LIMIT_POLICIES } from '../src/auth/rate-limit.js';
import { sha256Hex } from '../src/auth/session.js';
import { serializeImage } from '../src/services/catalog-images.js';
import {
  getSlipStorage,
  isSlipStorageMisconfigured,
  slipStorageConfig,
} from '../src/storage/slip-storage.js';
import { applyMigrations, pglitePool } from './helpers/auth.js';

/**
 * DeepSeek audit 2026-12-25 P1 fixes:
 *  1. slip storage fail-closed (distinct private R2_SLIP_BUCKET)
 *  2. login email-only rate-limit bucket + success clears buckets
 *  3. acceptInvite platform-flag narrowing (covered end-to-end by
 *     members-platform.test.js accept flow; downgrade helper is
 *     exercised there under real RLS)
 *  4. shop image API never exposes objectKey (serializeImage
 *     default; platform kind opt-in is in catalog-images service)
 */

const R2_BASE = {
  R2_ACCOUNT_ID: 'test-account',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_BUCKET: 'cosmatic-images',
  R2_PUBLIC_BASE_URL: 'https://images.example.com',
};
const SLIP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const SHOP_ID = '00000000-0000-4000-8000-000000000001';

describe('P1-1 slip storage fail-closed', () => {
  it('no R2_SLIP_BUCKET -> no R2 slip config (never public bucket)', () => {
    expect(slipStorageConfig(R2_BASE)).toBeNull();
    expect(isSlipStorageMisconfigured(R2_BASE)).toBe(true);
  });

  it('R2_SLIP_BUCKET equal to image bucket -> rejected', () => {
    const env = { ...R2_BASE, R2_SLIP_BUCKET: 'cosmatic-images' };
    expect(slipStorageConfig(env)).toBeNull();
    expect(isSlipStorageMisconfigured(env)).toBe(true);
  });

  it('distinct private slip bucket -> configured with that bucket', () => {
    const env = { ...R2_BASE, R2_SLIP_BUCKET: 'cosmatic-slips' };
    expect(slipStorageConfig(env)?.bucket).toBe('cosmatic-slips');
    expect(isSlipStorageMisconfigured(env)).toBe(false);
    expect(getSlipStorage(env, async () => ({ ok: true })).name).toBe('r2-private');
  });

  it('production + partial R2 -> store() 503, nothing uploaded', async () => {
    let fetched = false;
    const storage = getSlipStorage(
      { ...R2_BASE, NODE_ENV: 'production' },
      async () => { fetched = true; return { ok: true }; },
    );
    expect(storage.name).toBe('unconfigured');
    await expect(storage.store({ shopId: SHOP_ID, dataUrl: SLIP }))
      .rejects.toMatchObject({ code: 'STORAGE_NOT_CONFIGURED' });
    expect(fetched).toBe(false);
    expect(storage.signedGetUrl(`private/payment-slips/${SHOP_ID}/x.png`)).toBeNull();
  });

  it('no R2 at all -> inline fallback unchanged (dev/no-storage mode)', async () => {
    const storage = getSlipStorage({ NODE_ENV: 'production' });
    expect(storage.name).not.toBe('unconfigured');
    const stored = await storage.store({ shopId: SHOP_ID, dataUrl: SLIP });
    expect(stored.inlineDataUrl).toBe(SLIP);
  });
});

describe('P1-4 image serialization hides objectKey by default', () => {
  const row = {
    id: 'img-1', url: 'https://images.example.com/x.png',
    object_key: 'shops/a/products/b/img-1.png', alt_text: null,
    display_order: 0, is_primary: true, width: 10, height: 10,
    content_type: 'image/png', byte_size: 123, status: 'published',
  };
  it('default (shop) serialization has no objectKey', () => {
    expect(serializeImage(row)).not.toHaveProperty('objectKey');
  });
  it('explicit opt-in (platform) still includes it', () => {
    expect(serializeImage(row, { includeObjectKey: true }).objectKey)
      .toBe(row.object_key);
  });
});

describe('P1-2 login email-only rate limit', () => {
  const PASSWORD = 'correct-horse-battery';
  let db;
  let app;
  let counter = 0;

  beforeAll(async () => {
    db = new PGlite();
    await applyMigrations(db);
    const sink = createDevMailSink({ logger: { info() {}, warn() {} } });
    app = createApp({
      pool: pglitePool(db),
      auth: {
        nodeEnv: 'test',
        emailService: createEmailService({
          nodeEnv: 'test', transport: sink,
          logger: { info() {}, warn() {} },
        }),
      },
    });
  });

  beforeEach(async () => {
    await db.exec('DELETE FROM rate_limit_buckets');
  });

  async function register() {
    counter += 1;
    const email = `p1-login-${counter}@example.com`;
    await request(app).post('/auth/register')
      .set('Origin', 'http://localhost:5173')
      .send({ email, password: PASSWORD, displayName: 'P1' })
      .expect(201);
    await db.exec('DELETE FROM rate_limit_buckets');
    return email;
  }

  async function seedBucket(scope, identifier, hitCount) {
    const policy = RATE_LIMIT_POLICIES[scope];
    const windowMs = policy.windowSeconds * 1000;
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    await db.query(
      `INSERT INTO rate_limit_buckets (bucket_key, window_start, hit_count, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [
        sha256Hex(`${scope}:${identifier}`),
        windowStart.toISOString(),
        hitCount,
        new Date(windowStart.getTime() + windowMs).toISOString(),
      ],
    );
  }

  it('policy: loginEmail 20/15min alongside login 10/15min', () => {
    expect(RATE_LIMIT_POLICIES.login).toEqual({ limit: 10, windowSeconds: 900 });
    expect(RATE_LIMIT_POLICIES.loginEmail).toEqual({ limit: 20, windowSeconds: 900 });
  });

  it('email bucket at limit blocks login from a fresh IP', async () => {
    const email = await register();
    await seedBucket('loginEmail', email, 20);
    await request(app).post('/auth/login')
      .set('X-Forwarded-For', '203.0.113.99')
      .send({ email, password: PASSWORD })
      .expect(429);
  });

  it('successful login clears both buckets', async () => {
    const email = await register();
    await seedBucket('loginEmail', email, 5);
    await request(app).post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const { rows } = await db.query('SELECT count(*)::int AS n FROM rate_limit_buckets');
    expect(rows[0].n).toBe(0);
  });
});
