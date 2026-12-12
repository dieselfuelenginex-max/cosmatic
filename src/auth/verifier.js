/**
 * Token verifier boundary (DATABASE-SECURITY.md: Firebase UID is
 * mapped to an internal user and never trusted directly).
 *
 * Interface: verifyIdToken(token) -> { uid, email, name }
 * Throws AuthError('UNAUTHORIZED') for a bad/expired token and
 * AuthError('AUTH_NOT_CONFIGURED') when no credentials exist.
 * It must FAIL CLOSED: without Firebase credentials no token is
 * ever accepted.
 */

export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

/**
 * Production verifier backed by Firebase Admin, loaded lazily so
 * importing this module never requires credentials (health checks
 * and tests run without a Firebase project).
 *
 * Credentials come from env: FIREBASE_PROJECT_ID,
 * FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY (with literal \n
 * sequences unescaped, the usual .env convention). If any is
 * missing, verifyIdToken throws AUTH_NOT_CONFIGURED.
 */
export function createFirebaseVerifier(env = process.env) {
  let authPromise = null;

  async function loadAuth() {
    const projectId = env.FIREBASE_PROJECT_ID;
    const clientEmail = env.FIREBASE_CLIENT_EMAIL;
    const privateKey = env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) {
      throw new AuthError(
        'AUTH_NOT_CONFIGURED',
        'Firebase credentials are not configured on the server',
      );
    }
    const [{ initializeApp, cert, getApps }, { getAuth }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/auth'),
    ]);
    const app =
      getApps()[0] ??
      initializeApp({
        credential: cert({ projectId, clientEmail, privateKey }),
      });
    return getAuth(app);
  }

  return {
    async verifyIdToken(token) {
      if (!authPromise) authPromise = loadAuth();
      let auth;
      try {
        auth = await authPromise;
      } catch (err) {
        authPromise = null; // allow retry after config fix
        throw err;
      }
      let decoded;
      try {
        decoded = await auth.verifyIdToken(token);
      } catch {
        throw new AuthError('UNAUTHORIZED', 'invalid or expired token');
      }
      return {
        uid: decoded.uid,
        email: decoded.email ?? null,
        name: decoded.name ?? null,
      };
    },
  };
}
