import { z } from 'zod';
import { HttpError, created, handler, parse } from './http.js';
import { AuthError } from '../auth/errors.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../auth/password.js';
import {
  parseSessionCookie,
  serializeClearedSessionCookie,
  serializeSessionCookie,
} from '../auth/session.js';
import { assertCsrf, assertOriginAllowed } from '../auth/csrf.js';
import { checkRateLimit, clearRateLimit, clientIp } from '../auth/rate-limit.js';
import { normalizeEmail } from '../auth/auth-service.js';

/**
 * /auth/* contract (first-party auth):
 *   POST   /auth/register            {email,password,displayName?}
 *                                    -> 201 {user, csrfToken} + session cookie
 *   POST   /auth/login               {email,password}
 *                                    -> 200 {user, csrfToken} + session cookie
 *   POST   /auth/logout              -> 200 {ok:true}, cookie cleared [CSRF]
 *   GET    /auth/me                  -> 200 {user, csrfToken}
 *   GET    /auth/csrf                -> 200 {csrfToken}
 *   POST   /auth/verify-email        {token} -> 200 {ok:true}
 *   POST   /auth/resend-verification -> 200 {ok:true, alreadyVerified} [CSRF]
 *   POST   /auth/forgot-password     {email} -> 200 {ok:true} (generic)
 *   POST   /auth/reset-password      {token,password} -> 200 {ok:true}
 *   POST   /auth/change-password     {currentPassword,newPassword}
 *                                    -> 200 {user, csrfToken} + rotated cookie [CSRF]
 *   GET    /auth/sessions            -> 200 {sessions:[...]}
 *   DELETE /auth/sessions/:id        -> 200 {ok:true} [CSRF]
 *   PATCH  /auth/profile             {displayName?,phone?} -> 200 {user} [CSRF]
 * user = {id, email, displayName, phone, emailVerified}
 *
 * CSRF-exempt: login, register, forgot-password, reset-password,
 * verify-email (no trusted session cookie). Origin is still checked
 * on those when present. Session cookies are set only after the
 * underlying DB transaction has committed (auth-service returns
 * post-commit).
 */

const emailField = z.string().trim().email().max(254);
const newPasswordField = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `password must be at most ${PASSWORD_MAX_LENGTH} characters`);
const tokenField = z.string().min(1).max(200);

const registerBody = z
  .object({
    email: emailField,
    password: newPasswordField,
    displayName: z.string().trim().min(1).max(100).optional(),
  })
  .strict();
const loginBody = z
  .object({ email: emailField, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })
  .strict();
const verifyBody = z.object({ token: tokenField }).strict();
const forgotBody = z.object({ email: emailField }).strict();
const resetBody = z.object({ token: tokenField, password: newPasswordField }).strict();
const changePasswordBody = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: newPasswordField,
  })
  .strict();
const profileBody = z
  .object({
    displayName: z.string().trim().min(1).max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9 -]{4,19}$/, 'invalid phone number')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((b) => b.displayName !== undefined || b.phone !== undefined, {
    message: 'nothing to update',
  });

export function registerAuthRoutes(app, { pool, authService, allowedOrigins, cookieConfig }) {
  async function assertRateLimit(req, res, scope, identifier) {
    const result = await checkRateLimit(pool, { scope, identifier });
    if (!result.allowed) {
      res.set('Retry-After', String(result.retryAfterSeconds));
      throw new HttpError('RATE_LIMITED', 'too many requests, please try again later');
    }
  }

  function setSessionCookie(res, session) {
    res.set('Set-Cookie', serializeSessionCookie(session.rawToken, cookieConfig));
  }

  /** Authenticated auth-route guard; CSRF for state-changing calls. */
  async function requireSession(req, { csrf = false } = {}) {
    const auth = await authService.authenticate(
      parseSessionCookie(req.get('cookie')),
    );
    if (csrf) assertCsrf(req, auth, allowedOrigins);
    return auth;
  }

  app.post(
    '/auth/register',
    handler(async (req, res) => {
      assertOriginAllowed(req, allowedOrigins);
      const body = parse(registerBody, req.body);
      await assertRateLimit(req, res, 'register', clientIp(req));
      const { user, session } = await authService.register({
        ...body,
        userAgent: req.get('user-agent'),
      });
      setSessionCookie(res, session);
      return created({ user, csrfToken: session.csrfToken });
    }),
  );

  app.post(
    '/auth/login',
    handler(async (req, res) => {
      assertOriginAllowed(req, allowedOrigins);
      const body = parse(loginBody, req.body);
      const email = normalizeEmail(body.email);
      // IP+email first (single-source), then email-only so IP
      // rotation cannot bypass per-account throttling (P1-2).
      await assertRateLimit(req, res, 'login', `${clientIp(req)}:${email}`);
      await assertRateLimit(req, res, 'loginEmail', email);
      const { user, session } = await authService.login({
        ...body,
        userAgent: req.get('user-agent'),
        existingRawToken: parseSessionCookie(req.get('cookie')),
      });
      // Success clears both buckets: legitimate sign-ins must not
      // accumulate toward a lockout. Best-effort only.
      await Promise.allSettled([
        clearRateLimit(pool, { scope: 'login', identifier: `${clientIp(req)}:${email}` }),
        clearRateLimit(pool, { scope: 'loginEmail', identifier: email }),
      ]);
      setSessionCookie(res, session);
      return { user, csrfToken: session.csrfToken };
    }),
  );

  app.post(
    '/auth/logout',
    handler(async (req, res) => {
      const auth = await requireSession(req, { csrf: true });
      await authService.logout(auth.rawToken);
      res.set('Set-Cookie', serializeClearedSessionCookie(cookieConfig));
      return { ok: true };
    }),
  );

  app.get(
    '/auth/me',
    handler(async (req) => {
      const auth = await requireSession(req);
      return { user: auth.user, csrfToken: auth.csrfToken };
    }),
  );

  app.get(
    '/auth/csrf',
    handler(async (req) => {
      const auth = await requireSession(req);
      return { csrfToken: auth.csrfToken };
    }),
  );

  app.post(
    '/auth/verify-email',
    handler(async (req, res) => {
      assertOriginAllowed(req, allowedOrigins);
      const body = parse(verifyBody, req.body);
      await assertRateLimit(req, res, 'verifyEmail', clientIp(req));
      await authService.verifyEmail(body);
      return { ok: true };
    }),
  );

  app.post(
    '/auth/resend-verification',
    handler(async (req, res) => {
      const auth = await requireSession(req, { csrf: true });
      await assertRateLimit(
        req,
        res,
        'resendVerification',
        `${clientIp(req)}:${auth.user.id}`,
      );
      const { alreadyVerified } = await authService.resendVerification(auth);
      return { ok: true, alreadyVerified };
    }),
  );

  app.post(
    '/auth/forgot-password',
    handler(async (req, res) => {
      assertOriginAllowed(req, allowedOrigins);
      const body = parse(forgotBody, req.body);
      await assertRateLimit(
        req,
        res,
        'forgotPassword',
        `${clientIp(req)}:${normalizeEmail(body.email)}`,
      );
      await authService.forgotPassword(body);
      return {
        ok: true,
        message: 'if an account exists for this email, a password reset link has been sent',
      };
    }),
  );

  app.post(
    '/auth/reset-password',
    handler(async (req, res) => {
      assertOriginAllowed(req, allowedOrigins);
      const body = parse(resetBody, req.body);
      await assertRateLimit(req, res, 'resetPassword', clientIp(req));
      await authService.resetPassword(body);
      return { ok: true };
    }),
  );

  app.post(
    '/auth/change-password',
    handler(async (req, res) => {
      const auth = await requireSession(req, { csrf: true });
      const body = parse(changePasswordBody, req.body);
      await assertRateLimit(req, res, 'changePassword', auth.user.id);
      const { user, session } = await authService.changePassword(auth, {
        ...body,
        userAgent: req.get('user-agent'),
      });
      setSessionCookie(res, session);
      return { user, csrfToken: session.csrfToken };
    }),
  );

  app.get(
    '/auth/sessions',
    handler(async (req) => {
      const auth = await requireSession(req);
      return { sessions: await authService.listSessions(auth) };
    }),
  );

  app.delete(
    '/auth/sessions/:id',
    handler(async (req, res) => {
      const auth = await requireSession(req, { csrf: true });
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
        throw new AuthError('NOT_FOUND', 'session not found');
      }
      const { revokedCurrent } = await authService.revokeSession(auth, req.params.id);
      if (revokedCurrent) {
        res.set('Set-Cookie', serializeClearedSessionCookie(cookieConfig));
      }
      return { ok: true };
    }),
  );

  app.patch(
    '/auth/profile',
    handler(async (req) => {
      const auth = await requireSession(req, { csrf: true });
      const body = parse(profileBody, req.body);
      return { user: await authService.updateProfile(auth, body) };
    }),
  );
}
