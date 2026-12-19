import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, clearCsrfToken, setCsrfToken, setOnUnauthorized } from './api.js';

// First-party cookie session auth. The session cookie is HttpOnly
// (set by the backend); the frontend only ever holds the CSRF token
// in memory (see lib/api.js). No tokens in localStorage.
//
// Contract:
//   POST /auth/register {email,password,displayName?}
//   POST /auth/login {email,password}   POST /auth/logout
//   GET  /auth/me -> {user:{id,email,displayName,emailVerified},csrfToken}
const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  // Platform-admin visibility is server-derived: true only when
  // GET /platform/overview succeeds for this user.
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const probedFor = useRef(null);

  const probePlatform = useCallback(async (forUser) => {
    if (!forUser) { setIsPlatformAdmin(false); probedFor.current = null; return; }
    if (probedFor.current === forUser.id) return;
    probedFor.current = forUser.id;
    try {
      await api.get('/platform/overview');
      setIsPlatformAdmin(true);
    } catch {
      setIsPlatformAdmin(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get('/auth/me');
      const me = data?.user ?? null;
      if (data?.csrfToken) setCsrfToken(data.csrfToken);
      setUser(me);
      probePlatform(me);
      return me;
    } catch {
      setUser(null);
      setIsPlatformAdmin(false);
      probedFor.current = null;
      return null;
    } finally {
      setReady(true);
    }
  }, [probePlatform]);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
      setIsPlatformAdmin(false);
      probedFor.current = null;
    });
    refresh();
  }, [refresh]);

  async function signIn(email, password) {
    const data = await api.post('/auth/login', { email, password });
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    if (data?.user) {
      setUser(data.user);
      probePlatform(data.user);
      return data.user;
    }
    return refresh();
  }

  async function register(email, password, displayName) {
    const data = await api.post('/auth/register', {
      email,
      password,
      ...(displayName?.trim() ? { displayName: displayName.trim() } : {}),
    });
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    if (data?.user) {
      setUser(data.user);
      probePlatform(data.user);
    }
    // Registration may or may not start a session (email
    // verification first) — the caller shows the notice either way.
    return data;
  }

  async function signOut() {
    try {
      await api.post('/auth/logout', {});
    } finally {
      setUser(null);
      setIsPlatformAdmin(false);
      probedFor.current = null;
      clearCsrfToken();
    }
  }

  return (
    <AuthContext.Provider
      value={{ user, ready, isPlatformAdmin, signIn, register, signOut, refresh, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}
