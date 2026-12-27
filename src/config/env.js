import { z } from 'zod';
import { parseCorsOrigins } from '../api/cors.js';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().url().optional(),
  DATABASE_MIGRATION_URL: z.string().url().optional(),
  // CORS allowlist: comma-separated exact origins. Unset -> dev
  // default http://localhost:5173. '*' is rejected. Also the CSRF
  // Origin allowlist for state-changing cookie-auth requests.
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
  // Transactional email (first-party auth). No provider is
  // configured yet: 'none' means dev mail sink outside production
  // and BLOCKED delivery in production (never log tokens there;
  // email-dependent production readiness is blocked until a real
  // provider adapter is configured — see src/auth/email-service.js).
  EMAIL_PROVIDER: z.string().min(1).default('none'),
  // Sender for provider email; plain address or "Name <address>".
  // Unset with EMAIL_PROVIDER=resend -> onboarding@resend.dev.
  EMAIL_FROM: z.string().min(3).optional(),
  // Required when EMAIL_PROVIDER=resend (see email-service.js).
  RESEND_API_KEY: z.string().min(1).optional(),
  // Public frontend base URL used to build verification/reset links.
  APP_PUBLIC_URL: z.string().url().optional(),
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
