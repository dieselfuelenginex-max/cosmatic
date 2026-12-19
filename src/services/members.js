import { createHash, randomBytes } from 'node:crypto';
import { ServiceError } from './errors.js';
import { writeAuditLog } from './audit.js';
import { getSubscriptionStatus } from './subscriptions.js';

/**
 * Shop membership (spec §5.1, OD-07).
 * - Exactly one active OWNER per shop (DB partial unique index is
 *   authoritative; this layer rejects owner demotion/removal and
 *   ownership transfer, which is not an approved feature).
 * - MANAGER count is limited by the subscription plan's
 *   `limits.managers` (null = unlimited). Pending invites count
 *   against the limit so a shop cannot over-invite.
 * - Invite tokens are random 256-bit values stored only as
 *   SHA-256 hashes with an expiry. There is no email delivery
 *   adapter yet: the plaintext token is returned by the API only
 *   outside production (see members-routes.js).
 *
 * All functions assume a tenant-context transaction for the shop,
 * except acceptInvite, which the route runs in platform context
 * after authentication because the invitee is not a member yet
 * (token-hash lookup + email match is the authorization).
 */

export const PERMISSION_MATRIX = Object.freeze({
  OWNER: Object.freeze([
    'shop.read',
    'shop.settings',
    'members.read',
    'members.invite',
    'members.update',
    'members.remove',
    'catalog.write',
    'orders.write',
    'payments.record',
    'payments.refund',
    'finance.read',
    'finance.write',
    'customers.write',
    'ai.settings',
    'subscription.read',
  ]),
  MANAGER: Object.freeze([
    'shop.read',
    'members.read',
    'catalog.write',
    'orders.write',
    'payments.record',
    'finance.read',
    'finance.write',
    'customers.write',
    'subscription.read',
  ]),
});

export function can(role, permission) {
  return PERMISSION_MATRIX[role]?.includes(permission) ?? false;
}

export function assertCan(role, permission) {
  if (!can(role, permission)) {
    throw new ServiceError(
      'FORBIDDEN',
      `role ${role ?? 'none'} cannot perform ${permission}`,
    );
  }
}

const normalizeEmail = (email) => String(email).trim().toLowerCase();
export const hashInviteToken = (token) =>
  createHash('sha256').update(String(token)).digest('hex');

async function managerUsage(client, shopId) {
  const { rows } = await client.query(
    `SELECT
       (SELECT count(*) FROM shop_members
         WHERE shop_id = $1 AND role = 'MANAGER' AND status = 'active')::int
         AS active_managers,
       (SELECT count(*) FROM shop_invites
         WHERE shop_id = $1 AND status = 'pending'
           AND expires_at > now())::int AS pending_invites`,
    [shopId],
  );
  return rows[0];
}

async function assertManagerSlot(client, shopId, { excludePendingInviteId = null } = {}) {
  const status = await getSubscriptionStatus(client, { shopId });
  if (!status.subscription) {
    throw new ServiceError('LIMIT_EXCEEDED', 'no active subscription');
  }
  if (status.readOnly) {
    throw new ServiceError(
      'LIMIT_EXCEEDED',
      `subscription is read-only (${status.effectiveStatus})`,
    );
  }
  const limit = status.limits?.managers ?? null;
  if (limit === null) return { limit, used: null };
  const usage = await managerUsage(client, shopId);
  let used = usage.active_managers + usage.pending_invites;
  if (excludePendingInviteId) used -= 1; // the invite being accepted
  if (used >= limit) {
    throw new ServiceError(
      'LIMIT_EXCEEDED',
      `manager limit reached: ${used}/${limit} (active + pending invites)`,
    );
  }
  return { limit, used };
}

export async function listMembers(client, { shopId, actorRole }) {
  const { rows: members } = await client.query(
    `SELECT id, user_id, role, status, joined_at, created_at
       FROM shop_members
      WHERE shop_id = $1 AND status <> 'removed'
      ORDER BY CASE role WHEN 'OWNER' THEN 0 ELSE 1 END, created_at`,
    [shopId],
  );
  // Pending invite emails are owner-only information.
  let invites = [];
  if (actorRole === 'OWNER') {
    const result = await client.query(
      `SELECT id, email, role, status, expires_at, created_at
         FROM shop_invites
        WHERE shop_id = $1 AND status = 'pending' AND expires_at > now()
        ORDER BY created_at`,
      [shopId],
    );
    invites = result.rows;
  }
  return { members, invites, permissions: PERMISSION_MATRIX };
}

export async function inviteMember(
  client,
  { shopId, actorUserId, actorRole, email, role = 'MANAGER', expiresInDays = 7 },
) {
  assertCan(actorRole, 'members.invite');
  if (role !== 'MANAGER') {
    throw new ServiceError(
      'VALIDATION',
      'only MANAGER invites are supported; ownership transfer is not available',
    );
  }
  const normalized = normalizeEmail(email);
  await assertManagerSlot(client, shopId);

  // Re-inviting the same email supersedes the previous pending
  // invite (its token stops working immediately).
  await client.query(
    `UPDATE shop_invites
        SET status = 'revoked', updated_at = now()
      WHERE shop_id = $1 AND lower(email) = $2 AND status = 'pending'`,
    [shopId, normalized],
  );

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
  const { rows } = await client.query(
    `INSERT INTO shop_invites
       (shop_id, email, role, token_hash, invited_by_user_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, shop_id, email, role, status, expires_at, created_at`,
    [shopId, normalized, role, hashInviteToken(token), actorUserId, expiresAt.toISOString()],
  );
  const invite = rows[0];
  await writeAuditLog(client, {
    shopId,
    actorUserId,
    action: 'member.invite',
    entityType: 'shop_invite',
    entityId: invite.id,
    afterData: { email: normalized, role, expiresAt: invite.expires_at },
  });
  // Plaintext token is returned to the route layer only; the route
  // exposes it outside production until email delivery exists.
  return { invite, token };
}

/**
 * Accept an invite. Runs in platform context (see header). The
 * authenticated user's verified email must match the invite email;
 * the token alone is never sufficient.
 */
export async function acceptInvite(
  client,
  { shopId, userId, userEmail, emailVerified, token },
) {
  if (!userEmail || emailVerified === false) {
    throw new ServiceError(
      'FORBIDDEN',
      'a verified account email is required to accept an invite',
    );
  }
  const { rows } = await client.query(
    `SELECT id, shop_id, email, role, status, expires_at
       FROM shop_invites
      WHERE token_hash = $1
      FOR UPDATE`,
    [hashInviteToken(token)],
  );
  const invite = rows[0];
  // Unknown token, wrong shop, or wrong email: same 404 so invite
  // existence is not leaked to other accounts.
  if (
    !invite ||
    invite.shop_id !== shopId ||
    normalizeEmail(invite.email) !== normalizeEmail(userEmail)
  ) {
    throw new ServiceError('NOT_FOUND', 'invite not found');
  }
  if (invite.status !== 'pending') {
    throw new ServiceError('INVALID_TRANSITION', `invite is ${invite.status}`);
  }
  if (new Date(invite.expires_at) <= new Date()) {
    await client.query(
      `UPDATE shop_invites SET status = 'expired', updated_at = now()
        WHERE id = $1`,
      [invite.id],
    );
    throw new ServiceError('INVALID_TRANSITION', 'invite has expired');
  }

  const existing = await client.query(
    `SELECT id, role, status FROM shop_members
      WHERE shop_id = $1 AND user_id = $2
      FOR UPDATE`,
    [shopId, userId],
  );
  if (existing.rows[0]?.status === 'active') {
    throw new ServiceError('DUPLICATE', 'already a member of this shop');
  }

  await assertManagerSlot(client, shopId, {
    excludePendingInviteId: invite.id,
  });

  let member;
  if (existing.rows.length > 0) {
    // Previously removed member rejoining via a fresh invite.
    const updated = await client.query(
      `UPDATE shop_members
          SET role = 'MANAGER', status = 'active', joined_at = now()
        WHERE id = $1
        RETURNING id, shop_id, user_id, role, status, joined_at`,
      [existing.rows[0].id],
    );
    member = updated.rows[0];
  } else {
    const inserted = await client.query(
      `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
       VALUES ($1, $2, 'MANAGER', 'active', now())
       RETURNING id, shop_id, user_id, role, status, joined_at`,
      [shopId, userId],
    );
    member = inserted.rows[0];
  }

  await client.query(
    `UPDATE shop_invites
        SET status = 'accepted', accepted_by_user_id = $2,
            accepted_at = now(), updated_at = now()
      WHERE id = $1`,
    [invite.id, userId],
  );
  await writeAuditLog(client, {
    shopId,
    actorUserId: userId,
    action: 'member.accept_invite',
    entityType: 'shop_member',
    entityId: member.id,
    afterData: { role: member.role },
  });
  return { member };
}

async function getMemberForUpdate(client, shopId, userId) {
  const { rows } = await client.query(
    `SELECT id, user_id, role, status, joined_at
       FROM shop_members
      WHERE shop_id = $1 AND user_id = $2
      FOR UPDATE`,
    [shopId, userId],
  );
  if (rows.length === 0 || rows[0].status === 'removed') {
    throw new ServiceError('NOT_FOUND', 'member not found');
  }
  return rows[0];
}

export async function updateMember(
  client,
  { shopId, actorUserId, actorRole, targetUserId, role, status },
) {
  assertCan(actorRole, 'members.update');
  const target = await getMemberForUpdate(client, shopId, targetUserId);

  if (role !== undefined && role !== target.role) {
    if (target.role === 'OWNER') {
      throw new ServiceError(
        'FORBIDDEN',
        'the shop owner cannot be demoted; ownership transfer is not available',
      );
    }
    if (role === 'OWNER') {
      throw new ServiceError(
        'FORBIDDEN',
        'ownership transfer is not available (one active owner per shop)',
      );
    }
  }
  if (status !== undefined && status !== target.status) {
    if (target.role === 'OWNER') {
      throw new ServiceError('FORBIDDEN', 'the shop owner cannot be deactivated');
    }
    if (status === 'active' && target.role === 'MANAGER') {
      await assertManagerSlot(client, shopId);
    }
  }

  const { rows } = await client.query(
    `UPDATE shop_members
        SET role = COALESCE($3, role),
            status = COALESCE($4, status),
            joined_at = CASE WHEN $4 = 'active' THEN now() ELSE joined_at END
      WHERE shop_id = $1 AND user_id = $2
      RETURNING id, user_id, role, status, joined_at`,
    [shopId, targetUserId, role ?? null, status ?? null],
  );
  await writeAuditLog(client, {
    shopId,
    actorUserId,
    action: 'member.update',
    entityType: 'shop_member',
    entityId: target.id,
    beforeData: { role: target.role, status: target.status },
    afterData: { role: rows[0].role, status: rows[0].status },
  });
  return { member: rows[0] };
}

export async function removeMember(
  client,
  { shopId, actorUserId, actorRole, targetUserId },
) {
  assertCan(actorRole, 'members.remove');
  if (targetUserId === actorUserId) {
    throw new ServiceError('FORBIDDEN', 'you cannot remove yourself');
  }
  const target = await getMemberForUpdate(client, shopId, targetUserId);
  if (target.role === 'OWNER') {
    throw new ServiceError('FORBIDDEN', 'the shop owner cannot be removed');
  }
  await client.query(
    `UPDATE shop_members SET status = 'removed' WHERE id = $1`,
    [target.id],
  );
  await writeAuditLog(client, {
    shopId,
    actorUserId,
    action: 'member.remove',
    entityType: 'shop_member',
    entityId: target.id,
    beforeData: { role: target.role, status: target.status },
    afterData: { status: 'removed' },
  });
  return { removed: true, userId: targetUserId };
}
