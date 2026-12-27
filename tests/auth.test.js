import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createEmailService, createDevMailSink } from '../src/auth/email-service.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { sha256Hex } from '../src/auth/session.js';
import { withAuthContext } from '../src/auth/transaction-context.js';
import {
  applyMigrations,
  headersForRawToken,
  pglitePool,
  seedUserSession,
  sessionCookieFromResponse,
} from './helpers/auth.js';

const PASSWORD = 'correct-horse-battery';
let db;
let app;
let sink;
let counter = 0;

function uniqueEmail(label = 'user') {
  counter += 1;
  return `${label}-${counter}@example.com`;
}

async function register(email = uniqueEmail(), password = PASSWORD) {
  const res = await request(app)
    .post('/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password, displayName: 'Test User' })
    .expect(201);
  const cookie = sessionCookieFromResponse(res);
  return { res, email, cookie, headers: headersForRawToken(cookie.rawToken) };
}

function tokenFromMail(to, kind) {
  const mail = [...sink.outbox].reverse().find((m) => m.to === to);
  expect(mail, `mail to ${to}`).toBeTruthy();
  expect(mail.actionUrl).toContain(kind);
  return new URL(mail.actionUrl).searchParams.get('token');
}

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db);
  sink = createDevMailSink({ logger: { info() {}, warn() {} } });
  app = createApp({
    pool: pglitePool(db),
    auth: {
      nodeEnv: 'test',
      emailService: createEmailService({
        nodeEnv: 'test',
        transport: sink,
        logger: { info() {}, warn() {} },
      }),
    },
  });
});

beforeEach(async () => {
  // Rate-limit buckets are shared state; isolate tests from each
  // other (the rate-limit tests exercise the limiter explicitly).
  await db.exec('DELETE FROM rate_limit_buckets');
});

describe('password hashing', () => {
  it('hashes with argon2id (m=19456,t=2,p=1) and verifies', async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(PASSWORD, hash)).toBe(true);
    expect(await verifyPassword('wrong-password-123', hash)).toBe(false);
    expect(await verifyPassword(PASSWORD, 'not-a-hash')).toBe(false);
  });

  it('enforces the 12-128 policy', async () => {
    await expect(hashPassword('short')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(hashPassword('x'.repeat(129))).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('register / login / me / logout', () => {
  it('registers, sets HttpOnly Lax cookie in dev, stores only hashes', async () => {
    const email = uniqueEmail('reg');
    const { res, cookie, headers } = await register(email);
    expect(res.body.user).toMatchObject({
      email,
      displayName: 'Test User',
      emailVerified: false,
    });
    expect(res.body.user.id).toBeTruthy();
    expect(res.body.csrfToken).toBeTruthy();
    expect(cookie.header).toContain('HttpOnly');
    expect(cookie.header).toContain('SameSite=Lax');
    expect(cookie.header).not.toContain('Secure');
    expect(cookie.header).toContain('Path=/');

    const { rows } = await db.query(
      `SELECT password_hash FROM users WHERE email = $1`,
      [email],
    );
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain(PASSWORD);

    const { rows: sessions } = await db.query(
      `SELECT token_hash, csrf_token_hash FROM user_sessions WHERE user_id = $1`,
      [res.body.user.id],
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0].token_hash).toBe(sha256Hex(cookie.rawToken));
    expect(sessions[0].token_hash).not.toBe(cookie.rawToken);

    const me = await request(app).get('/auth/me').set(headers).expect(200);
    expect(me.body.user.email).toBe(email);
    expect(me.body.csrfToken).toBe(res.body.csrfToken);
    const csrf = await request(app).get('/auth/csrf').set(headers).expect(200);
    expect(csrf.body.csrfToken).toBe(res.body.csrfToken);

    // Verification mail went to the dev sink, token hash-only in DB.
    const token = tokenFromMail(email, '/verify-email');
    const { rows: tokens } = await db.query(
      `SELECT token_hash FROM auth_tokens WHERE user_id = $1 AND purpose = 'email_verification'`,
      [res.body.user.id],
    );
    expect(tokens[0].token_hash).toBe(sha256Hex(token));
  });

  it('rejects duplicate normalized email and invalid input', async () => {
    const email = uniqueEmail('dup');
    await register(email);
    await request(app)
      .post('/auth/register')
      .send({ email: email.toUpperCase(), password: PASSWORD })
      .expect(409);
    await request(app)
      .post('/auth/register')
      .send({ email: uniqueEmail('short'), password: 'short' })
      .expect(400);
    await request(app)
      .post('/auth/register')
      .send({ email: 'not-an-email', password: PASSWORD })
      .expect(400);
  });

  it('login rotates the session and generic-errors on bad credentials', async () => {
    const email = uniqueEmail('login');
    const first = await register(email);

    const wrong = await request(app)
      .post('/auth/login')
      .send({ email, password: 'wrong-password-123' })
      .expect(401);
    const unknown = await request(app)
      .post('/auth/login')
      .send({ email: uniqueEmail('ghost'), password: PASSWORD })
      .expect(401);
    expect(wrong.body.error).toEqual(unknown.body.error);

    const login = await request(app)
      .post('/auth/login')
      .set('Cookie', `cosmatic_session=${first.cookie.rawToken}`)
      .send({ email: email.toUpperCase(), password: PASSWORD })
      .expect(200);
    expect(login.body.user.email).toBe(email);
    const second = sessionCookieFromResponse(login);
    expect(second.rawToken).not.toBe(first.cookie.rawToken);
    // Presented (old) session was revoked at login.
    await request(app).get('/auth/me').set(first.headers).expect(401);
    await request(app)
      .get('/auth/me')
      .set(headersForRawToken(second.rawToken))
      .expect(200);
  });

  it('logout requires CSRF, revokes the session and clears the cookie', async () => {
    const { headers } = await register(uniqueEmail('logout'));
    await request(app)
      .post('/auth/logout')
      .set('Cookie', headers.Cookie)
      .set('Origin', 'http://localhost:5173')
      .expect(403);
    const res = await request(app).post('/auth/logout').set(headers).expect(200);
    expect(res.headers['set-cookie'][0]).toContain('Max-Age=0');
    await request(app).get('/auth/me').set(headers).expect(401);
  });

  it('unverified users may log in and create shops outside production', async () => {
    const { headers } = await register(uniqueEmail('unverified'));
    await request(app)
      .post('/shops')
      .set(headers)
      .send({ name: 'Dev Shop', slug: `dev-shop-${counter}`, currencyCode: 'MMK' })
      .expect(201);
  });
});

describe('CSRF and Origin guard', () => {
  it('state-changing cookie-auth requests need x-csrf-token + allowlisted Origin', async () => {
    const { headers } = await register(uniqueEmail('csrf'));
    // Missing CSRF header.
    await request(app)
      .post('/shops')
      .set('Cookie', headers.Cookie)
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'X', slug: `csrf-a-${counter}`, currencyCode: 'MMK' })
      .expect(403);
    // Wrong CSRF header.
    await request(app)
      .post('/shops')
      .set({ ...headers, 'x-csrf-token': 'bogus' })
      .send({ name: 'X', slug: `csrf-b-${counter}`, currencyCode: 'MMK' })
      .expect(403);
    // Evil Origin even with a valid CSRF token.
    await request(app)
      .post('/shops')
      .set({ ...headers, Origin: 'https://evil.example.com' })
      .send({ name: 'X', slug: `csrf-c-${counter}`, currencyCode: 'MMK' })
      .expect(403);
    // No Origin (non-browser client) with valid CSRF is allowed.
    const { Origin, ...noOrigin } = headers;
    await request(app)
      .post('/shops')
      .set(noOrigin)
      .send({ name: 'X', slug: `csrf-d-${counter}`, currencyCode: 'MMK' })
      .expect(201);
    // GETs need no CSRF token.
    await request(app).get('/shops').set('Cookie', headers.Cookie).expect(200);
  });

  it('login/register reject a disallowed Origin when present', async () => {
    await request(app)
      .post('/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ email: uniqueEmail('origin'), password: PASSWORD })
      .expect(403);
  });
});

describe('email verification', () => {
  it('verify-email consumes the token once and marks the user verified', async () => {
    const email = uniqueEmail('verify');
    const { headers } = await register(email);
    const token = tokenFromMail(email, '/verify-email');
    await request(app).post('/auth/verify-email').send({ token }).expect(200);
    const me = await request(app).get('/auth/me').set(headers).expect(200);
    expect(me.body.user.emailVerified).toBe(true);
    await request(app).post('/auth/verify-email').send({ token }).expect(400);
    const resend = await request(app)
      .post('/auth/resend-verification')
      .set(headers)
      .expect(200);
    expect(resend.body.alreadyVerified).toBe(true);
  });

  it('resend issues a fresh token and invalidates the old one', async () => {
    const email = uniqueEmail('resend');
    const { headers } = await register(email);
    const oldToken = tokenFromMail(email, '/verify-email');
    await request(app).post('/auth/resend-verification').set(headers).expect(200);
    const newToken = tokenFromMail(email, '/verify-email');
    expect(newToken).not.toBe(oldToken);
    await request(app).post('/auth/verify-email').send({ token: oldToken }).expect(400);
    await request(app).post('/auth/verify-email').send({ token: newToken }).expect(200);
  });
});

describe('forgot / reset / change password', () => {
  it('forgot-password is generic; reset revokes sessions and old password', async () => {
    const email = uniqueEmail('reset');
    const { headers } = await register(email);

    const known = await request(app)
      .post('/auth/forgot-password')
      .send({ email })
      .expect(200);
    const unknown = await request(app)
      .post('/auth/forgot-password')
      .send({ email: uniqueEmail('nobody') })
      .expect(200);
    expect(known.body).toEqual(unknown.body);

    const token = tokenFromMail(email, '/reset-password');
    await request(app)
      .post('/auth/reset-password')
      .send({ token, password: 'brand-new-password-1' })
      .expect(200);
    // One-time use + all sessions revoked + old password dead.
    await request(app)
      .post('/auth/reset-password')
      .send({ token, password: 'brand-new-password-1' })
      .expect(400);
    await request(app).get('/auth/me').set(headers).expect(401);
    await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(401);
    await request(app)
      .post('/auth/login')
      .send({ email, password: 'brand-new-password-1' })
      .expect(200);
  });

  it('change-password rotates current session and revokes others', async () => {
    const email = uniqueEmail('change');
    const first = await register(email);
    const secondLogin = await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const second = headersForRawToken(sessionCookieFromResponse(secondLogin).rawToken);

    await request(app)
      .post('/auth/change-password')
      .set(first.headers)
      .send({ currentPassword: 'wrong-password-123', newPassword: 'another-password-12' })
      .expect(401);

    const changed = await request(app)
      .post('/auth/change-password')
      .set(first.headers)
      .send({ currentPassword: PASSWORD, newPassword: 'another-password-12' })
      .expect(200);
    const rotated = headersForRawToken(sessionCookieFromResponse(changed).rawToken);
    await request(app).get('/auth/me').set(first.headers).expect(401);
    await request(app).get('/auth/me').set(second).expect(401);
    await request(app).get('/auth/me').set(rotated).expect(200);
    await request(app)
      .post('/auth/login')
      .send({ email, password: 'another-password-12' })
      .expect(200);
  });

  it('legacy user (no email/password) completes password setup via reset', async () => {
    // Pre-0014 shape: user + legacy identity, shop membership intact.
    const { rows } = await db.query(
      `INSERT INTO users (display_name) VALUES ('Legacy Owner') RETURNING id`,
    );
    const legacyId = rows[0].id;
    await db.query(
      `INSERT INTO user_identities (user_id, provider, provider_uid)
       VALUES ($1, 'firebase', 'legacy-uid-1')`,
      [legacyId],
    );
    // Email assigned out-of-band during cutover (not by the app).
    const email = uniqueEmail('legacy');
    await db.query(`UPDATE users SET email = $2 WHERE id = $1`, [legacyId, email]);

    await request(app).post('/auth/forgot-password').send({ email }).expect(200);
    const token = tokenFromMail(email, '/reset-password');
    await request(app)
      .post('/auth/reset-password')
      .send({ token, password: 'legacy-new-password' })
      .expect(200);
    const login = await request(app)
      .post('/auth/login')
      .send({ email, password: 'legacy-new-password' })
      .expect(200);
    expect(login.body.user.id).toBe(legacyId);
    expect(login.body.user.emailVerified).toBe(true);
    const { rows: identities } = await db.query(
      `SELECT count(*)::int AS n FROM user_identities WHERE user_id = $1`,
      [legacyId],
    );
    expect(identities[0].n).toBe(1);
  });
});

describe('sessions and profile', () => {
  it('lists sessions, revokes own, 404s on another user session', async () => {
    const email = uniqueEmail('sessions');
    const first = await register(email);
    const secondLogin = await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const second = headersForRawToken(sessionCookieFromResponse(secondLogin).rawToken);

    const list = await request(app).get('/auth/sessions').set(first.headers).expect(200);
    expect(list.body.sessions).toHaveLength(2);
    expect(list.body.sessions.filter((s) => s.current)).toHaveLength(1);
    const other = list.body.sessions.find((s) => !s.current);

    await request(app)
      .delete(`/auth/sessions/${other.id}`)
      .set(first.headers)
      .expect(200);
    await request(app).get('/auth/me').set(second).expect(401);

    const stranger = await seedUserSession(db, { email: uniqueEmail('stranger') });
    await request(app)
      .delete(`/auth/sessions/${stranger.sessionId}`)
      .set(first.headers)
      .expect(404);
    await request(app)
      .delete('/auth/sessions/not-a-uuid')
      .set(first.headers)
      .expect(404);
  });

  it('patches profile displayName with CSRF', async () => {
    const { headers } = await register(uniqueEmail('profile'));
    const res = await request(app)
      .patch('/auth/profile')
      .set(headers)
      .send({ displayName: '  New Name  ' })
      .expect(200);
    expect(res.body.user.displayName).toBe('New Name');
    await request(app)
      .patch('/auth/profile')
      .set('Cookie', headers.Cookie)
      .send({ displayName: 'Nope' })
      .expect(403);
  });

  it('patches profile phone, clears it, rejects invalid', async () => {
    const { headers } = await register(uniqueEmail('phone'));
    const set = await request(app)
      .patch('/auth/profile')
      .set(headers)
      .send({ phone: '09123456789' })
      .expect(200);
    expect(set.body.user.phone).toBe('09123456789');
    const me = await request(app).get('/auth/me').set(headers).expect(200);
    expect(me.body.user.phone).toBe('09123456789');
    const cleared = await request(app)
      .patch('/auth/profile')
      .set(headers)
      .send({ phone: null })
      .expect(200);
    expect(cleared.body.user.phone).toBeNull();
    await request(app)
      .patch('/auth/profile')
      .set(headers)
      .send({ phone: 'abc' })
      .expect(400);
    await request(app)
      .patch('/auth/profile')
      .set(headers)
      .send({})
      .expect(400);
  });
});

describe('session expiry and account status', () => {
  it('expired, idle-expired, revoked sessions 401; suspended user 403', async () => {
    const expired = await seedUserSession(db, { email: uniqueEmail('expired') });
    await db.query(
      `UPDATE user_sessions SET created_at = now() - interval '31 days', last_seen_at = now() - interval '31 days', expires_at = now() - interval '1 minute' WHERE id = $1`,
      [expired.sessionId],
    );
    await request(app).get('/auth/me').set(expired.headers).expect(401);
    await request(app).get('/shops').set(expired.headers).expect(401);

    const idle = await seedUserSession(db, { email: uniqueEmail('idle') });
    await db.query(
      `UPDATE user_sessions SET last_seen_at = now() - interval '8 days' WHERE id = $1`,
      [idle.sessionId],
    );
    await request(app).get('/auth/me').set(idle.headers).expect(401);

    const revoked = await seedUserSession(db, { email: uniqueEmail('revoked') });
    await db.query(
      `UPDATE user_sessions SET revoked_at = now() WHERE id = $1`,
      [revoked.sessionId],
    );
    await request(app).get('/auth/me').set(revoked.headers).expect(401);

    const suspended = await seedUserSession(db, {
      email: uniqueEmail('suspended'),
      status: 'suspended',
    });
    await request(app).get('/auth/me').set(suspended.headers).expect(403);
    await request(app).get('/shops').set(suspended.headers).expect(403);
  });
});

describe('rate limiting (PG buckets)', () => {
  it('login: 10/15m/IP+email then 429 with Retry-After', async () => {
    const email = uniqueEmail('ratelogin');
    await register(email);
    await db.exec('DELETE FROM rate_limit_buckets');
    for (let i = 0; i < 10; i += 1) {
      await request(app)
        .post('/auth/login')
        .send({ email, password: 'wrong-password-123' })
        .expect(401);
    }
    const limited = await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(429);
    expect(limited.headers['retry-after']).toBeTruthy();
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('register: 5/h/IP then 429; forgot: 5/h/IP+email then 429', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/auth/register')
        .send({ email: uniqueEmail('ratereg'), password: PASSWORD })
        .expect(201);
    }
    await request(app)
      .post('/auth/register')
      .send({ email: uniqueEmail('ratereg'), password: PASSWORD })
      .expect(429);

    await db.exec('DELETE FROM rate_limit_buckets');
    const email = uniqueEmail('rateforgot');
    for (let i = 0; i < 5; i += 1) {
      await request(app).post('/auth/forgot-password').send({ email }).expect(200);
    }
    await request(app).post('/auth/forgot-password').send({ email }).expect(429);
  });
});

describe('production cookie + shop-creation gate', () => {
  it('SameSite=None; Secure cookie, unverified shop creation blocked, verified allowed', async () => {
    const warnings = [];
    const prodApp = createApp({
      pool: pglitePool(db),
      auth: {
        nodeEnv: 'production',
        emailService: createEmailService({
          nodeEnv: 'production',
          provider: 'none',
          logger: { info() {}, warn: (m) => warnings.push(m) },
        }),
      },
    });
    const email = uniqueEmail('prod');
    const res = await request(prodApp)
      .post('/auth/register')
      .set('Origin', 'http://localhost:5173')
      .send({ email, password: PASSWORD })
      .expect(201);
    const cookie = sessionCookieFromResponse(res);
    expect(cookie.header).toContain('SameSite=None');
    expect(cookie.header).toContain('Secure');
    expect(cookie.header).toContain('HttpOnly');
    // Production delivery blocked and the token never logged.
    expect(warnings.join('\n')).toContain('delivery blocked');
    const { rows } = await db.query(
      `SELECT token_hash FROM auth_tokens WHERE user_id = $1`,
      [res.body.user.id],
    );
    expect(warnings.join('\n')).not.toContain(rows[0].token_hash);

    const headers = headersForRawToken(cookie.rawToken);
    // Login allowed unverified, shop creation gated.
    await request(prodApp).get('/auth/me').set(headers).expect(200);
    await request(prodApp)
      .post('/shops')
      .set(headers)
      .send({ name: 'Prod Shop', slug: `prod-shop-${counter}`, currencyCode: 'MMK' })
      .expect(403);
    await db.query(
      `UPDATE users SET email_verified_at = now() WHERE id = $1`,
      [res.body.user.id],
    );
    await request(prodApp)
      .post('/shops')
      .set(headers)
      .send({ name: 'Prod Shop', slug: `prod-shop-${counter}`, currencyCode: 'MMK' })
      .expect(201);
  });

  it('email service: production no-provider is blocked, dev sink captures', async () => {
    const prod = createEmailService({
      nodeEnv: 'production',
      provider: 'none',
      logger: { info() {}, warn() {} },
    });
    expect(prod.deliveryBlocked).toBe(true);
    expect(
      await prod.sendPasswordResetEmail({ to: 'a@example.com', token: 'secret-token' }),
    ).toEqual({ delivered: false, blocked: true });
  });
});

describe('RLS on auth tables + rollback-retry role fix', () => {
  it('user_sessions/auth_tokens/rate_limit_buckets are platform-only under cosmatic_app', async () => {
    await register(uniqueEmail('rls'));
    async function asApp(isPlatform, sql) {
      await db.exec('BEGIN');
      try {
        await db.exec('SET LOCAL ROLE cosmatic_app');
        await db.query(
          `SELECT set_config('app.is_platform_admin', $1, true)`,
          [isPlatform ? 'true' : 'false'],
        );
        const { rows } = await db.query(sql);
        return rows[0].n;
      } finally {
        await db.exec('ROLLBACK');
      }
    }
    for (const table of ['user_sessions', 'auth_tokens', 'rate_limit_buckets']) {
      expect(await asApp(false, `SELECT count(*)::int AS n FROM ${table}`), table).toBe(0);
    }
    expect(
      await asApp(true, `SELECT count(*)::int AS n FROM user_sessions`),
    ).toBeGreaterThan(0);
  });

  it('retry after unique-conflict rollback re-establishes role + settings', async () => {
    const queries = [];
    const client = {
      async query(sql, params) {
        queries.push(sql.replace(/\s+/g, ' ').trim());
        return { rows: [] };
      },
      release() {},
    };
    const pool = { connect: async () => client };
    let attempts = 0;
    const result = await withAuthContext(
      pool,
      { isPlatformAdmin: true },
      async () => {
        attempts += 1;
        if (attempts === 1) {
          const err = new Error('unique violation');
          err.code = '23505';
          throw err;
        }
        return 'ok';
      },
      { retryOnUniqueConflict: true },
    );
    expect(result).toBe('ok');
    expect(queries).toEqual([
      'BEGIN',
      'SET LOCAL ROLE cosmatic_app',
      expect.stringContaining("set_config('app.shop_id'"),
      'ROLLBACK',
      'BEGIN',
      'SET LOCAL ROLE cosmatic_app',
      expect.stringContaining("set_config('app.shop_id'"),
      'COMMIT',
    ]);
  });
});
