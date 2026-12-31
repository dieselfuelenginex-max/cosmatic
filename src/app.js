import express from 'express';
import { getPool } from './db/client.js';
import { createAuthService } from './auth/auth-service.js';
import { createEmailService } from './auth/email-service.js';
import { createContext } from './api/context.js';
import { registerAuthRoutes } from './api/auth-routes.js';
import { registerRoutes } from './api/routes.js';
import { registerMembersRoutes } from './api/members-routes.js';
import { registerPlatformRoutes } from './api/platform-routes.js';
import { registerShopExtrasRoutes } from './api/shop-extras-routes.js';
import { registerCatalogRoutes } from './api/catalog-routes.js';
import { registerPromoRoutes } from './api/promo-routes.js';
import { registerCommunicationRoutes, registerTelegramOwnerLinkRoute } from './api/communication-routes.js';
import { sendError } from './api/http.js';
import { createCorsMiddleware, parseCorsOrigins } from './api/cors.js';
import { createSecurityHeaders } from './api/security-headers.js';
import { GLOVERA_LOGO_PNG_BASE64 } from './assets/logo.js';

/**
 * Express app factory.
 * Dependencies are injectable for tests:
 * { pool, corsAllowedOrigins, auth? } where auth may carry
 * { nodeEnv, emailService, cookie: { secure, sameSite }, now }.
 * There is no verifier/Bearer path anymore (first-party cookie
 * sessions, migration 0014).
 *
 * Defaults: lazy pg pool from DATABASE_URL, CORS origins from
 * CORS_ALLOWED_ORIGINS (dev default localhost:5173), nodeEnv from
 * NODE_ENV. Production cookie: SameSite=None; Secure (cross-site
 * frontend/API). Dev/test cookie: SameSite=Lax.
 */
export function createApp(deps = {}) {
  const app = express();
  app.disable('x-powered-by');
  // One proxy hop (Render): req.ip then reflects the real client
  // via X-Forwarded-For, which the rate limiters key on.
  app.set('trust proxy', 1);

  const allowedOrigins = parseCorsOrigins(
    deps.corsAllowedOrigins ?? process.env.CORS_ALLOWED_ORIGINS,
  );
  // CORS first: preflight carries no cookie and must be answered
  // before auth.
  app.use(createSecurityHeaders({ nodeEnv: deps.auth?.nodeEnv ?? process.env.NODE_ENV ?? 'development' }));
  app.use(createCorsMiddleware(allowedOrigins));
  // 8mb: public orders carry a payment-slip data URL (<=2MB
  // decoded) and product-image uploads carry base64 (<=5MB
  // decoded, ~6.7MB encoded; validated in the route).
  app.use(express.json({ limit: '8mb' }));

  // Brand logo for email templates / og:image (embedded PNG).
  const logoPng = Buffer.from(GLOVERA_LOGO_PNG_BASE64, 'base64');
  app.get('/glovera-logo.png', (req, res) => {
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=604800, immutable');
    res.send(logoPng);
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'cosmatic', slice: 'DB-01..DB-09+API' });
  });

  const pool = deps.pool ?? { connect: () => getPool().connect() };
  const auth = deps.auth ?? {};
  const nodeEnv = auth.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const emailService =
    auth.emailService ?? createEmailService({ nodeEnv });
  const authService = createAuthService({
    pool,
    emailService,
    ...(auth.now ? { now: auth.now } : {}),
  });
  const cookieConfig = { nodeEnv, ...(auth.cookie ?? {}) };

  registerAuthRoutes(app, { pool, authService, allowedOrigins, cookieConfig });
  const ctx = createContext({ pool, allowedOrigins, nodeEnv });
  registerRoutes(app, ctx);
  registerMembersRoutes(app, { ...ctx, emailService });
  registerPlatformRoutes(app, ctx);
  registerShopExtrasRoutes(app, ctx);
  registerCatalogRoutes(app, ctx);
  registerPromoRoutes(app, ctx);
  registerCommunicationRoutes(app, { ...ctx, telegram: deps.telegram });
  registerTelegramOwnerLinkRoute(app, { ...ctx, telegram: deps.telegram });

  app.use((req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found' } });
  });

  // JSON body parse errors and anything unhandled.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.too.large') {
      return res
        .status(413)
        .json({ error: { code: 'VALIDATION', message: 'request body too large' } });
    }
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res
        .status(400)
        .json({ error: { code: 'VALIDATION', message: 'invalid JSON body' } });
    }
    return sendError(res, err);
  });

  return app;
}
