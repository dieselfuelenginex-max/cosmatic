import { z } from 'zod';
import { parse, created } from './http.js';
import * as platform from '../services/platform-admin.js';

export { PLATFORM_PERMISSION_MATRIX } from '../services/platform-admin.js';

/**
 * Platform admin API (spec §5.2, §5.10, §5.11, §3.4). Mounted by
 * app.js alongside routes.js:
 *   registerPlatformRoutes(app, ctx)
 * ctx contract: { requireAuth, shopRoute, userRoute, platformRoute,
 * pool }; platformRoute already enforces an active platform_admins
 * row and provides ctx.adminRole. Destructive actions additionally
 * require MFA (x-mfa-code header or challenge cookie) when the
 * admin has MFA enabled — see services/platform-admin.js.
 *
 * NOT duplicated here (already in routes.js):
 *   POST /platform/categories, POST /platform/brands,
 *   POST /platform/products (with variants).
 */

const uuid = z.string().uuid();
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const slug = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug must be lowercase kebab-case');
const dateTime = z.string().datetime({ offset: true });

export function registerPlatformRoutes(app, ctx) {
  const { requireAuth, platformRoute } = ctx;
  const auth = requireAuth ? [requireAuth] : [];
  const mfa = (client, c) =>
    platform.requireMfaIfEnabled(client, { userId: c.userId, req: c.req });

  // ---------------------------------------------------------- MFA
  app.get(
    '/platform/mfa',
    ...auth,
    platformRoute(async (client, c) =>
      platform.getMfaStatus(client, { userId: c.userId }),
    ),
  );

  app.post(
    '/platform/mfa/enroll',
    ...auth,
    platformRoute(async (client, c) => {
      const body = parse(
        z.object({ code: z.string().regex(/^\d{6}$/).optional() }).strict().default({}),
        c.req.body ?? {},
      );
      return platform.enrollMfa(client, {
        userId: c.userId,
        account: c.req.user?.email ?? c.req.user?.displayName ?? c.userId,
        currentCode: body.code ?? c.req.get?.('x-mfa-code'),
      });
    }),
  );

  app.post(
    '/platform/mfa/verify',
    ...auth,
    platformRoute(async (client, c) => {
      const body = parse(
        z.object({ code: z.string().regex(/^\d{6}$/) }).strict(),
        c.req.body,
      );
      return platform.verifyMfaEnrollment(client, {
        userId: c.userId,
        code: body.code,
      });
    }),
  );

  app.post(
    '/platform/mfa/challenge',
    ...auth,
    platformRoute(async (client, c) => {
      const body = parse(
        z.object({ code: z.string().regex(/^\d{6}$/) }).strict(),
        c.req.body,
      );
      return platform.challengeMfa(client, {
        userId: c.userId,
        code: body.code,
        req: c.req,
      });
    }),
  );

  // ----------------------------------------------------- overview
  app.get(
    '/platform/overview',
    ...auth,
    platformRoute(async (client) => platform.getOverview(client)),
  );

  // -------------------------------------------------------- shops
  app.get(
    '/platform/shops',
    ...auth,
    platformRoute(async (client, c) => {
      const query = parse(
        pagination.extend({
          search: z.string().min(1).max(100).optional(),
          status: z.enum(['active', 'suspended', 'closed']).optional(),
        }),
        c.req.query,
      );
      return platform.listShops(client, query);
    }),
  );

  app.patch(
    '/platform/shops/:id/status',
    ...auth,
    platformRoute(async (client, c) => {
      const shopId = parse(uuid, c.req.params.id);
      const body = parse(
        z
          .object({
            status: z.enum(['active', 'suspended', 'closed']),
            reason: z.string().min(1).max(500),
          })
          .strict(),
        c.req.body,
      );
      await mfa(client, c);
      return platform.setShopStatus(client, {
        actorUserId: c.userId,
        shopId,
        ...body,
      });
    }),
  );

  // ------------------------------------------- central catalog
  const catalogKinds = [
    {
      kind: 'categories',
      path: 'categories',
      statuses: ['active', 'archived'],
      patch: z
        .object({
          name: z.string().min(1).max(200).optional(),
          nameMy: z.string().max(200).nullable().optional(),
          slug: slug.optional(),
          parentId: uuid.nullable().optional(),
          description: z.string().max(2000).nullable().optional(),
          descriptionMy: z.string().max(2000).nullable().optional(),
          status: z.enum(['active', 'archived']).optional(),
        })
        .strict(),
    },
    {
      kind: 'brands',
      path: 'brands',
      statuses: ['active', 'archived'],
      patch: z
        .object({
          name: z.string().min(1).max(200).optional(),
          nameMy: z.string().max(200).nullable().optional(),
          slug: slug.optional(),
          description: z.string().max(2000).nullable().optional(),
          status: z.enum(['active', 'archived']).optional(),
        })
        .strict(),
    },
    {
      kind: 'products',
      path: 'products',
      statuses: ['draft', 'active', 'archived'],
      patch: z
        .object({
          name: z.string().min(1).max(200).optional(),
          nameMy: z.string().max(200).nullable().optional(),
          description: z.string().max(5000).nullable().optional(),
          descriptionMy: z.string().max(5000).nullable().optional(),
          categoryId: uuid.nullable().optional(),
          brandId: uuid.nullable().optional(),
          status: z.enum(['draft', 'active', 'archived']).optional(),
        })
        .strict(),
    },
    {
      kind: 'ingredients',
      path: 'ingredients',
      statuses: ['active', 'archived'],
      patch: z
        .object({
          name: z.string().min(1).max(200).optional(),
          nameMy: z.string().max(200).nullable().optional(),
          description: z.string().max(2000).nullable().optional(),
          status: z.enum(['active', 'archived']).optional(),
        })
        .strict(),
    },
  ];

  for (const { kind, path, statuses, patch } of catalogKinds) {
    app.get(
      `/platform/${path}`,
      ...auth,
      platformRoute(async (client, c) => {
        const query = parse(
          pagination.extend({
            search: z.string().min(1).max(100).optional(),
            status: z.enum(statuses).optional(),
          }),
          c.req.query,
        );
        const result = await platform.listCatalog(client, kind, query);
        return { [path]: result.items, total: result.total, limit: result.limit, offset: result.offset };
      }),
    );

    app.patch(
      `/platform/${path}/:id`,
      ...auth,
      platformRoute(async (client, c) => {
        const id = parse(uuid, c.req.params.id);
        const body = parse(patch, c.req.body);
        return platform.updateCatalog(client, kind, {
          actorUserId: c.userId,
          id,
          patch: body,
        });
      }),
    );

    // DELETE = archive (soft), never a hard delete of catalog rows.
    app.delete(
      `/platform/${path}/:id`,
      ...auth,
      platformRoute(async (client, c) => {
        const id = parse(uuid, c.req.params.id);
        await mfa(client, c);
        return platform.archiveCatalog(client, kind, {
          actorUserId: c.userId,
          id,
        });
      }),
    );
  }

  app.post(
    '/platform/ingredients',
    ...auth,
    platformRoute(async (client, c) => {
      const body = parse(
        z
          .object({
            name: z.string().min(1).max(200),
            nameMy: z.string().max(200).optional(),
            description: z.string().max(2000).optional(),
          })
          .strict(),
        c.req.body,
      );
      return created(
        await platform.createIngredient(client, { actorUserId: c.userId, body }),
      );
    }),
  );

  app.get(
    '/platform/products/:id',
    ...auth,
    platformRoute(async (client, c) => {
      const id = parse(uuid, c.req.params.id);
      return platform.getProductDetail(client, { id });
    }),
  );

  const variantBody = z
    .object({
      name: z.string().min(1).max(200),
      sku: z.string().max(100).optional(),
      barcode: z.string().max(100).optional(),
      attributes: z.record(z.unknown()).optional(),
    })
    .strict();
  const variantPatch = z
    .object({
      name: z.string().min(1).max(200).optional(),
      sku: z.string().max(100).nullable().optional(),
      barcode: z.string().max(100).nullable().optional(),
      attributes: z.record(z.unknown()).optional(),
      status: z.enum(['active', 'archived']).optional(),
    })
    .strict();

  app.post(
    '/platform/products/:id/variants',
    ...auth,
    platformRoute(async (client, c) => {
      const productId = parse(uuid, c.req.params.id);
      const body = parse(variantBody, c.req.body);
      return created(
        await platform.createVariant(client, {
          actorUserId: c.userId,
          productId,
          body,
        }),
      );
    }),
  );

  app.patch(
    '/platform/products/:id/variants/:variantId',
    ...auth,
    platformRoute(async (client, c) => {
      const productId = parse(uuid, c.req.params.id);
      const variantId = parse(uuid, c.req.params.variantId);
      const body = parse(variantPatch, c.req.body);
      return platform.updateVariant(client, {
        actorUserId: c.userId,
        productId,
        variantId,
        patch: body,
      });
    }),
  );

  app.delete(
    '/platform/products/:id/variants/:variantId',
    ...auth,
    platformRoute(async (client, c) => {
      const productId = parse(uuid, c.req.params.id);
      const variantId = parse(uuid, c.req.params.variantId);
      await mfa(client, c);
      return platform.archiveVariant(client, {
        actorUserId: c.userId,
        productId,
        variantId,
      });
    }),
  );

  app.post(
    '/platform/products/:id/ingredients',
    ...auth,
    platformRoute(async (client, c) => {
      const productId = parse(uuid, c.req.params.id);
      const body = parse(
        z
          .object({
            ingredientId: uuid,
            displayOrder: z.number().int().min(0).max(10000).default(0),
            notes: z.string().max(1000).nullable().optional(),
          })
          .strict(),
        c.req.body,
      );
      return created(
        await platform.linkProductIngredient(client, {
          actorUserId: c.userId,
          productId,
          ingredientId: body.ingredientId,
          displayOrder: body.displayOrder,
          notes: body.notes ?? null,
        }),
      );
    }),
  );

  app.delete(
    '/platform/products/:id/ingredients/:ingredientId',
    ...auth,
    platformRoute(async (client, c) => {
      const productId = parse(uuid, c.req.params.id);
      const ingredientId = parse(uuid, c.req.params.ingredientId);
      await mfa(client, c);
      return platform.unlinkProductIngredient(client, {
        actorUserId: c.userId,
        productId,
        ingredientId,
      });
    }),
  );

  // -------------------------------------------------------- plans
  app.get(
    '/platform/plans',
    ...auth,
    platformRoute(async (client) => platform.listPlans(client)),
  );

  app.patch(
    '/platform/plans/:id',
    ...auth,
    platformRoute(async (client, c) => {
      const planId = parse(uuid, c.req.params.id);
      const limitValue = z.number().int().min(0).nullable();
      const body = parse(
        z
          .object({
            name: z.string().min(1).max(200).optional(),
            priceMinor: z.number().int().min(0).optional(),
            billingPeriod: z.enum(['monthly', 'yearly']).optional(),
            status: z.enum(['active', 'archived']).optional(),
            limits: z
              .object({
                managers: limitValue.optional(),
                products: limitValue.optional(),
                orders_per_month: limitValue.optional(),
                trial_days: limitValue.optional(),
                grace_days: limitValue.optional(),
              })
              .strict()
              .optional(),
          })
          .strict()
          .refine((b) => Object.keys(b).length > 0, {
            message: 'provide at least one field to update',
          }),
        c.req.body,
      );
      await mfa(client, c);
      return platform.updatePlan(client, {
        actorUserId: c.userId,
        planId,
        patch: body,
      });
    }),
  );

  // ------------------------------------------------ subscriptions
  app.get(
    '/platform/subscriptions',
    ...auth,
    platformRoute(async (client, c) => {
      const query = parse(
        pagination.extend({
          search: z.string().min(1).max(100).optional(),
          status: z
            .enum(['trialing', 'active', 'past_due', 'cancelled', 'expired'])
            .optional(),
          planCode: z.string().min(1).max(50).optional(),
          shopId: uuid.optional(),
        }),
        c.req.query,
      );
      return platform.listSubscriptions(client, query);
    }),
  );

  app.post(
    '/platform/shops/:id/subscription',
    ...auth,
    platformRoute(async (client, c) => {
      const shopId = parse(uuid, c.req.params.id);
      const body = parse(
        z
          .object({
            action: z.enum(['change', 'extend', 'suspend', 'activate']),
            planCode: z.string().min(1).max(50).optional(),
            planId: uuid.optional(),
            status: z.enum(['trialing', 'active', 'past_due']).optional(),
            extendDays: z.number().int().min(1).max(3660).optional(),
            periodEnd: dateTime.optional(),
            reason: z.string().min(1).max(500),
          })
          .strict()
          .refine(
            (b) => b.action !== 'change' || b.planCode || b.planId,
            { message: 'change requires planCode or planId' },
          )
          .refine(
            (b) => b.action !== 'extend' || b.extendDays || b.periodEnd,
            { message: 'extend requires extendDays or periodEnd' },
          ),
        c.req.body,
      );
      await mfa(client, c);
      return platform.changeShopSubscription(client, {
        actorUserId: c.userId,
        shopId,
        ...body,
      });
    }),
  );

  // ----------------------------------------------------- invoices
  app.get(
    '/platform/invoices',
    ...auth,
    platformRoute(async (client, c) => {
      const query = parse(
        pagination.extend({
          shopId: uuid.optional(),
          status: z.enum(['issued', 'paid', 'void', 'overdue']).optional(),
        }),
        c.req.query,
      );
      return platform.listPlatformInvoices(client, query);
    }),
  );

  app.post(
    '/platform/invoices',
    ...auth,
    platformRoute(async (client, c) => {
      const body = parse(
        z
          .object({
            shopId: uuid,
            subscriptionId: uuid.optional(),
            dueAt: dateTime.optional(),
          })
          .strict(),
        c.req.body,
      );
      await mfa(client, c);
      return created(
        await platform.createPlatformInvoice(client, {
          actorUserId: c.userId,
          ...body,
        }),
      );
    }),
  );

  app.post(
    '/platform/invoices/:id/payments',
    ...auth,
    platformRoute(async (client, c) => {
      const invoiceId = parse(uuid, c.req.params.id);
      const body = parse(
        z
          .object({
            amountMinor: z.number().int().positive(),
            paymentMethod: z.enum([
              'cash',
              'kbzpay',
              'wavepay',
              'cb_pay',
              'bank_transfer',
              'other',
            ]),
            externalReference: z.string().max(200).optional(),
          })
          .strict(),
        c.req.body,
      );
      await mfa(client, c);
      return created(
        await platform.recordPlatformInvoicePayment(client, {
          actorUserId: c.userId,
          invoiceId,
          ...body,
        }),
      );
    }),
  );

  // ---------------------------------------------- audit / events
  app.get(
    '/platform/audit-logs',
    ...auth,
    platformRoute(async (client, c) => {
      const query = parse(
        pagination.extend({
          search: z.string().min(1).max(100).optional(),
          action: z.string().min(1).max(100).optional(),
          shopId: uuid.optional(),
          actorUserId: uuid.optional(),
          entityType: z.string().min(1).max(100).optional(),
          from: dateTime.optional(),
          to: dateTime.optional(),
        }),
        c.req.query,
      );
      return platform.listAuditLogs(client, query);
    }),
  );

  app.get(
    '/platform/system-events',
    ...auth,
    platformRoute(async (client, c) => {
      const query = parse(
        pagination.extend({
          eventType: z.string().min(1).max(100).optional(),
          severity: z.enum(['info', 'warning', 'error', 'critical']).optional(),
          from: dateTime.optional(),
          to: dateTime.optional(),
        }),
        c.req.query,
      );
      return platform.listSystemEvents(client, query);
    }),
  );

  // ------------------------------------------------------- admins
  app.get(
    '/platform/admins',
    ...auth,
    platformRoute(async (client) => platform.listAdmins(client)),
  );

  app.post(
    '/platform/admins',
    ...auth,
    platformRoute(async (client, c) => {
      const body = parse(
        z
          .object({
            userId: uuid.optional(),
            email: z.string().email().max(200).optional(),
            role: z.enum(['super_admin', 'catalog_admin', 'support']),
          })
          .strict()
          .refine((b) => Boolean(b.userId) !== Boolean(b.email), {
            message: 'provide exactly one of userId / email',
          }),
        c.req.body,
      );
      await mfa(client, c);
      return created(
        await platform.provisionAdmin(client, {
          actorUserId: c.userId,
          actorRole: c.adminRole,
          ...body,
        }),
      );
    }),
  );

  app.delete(
    '/platform/admins/:userId',
    ...auth,
    platformRoute(async (client, c) => {
      const targetUserId = parse(uuid, c.req.params.userId);
      await mfa(client, c);
      return platform.revokeAdmin(client, {
        actorUserId: c.userId,
        actorRole: c.adminRole,
        targetUserId,
      });
    }),
  );
}
