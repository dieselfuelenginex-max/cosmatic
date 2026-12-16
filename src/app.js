import express from 'express';
import { getPool } from './db/client.js';
import { createFirebaseVerifier } from './auth/verifier.js';
import { createContext } from './api/context.js';
import { registerRoutes } from './api/routes.js';
import { sendError } from './api/http.js';
import { createCorsMiddleware, parseCorsOrigins } from './api/cors.js';

/**
 * Express app factory.
 * Dependencies are injectable for tests:
 * { pool, verifier, corsAllowedOrigins }.
 * Defaults: lazy pg pool from DATABASE_URL, the Firebase Admin
 * verifier (fails closed when credentials are absent), and CORS
 * origins from CORS_ALLOWED_ORIGINS (dev default localhost:5173).
 */
export function createApp(deps = {}) {
  const app = express();
  app.disable('x-powered-by');
  // One proxy hop (Render): req.ip then reflects the real client
  // via X-Forwarded-For, which the public rate limiter keys on.
  app.set('trust proxy', 1);
  // CORS first: preflight carries no Authorization header and must
  // be answered before auth.
  app.use(
    createCorsMiddleware(
      parseCorsOrigins(
        deps.corsAllowedOrigins ?? process.env.CORS_ALLOWED_ORIGINS,
      ),
    ),
  );
  // 4mb: public storefront orders carry a payment-slip data URL
  // (validated to <= 2MB decoded in the route).
  app.use(express.json({ limit: '4mb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'cosmatic', slice: 'DB-01..DB-09+API' });
  });

  const pool = deps.pool ?? { connect: () => getPool().connect() };
  const verifier = deps.verifier ?? createFirebaseVerifier();
  registerRoutes(app, createContext({ pool, verifier }));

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
