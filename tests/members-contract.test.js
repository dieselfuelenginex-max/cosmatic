import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { createContext } from '../src/api/context.js';
import { registerMembersRoutes } from '../src/api/members-routes.js';
import {
  ALL_MIGRATIONS,
  applyMigrations,
  pglitePool,
  seedUserSession,
} from './helpers/auth.js';

/**
 * FE-02 contract: the members list must identify members by
 * userId/email/displayName, and PATCH/DELETE must succeed when
 * called with the exact IDs the list response returned (the UI
 * previously sent the membership-row id and always got 404).
 * Also covers re-invite at the manager limit, inviting an
 * existing member, and removed-member reactivation.
 */

let db;
let app;
const users = {};
let shopId;
const as = (key) => users[key].headers;

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS,
    '0015_hardening.sql',
    '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql',
  ]);

  for (const [key, displayName, email] of [
    ['owner', 'Owner One', 'owner@example.com'],
    ['manager', 'Manager Two', 'manager@example.com'],
    ['second', 'Second Three', 'second@example.com'],
  ]) {
    const session = await seedUserSession(db, { email, displayName });
    users[key] = { id: session.userId, displayName, email, headers: session.headers };
  }

  const { rows } = await db.query(
    `INSERT INTO shops (name, slug, currency_code, created_by_user_id)
     VALUES ('Moon Glow', 'moon-glow', 'MMK', $1) RETURNING id`,
    [users.owner.id],
  );
  shopId = rows[0].id;
  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1, $2, 'OWNER', 'active', now())`,
    [shopId, users.owner.id],
  );
  await db.query(
    `INSERT INTO shop_settings (shop_id, updated_by_user_id) VALUES ($1, $2)`,
    [shopId, users.owner.id],
  );
  // Trial plan: managers limit = 1.
  await db.query(
    `INSERT INTO subscriptions
       (shop_id, plan_id, status, started_at, current_period_start, current_period_end)
     SELECT $1, id, 'trialing', now(), now(), now() + interval '14 days'
       FROM subscription_plans WHERE code = 'trial'`,
    [shopId],
  );

  app = express();
  app.use(express.json());
  const ctx = createContext({
    pool: pglitePool(db),
    allowedOrigins: ['http://localhost:5173'],
  });
  registerMembersRoutes(app, ctx);
  app.use((req, res) =>
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found' } }),
  );
});

describe('members list -> PATCH/DELETE contract (FE-02)', () => {
  it('re-inviting the same email at the manager limit supersedes, old token dies', async () => {
    const first = await request(app)
      .post(`/shops/${shopId}/members/invite`)
      .set(as('owner'))
      .send({ email: 'manager@example.com', role: 'MANAGER' })
      .expect(201);
    // Pending invite fills the trial limit (1); same-email re-invite
    // must still succeed by superseding it.
    const second = await request(app)
      .post(`/shops/${shopId}/members/invite`)
      .set(as('owner'))
      .send({ email: 'manager@example.com', role: 'MANAGER' })
      .expect(201);
    expect(second.body.token).not.toBe(first.body.token);
    await request(app)
      .post(`/shops/${shopId}/members/accept`)
      .set(as('manager'))
      .send({ token: first.body.token })
      .expect(409);
    await request(app)
      .post(`/shops/${shopId}/members/accept`)
      .set(as('manager'))
      .send({ token: second.body.token })
      .expect(201);
  });

  it('list returns userId/email/displayName distinct from membership id', async () => {
    const res = await request(app)
      .get(`/shops/${shopId}/members`)
      .set(as('owner'))
      .expect(200);
    expect(res.body.members).toHaveLength(2);
    const manager = res.body.members.find((m) => m.role === 'MANAGER');
    expect(manager.userId).toBe(users.manager.id);
    expect(manager.id).not.toBe(manager.userId);
    expect(manager.email).toBe('manager@example.com');
    expect(manager.displayName).toBe('Manager Two');
    const owner = res.body.members.find((m) => m.role === 'OWNER');
    expect(owner.userId).toBe(users.owner.id);
    expect(owner.email).toBe('owner@example.com');
    expect(owner.displayName).toBe('Owner One');
  });

  it('PATCH and DELETE succeed with the userId from the list response', async () => {
    const list = await request(app)
      .get(`/shops/${shopId}/members`)
      .set(as('owner'))
      .expect(200);
    const manager = list.body.members.find((m) => m.role === 'MANAGER');

    // The membership-row id is NOT a valid target (documents FE-02).
    await request(app)
      .patch(`/shops/${shopId}/members/${manager.id}`)
      .set(as('owner'))
      .send({ status: 'removed' })
      .expect(404);

    const removed = await request(app)
      .patch(`/shops/${shopId}/members/${manager.userId}`)
      .set(as('owner'))
      .send({ status: 'removed' })
      .expect(200);
    expect(removed.body.member.userId).toBe(users.manager.id);
    expect(removed.body.member.status).toBe('removed');

    // Reactivation of a removed member (manager slot re-checked).
    const reactivated = await request(app)
      .patch(`/shops/${shopId}/members/${manager.userId}`)
      .set(as('owner'))
      .send({ status: 'active' })
      .expect(200);
    expect(reactivated.body.member.status).toBe('active');

    await request(app)
      .delete(`/shops/${shopId}/members/${manager.userId}`)
      .set(as('owner'))
      .expect(200);
    const after = await request(app)
      .get(`/shops/${shopId}/members`)
      .set(as('owner'))
      .expect(200);
    expect(after.body.members).toHaveLength(1);
    expect(after.body.members[0].role).toBe('OWNER');
  });

  it('inviting an existing active member is a duplicate, not a wasted slot', async () => {
    // Reactivate the manager first so the shop is at the limit.
    await request(app)
      .patch(`/shops/${shopId}/members/${users.manager.id}`)
      .set(as('owner'))
      .send({ status: 'active' })
      .expect(200);
    const dup = await request(app)
      .post(`/shops/${shopId}/members/invite`)
      .set(as('owner'))
      .send({ email: 'Manager@Example.com', role: 'MANAGER' })
      .expect(409);
    expect(dup.body.error.code).toBe('DUPLICATE');
    const ownerDup = await request(app)
      .post(`/shops/${shopId}/members/invite`)
      .set(as('owner'))
      .send({ email: 'owner@example.com', role: 'MANAGER' })
      .expect(409);
    expect(ownerDup.body.error.code).toBe('DUPLICATE');
    // A genuinely new invite still hits the manager limit.
    const limited = await request(app)
      .post(`/shops/${shopId}/members/invite`)
      .set(as('owner'))
      .send({ email: 'second@example.com', role: 'MANAGER' })
      .expect(403);
    expect(limited.body.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('last-owner and self-escalation protections hold via list IDs', async () => {
    const list = await request(app)
      .get(`/shops/${shopId}/members`)
      .set(as('owner'))
      .expect(200);
    const owner = list.body.members.find((m) => m.role === 'OWNER');
    const manager = list.body.members.find((m) => m.role === 'MANAGER');
    await request(app)
      .patch(`/shops/${shopId}/members/${owner.userId}`)
      .set(as('owner'))
      .send({ role: 'MANAGER' })
      .expect(403);
    await request(app)
      .patch(`/shops/${shopId}/members/${owner.userId}`)
      .set(as('owner'))
      .send({ status: 'removed' })
      .expect(403);
    await request(app)
      .delete(`/shops/${shopId}/members/${owner.userId}`)
      .set(as('owner'))
      .expect(403);
    await request(app)
      .patch(`/shops/${shopId}/members/${manager.userId}`)
      .set(as('owner'))
      .send({ role: 'OWNER' })
      .expect(403);
    // Manager cannot escalate or remove anyone (owner-only routes).
    await request(app)
      .patch(`/shops/${shopId}/members/${manager.userId}`)
      .set(as('manager'))
      .send({ role: 'OWNER' })
      .expect(403);
    await request(app)
      .delete(`/shops/${shopId}/members/${manager.userId}`)
      .set(as('manager'))
      .expect(403);
  });
});
