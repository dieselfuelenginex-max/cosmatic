import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTenantContext } from '../db/tenant-context.js';
import { parse, created, HttpError, handler } from './http.js';
import { audit, beginIdempotency } from './context.js';
import { setPrice } from '../services/pricing.js';
import {
  applyInventoryMovement,
  getQuantityOnHand,
  setStockQuantity,
} from '../services/inventory.js';
import {
  createDraftOrder,
  confirmOrder,
  completeOrder,
  cancelOrder,
  transitionOrderStatus,
  releaseExpiredReservations,
} from '../services/orders.js';
import {
  beginPublicCheckoutIdempotency,
  peekPublicCheckoutIdempotency,
} from '../services/idempotency.js';
import {
  assertPublicRateLimit,
  resetPublicRateLimits,
} from '../services/rate-limit.js';
import {
  getSlipStorage,
  slipViewForOrder,
  validateSlipDataUrl,
} from '../storage/slip-storage.js';
import {
  resolvePublicShop,
  listPublicProducts,
  getPublicProductDetail,
  placePublicOrder,
  fetchAssistantProducts,
  normalizePaymentInfo,
} from '../services/storefront.js';
import {
  allocatePayment,
  recordRefund,
  getOrderPaymentStatus,
} from '../services/payments.js';
import {
  createFinancialCategory,
  recordFinancialTransaction,
} from '../services/finance.js';
import {
  startTrialSubscription,
  getSubscriptionStatus,
  assertWithinLimit,
} from '../services/subscriptions.js';
import { PAYMENT_METHODS } from '../db/schema/orders.js';
import { createShopProduct } from '../services/shop-products.js';
import { seedDemoProducts, DEMO_PRODUCTS } from '../services/demo-seed.js';
import { buildAssistantReplyWithProvider } from '../services/assistant.js';
import { notifyOwnersOfOrder, processDeliveries, telegramConfig } from '../communication/telegram.js';
import {
  brandingView,
  clearShopBrandingImage,
  uploadShopBrandingImage,
} from '../services/shop-branding.js';
import { deleteProductImageObject } from '../storage/product-images.js';
import {
  ensurePaymentMethods, listPaymentMethods, updatePaymentMethods,
  verifyPayment, rejectPayment, collectCod, resubmitPaymentClaim,
  getPaymentHistory,
} from '../services/shop-payments.js';

/**
 * Slice 4 core API. All shop routes run inside one tenant-context
 * transaction (see context.js). Money is integer minor units.
 * Non-member shop access is 404 (existence not leaked).
 * Owner-only: refunds (money leaving the shop).
 *
 * Phase 2A adds unauthenticated /public/shops/:slug storefront
 * routes (requireAuth prefixes in context.js do not include
 * /public). Public POSTs are rate-limited per IP via the shared
 * PostgreSQL limiter (services/rate-limit.js). Hardening: public
 * checkout supports an optional Idempotency-Key (shop-scoped,
 * replay/conflict semantics in services/idempotency.js), payment
 * status is separate from fulfillment status, and expired stock
 * reservations release via POST /shops/:shopId/orders/release-expired.
 */

const uuid = z.string().uuid();
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});
const slug = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug must be lowercase kebab-case');

const createShopBody = z.object({
  name: z.string().min(1).max(200),
  slug,
  currencyCode: z.string().length(3).default('MMK'),
});

const stringList = z.array(z.string().min(1).max(100)).max(20).optional();
const shopProductBody = z
  .object({
    centralProductId: uuid.optional(),
    customName: z.string().min(1).max(200).optional(),
    customDescription: z.string().max(2000).optional(),
    displayNameOverride: z.string().max(200).optional(),
    // Product metadata (migration 0012), all optional.
    category: z
      .enum(['cleanser', 'serum', 'moisturizer', 'sunscreen', 'makeup', 'other'])
      .optional(),
    imageUrl: z.string().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'imageUrl must be http(s)').optional(),
    skinTypes: stringList,
    targetConcerns: stringList,
    keyIngredients: stringList,
    howToUse: z.string().max(2000).optional(),
    avoidWarnings: z.string().max(2000).optional(),
    isPublished: z.boolean().optional(),
    variants: z
      .array(
        z
          .object({
            centralVariantId: uuid.optional(),
            customVariantName: z.string().min(1).max(200).optional(),
            sku: z.string().max(100).optional(),
            expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            barcode: z.string().min(3).max(64).optional(),
            priceMinor: z.number().int().min(0).optional(),
            stockQuantity: z.number().int().min(0).max(1000000).optional(),
          })
          .refine((v) => Boolean(v.centralVariantId) !== Boolean(v.customVariantName), {
            message: 'variant needs exactly one of centralVariantId / customVariantName',
          }),
      )
      .min(1)
      .max(50),
  })
  .refine((b) => Boolean(b.centralProductId) !== Boolean(b.customName), {
    message: 'exactly one of centralProductId / customName is required',
  });

// ------------------------------------------------- public rate limit
// Shared PostgreSQL-backed limiter (services/rate-limit.js);
// resetPublicRateLimits is re-exported for existing tests/tools.
export { resetPublicRateLimits };

function validatePaymentSlip(slip, paymentMethod) {
  if (slip === undefined || slip === null) {
    if (['kbzpay','wavepay','bank_transfer'].includes(paymentMethod)) {
      throw new HttpError(
        'VALIDATION',
        `paymentSlip is required for ${paymentMethod}`,
      );
    }
    return null;
  }
  // Shape + <=2MB + magic-byte verification; declared MIME type
  // must match the actual file signature (storage/slip-storage.js).
  validateSlipDataUrl(slip);
  return slip;
}

export function registerRoutes(app, ctx) {
  const { requireAuth, shopRoute, userRoute, platformRoute, pool } = ctx;
  app.use(requireAuth);

  // ---------------------------------------------------------- shops
  app.post(
    '/shops',
    handler(async (req) => {
      const body = parse(createShopBody, req.body);
      const shopId = randomUUID();
      const result = await withTenantContext(
        pool,
        { shopId, userId: req.user.id },
        async (client) => {
          const currency = await client.query(
            'SELECT code FROM currencies WHERE code = $1',
            [body.currencyCode],
          );
          if (currency.rows.length === 0) {
            throw new HttpError('VALIDATION', `unknown currency: ${body.currencyCode}`);
          }
          const shop = await client.query(
            `INSERT INTO shops (id, name, slug, currency_code, created_by_user_id)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, name, slug, currency_code, status, logo_url, banner_url, created_at`,
            [shopId, body.name, body.slug, body.currencyCode, req.user.id],
          );
          await client.query(
            `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
             VALUES ($1, $2, 'OWNER', 'active', now())`,
            [shopId, req.user.id],
          );
          await client.query(
            `INSERT INTO shop_settings (shop_id, updated_by_user_id) VALUES ($1, $2)`,
            [shopId, req.user.id],
          );
          await ensurePaymentMethods(client, shopId, { legacy: false, userId: req.user.id });
          const subscription = await startTrialSubscription(client, { shopId });
          await audit(
            client,
            { shopId, userId: req.user.id },
            'shop.create',
            'shop',
            shopId,
            { name: body.name, slug: body.slug },
          );
          return { shop: shop.rows[0], role: 'OWNER', subscriptionId: subscription.id };
        },
      );
      return created(result);
    }),
  );

  app.get(
    '/shops',
    handler(async (req) => {
      // Membership list spans shops, so this trusted server query
      // runs in platform context with the internal user id as the
      // only filter (shop_members RLS has no self-lookup policy).
      const shops = await withTenantContext(
        pool,
        { userId: req.user.id, isPlatformAdmin: true },
        async (client) => {
          const { rows } = await client.query(
            `SELECT s.id, s.name, s.slug, s.currency_code, s.status, s.logo_url, s.banner_url, m.role
               FROM shop_members m
               JOIN shops s ON s.id = m.shop_id
              WHERE m.user_id = $1 AND m.status = 'active'
              ORDER BY s.created_at`,
            [req.user.id],
          );
          return rows;
        },
      );
      return { shops };
    }),
  );

  app.get(
    '/shops/:shopId',
    shopRoute(async (client, { shopId, role }) => {
      const { rows } = await client.query(
        `SELECT id, name, slug, currency_code, status, payment_info,
                logo_url, banner_url, created_at
           FROM shops WHERE id = $1`,
        [shopId],
      );
      return {
        shop: { ...rows[0], payment_info: normalizePaymentInfo(rows[0].payment_info),
                paymentMethods: await listPaymentMethods(client, shopId) },
        role,
      };
    }),
  );

  // Owner-only storefront settings: slug + payment accounts +
  // branding image URLs (logoUrl/bannerUrl, explicit null clears;
  // http(s) URL is the fallback when R2 upload is unconfigured).
  // paymentInfo merges per key (explicit null clears that account);
  // slug uniqueness is enforced by the DB constraint (409).
  const brandingUrlBody = z
    .string()
    .url()
    .max(2048)
    .refine((u) => /^https?:\/\//i.test(u), 'image URL must be http(s)')
    .nullable()
    .optional();
  const paymentAccountBody = z
    .object({
      name: z.string().min(1).max(100),
      phone: z.string().min(5).max(50),
    })
    .strict();
  app.patch(
    '/shops/:shopId/settings',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z
            .object({
              slug: slug.optional(),
              paymentInfo: z
                .object({
                  kbzpay: paymentAccountBody.nullable().optional(),
                  wavepay: paymentAccountBody.nullable().optional(),
                })
                .strict()
                .nullable()
                .optional(),
              logoUrl: brandingUrlBody,
              bannerUrl: brandingUrlBody,
            })
            .strict()
            .refine(
              (b) =>
                b.slug !== undefined ||
                b.paymentInfo !== undefined ||
                b.logoUrl !== undefined ||
                b.bannerUrl !== undefined,
              { message: 'provide slug, paymentInfo, logoUrl and/or bannerUrl' },
            ),
          c.req.body,
        );
        const current = await client.query(
          `SELECT slug, payment_info, logo_url, banner_url,
                  logo_object_key, banner_object_key
             FROM shops WHERE id = $1`,
          [c.shopId],
        );
        const paymentInfo = normalizePaymentInfo(current.rows[0].payment_info);
        if (body.paymentInfo !== undefined) {
          if (body.paymentInfo === null) {
            paymentInfo.kbzpay = null;
            paymentInfo.wavepay = null;
          } else {
            if (body.paymentInfo.kbzpay !== undefined) {
              paymentInfo.kbzpay = body.paymentInfo.kbzpay;
            }
            if (body.paymentInfo.wavepay !== undefined) {
              paymentInfo.wavepay = body.paymentInfo.wavepay;
            }
          }
        }
        const cur = current.rows[0];
        const logoUrl = body.logoUrl !== undefined ? body.logoUrl : cur.logo_url;
        const bannerUrl =
          body.bannerUrl !== undefined ? body.bannerUrl : cur.banner_url;
        // A changed URL orphans the uploaded object: drop its key
        // (deleted best-effort below). Re-saving the same URL keeps it.
        const logoKey = logoUrl === cur.logo_url ? cur.logo_object_key : null;
        const bannerKey =
          bannerUrl === cur.banner_url ? cur.banner_object_key : null;
        let updated;
        try {
          updated = await client.query(
            `UPDATE shops
                SET slug = $2, payment_info = $3::jsonb,
                    logo_url = $4, banner_url = $5,
                    logo_object_key = $6, banner_object_key = $7,
                    updated_at = now()
              WHERE id = $1
              RETURNING id, name, slug, currency_code, payment_info,
                        logo_url, banner_url`,
            [
              c.shopId,
              body.slug ?? cur.slug,
              JSON.stringify(paymentInfo),
              logoUrl,
              bannerUrl,
              logoKey,
              bannerKey,
            ],
          );
        } catch (err) {
          if (err.code === '23505') {
            throw new HttpError('DUPLICATE', 'slug is already in use');
          }
          throw err;
        }
        const shop = {
          ...updated.rows[0],
          payment_info: normalizePaymentInfo(updated.rows[0].payment_info),
        };
        if (body.paymentInfo !== undefined) {
          const curMethods = await listPaymentMethods(client, c.shopId);
          await updatePaymentMethods(client, { shopId: c.shopId, userId: c.userId,
            methods: curMethods.map((m) => (m.method === 'kbzpay' || m.method === 'wavepay')
              ? { ...m, enabled: Boolean(shop.payment_info[m.method]),
                  accountHolderName: shop.payment_info[m.method]?.name ?? null,
                  accountNumber: shop.payment_info[m.method]?.phone ?? null }
              : m) });
        }
        await audit(client, c, 'shop.settings_update', 'shop', c.shopId, {
          slug: shop.slug,
          paymentInfo: shop.payment_info,
          ...brandingView(shop),
        });
        if (!logoKey && cur.logo_object_key) {
          await deleteProductImageObject(cur.logo_object_key);
        }
        if (!bannerKey && cur.banner_object_key) {
          await deleteProductImageObject(cur.banner_object_key);
        }
        return { shop };
      },
      { mutation: true, ownerOnly: true },
    ),
  );

  app.get('/shops/:shopId/payment-methods', shopRoute(async (client, c) => ({
    paymentMethods: await listPaymentMethods(client, c.shopId),
  })));
  const paymentMethodBody = z.object({
    method: z.enum(['kbzpay','wavepay','bank_transfer','cod']),
    enabled: z.boolean(),
    accountHolderName: z.string().max(100).nullable().optional(),
    accountNumber: z.string().max(50).nullable().optional(),
    bankName: z.string().max(100).nullable().optional(),
    qrImageUrl: z.string().url().max(2048).refine((u)=>/^https?:\/\//i.test(u)).nullable().optional(),
    instructions: z.string().max(1000).nullable().optional(),
    displayOrder: z.number().int().min(0).max(999).optional(),
  }).strict();
  app.put('/shops/:shopId/payment-methods', shopRoute(async (client, c) => {
    const body = parse(z.object({ paymentMethods: z.array(paymentMethodBody).min(1).max(4) }).strict(), c.req.body);
    const paymentMethods = await updatePaymentMethods(client, {
      shopId: c.shopId, userId: c.userId, methods: body.paymentMethods });
    return { paymentMethods };
  }, { mutation: true, ownerOnly: true }));

  // Owner-only branding image upload (logo/banner) via the shared
  // product-image R2 pipeline; 503 when R2 is unconfigured (the
  // settings URL fallback above still works, e.g. staging).
  app.post(
    '/shops/:shopId/branding/:kind/upload',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z
            .object({
              contentType: z.string().min(1).max(100),
              dataBase64: z.string().min(1),
            })
            .strict(),
          c.req.body,
        );
        const result = await uploadShopBrandingImage(client, {
          shopId: c.shopId,
          kind: c.req.params.kind,
          body,
        });
        await audit(client, c, 'shop.branding_upload', 'shop', c.shopId, {
          kind: result.kind,
          url: result.url,
        });
        if (result.previousObjectKey) {
          await deleteProductImageObject(result.previousObjectKey);
        }
        return { branding: { kind: result.kind, url: result.url } };
      },
      { mutation: true, ownerOnly: true },
    ),
  );

  app.delete(
    '/shops/:shopId/branding/:kind',
    shopRoute(
      async (client, c) => {
        const previousObjectKey = await clearShopBrandingImage(client, {
          shopId: c.shopId,
          kind: c.req.params.kind,
        });
        await audit(client, c, 'shop.branding_clear', 'shop', c.shopId, {
          kind: c.req.params.kind,
        });
        if (previousObjectKey) {
          await deleteProductImageObject(previousObjectKey);
        }
        return { branding: { kind: c.req.params.kind, url: null } };
      },
      { mutation: true, ownerOnly: true },
    ),
  );

  // -------------------------------------- public storefront (2A)
  // No auth. Unknown/inactive slug is always 404. Shop resolution
  // is platform-context; catalog/order work then runs in that
  // shop's tenant context (RLS-scoped).
  async function publicShopOr404(slugParam) {
    if (!slug.safeParse(slugParam).success) {
      throw new HttpError('NOT_FOUND', 'shop not found');
    }
    const shop = await resolvePublicShop(pool, slugParam);
    if (!shop) throw new HttpError('NOT_FOUND', 'shop not found');
    return shop;
  }
  const publicShopView = (shop, paymentMethods = []) => ({
    id: shop.id,
    name: shop.name,
    slug: shop.slug,
    currencyCode: shop.currency_code,
    paymentInfo: normalizePaymentInfo(shop.payment_info),
    paymentMethods,
    ...brandingView(shop),
  });
  async function enabledMethods(shop) {
    return withTenantContext(pool, { shopId: shop.id },
      (client) => listPaymentMethods(client, shop.id, { enabledOnly: true }));
  }

  app.get(
    '/public/shops/:slug',
    handler(async (req) => {
      const shop = await publicShopOr404(req.params.slug);
      const query = parse(
        z.object({
          search: z.string().min(1).max(100).optional(),
          category: z
            .enum(['cleanser', 'serum', 'moisturizer', 'sunscreen', 'makeup', 'other'])
            .optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
        req.query,
      );
      const result = await withTenantContext(
        pool,
        { shopId: shop.id },
        (client) =>
          listPublicProducts(client, { shopId: shop.id, ...query }),
      );
      return { shop: publicShopView(shop, await enabledMethods(shop)), ...result };
    }),
  );

  app.get(
    '/public/shops/:slug/products/:id',
    handler(async (req) => {
      const shop = await publicShopOr404(req.params.slug);
      if (!uuid.safeParse(req.params.id).success) {
        throw new HttpError('NOT_FOUND', 'product not found');
      }
      const product = await withTenantContext(
        pool,
        { shopId: shop.id },
        (client) =>
          getPublicProductDetail(client, {
            shopId: shop.id,
            productId: req.params.id,
          }),
      );
      if (!product) throw new HttpError('NOT_FOUND', 'product not found');
      return { shop: publicShopView(shop, await enabledMethods(shop)), product };
    }),
  );

  app.post(
    '/public/shops/:slug/orders',
    handler(async (req) => {
      await assertPublicRateLimit(pool, req, 'publicOrders');
      const shop = await publicShopOr404(req.params.slug);
      const body = parse(
        z.object({
          customerName: z.string().min(1).max(150),
          customerPhone: z.string().min(5).max(50),
          shippingAddress: z.string().min(1).max(1000),
          customerNote: z.string().max(1000).optional(),
          paymentMethod: z.enum(['kbzpay', 'wavepay', 'bank_transfer', 'cod']),
          claimedAmountMinor: z.number().int().positive().optional(),
          transactionReference: z.string().min(1).max(200).optional(),
          senderName: z.string().min(1).max(150).optional(),
          senderAccount: z.string().min(1).max(100).optional(),
          transferredAt: z.string().datetime().optional(),
          // Unknown item fields (e.g. a client-sent price) are
          // stripped by Zod; prices always come from the DB.
          items: z
            .array(
              z.object({
                variantId: uuid,
                quantity: z.number().int().min(1).max(999),
              }),
            )
            .min(1)
            .max(50),
          paymentSlip: z.string().max(3_000_000).optional(),
          promoCode: z.string().min(2).max(64).optional(),
          loyaltyPointsRedeem: z.number().int().min(0).max(1000000).optional(),
        }),
        req.body,
      );
      const paymentSlip = validatePaymentSlip(body.paymentSlip, body.paymentMethod);
      const orderBody = { ...body, paymentSlip };
      const idempotencyKey = req.get('idempotency-key');
      // Replay check BEFORE uploading the slip, so a duplicate
      // retry creates neither a second order nor an orphan object.
      const replay = await peekPublicCheckoutIdempotency(pool, {
        shopId: shop.id,
        key: idempotencyKey,
        body: orderBody,
      });
      if (replay) return { __status: replay.status, body: replay.body };
      // Upload the slip BEFORE the order transaction (private R2
      // key, or validated inline base64 when R2 is unconfigured).
      // An upload failure is a clear 503 and no order is created.
      // COD without a slip skips storage entirely; COD with a slip
      // stores it like a transfer slip.
      const slipStorage = getSlipStorage();
      const storedSlip = paymentSlip
        ? await slipStorage.store({ shopId: shop.id, dataUrl: paymentSlip })
        : null;
      // Optional-but-supported Idempotency-Key: claim, order and
      // stored response commit in ONE tenant transaction, so a
      // retry replays the original 201 and a concurrent duplicate
      // can never create a second order or deduct stock twice.
      try {
        const result = await withTenantContext(
          pool,
          { shopId: shop.id },
          async (client) => {
            const idem = await beginPublicCheckoutIdempotency(client, {
              shopId: shop.id,
              key: idempotencyKey,
              body: orderBody,
            });
            if (idem.replay) {
              return {
                __status: idem.replay.status,
                body: idem.replay.body,
                __slipReplay: true,
              };
            }
            const order = await placePublicOrder(client, {
              shop,
              body: orderBody,
              storedSlip,
            });
            const responseBody = { order };
            await idem.complete(201, responseBody);
            return created(responseBody);
          },
        );
        // Owner Telegram notification: post-commit, best effort,
        // never blocks or fails checkout.
        if (!result.__slipReplay && result.body?.order) {
          notifyOwnersOfOrder(pool, { shopId: shop.id, order: result.body.order })
            .then(() => processDeliveries(pool, { config: telegramConfig() }))
            .catch(() => {});
        }
        if (result.__slipReplay) {
          // Lost a concurrent-duplicate race: our upload is not
          // referenced by any order, delete it and replay.
          if (storedSlip?.storageKey) await slipStorage.delete(storedSlip.storageKey);
          const { __slipReplay, ...replayed } = result;
          return replayed;
        }
        return result;
      } catch (err) {
        // Compensating delete: the order transaction failed, so
        // the uploaded slip must not linger unreferenced.
        if (storedSlip?.storageKey) await slipStorage.delete(storedSlip.storageKey);
        throw err;
      }
    }),
  );

  app.post(
    '/public/shops/:slug/orders/:orderNumber/payment-claim',
    handler(async (req) => {
      await assertPublicRateLimit(pool, req, 'publicOrders');
      const shop = await publicShopOr404(req.params.slug);
      const body = parse(z.object({
        customerPhone: z.string().min(5).max(50),
        claimedAmountMinor: z.number().int().positive(),
        transactionReference: z.string().min(1).max(200),
        senderName: z.string().min(1).max(150).optional(),
        senderAccount: z.string().min(1).max(100).optional(),
        transferredAt: z.string().datetime().optional(),
        paymentSlip: z.string().max(3_000_000),
      }).strict(), req.body);
      const paymentSlip = validatePaymentSlip(body.paymentSlip, 'kbzpay');
      const slipStorage = getSlipStorage();
      const storedSlip = await slipStorage.store({ shopId: shop.id, dataUrl: paymentSlip });
      try {
        const result = await withTenantContext(pool, { shopId: shop.id }, (client) =>
          resubmitPaymentClaim(client, { shopId: shop.id,
            orderNumber: req.params.orderNumber,
            body: { ...body, paymentSlip }, storedSlip }));
        return created(result);
      } catch (err) {
        if (storedSlip?.storageKey) await slipStorage.delete(storedSlip.storageKey);
        throw err;
      }
    }),
  );

  app.post(
    '/public/shops/:slug/assistant',
    handler(async (req) => {
      await assertPublicRateLimit(pool, req, 'publicAssistant');
      const shop = await publicShopOr404(req.params.slug);
      const body = parse(
        z.object({
          message: z.string().min(1).max(1000),
          history: z
            .array(z.object({
              role: z.enum(['user', 'assistant']),
              content: z.string().max(2000),
            }))
            .max(20)
            .optional(),
        }),
        req.body,
      );
      const products = await withTenantContext(
        pool,
        { shopId: shop.id },
        (client) => fetchAssistantProducts(client, shop.id, { publishedOnly: true }),
      );
      // No AI provider configured: deterministic rule-based reply.
      return buildAssistantReplyWithProvider(
        body.message, products, shop.currency_code,
        { history: body.history ?? [], shopId: shop.id },
      );
    }),
  );

  // ------------------------------------------------- central catalog
  app.get(
    '/categories',
    userRoute(async (client, { req }) => {
      const { limit, offset } = parse(pagination, req.query);
      const { rows } = await client.query(
        `SELECT id, parent_id, name, name_my, slug, status
           FROM categories WHERE status = 'active'
          ORDER BY name LIMIT $1 OFFSET $2`,
        [limit, offset],
      );
      return { categories: rows };
    }),
  );

  app.get(
    '/brands',
    userRoute(async (client, { req }) => {
      const { limit, offset } = parse(pagination, req.query);
      const { rows } = await client.query(
        `SELECT id, name, name_my, slug, status
           FROM brands WHERE status = 'active'
          ORDER BY name LIMIT $1 OFFSET $2`,
        [limit, offset],
      );
      return { brands: rows };
    }),
  );

  app.get(
    '/products',
    userRoute(async (client, { req }) => {
      const { limit, offset, search, brandId, categoryId, shopId } = parse(
        pagination.extend({
          search: z.string().min(1).max(100).optional(),
          brandId: uuid.optional(),
          categoryId: uuid.optional(),
          shopId: uuid.optional(),
        }),
        req.query,
      );
      if (shopId) {
        // alreadyAdded needs tenant context for that shop (RLS);
        // membership is validated first, non-member -> 404.
        await client.query(`SELECT set_config('app.shop_id', $1, true)`, [shopId]);
        const member = await client.query(
          `SELECT role FROM shop_members
            WHERE shop_id = $1 AND user_id = $2 AND status = 'active'`,
          [shopId, req.user.id],
        );
        if (member.rows.length === 0) {
          throw new HttpError('NOT_FOUND', 'shop not found');
        }
      }
      const pattern = search
        ? `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
        : null;
      const where = `
          WHERE p.status = 'active'
            AND ($1::uuid IS NULL OR p.brand_id = $1)
            AND ($2::uuid IS NULL OR p.category_id = $2)
            AND ($3::text IS NULL
                 OR p.name ILIKE $3 ESCAPE '\\'
                 OR p.name_my ILIKE $3 ESCAPE '\\'
                 OR b.name ILIKE $3 ESCAPE '\\')`;
      const count = await client.query(
        `SELECT count(*)::int AS total
           FROM products p
           LEFT JOIN brands b ON b.id = p.brand_id
           ${where}`,
        [brandId ?? null, categoryId ?? null, pattern],
      );
      const { rows } = await client.query(
        `SELECT p.id, p.name, p.name_my, p.description, p.status,
                p.category_id, p.brand_id,
                CASE WHEN b.id IS NULL THEN NULL ELSE
                  json_build_object('id', b.id, 'name', b.name, 'slug', b.slug)
                END AS brand,
                CASE WHEN cat.id IS NULL THEN NULL ELSE
                  json_build_object('id', cat.id, 'name', cat.name, 'slug', cat.slug)
                END AS category,
                ($4::uuid IS NOT NULL AND EXISTS (
                  SELECT 1 FROM shop_products sp
                   WHERE sp.shop_id = $4 AND sp.central_product_id = p.id
                )) AS already_added,
                (SELECT sp.id FROM shop_products sp
                  WHERE $4::uuid IS NOT NULL
                    AND sp.shop_id = $4 AND sp.central_product_id = p.id
                  LIMIT 1) AS shop_product_id,
                COALESCE((
                  SELECT json_build_object(
                           'id', pi.id, 'url', pi.url,
                           'altText', pi.alt_text,
                           'displayOrder', pi.display_order,
                           'isPrimary', pi.is_primary)
                    FROM product_images pi
                   WHERE pi.product_id = p.id
                     AND pi.status = 'published' AND pi.url IS NOT NULL
                   ORDER BY pi.is_primary DESC, pi.display_order, pi.created_at
                   LIMIT 1
                ), NULL) AS primary_image,
                COALESCE(json_agg(
                  json_build_object('id', v.id, 'name', v.name, 'sku', v.sku)
                  ORDER BY v.name
                ) FILTER (WHERE v.id IS NOT NULL), '[]') AS variants
           FROM products p
           LEFT JOIN brands b ON b.id = p.brand_id
           LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN product_variants v
             ON v.product_id = p.id AND v.status = 'active'
          ${where}
          GROUP BY p.id, b.id, cat.id
          ORDER BY p.name LIMIT $5 OFFSET $6`,
        [brandId ?? null, categoryId ?? null, pattern, shopId ?? null, limit, offset],
      );
      return {
        products: rows.map((r) => ({
          ...r,
          alreadyAdded: r.already_added,
          shopProductId: r.shop_product_id,
          primaryImage: r.primary_image,
          imageUrl: r.primary_image?.url ?? null,
        })),
        total: count.rows[0].total,
        limit,
        offset,
      };
    }),
  );

  // ---------------------------------------------------- shop catalog
  app.post(
    '/shops/:shopId/products',
    shopRoute(
      async (client, c) => {
        const body = parse(shopProductBody, c.req.body);
        assertWithinLimit(c.subscription, 'products');

        if (body.centralProductId) {
          const existing = await client.query(
            `SELECT id, status FROM shop_products
              WHERE shop_id = $1 AND central_product_id = $2`,
            [c.shopId, body.centralProductId],
          );
          if (existing.rows.length > 0) {
            throw new HttpError(
              'ALREADY_ADDED',
              existing.rows[0].status === 'archived'
                ? 'this product was already added to your shop and archived; restore it instead of adding it again'
                : 'this product is already added to your shop',
            );
          }
          const product = await client.query(
            `SELECT id FROM products WHERE id = $1 AND status = 'active'`,
            [body.centralProductId],
          );
          if (product.rows.length === 0) {
            throw new HttpError('NOT_FOUND', 'central product not found');
          }
          for (const v of body.variants) {
            if (!v.centralVariantId) {
              throw new HttpError(
                'VALIDATION',
                'central product variants must use centralVariantId',
              );
            }
            const variant = await client.query(
              `SELECT id FROM product_variants
                WHERE id = $1 AND product_id = $2 AND status = 'active'`,
              [v.centralVariantId, body.centralProductId],
            );
            if (variant.rows.length === 0) {
              throw new HttpError(
                'VALIDATION',
                'central variant does not belong to this product',
              );
            }
          }
        } else if (body.variants.some((v) => v.centralVariantId)) {
          throw new HttpError(
            'VALIDATION',
            'custom product variants must use customVariantName',
          );
        }

        let createdProduct;
        try {
          createdProduct = await createShopProduct(client, {
          shopId: c.shopId,
          userId: c.userId,
          centralProductId: body.centralProductId ?? null,
          customName: body.customName ?? null,
          customDescription: body.customDescription ?? null,
          displayNameOverride: body.displayNameOverride ?? null,
          category: body.category ?? null,
          imageUrl: body.imageUrl ?? null,
          skinTypes: body.skinTypes ?? null,
          targetConcerns: body.targetConcerns ?? null,
          keyIngredients: body.keyIngredients ?? null,
          howToUse: body.howToUse ?? null,
            avoidWarnings: body.avoidWarnings ?? null,
            isPublished: body.isPublished ?? true,
            variants: body.variants,
          });
        } catch (err) {
          // Race with a concurrent duplicate select.
          if (
            err?.code === '23505' &&
            String(err.constraint ?? '').includes('central')
          ) {
            throw new HttpError(
              'ALREADY_ADDED',
              'this product is already added to your shop',
            );
          }
          throw err;
        }
        const { product, variants } = createdProduct;
        await audit(client, c, 'shop_product.create', 'shop_product', product.id, {
          centralProductId: body.centralProductId ?? null,
          customName: body.customName ?? null,
        });
        return created({ product, variants });
      },
      { mutation: true, skipReadOnlyCheck: true },
    ),
  );

  app.get(
    '/shops/:shopId/products',
    shopRoute(async (client, c) => {
      const { limit, offset, status } = parse(
        pagination.extend({
          status: z.enum(['active', 'inactive', 'archived', 'all']).optional(),
        }),
        c.req.query,
      );
      const { rows } = await client.query(
        `SELECT sp.id, sp.central_product_id, sp.custom_name,
                sp.custom_description, sp.display_name_override,
                sp.description_override, sp.status, sp.is_published,
                sp.category, sp.image_url, sp.skin_types,
                sp.target_concerns, sp.key_ingredients,
                sp.how_to_use, sp.avoid_warnings,
                cp.name AS central_name,
                b.name AS brand_name, cat.name AS central_category_name,
                COALESCE((
                  SELECT json_agg(
                           json_build_object(
                             'id', spi.id, 'url', spi.url,
                             'altText', spi.alt_text,
                             'displayOrder', spi.display_order,
                             'isPrimary', spi.is_primary,
                             'status', spi.status)
                           ORDER BY spi.display_order, spi.created_at)
                    FROM shop_product_images spi
                   WHERE spi.shop_id = sp.shop_id
                     AND spi.shop_product_id = sp.id
                ), '[]') AS images,
                COALESCE(json_agg(
                  json_build_object(
                    'id', spv.id,
                    'centralVariantId', spv.central_variant_id,
                    'customVariantName', spv.custom_variant_name,
                    'sku', spv.sku, 'expiryDate', spv.expiry_date, 'barcode', spv.barcode,
                    'priceMinor', pp.amount_minor,
                    'quantityOnHand', COALESCE(ib.quantity_on_hand, 0)
                  ) ORDER BY spv.created_at
                ) FILTER (WHERE spv.id IS NOT NULL), '[]') AS variants
           FROM shop_products sp
           LEFT JOIN products cp ON cp.id = sp.central_product_id
           LEFT JOIN brands b ON b.id = cp.brand_id
           LEFT JOIN categories cat ON cat.id = cp.category_id
           LEFT JOIN shop_product_variants spv
             ON spv.shop_id = sp.shop_id AND spv.shop_product_id = sp.id
            AND spv.status = 'active'
           LEFT JOIN product_prices pp
             ON pp.shop_id = spv.shop_id
            AND pp.shop_product_variant_id = spv.id
           LEFT JOIN inventory_balances ib
             ON ib.shop_id = spv.shop_id
            AND ib.shop_product_variant_id = spv.id
          WHERE sp.shop_id = $1
            AND ($4::text IS NULL OR $4 = 'all' OR sp.status = $4)
            AND ($4::text IS NOT NULL OR sp.status = 'active')
          GROUP BY sp.id, cp.name, b.name, cat.name
          ORDER BY sp.created_at LIMIT $2 OFFSET $3`,
        [c.shopId, limit, offset, status ?? null],
      );
      const products = rows.map((r) => {
        const variants = r.variants.map((v) => ({
          ...v,
          priceMinor: v.priceMinor === null ? null : Number(v.priceMinor),
          quantityOnHand: Number(v.quantityOnHand),
        }));
        return {
          ...r,
          isPublished: r.is_published,
          source: r.central_product_id ? 'platform' : 'custom',
          brandName: r.brand_name,
          categoryName: r.central_category_name ?? r.category,
          variants,
          // Convenience for list/assistant UIs: first variant price,
          // total stock across variants.
          priceMinor: variants[0]?.priceMinor ?? null,
          stockQuantity: variants.reduce((n, v) => n + v.quantityOnHand, 0),
        };
      });
      return { products };
    }),
  );

  // ------------------------------------------- demo seed + assistant
  app.post(
    '/shops/:shopId/demo-seed',
    shopRoute(
      async (client, c) => {
        const check = c.subscription.checks?.products;
        if (check?.limit != null && check.used + DEMO_PRODUCTS.length > check.limit) {
          // Only block when it would actually exceed: already-seeded
          // shops insert 0, so re-running stays idempotent.
          const { rows } = await client.query(
            `SELECT count(*)::int AS n FROM shop_products
              WHERE shop_id = $1 AND custom_name = ANY($2::text[])`,
            [c.shopId, DEMO_PRODUCTS.map((p) => p.customName)],
          );
          const toInsert = DEMO_PRODUCTS.length - rows[0].n;
          if (check.used + toInsert > check.limit) {
            throw new HttpError(
              'LIMIT_EXCEEDED',
              `demo seed needs ${toInsert} product slots, limit is ${check.limit}`,
            );
          }
        }
        const result = await seedDemoProducts(client, {
          shopId: c.shopId, userId: c.userId,
        });
        await audit(client, c, 'shop.demo_seed', 'shop', c.shopId, result);
        return created(result);
      },
      { mutation: true },
    ),
  );

  app.post(
    '/shops/:shopId/assistant',
    shopRoute(async (client, c) => {
      const body = parse(
        z.object({
          message: z.string().min(1).max(1000),
          history: z
            .array(z.object({
              role: z.enum(['user', 'assistant']),
              content: z.string().max(2000),
            }))
            .max(20)
            .optional(),
        }),
        c.req.body,
      );
      const shop = await client.query(
        'SELECT currency_code FROM shops WHERE id = $1', [c.shopId]);
      const products = await fetchAssistantProducts(client, c.shopId);
      return buildAssistantReplyWithProvider(
        body.message, products, shop.rows[0].currency_code,
        { history: body.history ?? [], shopId: c.shopId },
      );
    }),
  );

  // --------------------------------------------------------- pricing
  app.put(
    '/shops/:shopId/variants/:variantId/price',
    shopRoute(
      async (client, c) => {
        const variantId = parse(uuid, c.req.params.variantId);
        const body = parse(
          z.object({
            amountMinor: z.number().int().min(0),
            reason: z.string().max(500).optional(),
          }),
          c.req.body,
        );
        const result = await setPrice(client, {
          shopId: c.shopId,
          variantId,
          amountMinor: body.amountMinor,
          changedByUserId: c.userId,
          reason: body.reason ?? null,
        });
        await audit(client, c, 'price.set', 'shop_product_variant', variantId, result);
        return { variantId, ...result };
      },
      { mutation: true },
    ),
  );

  // ------------------------------------------------------- inventory
  app.post(
    '/shops/:shopId/variants/:variantId/movements',
    shopRoute(
      async (client, c) => {
        const variantId = parse(uuid, c.req.params.variantId);
        const body = parse(
          z.object({
            movementType: z.enum([
              'opening', 'purchase', 'sale', 'return', 'adjustment', 'reversal',
            ]),
            quantityDelta: z.number().int().refine((n) => n !== 0),
            reason: z.string().max(500).optional(),
          }),
          c.req.body,
        );
        const variant = await client.query(
          `SELECT id FROM shop_product_variants WHERE shop_id = $1 AND id = $2`,
          [c.shopId, variantId],
        );
        if (variant.rows.length === 0) {
          throw new HttpError('NOT_FOUND', 'variant not found in this shop');
        }
        const result = await applyInventoryMovement(client, {
          shopId: c.shopId,
          variantId,
          movementType: body.movementType,
          quantityDelta: body.quantityDelta,
          reason: body.reason ?? null,
          createdByUserId: c.userId,
        });
        await audit(client, c, 'inventory.movement', 'shop_product_variant', variantId, {
          movementType: body.movementType,
          quantityDelta: body.quantityDelta,
          quantityOnHand: result.quantityOnHand,
        });
        return created({ variantId, ...result });
      },
      { mutation: true },
    ),
  );

  // Set stock to an exact counted quantity (delta computed
  // server-side under the balance row lock; append-only movement).
  app.post(
    '/shops/:shopId/variants/:variantId/stock',
    shopRoute(
      async (client, c) => {
        const variantId = parse(uuid, c.req.params.variantId);
        const body = parse(
          z.object({
            quantity: z.number().int().min(0).max(1000000),
            reason: z.string().max(500).optional(),
          }),
          c.req.body,
        );
        const variant = await client.query(
          `SELECT id FROM shop_product_variants WHERE shop_id = $1 AND id = $2`,
          [c.shopId, variantId],
        );
        if (variant.rows.length === 0) {
          throw new HttpError('NOT_FOUND', 'variant not found in this shop');
        }
        const result = await setStockQuantity(client, {
          shopId: c.shopId,
          variantId,
          quantity: body.quantity,
          reason: body.reason ?? null,
          createdByUserId: c.userId,
        });
        await audit(client, c, 'inventory.stock_set', 'shop_product_variant', variantId, {
          previousQuantity: result.previousQuantity,
          quantityDelta: result.quantityDelta,
          quantityOnHand: result.quantityOnHand,
        });
        return { variantId, ...result };
      },
      { mutation: true },
    ),
  );

  app.get(
    '/shops/:shopId/variants/:variantId/quantity',
    shopRoute(async (client, c) => {
      const variantId = parse(uuid, c.req.params.variantId);
      const quantityOnHand = await getQuantityOnHand(client, {
        shopId: c.shopId,
        variantId,
      });
      return { variantId, quantityOnHand };
    }),
  );

  // ------------------------------------------------------- customers
  app.post(
    '/shops/:shopId/customers',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z.object({
            name: z.string().min(1).max(200),
            phone: z.string().max(50).optional(),
            email: z.string().email().max(200).optional(),
            notes: z.string().max(2000).optional(),
          }),
          c.req.body,
        );
        const { rows } = await client.query(
          `INSERT INTO customers (shop_id, name, phone, email, notes)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, name, phone, email, status, created_at`,
          [c.shopId, body.name, body.phone ?? null, body.email ?? null, body.notes ?? null],
        );
        await audit(client, c, 'customer.create', 'customer', rows[0].id, {
          name: body.name,
        });
        return created({ customer: rows[0] });
      },
      { mutation: true },
    ),
  );

  app.get(
    '/shops/:shopId/customers',
    shopRoute(async (client, c) => {
      const { limit, offset } = parse(pagination, c.req.query);
      const { rows } = await client.query(
        `SELECT id, name, phone, email, status, created_at, loyalty_points
           FROM customers
          WHERE shop_id = $1 AND status = 'active'
          ORDER BY created_at LIMIT $2 OFFSET $3`,
        [c.shopId, limit, offset],
      );
      return { customers: rows };
    }),
  );

  // ---------------------------------------------------------- orders
  const ORDER_STATUSES = [
    'draft', 'pending_verification', 'confirmed',
    'delivering', 'completed', 'cancelled',
  ];
  app.get(
    '/shops/:shopId/orders',
    shopRoute(async (client, c) => {
      const { limit, offset, status, search } = parse(
        pagination.extend({
          status: z.enum(ORDER_STATUSES).optional(),
          search: z.string().min(1).max(100).optional(),
        }),
        c.req.query,
      );
      const pattern = search
        ? `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
        : null;
      // payment_status is the stored state (0015: pending_verification
      // / cod_pending / paid / partial / unpaid / refunded) and drives
      // the UI; derived_payment_status reconciles it against recorded
      // allocations (net = allocated - refunded).
      // Slip body is never in the list — only has_payment_slip.
      const { rows } = await client.query(
        `SELECT o.id, o.order_number, o.customer_id,
                COALESCE(o.customer_name, cu.name) AS customer_name,
                COALESCE(o.customer_phone, cu.phone) AS customer_phone,
                o.payment_method, o.payment_status, o.reserved_until,
                (o.payment_slip_url IS NOT NULL
                 OR o.payment_slip_storage_key IS NOT NULL)
                  AS has_payment_slip,
                o.shipping_address,
                o.status, o.currency_code,
                o.total_minor::bigint AS total_minor,
                COALESCE(pa.allocated_minor, 0)::bigint AS allocated_minor,
                COALESCE(rf.refunded_minor, 0)::bigint AS refunded_minor,
                o.created_at
           FROM orders o
           LEFT JOIN customers cu
             ON cu.shop_id = o.shop_id AND cu.id = o.customer_id
           LEFT JOIN (
             SELECT order_id, SUM(amount_minor) AS allocated_minor
               FROM payment_allocations
              WHERE shop_id = $1
              GROUP BY order_id
           ) pa ON pa.order_id = o.id
           LEFT JOIN (
             SELECT order_id, SUM(amount_minor) AS refunded_minor
               FROM refunds
              WHERE shop_id = $1 AND status = 'recorded'
              GROUP BY order_id
           ) rf ON rf.order_id = o.id
          WHERE o.shop_id = $1
            AND ($2::text IS NULL OR o.status = $2)
            AND ($3::text IS NULL
                 OR o.order_number ILIKE $3 ESCAPE '\\'
                 OR COALESCE(o.customer_name, cu.name) ILIKE $3 ESCAPE '\\'
                 OR COALESCE(o.customer_phone, cu.phone) ILIKE $3 ESCAPE '\\')
          ORDER BY o.created_at DESC, o.id DESC
          LIMIT $4 OFFSET $5`,
        [c.shopId, status ?? null, pattern, limit, offset],
      );
      const orders = rows.map((row) => {
        const totalMinor = Number(row.total_minor);
        const netPaidMinor =
          Number(row.allocated_minor) - Number(row.refunded_minor);
        return {
          id: row.id,
          order_number: row.order_number,
          customer_id: row.customer_id,
          customer_name: row.customer_name,
          customer_phone: row.customer_phone,
          payment_method: row.payment_method,
          has_payment_slip: row.has_payment_slip,
          shipping_address: row.shipping_address,
          status: row.status,
          currency_code: row.currency_code,
          total_minor: totalMinor,
          net_paid_minor: netPaidMinor,
          payment_status: row.payment_status,
          reserved_until: row.reserved_until,
          derived_payment_status:
            netPaidMinor <= 0
              ? 'unpaid'
              : netPaidMinor >= totalMinor
                ? 'paid'
                : 'partial',
          created_at: row.created_at,
        };
      });
      const count = await client.query(
        `SELECT count(*)::int AS total
           FROM orders o
           LEFT JOIN customers cu
             ON cu.shop_id = o.shop_id AND cu.id = o.customer_id
          WHERE o.shop_id = $1
            AND ($2::text IS NULL OR o.status = $2)
            AND ($3::text IS NULL
                 OR o.order_number ILIKE $3 ESCAPE '\\'
                 OR COALESCE(o.customer_name, cu.name) ILIKE $3 ESCAPE '\\'
                 OR COALESCE(o.customer_phone, cu.phone) ILIKE $3 ESCAPE '\\')`,
        [c.shopId, status ?? null, pattern],
      );
      return { orders, limit, offset, total: count.rows[0].total };
    }),
  );

  app.post(
    '/shops/:shopId/orders',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z.object({
            customerId: uuid.optional(),
            items: z
              .array(
                z.object({
                  variantId: uuid,
                  quantity: z.number().int().positive(),
                  discountMinor: z.number().int().min(0).optional(),
                }),
              )
              .min(1)
              .max(100),
            discountMinor: z.number().int().min(0).default(0),
            notes: z.string().max(2000).optional(),
          }),
          c.req.body,
        );
        const idem = await beginIdempotency(client, {
          req: c.req,
          shopId: c.shopId,
          userId: c.userId,
          operation: 'order.create',
        });
        if (idem.replay) return { __status: idem.replay.status, body: idem.replay.body };

        assertWithinLimit(c.subscription, 'orders_per_month');
        const order = await createDraftOrder(client, {
          shopId: c.shopId,
          customerId: body.customerId ?? null,
          items: body.items,
          discountMinor: body.discountMinor,
          notes: body.notes ?? null,
          createdByUserId: c.userId,
        });
        const responseBody = { order: { ...order, status: 'draft' } };
        await audit(client, c, 'order.create', 'order', order.orderId, {
          orderNumber: order.orderNumber,
          totalMinor: order.totalMinor,
        });
        await idem.complete(201, responseBody);
        return created(responseBody);
      },
      { mutation: true, skipReadOnlyCheck: true },
    ),
  );

  for (const [action, fn] of [
    ['confirm', confirmOrder],
    ['complete', completeOrder],
    ['cancel', cancelOrder],
  ]) {
    app.post(
      `/shops/:shopId/orders/:orderId/${action}`,
      shopRoute(
        async (client, c) => {
          const orderId = parse(uuid, c.req.params.orderId);
          const body = parse(
            z.object({ reason: z.string().max(500).optional() }).default({}),
            c.req.body ?? {},
          );
          const result = await fn(client, {
            shopId: c.shopId,
            orderId,
            userId: c.userId,
            reason: body.reason ?? null,
          });
          await audit(client, c, `order.${action}`, 'order', orderId, {
            status: result.status ?? action,
          });
          return { orderId, ...result };
        },
        { mutation: true },
      ),
    );
  }

  app.get(
    '/shops/:shopId/orders/:orderId',
    shopRoute(async (client, c) => {
      const orderId = parse(uuid, c.req.params.orderId);
      const { rows } = await client.query(
        `SELECT o.id, o.order_number, o.customer_id, o.status,
                o.currency_code,
                o.subtotal_minor::bigint AS subtotal_minor,
                o.discount_minor::bigint AS discount_minor,
                o.total_minor::bigint AS total_minor,
                o.notes,
                COALESCE(o.customer_name, cu.name) AS customer_name,
                COALESCE(o.customer_phone, cu.phone) AS customer_phone,
                o.shipping_address, o.customer_note,
                o.payment_method, o.payment_status, o.reserved_until,
                o.payment_destination_snapshot, o.cod_collected_amount_minor,
                o.cod_collected_at, o.cod_collected_by_user_id,
                o.payment_slip_url, o.payment_slip_storage_key,
                o.confirmed_at, o.completed_at, o.cancelled_at,
                o.created_at
           FROM orders o
           LEFT JOIN customers cu
             ON cu.shop_id = o.shop_id AND cu.id = o.customer_id
          WHERE o.shop_id = $1 AND o.id = $2`,
        [c.shopId, orderId],
      );
      if (rows.length === 0) throw new HttpError('NOT_FOUND', 'order not found');
      const items = await client.query(
        `SELECT id, shop_product_variant_id, product_name_snapshot,
                variant_name_snapshot, sku_snapshot, quantity,
                unit_price_minor::bigint AS unit_price_minor,
                discount_minor::bigint AS discount_minor,
                line_total_minor::bigint AS line_total_minor
           FROM order_items WHERE shop_id = $1 AND order_id = $2
          ORDER BY created_at`,
        [c.shopId, orderId],
      );
      const payment = await getOrderPaymentStatus(client, {
        shopId: c.shopId,
        orderId,
      });
      const num = (row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [
            k,
            k.endsWith('_minor') ? Number(v) : v,
          ]),
        );
      // Slip retrieval is member-only by construction: shopRoute
      // verified active membership and the query is shop-scoped,
      // so a cross-tenant order id is a 404 and no signed URL is
      // minted. Inline slips pass through; private-R2 slips become
      // a short-lived presigned URL and the raw storage key is
      // never returned.
      const { payment_slip_storage_key, ...orderRow } = rows[0];
      const order = {
        ...num(orderRow),
        ...slipViewForOrder(rows[0]),
      };
      const history = await getPaymentHistory(client, c.shopId, orderId);
      return { order: { ...order, paymentClaim: history.claim }, items: items.rows.map(num), payment, paymentHistory: history };
    }),
  );

  // Phase 2A general transition (pending_verification/delivering
  // included). Existing POST confirm/complete/cancel keep their
  // narrow guards; this route uses transitionOrderStatus.
  app.patch(
    '/shops/:shopId/orders/:orderId/status',
    shopRoute(
      async (client, c) => {
        const orderId = parse(uuid, c.req.params.orderId);
        const body = parse(
          z.object({
            status: z.enum(['confirmed', 'delivering', 'completed', 'cancelled']),
            reason: z.string().min(1).max(500).optional(),
          }),
          c.req.body,
        );
        const result = await transitionOrderStatus(client, {
          shopId: c.shopId,
          orderId,
          userId: c.userId,
          toStatus: body.status,
          reason: body.reason ?? null,
        });
        await audit(client, c, 'order.status', 'order', orderId, {
          fromStatus: result.fromStatus,
          status: result.status,
          paymentStatus: result.paymentStatus,
          ...(body.reason ? { reason: body.reason } : {}),
        });
        return result;
      },
      { mutation: true },
    ),
  );

  // Release expired public-checkout stock reservations for this
  // shop (transfer pending 48h / COD 7d; see orders.js
  // releaseExpiredReservations). Owner-only, idempotent, and
  // allowed while the subscription is read-only — cleanup must
  // not be blocked by billing state. No scheduler yet.
  app.post(
    '/shops/:shopId/orders/release-expired',
    shopRoute(
      async (client, c) => {
        const result = await releaseExpiredReservations(client, {
          shopId: c.shopId,
          userId: c.userId,
        });
        await audit(client, c, 'order.release_expired', 'order', null, {
          releasedCount: result.count,
          releasedOrderIds: result.released,
        });
        return result;
      },
      { mutation: true, ownerOnly: true, skipReadOnlyCheck: true },
    ),
  );

  app.get('/shops/:shopId/orders/:orderId/payment', shopRoute(async (client, c) => {
    const orderId = parse(uuid, c.req.params.orderId);
    return getPaymentHistory(client, c.shopId, orderId);
  }));
  app.post('/shops/:shopId/orders/:orderId/payment/verify', shopRoute(async (client, c) => {
    const orderId = parse(uuid, c.req.params.orderId);
    const body = parse(z.object({
      verifiedAmountMinor: z.number().int().positive().optional(),
      note: z.string().max(500).nullable().optional(),
      overpaymentResolution: z.string().min(1).max(500).nullable().optional(),
    }).strict().default({}), c.req.body ?? {});
    const idem = await beginIdempotency(client, { req: c.req, shopId: c.shopId, userId: c.userId, operation: 'payment.verify' });
    if (idem.replay) return { __status: idem.replay.status, body: idem.replay.body };
    const result = await verifyPayment(client, { shopId: c.shopId, orderId, userId: c.userId, ...body });
    await idem.complete(200, result);
    return result;
  }, { mutation: true }));
  app.post('/shops/:shopId/orders/:orderId/payment/reject', shopRoute(async (client, c) => {
    const orderId = parse(uuid, c.req.params.orderId);
    const body = parse(z.object({
      reason: z.string().min(1).max(500),
      requestResubmission: z.boolean().default(true),
    }).strict(), c.req.body);
    return rejectPayment(client, { shopId: c.shopId, orderId, userId: c.userId, ...body });
  }, { mutation: true }));
  app.post('/shops/:shopId/orders/:orderId/payment/collect-cod', shopRoute(async (client, c) => {
    const orderId = parse(uuid, c.req.params.orderId);
    const body = parse(z.object({
      collectedAmountMinor: z.number().int().positive().optional(),
    }).strict().default({}), c.req.body ?? {});
    const idem = await beginIdempotency(client, { req: c.req, shopId: c.shopId, userId: c.userId, operation: 'payment.collect_cod' });
    if (idem.replay) return { __status: idem.replay.status, body: idem.replay.body };
    const result = await collectCod(client, { shopId: c.shopId, orderId, userId: c.userId, ...body });
    await idem.complete(200, result);
    return result;
  }, { mutation: true }));

  // -------------------------------------------------------- payments
  app.post(
    '/shops/:shopId/payments',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z.object({
            paymentMethod: z.enum(PAYMENT_METHODS),
            amountMinor: z.number().int().positive(),
            externalReference: z.string().max(200).optional(),
            notes: z.string().max(2000).optional(),
          }),
          c.req.body,
        );
        const shop = await client.query(
          'SELECT currency_code FROM shops WHERE id = $1',
          [c.shopId],
        );
        const { rows } = await client.query(
          `INSERT INTO payments
             (shop_id, payment_method, amount_minor, currency_code,
              external_reference, notes, recorded_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, payment_method, amount_minor::bigint AS amount_minor,
                     currency_code, status, recorded_at`,
          [
            c.shopId,
            body.paymentMethod,
            body.amountMinor,
            shop.rows[0].currency_code,
            body.externalReference ?? null,
            body.notes ?? null,
            c.userId,
          ],
        );
        const payment = { ...rows[0], amount_minor: Number(rows[0].amount_minor) };
        await audit(client, c, 'payment.record', 'payment', payment.id, {
          paymentMethod: body.paymentMethod,
          amountMinor: body.amountMinor,
        });
        return created({ payment });
      },
      { mutation: true },
    ),
  );

  app.post(
    '/shops/:shopId/payments/:paymentId/allocate',
    shopRoute(
      async (client, c) => {
        const paymentId = parse(uuid, c.req.params.paymentId);
        const body = parse(
          z.object({
            orderId: uuid,
            amountMinor: z.number().int().positive(),
          }),
          c.req.body,
        );
        const idem = await beginIdempotency(client, {
          req: c.req,
          shopId: c.shopId,
          userId: c.userId,
          operation: 'payment.allocate',
        });
        if (idem.replay) return { __status: idem.replay.status, body: idem.replay.body };

        const { allocationId } = await allocatePayment(client, {
          shopId: c.shopId,
          paymentId,
          orderId: body.orderId,
          amountMinor: body.amountMinor,
        });
        const payment = await getOrderPaymentStatus(client, {
          shopId: c.shopId,
          orderId: body.orderId,
        });
        const responseBody = { allocationId, orderId: body.orderId, payment };
        await audit(client, c, 'payment.allocate', 'payment', paymentId, {
          orderId: body.orderId,
          amountMinor: body.amountMinor,
        });
        await idem.complete(201, responseBody);
        return created(responseBody);
      },
      { mutation: true },
    ),
  );

  app.post(
    '/shops/:shopId/orders/:orderId/refunds',
    shopRoute(
      async (client, c) => {
        const orderId = parse(uuid, c.req.params.orderId);
        const body = parse(
          z.object({
            paymentId: uuid.optional(),
            amountMinor: z.number().int().positive(),
            refundMethod: z.enum(PAYMENT_METHODS),
            reason: z.string().min(1).max(500),
          }),
          c.req.body,
        );
        const { refundId } = await recordRefund(client, {
          shopId: c.shopId,
          orderId,
          paymentId: body.paymentId ?? null,
          amountMinor: body.amountMinor,
          refundMethod: body.refundMethod,
          reason: body.reason,
          recordedByUserId: c.userId,
        });
        const payment = await getOrderPaymentStatus(client, {
          shopId: c.shopId,
          orderId,
        });
        await audit(client, c, 'payment.refund', 'order', orderId, {
          refundId,
          amountMinor: body.amountMinor,
          reason: body.reason,
        });
        return created({ refundId, orderId, payment });
      },
      { mutation: true, ownerOnly: true },
    ),
  );

  // --------------------------------------------------------- finance
  app.post(
    '/shops/:shopId/finance/categories',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z.object({
            name: z.string().min(1).max(200),
            direction: z.enum(['income', 'expense']),
          }),
          c.req.body,
        );
        const category = await createFinancialCategory(client, {
          shopId: c.shopId,
          name: body.name,
          direction: body.direction,
        });
        await audit(client, c, 'finance.category.create', 'financial_category', category.id, body);
        return created({ category });
      },
      { mutation: true },
    ),
  );

  app.get(
    '/shops/:shopId/finance/categories',
    shopRoute(async (client, c) => {
      const { rows } = await client.query(
        `SELECT id, name, direction, status FROM financial_categories
          WHERE shop_id = $1 AND status = 'active' ORDER BY name LIMIT 500`,
        [c.shopId],
      );
      return { categories: rows };
    }),
  );

  app.post(
    '/shops/:shopId/finance/transactions',
    shopRoute(
      async (client, c) => {
        const body = parse(
          z.object({
            categoryId: uuid.optional(),
            direction: z.enum(['income', 'expense']),
            amountMinor: z.number().int().positive(),
            description: z.string().max(2000).optional(),
            occurredAt: z.string().datetime().optional(),
          }),
          c.req.body,
        );
        const shop = await client.query(
          'SELECT currency_code FROM shops WHERE id = $1',
          [c.shopId],
        );
        const transaction = await recordFinancialTransaction(client, {
          shopId: c.shopId,
          categoryId: body.categoryId ?? null,
          direction: body.direction,
          amountMinor: body.amountMinor,
          currencyCode: shop.rows[0].currency_code,
          description: body.description ?? null,
          occurredAt: body.occurredAt ?? null,
          createdByUserId: c.userId,
        });
        await audit(client, c, 'finance.transaction.create', 'financial_transaction', transaction.id, {
          direction: body.direction,
          amountMinor: body.amountMinor,
        });
        return created({ transaction });
      },
      { mutation: true },
    ),
  );

  app.get(
    '/shops/:shopId/finance/transactions',
    shopRoute(async (client, c) => {
      const { limit, offset } = parse(pagination, c.req.query);
      const { rows } = await client.query(
        `SELECT id, category_id, direction,
                amount_minor::bigint AS amount_minor, currency_code,
                description, occurred_at, created_at
           FROM financial_transactions
          WHERE shop_id = $1
          ORDER BY occurred_at DESC LIMIT $2 OFFSET $3`,
        [c.shopId, limit, offset],
      );
      return {
        transactions: rows.map((r) => ({ ...r, amount_minor: Number(r.amount_minor) })),
      };
    }),
  );

  // ---------------------------------------------------- subscription
  app.get(
    '/shops/:shopId/subscription',
    shopRoute(async (client, c) => {
      const status = await getSubscriptionStatus(client, { shopId: c.shopId });
      return { subscription: status };
    }),
  );

  // -------------------------------------------------------- platform
  app.post(
    '/platform/categories',
    platformRoute(async (client, c) => {
      const body = parse(
        z.object({
          name: z.string().min(1).max(200),
          nameMy: z.string().max(200).optional(),
          slug,
          parentId: uuid.optional(),
          description: z.string().max(2000).optional(),
        }),
        c.req.body,
      );
      const { rows } = await client.query(
        `INSERT INTO categories (parent_id, name, name_my, slug, description)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, parent_id, name, name_my, slug, status`,
        [body.parentId ?? null, body.name, body.nameMy ?? null, body.slug, body.description ?? null],
      );
      await audit(client, c, 'platform.category.create', 'category', rows[0].id, {
        slug: body.slug,
      });
      return created({ category: rows[0] });
    }, 'catalog.write'),
  );

  app.post(
    '/platform/brands',
    platformRoute(async (client, c) => {
      const body = parse(
        z.object({
          name: z.string().min(1).max(200),
          nameMy: z.string().max(200).optional(),
          slug,
          description: z.string().max(2000).optional(),
        }),
        c.req.body,
      );
      const { rows } = await client.query(
        `INSERT INTO brands (name, name_my, slug, description)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, name_my, slug, status`,
        [body.name, body.nameMy ?? null, body.slug, body.description ?? null],
      );
      await audit(client, c, 'platform.brand.create', 'brand', rows[0].id, { slug: body.slug });
      return created({ brand: rows[0] });
    }, 'catalog.write'),
  );

  app.post(
    '/platform/products',
    platformRoute(async (client, c) => {
      const body = parse(
        z.object({
          name: z.string().min(1).max(200),
          nameMy: z.string().max(200).optional(),
          description: z.string().max(5000).optional(),
          categoryId: uuid.optional(),
          brandId: uuid.optional(),
          variants: z
            .array(
              z.object({
                name: z.string().min(1).max(200),
                sku: z.string().max(100).optional(),
            expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            barcode: z.string().min(3).max(64).optional(),
                barcode: z.string().max(100).optional(),
              }),
            )
            .min(1)
            .max(50),
        }),
        c.req.body,
      );
      const product = await client.query(
        `INSERT INTO products (category_id, brand_id, name, name_my, description)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, name_my, status, category_id, brand_id`,
        [
          body.categoryId ?? null,
          body.brandId ?? null,
          body.name,
          body.nameMy ?? null,
          body.description ?? null,
        ],
      );
      const variants = [];
      for (const v of body.variants) {
        const inserted = await client.query(
          `INSERT INTO product_variants (product_id, name, sku, barcode)
           VALUES ($1, $2, $3, $4)
           RETURNING id, name, sku, barcode`,
          [product.rows[0].id, v.name, v.sku ?? null, v.barcode ?? null],
        );
        variants.push(inserted.rows[0]);
      }
      await audit(client, c, 'platform.product.create', 'product', product.rows[0].id, {
        name: body.name,
      });
      return created({ product: product.rows[0], variants });
    }, 'catalog.write'),
  );
}
