import { z } from 'zod';
import { parse, created, HttpError } from './http.js';
import { audit } from './context.js';
import {
  listImages,
  addImageByUrl,
  uploadImage,
  updateImage,
  reorderImages,
  deleteImage,
  serializeImage,
} from '../services/catalog-images.js';

/**
 * Catalog completion APIs (migration 0017):
 *  - GET /products/:id          shop-facing central detail
 *  - PATCH/DELETE /shops/:shopId/products/:id
 *                               edit listing / archive listing
 *  - image CRUD (URL add, upload, list, patch, reorder, delete)
 *    shop:     /shops/:shopId/products/:id/images[/:imageId|/upload|/reorder]
 *    platform: /platform/products/:id/images[/:imageId|/upload|/reorder]
 *
 * Upload body: { contentType, dataBase64, altText?, isPrimary?,
 * displayOrder?, status? } — validated server-side, stored in R2,
 * 503 STORAGE_NOT_CONFIGURED when R2 env is missing (invalid image
 * is 400 first). URL add { url, altText?, ... } always works.
 * Max 8 images per product; cross-tenant access is 404.
 */

const uuid = z.string().uuid();
const imageStatus = z.enum(['draft', 'published']);
const urlImageBody = z.object({
  url: z.string().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'url must be http(s)'),
  altText: z.string().max(500).optional(),
  isPrimary: z.boolean().optional(),
  displayOrder: z.number().int().min(0).max(1000).optional(),
  status: imageStatus.optional(),
});
const uploadImageBody = z.object({
  contentType: z.string().min(1).max(100),
  // ~5MB decoded -> ~6.7MB base64; app JSON limit is 8mb.
  dataBase64: z.string().min(1).max(7_500_000),
  altText: z.string().max(500).optional(),
  isPrimary: z.boolean().optional(),
  displayOrder: z.number().int().min(0).max(1000).optional(),
  status: imageStatus.optional(),
});
const patchImageBody = z
  .object({
    altText: z.string().max(500).nullable().optional(),
    displayOrder: z.number().int().min(0).max(1000).optional(),
    isPrimary: z.boolean().optional(),
    status: imageStatus.optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'provide at least one field to update',
  });
const reorderBody = z.object({
  order: z.array(uuid).min(1).max(8),
});

const stringList = z.array(z.string().min(1).max(100)).max(20);
const patchShopProductBody = z
  .object({
    isPublished: z.boolean().optional(),
    status: z.enum(['active', 'inactive', 'archived']).optional(),
    displayNameOverride: z.string().max(200).nullable().optional(),
    descriptionOverride: z.string().max(5000).nullable().optional(),
    customName: z.string().min(1).max(200).optional(),
    customDescription: z.string().max(5000).nullable().optional(),
    category: z
      .enum(['cleanser', 'serum', 'moisturizer', 'sunscreen', 'makeup', 'other'])
      .nullable()
      .optional(),
    imageUrl: z.string().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'imageUrl must be http(s)').nullable().optional(),
    skinTypes: stringList.nullable().optional(),
    targetConcerns: stringList.nullable().optional(),
    keyIngredients: stringList.nullable().optional(),
    howToUse: z.string().max(5000).nullable().optional(),
    avoidWarnings: z.string().max(5000).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'provide at least one field to update',
  });

function serializeShopProduct(row) {
  return {
    id: row.id,
    shopId: row.shop_id,
    centralProductId: row.central_product_id,
    source: row.central_product_id ? 'platform' : 'custom',
    customName: row.custom_name,
    customDescription: row.custom_description,
    displayNameOverride: row.display_name_override,
    descriptionOverride: row.description_override,
    category: row.category,
    imageUrl: row.image_url,
    skinTypes: row.skin_types ?? [],
    targetConcerns: row.target_concerns ?? [],
    keyIngredients: row.key_ingredients ?? [],
    howToUse: row.how_to_use,
    avoidWarnings: row.avoid_warnings,
    status: row.status,
    isPublished: row.is_published,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function shopProductOr404(client, shopId, productId) {
  const { rows } = await client.query(
    'SELECT * FROM shop_products WHERE shop_id = $1 AND id = $2',
    [shopId, productId],
  );
  if (rows.length === 0) {
    throw new HttpError('NOT_FOUND', 'product not found in this shop');
  }
  return rows[0];
}

export function registerCatalogRoutes(app, ctx) {
  const { requireAuth, shopRoute, userRoute, platformRoute } = ctx;
  const auth = requireAuth ? [requireAuth] : [];

  // -------------------------------------- central product detail
  // Shop-facing discovery detail: active central products only.
  app.get(
    '/products/:id',
    ...auth,
    userRoute(async (client, { req }) => {
      const id = parse(uuid, req.params.id);
      const { shopId } = parse(
        z.object({ shopId: uuid.optional() }),
        req.query,
      );
      let alreadyAdded = false;
      let shopProductId = null;
      if (shopId) {
        // Membership + already-added need tenant context for that
        // shop (RLS). Non-member -> 404, existence not leaked.
        await client.query(
          `SELECT set_config('app.shop_id', $1, true)`,
          [shopId],
        );
        const member = await client.query(
          `SELECT role FROM shop_members
            WHERE shop_id = $1 AND user_id = $2 AND status = 'active'`,
          [shopId, req.user.id],
        );
        if (member.rows.length === 0) {
          throw new HttpError('NOT_FOUND', 'shop not found');
        }
        const existing = await client.query(
          `SELECT id FROM shop_products
            WHERE shop_id = $1 AND central_product_id = $2`,
          [shopId, id],
        );
        alreadyAdded = existing.rows.length > 0;
        shopProductId = existing.rows[0]?.id ?? null;
      }
      const { rows } = await client.query(
        `SELECT p.id, p.name, p.name_my, p.description, p.description_my,
                p.status, p.category_id, p.brand_id,
                b.name AS brand_name, b.slug AS brand_slug,
                cat.name AS category_name, cat.slug AS category_slug
           FROM products p
           LEFT JOIN brands b ON b.id = p.brand_id
           LEFT JOIN categories cat ON cat.id = p.category_id
          WHERE p.id = $1 AND p.status = 'active'`,
        [id],
      );
      if (rows.length === 0) throw new HttpError('NOT_FOUND', 'product not found');
      const r = rows[0];
      const variants = await client.query(
        `SELECT id, name, sku, barcode, attributes, status
           FROM product_variants
          WHERE product_id = $1 AND status = 'active'
          ORDER BY name`,
        [id],
      );
      const images = await client.query(
        `SELECT * FROM product_images
          WHERE product_id = $1 AND status = 'published' AND url IS NOT NULL
          ORDER BY display_order, created_at`,
        [id],
      );
      const ingredients = await client.query(
        `SELECT i.id, i.name, i.name_my, pi.display_order
           FROM product_ingredients pi
           JOIN ingredients i ON i.id = pi.ingredient_id
          WHERE pi.product_id = $1 AND i.status = 'active'
          ORDER BY pi.display_order, i.name`,
        [id],
      );
      const imageList = images.rows.map((row) => serializeImage(row));
      return {
        product: {
          id: r.id,
          name: r.name,
          nameMy: r.name_my,
          description: r.description,
          descriptionMy: r.description_my,
          status: r.status,
          categoryId: r.category_id,
          brandId: r.brand_id,
          brand: r.brand_id
            ? { id: r.brand_id, name: r.brand_name, slug: r.brand_slug }
            : null,
          category: r.category_id
            ? { id: r.category_id, name: r.category_name, slug: r.category_slug }
            : null,
          variants: variants.rows,
          images: imageList,
          primaryImage: imageList.find((i) => i.isPrimary) ?? imageList[0] ?? null,
          imageUrl: (imageList.find((i) => i.isPrimary) ?? imageList[0])?.url ?? null,
          ingredients: ingredients.rows,
          alreadyAdded,
          shopProductId,
        },
      };
    }),
  );

  // -------------------------------------- shop listing edit/archive
  app.patch(
    '/shops/:shopId/products/:id',
    ...auth,
    shopRoute(
      async (client, c) => {
        const id = parse(uuid, c.req.params.id);
        const body = parse(patchShopProductBody, c.req.body);
        const current = await shopProductOr404(client, c.shopId, id);
        if (body.customName !== undefined && current.central_product_id) {
          throw new HttpError(
            'VALIDATION',
            'customName cannot be set on a platform product; use displayNameOverride',
          );
        }
        if (
          body.customDescription !== undefined && current.central_product_id
        ) {
          throw new HttpError(
            'VALIDATION',
            'customDescription cannot be set on a platform product; use descriptionOverride',
          );
        }
        const fields = {
          isPublished: 'is_published',
          status: 'status',
          displayNameOverride: 'display_name_override',
          descriptionOverride: 'description_override',
          customName: 'custom_name',
          customDescription: 'custom_description',
          category: 'category',
          imageUrl: 'image_url',
          skinTypes: 'skin_types',
          targetConcerns: 'target_concerns',
          keyIngredients: 'key_ingredients',
          howToUse: 'how_to_use',
          avoidWarnings: 'avoid_warnings',
        };
        const entries = Object.entries(body).filter(
          ([key, value]) => value !== undefined && fields[key],
        );
        const sets = entries.map(([key], i) => `${fields[key]} = $${i + 3}`);
        const { rows } = await client.query(
          `UPDATE shop_products
              SET ${sets.join(', ')}, updated_at = now()
            WHERE shop_id = $1 AND id = $2
            RETURNING *`,
          [c.shopId, id, ...entries.map(([, value]) => value)],
        );
        await audit(client, c, 'shop_product.update', 'shop_product', id, {
          fields: entries.map(([key]) => key),
          isPublished: rows[0].is_published,
          status: rows[0].status,
        });
        return { product: serializeShopProduct(rows[0]) };
      },
      { mutation: true },
    ),
  );

  // DELETE = archive the listing (soft; order history FKs remain).
  app.delete(
    '/shops/:shopId/products/:id',
    ...auth,
    shopRoute(
      async (client, c) => {
        const id = parse(uuid, c.req.params.id);
        await shopProductOr404(client, c.shopId, id);
        const { rows } = await client.query(
          `UPDATE shop_products
              SET status = 'archived', is_published = false, updated_at = now()
            WHERE shop_id = $1 AND id = $2
            RETURNING *`,
          [c.shopId, id],
        );
        await audit(client, c, 'shop_product.archive', 'shop_product', id, {
          status: 'archived',
        });
        return { product: serializeShopProduct(rows[0]), archived: true };
      },
      { mutation: true },
    ),
  );

  // -------------------------------------- image CRUD (shop)
  const shopScope = (c) => ({
    shopId: c.shopId,
    productId: parse(uuid, c.req.params.id),
  });

  app.get(
    '/shops/:shopId/products/:id/images',
    ...auth,
    shopRoute(async (client, c) => ({
      images: await listImages(client, 'shop', shopScope(c)),
    })),
  );

  app.post(
    '/shops/:shopId/products/:id/images',
    ...auth,
    shopRoute(
      async (client, c) => {
        const scope = shopScope(c);
        const body = parse(urlImageBody, c.req.body);
        const image = await addImageByUrl(client, 'shop', scope, body);
        await audit(client, c, 'shop_product_image.create', 'shop_product', scope.productId, {
          imageId: image.id, source: 'url',
        });
        return created({ image });
      },
      { mutation: true },
    ),
  );

  app.post(
    '/shops/:shopId/products/:id/images/upload',
    ...auth,
    shopRoute(
      async (client, c) => {
        const scope = shopScope(c);
        const body = parse(uploadImageBody, c.req.body);
        const image = await uploadImage(client, 'shop', scope, body);
        await audit(client, c, 'shop_product_image.create', 'shop_product', scope.productId, {
          imageId: image.id, source: 'upload', byteSize: image.byteSize,
        });
        return created({ image });
      },
      { mutation: true },
    ),
  );

  app.post(
    '/shops/:shopId/products/:id/images/reorder',
    ...auth,
    shopRoute(
      async (client, c) => {
        const scope = shopScope(c);
        const body = parse(reorderBody, c.req.body);
        const images = await reorderImages(client, 'shop', scope, body.order);
        await audit(client, c, 'shop_product_image.reorder', 'shop_product', scope.productId, {
          order: body.order,
        });
        return { images };
      },
      { mutation: true },
    ),
  );

  app.patch(
    '/shops/:shopId/products/:id/images/:imageId',
    ...auth,
    shopRoute(
      async (client, c) => {
        const scope = shopScope(c);
        const imageId = parse(uuid, c.req.params.imageId);
        const body = parse(patchImageBody, c.req.body);
        const image = await updateImage(client, 'shop', scope, imageId, body);
        await audit(client, c, 'shop_product_image.update', 'shop_product', scope.productId, {
          imageId,
        });
        return { image };
      },
      { mutation: true },
    ),
  );

  app.delete(
    '/shops/:shopId/products/:id/images/:imageId',
    ...auth,
    shopRoute(
      async (client, c) => {
        const scope = shopScope(c);
        const imageId = parse(uuid, c.req.params.imageId);
        const result = await deleteImage(client, 'shop', scope, imageId);
        await audit(client, c, 'shop_product_image.delete', 'shop_product', scope.productId, {
          imageId,
        });
        return result;
      },
      { mutation: true },
    ),
  );

  // -------------------------------------- image CRUD (platform)
  const platformScope = (c) => ({ productId: parse(uuid, c.req.params.id) });
  const platformAudit = (client, c, action, productId, data) =>
    audit(client, { shopId: null, userId: c.userId }, action, 'product', productId, data);

  app.get(
    '/platform/products/:id/images',
    ...auth,
    platformRoute(async (client, c) => ({
      images: await listImages(client, 'platform', platformScope(c)),
    }), 'catalog.read'),
  );

  app.post(
    '/platform/products/:id/images',
    ...auth,
    platformRoute(async (client, c) => {
      const scope = platformScope(c);
      const body = parse(urlImageBody, c.req.body);
      const image = await addImageByUrl(client, 'platform', scope, body);
      await platformAudit(client, c, 'platform.product_image.create', scope.productId, {
        imageId: image.id, source: 'url',
      });
      return created({ image });
    }, 'catalog.write'),
  );

  app.post(
    '/platform/products/:id/images/upload',
    ...auth,
    platformRoute(async (client, c) => {
      const scope = platformScope(c);
      const body = parse(uploadImageBody, c.req.body);
      const image = await uploadImage(client, 'platform', scope, body);
      await platformAudit(client, c, 'platform.product_image.create', scope.productId, {
        imageId: image.id, source: 'upload', byteSize: image.byteSize,
      });
      return created({ image });
    }, 'catalog.write'),
  );

  app.post(
    '/platform/products/:id/images/reorder',
    ...auth,
    platformRoute(async (client, c) => {
      const scope = platformScope(c);
      const body = parse(reorderBody, c.req.body);
      const images = await reorderImages(client, 'platform', scope, body.order);
      await platformAudit(client, c, 'platform.product_image.reorder', scope.productId, {
        order: body.order,
      });
      return { images };
    }, 'catalog.write'),
  );

  app.patch(
    '/platform/products/:id/images/:imageId',
    ...auth,
    platformRoute(async (client, c) => {
      const scope = platformScope(c);
      const imageId = parse(uuid, c.req.params.imageId);
      const body = parse(patchImageBody, c.req.body);
      const image = await updateImage(client, 'platform', scope, imageId, body);
      await platformAudit(client, c, 'platform.product_image.update', scope.productId, {
        imageId,
      });
      return { image };
    }, 'catalog.write'),
  );

  app.delete(
    '/platform/products/:id/images/:imageId',
    ...auth,
    platformRoute(async (client, c) => {
      const scope = platformScope(c);
      const imageId = parse(uuid, c.req.params.imageId);
      const result = await deleteImage(client, 'platform', scope, imageId);
      await platformAudit(client, c, 'platform.product_image.delete', scope.productId, {
        imageId,
      });
      return result;
    }, 'catalog.write'),
  );
}
