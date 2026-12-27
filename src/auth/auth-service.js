import { AuthError } from './errors.js';
import {
  assertPasswordPolicy,
  dummyPasswordHash,
  hashPassword,
  verifyPassword,
} from './password.js';
import {
  createSession,
  deriveCsrfToken,
  generateToken,
  resolveSession,
  revokeSessionByRawToken,
  revokeUserSessions,
  sha256Hex,
} from './session.js';
import { withPlatformContext } from './transaction-context.js';

/**
 * First-party auth business logic. Every DB operation runs in
 * platform context through withPlatformContext (restricted role +
 * transaction-local settings re-established per transaction,
 * including after a rollback-retry).
 *
 * Legacy users (pre-0014, e.g. Bernard/Moon) have no email/password
 * until an email is assigned out-of-band; they then set a password
 * through the forgot/reset flow. user_identities rows are retained
 * untouched. Registration is open; a duplicate email (including a
 * legacy row with that email assigned) is a 409 — the owner must
 * use password setup instead of re-registering.
 */

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export function publicUser(row) {
  return {
    id: row.id,
    email: row.email ?? null,
    displayName: row.display_name ?? row.displayName ?? null,
    phone: row.phone ?? null,
    emailVerified: Boolean(row.email_verified_at ?? row.emailVerified),
  };
}

async function issueAuthToken(client, { userId, purpose, ttlMs, now }) {
  const rawToken = generateToken();
  // A new token invalidates every previous unconsumed one.
  await client.query(
    `UPDATE auth_tokens SET consumed_at = $3
      WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [userId, purpose, now.toISOString()],
  );
  await client.query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      userId,
      purpose,
      sha256Hex(rawToken),
      now.toISOString(),
      new Date(now.getTime() + ttlMs).toISOString(),
    ],
  );
  return rawToken;
}

/** Atomically consume a one-time token; returns user_id or null. */
async function consumeAuthToken(client, { purpose, rawToken, now }) {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length > 200) {
    return null;
  }
  const { rows } = await client.query(
    `UPDATE auth_tokens SET consumed_at = $3
      WHERE token_hash = $1 AND purpose = $2
        AND consumed_at IS NULL AND expires_at > $3
      RETURNING user_id`,
    [sha256Hex(rawToken), purpose, now.toISOString()],
  );
  return rows[0]?.user_id ?? null;
}

export function createAuthService({ pool, emailService, now = () => new Date() }) {
  async function register({ email, password, displayName = null, userAgent = null }) {
    const normalized = normalizeEmail(email);
    assertPasswordPolicy(password);
    const passwordHash = await hashPassword(password);
    const at = now();

    let result;
    try {
      result = await withPlatformContext(pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO users (display_name, email, password_hash, password_changed_at)
           VALUES ($1, $2, $3, $4)
           RETURNING id, display_name, phone, email, email_verified_at, status`,
          [
            displayName?.trim() || normalized.split('@')[0],
            normalized,
            passwordHash,
            at.toISOString(),
          ],
        );
        const user = rows[0];
        const verificationToken = await issueAuthToken(client, {
          userId: user.id,
          purpose: 'email_verification',
          ttlMs: VERIFICATION_TOKEN_TTL_MS,
          now: at,
        });
        const session = await createSession(client, {
          userId: user.id,
          userAgent,
          now: at,
        });
        return { user, verificationToken, session };
      });
    } catch (err) {
      if (err?.code === '23505') {
        throw new AuthError('DUPLICATE', 'an account with this email already exists');
      }
      throw err;
    }

    // Email is sent after commit; a delivery failure/block never
    // rolls back the account and never marks it verified.
    await emailService.sendVerificationEmail({
      to: normalized,
      token: result.verificationToken,
    });
    return { user: publicUser(result.user), session: result.session };
  }

  async function login({ email, password, userAgent = null, existingRawToken = null }) {
    const normalized = normalizeEmail(email);
    const at = now();
    const user = await withPlatformContext(pool, async (client) => {
      const { rows } = await client.query(
        `SELECT id, display_name, phone, email, email_verified_at, status, password_hash
           FROM users WHERE lower(email) = $1`,
        [normalized],
      );
      return rows[0] ?? null;
    });

    // Generic failure + dummy verify: unknown email, legacy account
    // without a password, and wrong password are indistinguishable.
    const hashToCheck = user?.password_hash ?? (await dummyPasswordHash());
    const passwordOk = await verifyPassword(password, hashToCheck);
    if (!user || !user.password_hash || !passwordOk) {
      throw new AuthError('UNAUTHORIZED', 'invalid email or password');
    }
    if (user.status !== 'active') {
      throw new AuthError('FORBIDDEN', 'user account is not active');
    }

    const session = await withPlatformContext(pool, async (client) => {
      // Rotate: any session presented at login is revoked, a fresh
      // one is issued (session-fixation defense).
      if (existingRawToken) {
        await revokeSessionByRawToken(client, existingRawToken, at);
      }
      return createSession(client, { userId: user.id, userAgent, now: at });
    });
    return { user: publicUser(user), session };
  }

  /** Resolve cookie -> { user, session, csrfToken } or throw 401/403. */
  async function authenticate(rawToken) {
    if (!rawToken) throw new AuthError('UNAUTHORIZED', 'authentication required');
    const resolved = await withPlatformContext(pool, (client) =>
      resolveSession(client, rawToken, now()),
    );
    if (!resolved) {
      throw new AuthError('UNAUTHORIZED', 'session is invalid or expired');
    }
    if (resolved.user.status !== 'active') {
      throw new AuthError('FORBIDDEN', 'user account is not active');
    }
    return {
      user: publicUser(resolved.user),
      session: resolved.session,
      rawToken,
      csrfToken: deriveCsrfToken(rawToken),
    };
  }

  async function logout(rawToken) {
    if (!rawToken) return;
    await withPlatformContext(pool, (client) =>
      revokeSessionByRawToken(client, rawToken, now()),
    );
  }

  async function verifyEmail({ token }) {
    const at = now();
    const userId = await withPlatformContext(pool, async (client) => {
      const consumedFor = await consumeAuthToken(client, {
        purpose: 'email_verification',
        rawToken: token,
        now: at,
      });
      if (!consumedFor) return null;
      await client.query(
        `UPDATE users
            SET email_verified_at = COALESCE(email_verified_at, $2),
                updated_at = $2
          WHERE id = $1`,
        [consumedFor, at.toISOString()],
      );
      return consumedFor;
    });
    if (!userId) {
      throw new AuthError('VALIDATION', 'verification token is invalid or expired');
    }
    return { userId };
  }

  async function resendVerification(auth) {
    if (auth.user.emailVerified) return { alreadyVerified: true };
    const at = now();
    const token = await withPlatformContext(pool, (client) =>
      issueAuthToken(client, {
        userId: auth.user.id,
        purpose: 'email_verification',
        ttlMs: VERIFICATION_TOKEN_TTL_MS,
        now: at,
      }),
    );
    await emailService.sendVerificationEmail({ to: auth.user.email, token });
    return { alreadyVerified: false };
  }

  /**
   * Generic response regardless of whether the email exists.
   * Also the password-setup path for legacy accounts whose email
   * was assigned but who have no password_hash yet.
   */
  async function forgotPassword({ email }) {
    const normalized = normalizeEmail(email);
    const at = now();
    const issued = await withPlatformContext(pool, async (client) => {
      const { rows } = await client.query(
        `SELECT id, status FROM users WHERE lower(email) = $1`,
        [normalized],
      );
      const user = rows[0];
      if (!user || user.status !== 'active') return null;
      return issueAuthToken(client, {
        userId: user.id,
        purpose: 'password_reset',
        ttlMs: RESET_TOKEN_TTL_MS,
        now: at,
      });
    });
    if (issued) {
      await emailService.sendPasswordResetEmail({ to: normalized, token: issued });
    }
    return { ok: true };
  }

  async function resetPassword({ token, password }) {
    assertPasswordPolicy(password);
    const passwordHash = await hashPassword(password);
    const at = now();
    const userId = await withPlatformContext(pool, async (client) => {
      const consumedFor = await consumeAuthToken(client, {
        purpose: 'password_reset',
        rawToken: token,
        now: at,
      });
      if (!consumedFor) return null;
      await client.query(
        `UPDATE users
            SET password_hash = $2,
                password_changed_at = $3,
                email_verified_at = COALESCE(email_verified_at, $3),
                updated_at = $3
          WHERE id = $1`,
        [consumedFor, passwordHash, at.toISOString()],
      );
      // Invalidate every other outstanding token + all sessions.
      await client.query(
        `UPDATE auth_tokens SET consumed_at = $2
          WHERE user_id = $1 AND consumed_at IS NULL`,
        [consumedFor, at.toISOString()],
      );
      await revokeUserSessions(client, consumedFor, { now: at });
      return consumedFor;
    });
    if (!userId) {
      throw new AuthError('VALIDATION', 'reset token is invalid or expired');
    }
    return { userId };
  }

  async function changePassword(auth, { currentPassword, newPassword, userAgent = null }) {
    assertPasswordPolicy(newPassword);
    const at = now();
    const user = await withPlatformContext(pool, async (client) => {
      const { rows } = await client.query(
        `SELECT id, display_name, phone, email, email_verified_at, status, password_hash
           FROM users WHERE id = $1`,
        [auth.user.id],
      );
      return rows[0] ?? null;
    });
    const hashToCheck = user?.password_hash ?? (await dummyPasswordHash());
    const ok = await verifyPassword(currentPassword, hashToCheck);
    if (!user?.password_hash || !ok) {
      throw new AuthError('UNAUTHORIZED', 'current password is incorrect');
    }
    const passwordHash = await hashPassword(newPassword);
    const session = await withPlatformContext(pool, async (client) => {
      await client.query(
        `UPDATE users
            SET password_hash = $2, password_changed_at = $3, updated_at = $3
          WHERE id = $1`,
        [auth.user.id, passwordHash, at.toISOString()],
      );
      // Revoke every session (including current), then rotate:
      // issue a fresh session for this browser only.
      await revokeUserSessions(client, auth.user.id, { now: at });
      return createSession(client, { userId: auth.user.id, userAgent, now: at });
    });
    return { user: publicUser(user), session };
  }

  async function listSessions(auth) {
    const at = now();
    const rows = await withPlatformContext(pool, async (client) => {
      const result = await client.query(
        `SELECT id, created_at, last_seen_at, expires_at, user_agent
           FROM user_sessions
          WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2
          ORDER BY created_at DESC`,
        [auth.user.id, at.toISOString()],
      );
      return result.rows;
    });
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
      userAgent: row.user_agent,
      current: row.id === auth.session.id,
    }));
  }

  async function revokeSession(auth, sessionId) {
    const at = now();
    const revoked = await withPlatformContext(pool, async (client) => {
      const { rows } = await client.query(
        `UPDATE user_sessions SET revoked_at = $3
          WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
          RETURNING id`,
        [sessionId, auth.user.id, at.toISOString()],
      );
      return rows.length > 0;
    });
    if (!revoked) throw new AuthError('NOT_FOUND', 'session not found');
    return { revokedCurrent: sessionId === auth.session.id };
  }

  async function updateProfile(auth, { displayName, phone } = {}) {
    const at = now();
    const user = await withPlatformContext(pool, async (client) => {
      const { rows } = await client.query(
        `UPDATE users
            SET display_name = COALESCE($2, display_name),
                phone = CASE WHEN $4 THEN $5 ELSE phone END,
                updated_at = $3
          WHERE id = $1
          RETURNING id, display_name, phone, email, email_verified_at`,
        [
          auth.user.id,
          displayName?.trim() ?? null,
          at.toISOString(),
          phone !== undefined,
          phone ?? null,
        ],
      );
      return rows[0];
    });
    return publicUser(user);
  }

  return {
    register,
    login,
    authenticate,
    logout,
    verifyEmail,
    resendVerification,
    forgotPassword,
    resetPassword,
    changePassword,
    listSessions,
    revokeSession,
    updateProfile,
  };
}
