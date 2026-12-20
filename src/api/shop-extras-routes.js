import { z } from 'zod';
import { parse, created, HttpError } from './http.js';
import { writeAuditLog } from '../services/audit.js';

const audit = (client, c, action, entityType, entityId, afterData) =>
  writeAuditLog(client, {
    shopId: c.shopId,
    actorUserId: c.userId,
    action,
    entityType,
    entityId,
    afterData,
  });

/**
 * Missing shop-module APIs (spec §5.6, §5.9, §5.10, §5.12).
 * Mounted by app.js alongside routes.js:
 *   registerShopExtrasRoutes(app, ctx)
 * Existing routes.js already covers customer create/list, finance
 * categories/transactions, and GET subscription — not duplicated.
 * This file adds customer addresses CRUD, the finance report,
 * subscription invoice history, and AI settings.
 */

const uuid = z.string().uuid();
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});
// Accept a full ISO datetime or a plain YYYY-MM-DD date.
const dateInput = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}([T ].*)?$/, 'expected ISO date or datetime')
  .transform((value, ctx) => {
    const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'invalid date' });
      return z.NEVER;
    }
    return date.toISOString();
  });

async function assertCustomer(client, shopId, customerId) {
  const { rows } = await client.query(
    `SELECT id FROM customers WHERE shop_id = $1 AND id = $2`,
    [shopId, customerId],
  );
  if (rows.length === 0) throw new HttpError('NOT_FOUND', 'customer not found');
}

async function clearDefaultAddress(client, shopId, customerId, exceptId = null) {
  await client.query(
    `UPDATE customer_addresses
        SET is_default = false, updated_at = now()
      WHERE shop_id = $1 AND customer_id = $2 AND is_default
        AND ($3::uuid IS NULL OR id <> $3)`,
    [shopId, customerId, exceptId],
  );
}

export function registerShopExtrasRoutes(app, ctx) {
  const { requireAuth, shopRoute } = ctx;
  const auth = requireAuth ? [requireAuth] : [];

  // ------------------------------------------ customer addresses
  const addressBody = z
    .object({
      label: z.string().max(100).nullable().optional(),
      recipientName: z.string().max(200).nullable().optional(),
      phone: z.string().max(50).nullable().optional(),
      addressText: z.string().min(1).max(1000),
      isDefault: z.boolean().default(false),
    })
    .strict();
  const addressPatch = addressBody.partial().extend({
    addressText: z.string().min(1).max(1000).optional(),
  });

  app.get(
    '/shops/:shopId/customers/:id/addresses',
    ...auth,
    shopRoute(async (client, c) => {
      const customerId = parse(uuid, c.req.params.id);
      await assertCustomer(client, c.shopId, customerId);
      const { rows } = await client.query(
        `SELECT id, customer_id, label, recipient_name, phone,
                address_text, is_default, created_at, updated_at
           FROM customer_addresses
          WHERE shop_id = $1 AND customer_id = $2
          ORDER BY is_default DESC, created_at LIMIT 100`,
        [c.shopId, customerId],
      );
      return { addresses: rows };
    }),
  );

  app.post(
    '/shops/:shopId/customers/:id/addresses',
    ...auth,
    shopRoute(
      async (client, c) => {
        const customerId = parse(uuid, c.req.params.id);
        const body = parse(addressBody, c.req.body);
        await assertCustomer(client, c.shopId, customerId);
        if (body.isDefault) {
          await clearDefaultAddress(client, c.shopId, customerId);
        }
        const { rows } = await client.query(
          `INSERT INTO customer_addresses
             (shop_id, customer_id, label, recipient_name, phone,
              address_text, is_default)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, customer_id, label, recipient_name, phone,
                     address_text, is_default, created_at, updated_at`,
          [
            c.shopId,
            customerId,
            body.label ?? null,
            body.recipientName ?? null,
            body.phone ?? null,
            body.addressText,
            body.isDefault,
          ],
        );
        // Address text / phone are PII — never audit them.
        await audit(client, c, 'customer.address.create', 'customer', customerId, {
          addressId: rows[0].id,
          isDefault: body.isDefault,
        });
        return created({ address: rows[0] });
      },
      { mutation: true },
    ),
  );

  app.patch(
    '/shops/:shopId/customers/:id/addresses/:addressId',
    ...auth,
    shopRoute(
      async (client, c) => {
        const customerId = parse(uuid, c.req.params.id);
        const addressId = parse(uuid, c.req.params.addressId);
        const body = parse(
          addressPatch.refine((b) => Object.keys(b).length > 0, {
            message: 'provide at least one field to update',
          }),
          c.req.body,
        );
        await assertCustomer(client, c.shopId, customerId);
        if (body.isDefault) {
          await clearDefaultAddress(client, c.shopId, customerId, addressId);
        }
        const fields = {
          label: 'label',
          recipientName: 'recipient_name',
          phone: 'phone',
          addressText: 'address_text',
          isDefault: 'is_default',
        };
        const entries = Object.entries(body).filter(
          ([key, value]) => value !== undefined && fields[key],
        );
        const sets = entries.map(([key], i) => `${fields[key]} = $${i + 4}`);
        const { rows } = await client.query(
          `UPDATE customer_addresses
              SET ${sets.join(', ')}, updated_at = now()
            WHERE shop_id = $1 AND customer_id = $2 AND id = $3
            RETURNING id, customer_id, label, recipient_name, phone,
                      address_text, is_default, created_at, updated_at`,
          [c.shopId, customerId, addressId, ...entries.map(([, v]) => v)],
        );
        if (rows.length === 0) throw new HttpError('NOT_FOUND', 'address not found');
        await audit(client, c, 'customer.address.update', 'customer', customerId, {
          addressId,
          fields: entries.map(([key]) => key),
        });
        return { address: rows[0] };
      },
      { mutation: true },
    ),
  );

  app.delete(
    '/shops/:shopId/customers/:id/addresses/:addressId',
    ...auth,
    shopRoute(
      async (client, c) => {
        const customerId = parse(uuid, c.req.params.id);
        const addressId = parse(uuid, c.req.params.addressId);
        await assertCustomer(client, c.shopId, customerId);
        const { rowCount } = await client.query(
          `DELETE FROM customer_addresses
            WHERE shop_id = $1 AND customer_id = $2 AND id = $3`,
          [c.shopId, customerId, addressId],
        );
        if (rowCount === 0) throw new HttpError('NOT_FOUND', 'address not found');
        await audit(client, c, 'customer.address.delete', 'customer', customerId, {
          addressId,
        });
        return { removed: true, addressId };
      },
      { mutation: true },
    ),
  );

  // --------------------------------------------- finance report
  // Manual income/expense register totals (OD-13): order payments
  // are NOT included. Range is [from, to); both optional.
  app.get(
    '/shops/:shopId/finance/report',
    ...auth,
    shopRoute(async (client, c) => {
      const query = parse(
        z.object({ from: dateInput.optional(), to: dateInput.optional() }),
        c.req.query,
      );
      if (query.from && query.to && query.from >= query.to) {
        throw new HttpError('VALIDATION', 'from must be before to');
      }
      const shop = await client.query(
        `SELECT currency_code FROM shops WHERE id = $1`,
        [c.shopId],
      );
      const { rows } = await client.query(
        `SELECT t.direction,
                t.category_id,
                COALESCE(cat.name, 'Uncategorized') AS category_name,
                count(*)::int AS transaction_count,
                sum(t.amount_minor)::bigint AS total_minor
           FROM financial_transactions t
           LEFT JOIN financial_categories cat
             ON cat.shop_id = t.shop_id AND cat.id = t.category_id
          WHERE t.shop_id = $1
            AND ($2::timestamptz IS NULL OR t.occurred_at >= $2)
            AND ($3::timestamptz IS NULL OR t.occurred_at < $3)
          GROUP BY t.direction, t.category_id, cat.name
          ORDER BY t.direction, total_minor DESC`,
        [c.shopId, query.from ?? null, query.to ?? null],
      );
      const byCategory = rows.map((r) => ({
        direction: r.direction,
        categoryId: r.category_id,
        categoryName: r.category_name,
        transactionCount: r.transaction_count,
        totalMinor: Number(r.total_minor),
      }));
      const sumFor = (direction) =>
        byCategory
          .filter((r) => r.direction === direction)
          .reduce((sum, r) => sum + r.totalMinor, 0);
      const incomeMinor = sumFor('income');
      const expenseMinor = sumFor('expense');
      return {
        currencyCode: shop.rows[0].currency_code,
        from: query.from ?? null,
        to: query.to ?? null,
        incomeMinor,
        expenseMinor,
        netMinor: incomeMinor - expenseMinor,
        byCategory,
        note: 'Manual income/expense records only; order payments are not included.',
      };
    }),
  );

  // --------------------------------------- subscription invoices
  app.get(
    '/shops/:shopId/subscription/invoices',
    ...auth,
    shopRoute(async (client, c) => {
      const { limit, offset } = parse(pagination, c.req.query);
      const { rows } = await client.query(
        `SELECT i.id, i.subscription_id, i.invoice_number,
                i.amount_minor::bigint AS amount_minor, i.currency_code,
                i.status, i.issued_at, i.due_at, i.paid_at,
                COALESCE(pay.paid_minor, 0)::bigint AS paid_minor
           FROM subscription_invoices i
           LEFT JOIN (
             SELECT subscription_invoice_id, sum(amount_minor) AS paid_minor
               FROM subscription_payments
              WHERE shop_id = $1
              GROUP BY subscription_invoice_id
           ) pay ON pay.subscription_invoice_id = i.id
          WHERE i.shop_id = $1
          ORDER BY i.issued_at DESC
          LIMIT $2 OFFSET $3`,
        [c.shopId, limit, offset],
      );
      return {
        invoices: rows.map((r) => ({
          ...r,
          amount_minor: Number(r.amount_minor),
          paid_minor: Number(r.paid_minor),
        })),
        limit,
        offset,
      };
    }),
  );

  // ------------------------------------------------ AI settings
  // Provider is owner-selected and stays disabled until configured
  // (spec §5.12): no provider is defaulted or invented here. The
  // deterministic rule-based assistant keeps working regardless.
  async function aiSettingsView(client, shopId) {
    const { rows } = await client.query(
      `SELECT shop_id, enabled, provider, model, daily_message_limit,
              updated_at
         FROM shop_ai_settings WHERE shop_id = $1`,
      [shopId],
    );
    const settings = rows[0] ?? {
      shop_id: shopId,
      enabled: false,
      provider: null,
      model: null,
      daily_message_limit: null,
      updated_at: null,
    };
    const runtimeProvider = process.env.AI_PROVIDER || null;
    const configured = Boolean(runtimeProvider);
    // Usage: no assistant usage-log table exists yet and the
    // deterministic assistant does not write audit rows, so this
    // counts future 'assistant.*' audit actions and is normally 0.
    const usage = await client.query(
      `SELECT count(*)::int AS messages,
              count(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int
                AS messages_today
         FROM audit_logs
        WHERE shop_id = $1 AND action LIKE 'assistant.%'`,
      [shopId],
    );
    return {
      settings: {
        enabled: settings.enabled,
        provider: settings.provider,
        model: settings.model,
        dailyMessageLimit: settings.daily_message_limit,
        updatedAt: settings.updated_at,
      },
      runtime: {
        configured,
        provider: runtimeProvider,
        available:
          settings.enabled &&
          configured &&
          (!settings.provider || settings.provider === runtimeProvider),
        status: !configured
          ? 'disabled-no-provider-configured'
          : settings.enabled
            ? 'enabled'
            : 'disabled-by-shop',
      },
      usage: {
        messages: usage.rows[0].messages,
        messagesToday: usage.rows[0].messages_today,
        source:
          'audit_logs assistant.* actions; no assistant usage-log table yet, deterministic assistant calls are not metered',
      },
    };
  }

  app.get(
    '/shops/:shopId/ai-settings',
    ...auth,
    shopRoute(async (client, c) => aiSettingsView(client, c.shopId)),
  );

  app.patch(
    '/shops/:shopId/ai-settings',
    ...auth,
    shopRoute(
      async (client, c) => {
        const body = parse(
          z
            .object({
              enabled: z.boolean().optional(),
              provider: z
                .string()
                .min(1)
                .max(50)
                .regex(/^[a-z0-9][a-z0-9_-]*$/, 'provider must be a slug')
                .nullable()
                .optional(),
              model: z.string().min(1).max(100).nullable().optional(),
              dailyMessageLimit: z
                .number()
                .int()
                .min(0)
                .max(1000000)
                .nullable()
                .optional(),
            })
            .strict()
            .refine((b) => Object.keys(b).length > 0, {
              message: 'provide at least one field to update',
            }),
          c.req.body,
        );
        const current = await client.query(
          `SELECT enabled, provider, model, daily_message_limit
             FROM shop_ai_settings WHERE shop_id = $1`,
          [c.shopId],
        );
        const merged = {
          enabled: body.enabled ?? current.rows[0]?.enabled ?? false,
          provider:
            body.provider !== undefined
              ? body.provider
              : (current.rows[0]?.provider ?? null),
          model:
            body.model !== undefined
              ? body.model
              : (current.rows[0]?.model ?? null),
          dailyMessageLimit:
            body.dailyMessageLimit !== undefined
              ? body.dailyMessageLimit
              : (current.rows[0]?.daily_message_limit ?? null),
        };
        if (merged.enabled && !merged.provider && !process.env.AI_PROVIDER) {
          throw new HttpError(
            'VALIDATION',
            'cannot enable AI: no provider selected and AI_PROVIDER is not configured',
          );
        }
        await client.query(
          `INSERT INTO shop_ai_settings
             (shop_id, enabled, provider, model, daily_message_limit,
              updated_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (shop_id) DO UPDATE
             SET enabled = EXCLUDED.enabled,
                 provider = EXCLUDED.provider,
                 model = EXCLUDED.model,
                 daily_message_limit = EXCLUDED.daily_message_limit,
                 updated_by_user_id = EXCLUDED.updated_by_user_id,
                 updated_at = now()`,
          [
            c.shopId,
            merged.enabled,
            merged.provider,
            merged.model,
            merged.dailyMessageLimit,
            c.userId,
          ],
        );
        await audit(client, c, 'shop.ai_settings_update', 'shop', c.shopId, merged);
        return aiSettingsView(client, c.shopId);
      },
      { mutation: true, ownerOnly: true },
    ),
  );
}
