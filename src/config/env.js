import { z } from 'zod';
import { parseCorsOrigins } from '../api/cors.js';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().url().optional(),
  DATABASE_MIGRATION_URL: z.string().url().optional(),
  // Firebase Admin (Slice 4). Optional at boot; the verifier fails
  // closed with AUTH_NOT_CONFIGURED when any of these is absent.
  FIREBASE_PROJECT_ID: z.string().min(1).optional(),
  FIREBASE_CLIENT_EMAIL: z.string().email().optional(),
  FIREBASE_PRIVATE_KEY: z.string().min(1).optional(),
  // CORS allowlist (Slice 6): comma-separated exact origins.
  // Unset -> dev default http://localhost:5173. '*' is rejected.
  CORS_ALLOWED_ORIGINS: z
    .string()
    .optional()
    .superRefine((value, ctx) => {
      try {
        parseCorsOrigins(value);
      } catch (err) {
        ctx.addIssue({ code: 'custom', message: err.message });
      }
    }),
});

/**
 * Validate environment variables. DATABASE_URL is optional at boot so
 * the health endpoint and tests can run without a database; db client
 * creation fails loudly if it is missing when actually needed.
 */
export function loadEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}
