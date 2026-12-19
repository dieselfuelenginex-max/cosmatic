import { z } from 'zod';
import { parse, created, HttpError, handler } from './http.js';
import { withTenantContext } from '../db/tenant-context.js';
import {
  acceptInvite,
  inviteMember,
  listMembers,
  removeMember,
  updateMember,
} from '../services/members.js';

export { PERMISSION_MATRIX, can } from '../services/members.js';

/**
 * Members API (spec §5.1). Mounted by app.js alongside routes.js:
 *   registerMembersRoutes(app, ctx)
 * ctx contract: { requireAuth, shopRoute, userRoute, platformRoute,
 * pool }; req.user = { id, displayName, email, emailVerified }.
 *
 * Invite delivery: no email adapter exists yet, so the plaintext
 * invite token is returned ONLY when NODE_ENV !== 'production'
 * (for local dev / manual testing). In production the response is
 * { inviteId, expiresAt, invite } and the token must be delivered
 * by the future email adapter — it is never stored in plaintext.
 */

const uuid = z.string().uuid();

export function registerMembersRoutes(app, ctx) {
  const { requireAuth, shopRoute, pool } = ctx;
  const auth = requireAuth ? [requireAuth] : [];

  app.get(
    '/shops/:shopId/members',
    ...auth,
    shopRoute(async (client, c) => {
      parse(uuid, c.req.params.shopId);
      return listMembers(client, { shopId: c.shopId, actorRole: c.role });
    }),
  );

  app.post(
    '/shops/:shopId/members/invite',
    ...auth,
    shopRoute(
      async (client, c) => {
        const body = parse(
          z
            .object({
              email: z.string().email().max(200),
              role: z.enum(['MANAGER']).default('MANAGER'),
            })
            .strict(),
          c.req.body,
        );
        const { invite, token } = await inviteMember(client, {
          shopId: c.shopId,
          actorUserId: c.userId,
          actorRole: c.role,
          email: body.email,
          role: body.role,
        });
        const response = {
          inviteId: invite.id,
          expiresAt: invite.expires_at,
          invite,
          delivery: 'email-adapter-unavailable',
        };
        if (process.env.NODE_ENV !== 'production') {
          response.token = token;
        }
        return created(response);
      },
      { mutation: true, ownerOnly: true },
    ),
  );

  // Accept is NOT a shopRoute: the invitee is not a member yet.
  // Authenticated user + token-hash lookup in platform context +
  // verified-email match (service enforces all three).
  app.post(
    '/shops/:shopId/members/accept',
    ...auth,
    handler(async (req) => {
      if (!req.user?.id) {
        throw new HttpError('UNAUTHORIZED', 'authentication required');
      }
      const shopId = parse(uuid, req.params.shopId);
      const body = parse(
        z.object({ token: z.string().min(16).max(200) }).strict(),
        req.body,
      );
      const result = await withTenantContext(
        pool,
        { userId: req.user.id, isPlatformAdmin: true },
        (client) =>
          acceptInvite(client, {
            shopId,
            userId: req.user.id,
            userEmail: req.user.email,
            emailVerified: req.user.emailVerified,
            token: body.token,
          }),
      );
      return created(result);
    }),
  );

  app.patch(
    '/shops/:shopId/members/:userId',
    ...auth,
    shopRoute(
      async (client, c) => {
        const targetUserId = parse(uuid, c.req.params.userId);
        const body = parse(
          z
            .object({
              role: z.enum(['OWNER', 'MANAGER']).optional(),
              status: z.enum(['active', 'removed']).optional(),
            })
            .strict()
            .refine((b) => b.role !== undefined || b.status !== undefined, {
              message: 'provide role and/or status',
            }),
          c.req.body,
        );
        return updateMember(client, {
          shopId: c.shopId,
          actorUserId: c.userId,
          actorRole: c.role,
          targetUserId,
          role: body.role,
          status: body.status,
        });
      },
      { mutation: true, ownerOnly: true },
    ),
  );

  app.delete(
    '/shops/:shopId/members/:userId',
    ...auth,
    shopRoute(
      async (client, c) => {
        const targetUserId = parse(uuid, c.req.params.userId);
        return removeMember(client, {
          shopId: c.shopId,
          actorUserId: c.userId,
          actorRole: c.role,
          targetUserId,
        });
      },
      { mutation: true, ownerOnly: true },
    ),
  );
}
