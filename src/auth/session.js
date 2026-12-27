import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Opaque server-side sessions.
 *
 * Raw secret: 32 random bytes, base64url, sent only as the HttpOnly
 * `cosmatic_session` cookie. PostgreSQL stores SHA-256(raw) only.
 * Idle expiry 7 days (last_seen_at, touched at most hourly),
 * absolute expiry 30 days (expires_at, never extended).
 *
 * CSRF token: HMAC-SHA256(key = raw session secret, msg = versioned
 * label), base64url. It is a synchronizer token bound to the session:
 * a cross-site attacker cannot read the HttpOnly cookie, so cannot
 * derive it; the server re-derives it from the presented cookie and
 * also checks its SHA-256 against user_sessions.csrf_token_hash.
 * Deriving (instead of storing a second random secret) lets
 * GET /auth/me and GET /auth/csrf return the current token without
 * rotating it on every read.
 */

export const SESSION_COOKIE_NAME = 'cosmatic_session';
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
const LAST_SEEN_TOUCH_MS = 60 * 60 * 1000;

export function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function generateToken() {
  return randomBytes(32).toString('base64url');
}

export function deriveCsrfToken(rawSessionToken) {
  return createHmac('sha256', rawSessionToken)
    .update('cosmatic-csrf-v1')
    .digest('base64url');
}

export function constantTimeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * Cookie attributes (owner decision): production is cross-site
 * (cosmatic-web / cosmatic-api are different sites), so
 * SameSite=None; Secure. Development/test: SameSite=Lax, not Secure
 * (plain-http localhost). No Domain attribute (host-only cookie).
 */
export function cookieAttributes({ nodeEnv = 'development', secure, sameSite } = {}) {
  const production = nodeEnv === 'production';
  return {
    httpOnly: true,
    path: '/',
    secure: secure ?? production,
    sameSite: sameSite ?? (production ? 'None' : 'Lax'),
  };
}

export function serializeSessionCookie(rawToken, config = {}) {
  const attrs = cookieAttributes(config);
  const maxAge = Math.floor(SESSION_ABSOLUTE_MS / 1000);
  return [
    `${SESSION_COOKIE_NAME}=${rawToken}`,
    `Path=${attrs.path}`,
    'HttpOnly',
    `Max-Age=${maxAge}`,
    `SameSite=${attrs.sameSite}`,
    ...(attrs.secure ? ['Secure'] : []),
  ].join('; ');
}

export function serializeClearedSessionCookie(config = {}) {
  const attrs = cookieAttributes(config);
  return [
    `${SESSION_COOKIE_NAME}=`,
    `Path=${attrs.path}`,
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    `SameSite=${attrs.sameSite}`,
    ...(attrs.secure ? ['Secure'] : []),
  ].join('; ');
}

/** Parse the session cookie out of a Cookie header (no dependency). */
export function parseSessionCookie(cookieHeader) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE_NAME) {
      const value = part.slice(eq + 1).trim();
      return value || null;
    }
  }
  return null;
}

/**
 * Insert a session row inside an existing platform-context client.
 * Returns { sessionId, rawToken, csrfToken, expiresAt } — rawToken
 * must only ever go into the Set-Cookie header.
 */
export async function createSession(client, { userId, userAgent = null, now = new Date() }) {
  const rawToken = generateToken();
  const csrfToken = deriveCsrfToken(rawToken);
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
  const { rows } = await client.query(
    `INSERT INTO user_sessions
       (user_id, token_hash, csrf_token_hash, created_at, last_seen_at, expires_at, user_agent)
     VALUES ($1, $2, $3, $4, $4, $5, $6)
     RETURNING id`,
    [
      userId,
      sha256Hex(rawToken),
      sha256Hex(csrfToken),
      now.toISOString(),
      expiresAt.toISOString(),
      userAgent ? String(userAgent).slice(0, 255) : null,
    ],
  );
  return { sessionId: rows[0].id, rawToken, csrfToken, expiresAt };
}

/**
 * Resolve a raw cookie token to { session, user } inside a
 * platform-context client, enforcing revoked/absolute/idle expiry.
 * Returns null for missing/invalid/expired/revoked. Suspended or
 * deleted users are returned with their status so callers can 403.
 * Touches last_seen_at at most hourly; revokes idle/absolute-expired
 * rows opportunistically.
 */
export async function resolveSession(client, rawToken, now = new Date()) {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length > 200) {
    return null;
  }
  const { rows } = await client.query(
    `SELECT s.id AS session_id, s.user_id, s.csrf_token_hash,
            s.created_at, s.last_seen_at, s.expires_at, s.revoked_at,
            s.user_agent,
            u.display_name, u.phone, u.email, u.email_verified_at, u.status
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1`,
    [sha256Hex(rawToken)],
  );
  const row = rows[0];
  if (!row || row.revoked_at) return null;

  const expiresAt = new Date(row.expires_at).getTime();
  const lastSeenAt = new Date(row.last_seen_at).getTime();
  if (now.getTime() >= expiresAt || now.getTime() - lastSeenAt > SESSION_IDLE_MS) {
    await client.query(
      `UPDATE user_sessions SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL`,
      [row.session_id, now.toISOString()],
    );
    return null;
  }

  if (now.getTime() - lastSeenAt > LAST_SEEN_TOUCH_MS) {
    await client.query(
      `UPDATE user_sessions SET last_seen_at = $2 WHERE id = $1`,
      [row.session_id, now.toISOString()],
    );
    row.last_seen_at = now.toISOString();
  }

  return {
    session: {
      id: row.session_id,
      userId: row.user_id,
      csrfTokenHash: row.csrf_token_hash,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
      userAgent: row.user_agent,
    },
    user: {
      id: row.user_id,
      displayName: row.display_name,
      phone: row.phone ?? null,
      email: row.email,
      emailVerified: Boolean(row.email_verified_at),
      status: row.status,
    },
  };
}

export async function revokeSessionByRawToken(client, rawToken, now = new Date()) {
  if (!rawToken) return;
  await client.query(
    `UPDATE user_sessions SET revoked_at = $2
      WHERE token_hash = $1 AND revoked_at IS NULL`,
    [sha256Hex(rawToken), now.toISOString()],
  );
}

export async function revokeUserSessions(client, userId, { exceptSessionId = null, now = new Date() } = {}) {
  await client.query(
    `UPDATE user_sessions SET revoked_at = $2
      WHERE user_id = $1 AND revoked_at IS NULL
        AND ($3::uuid IS NULL OR id <> $3::uuid)`,
    [userId, now.toISOString(), exceptSessionId],
  );
}

/** Verify a presented CSRF header against the session. */
export function verifyCsrfToken(rawSessionToken, session, presented) {
  if (!presented || typeof presented !== 'string') return false;
  const expected = deriveCsrfToken(rawSessionToken);
  if (!constantTimeEqual(presented, expected)) return false;
  return constantTimeEqual(sha256Hex(presented), session.csrfTokenHash);
}
