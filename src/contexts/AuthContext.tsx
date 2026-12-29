// ============================================================
// Crisis OS — Auth Context + Provider
// Handles Firebase auth state, Firestore profiles, and
// exposes the current user to all components.
// ============================================================

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInAnonymously,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '@/services/firebase';
import type { AuthUser, Role } from '@/lib/types';
import { ensureUserProfile } from '@/services/auth.service';
import { COLLECTIONS } from '@/lib/constants';

// ---- Context Shape -----------------------------------------
interface AuthContextValue {
  user: AuthUser | null;
  firebaseUser: User | null;
  loading: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInAsGuest: () => Promise<User>;
  logout: () => Promise<void>;
  /** Re-read the user profile from Firestore and update in-memory state. */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// ---- Provider ----------------------------------------------
export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // A slow initial read must never replace a newer join or sign-out.
  const revision = useRef<symbol | null>(null);
  const refreshUser = useCallback(async () => {
    const current = Symbol();
    revision.current = current;
    const account = auth.currentUser;
    try {
      if (!account) { setUser(null); return; }
      if (!account.isAnonymous) await ensureUserProfile(account);
      const snap = await getDoc(doc(db, COLLECTIONS.USERS, account.uid));
      if (current !== revision.current || account !== auth.currentUser) return;
      const data = snap.data();
      setUser(data ? {
        uid: account.uid,
        email: account.email ?? '',
        displayName: account.displayName ?? data.displayName ?? 'User',
        role: data.role as Role,
        orgId: data.orgId ?? undefined,
        propertyId: data.propertyId ?? undefined,
        roomId: data.roomId ?? undefined,
      } : null);
    } finally {
      if (current === revision.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (account) => {
      setFirebaseUser(account);
      setUser(null);
      setLoading(true);
      void refreshUser().catch(err => console.warn('Profile unavailable', err));
    });
    return () => { revision.current = null; unsubscribe(); };
  }, [refreshUser]);

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
    // onAuthStateChanged handles the rest
  };

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signInAsGuest = async () => {
    await auth.authStateReady();
    if (auth.currentUser && !auth.currentUser.isAnonymous) {
      throw new Error('Sign out of your account before joining as a guest.');
    }
    return auth.currentUser ?? (await signInAnonymously(auth)).user;
  };

  const logout = async () => {
    await signOut(auth);
    setUser(null);
    setFirebaseUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        loading,
        signInWithEmail,
        signInWithGoogle,
        signInAsGuest,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// ---- Hook --------------------------------------------------
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within <AuthProvider>');
  }
  return ctx;
}
