import { createContext, useContext, useEffect, useState } from 'react';
import { setTokenProvider, setOnUnauthorized } from './api.js';

// Auth modes (fail closed — never fake a successful login):
// 1. firebase: VITE_FIREBASE_* set -> real Firebase email/password.
// 2. dev: only VITE_DEV_AUTH_TOKEN set -> that token is sent as Bearer.
//    For local dev against a fake-verifier backend ONLY.
// 3. none: login page shows "auth not configured".
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
export const AUTH_MODE = firebaseConfig.apiKey && firebaseConfig.projectId
  ? 'firebase'
  : import.meta.env.VITE_DEV_AUTH_TOKEN
    ? 'dev'
    : 'none';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

let firebaseAuthPromise = null;
async function getFirebaseAuth() {
  if (!firebaseAuthPromise) {
    firebaseAuthPromise = (async () => {
      const { initializeApp } = await import('firebase/app');
      const { getAuth } = await import('firebase/auth');
      return getAuth(initializeApp(firebaseConfig));
    })();
  }
  return firebaseAuthPromise;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null); // { email } | { dev: true }
  const [ready, setReady] = useState(AUTH_MODE !== 'firebase');

  useEffect(() => {
    setOnUnauthorized(() => setUser(null));
    if (AUTH_MODE === 'dev') {
      setTokenProvider(async () => import.meta.env.VITE_DEV_AUTH_TOKEN);
    } else if (AUTH_MODE === 'firebase') {
      let unsub = () => {};
      (async () => {
        const auth = await getFirebaseAuth();
        const { onAuthStateChanged } = await import('firebase/auth');
        setTokenProvider(async () => (auth.currentUser ? auth.currentUser.getIdToken() : null));
        unsub = onAuthStateChanged(auth, (u) => {
          setUser(u ? { email: u.email } : null);
          setReady(true);
        });
      })();
      return () => unsub();
    } else {
      setTokenProvider(async () => null);
    }
  }, []);

  async function signIn(email, password) {
    if (AUTH_MODE === 'dev') { setUser({ dev: true }); return; }
    if (AUTH_MODE !== 'firebase') throw new Error('Auth မသတ်မှတ်ရသေးပါ');
    const auth = await getFirebaseAuth();
    const { signInWithEmailAndPassword } = await import('firebase/auth');
    await signInWithEmailAndPassword(auth, email, password);
  }

  async function register(email, password) {
    if (AUTH_MODE !== 'firebase') throw new Error('Auth မသတ်မှတ်ရသေးပါ');
    const auth = await getFirebaseAuth();
    const { createUserWithEmailAndPassword } = await import('firebase/auth');
    await createUserWithEmailAndPassword(auth, email, password);
  }

  async function signOut() {
    if (AUTH_MODE === 'firebase') {
      const auth = await getFirebaseAuth();
      const { signOut: fbSignOut } = await import('firebase/auth');
      await fbSignOut(auth);
    }
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, ready, mode: AUTH_MODE, signIn, register, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
