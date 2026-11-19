import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  User as FirebaseUser,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as fbSignOut,
} from 'firebase/auth';
import { auth, db } from './firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { registerErpAuthBridge } from './lib/erpDb';

export interface AppUserProfile {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  role:
    | 'super_admin'
    | 'owner'
    | 'pharmacist'
    | 'senior_pharmacist'
    | 'cashier'
    | 'stock_manager'
    | 'accountant'
    | 'auditor';
  roleTitle: string;
  siteId: string;
  siteName: string;
  photoURL?: string;
  authMode: 'local' | 'google';
}

interface AuthContextType {
  firebaseUser: FirebaseUser | null;
  currentUser: AppUserProfile | null;
  authReady: boolean;
  loading: boolean;
  loginWithGoogle: (roleKey?: string) => Promise<void>;
  loginAsRole: (
    roleKey: string,
    customName?: string,
    username?: string,
    password?: string
  ) => Promise<void>;
  switchRole: (roleKey: string) => void;
  logout: () => Promise<void>;
}

const LOCAL_ROLE_KEY = 'pharmaflow_active_role_v2';
const LOCAL_SESSION_KEY = 'shekinah_local_session_v1';

const DEFAULT_LOCAL_PASSWORDS: Record<string, string> = {
  admin: 'Admin@2026',
  'dr.mwamba': 'Pharm@2026',
  caisse1: 'Caisse@2026',
};

export const defaultProfiles: Record<string, Omit<AppUserProfile, 'authMode'>> = {
  super_admin: {
    uid: 'USR-ADMIN-01',
    email: 'admin@shekinah-pharma.cd',
    displayName: 'Architecte Système',
    role: 'super_admin',
    roleTitle: 'ARCHITECTE SYSTÈME & SUPER ADMIN',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
  },
  pharmacist: {
    uid: 'USR-PHARM-01',
    email: 'pharmacien.titulaire@shekinah-pharma.cd',
    displayName: 'Dr. Ilunga Mwamba',
    role: 'pharmacist',
    roleTitle: 'PHARMACIEN TITULAIRE',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
  },
  cashier: {
    uid: 'USR-CASH-01',
    email: 'caisse.jour@shekinah-pharma.cd',
    displayName: 'Aline Kabila',
    role: 'cashier',
    roleTitle: 'CAISSIER PRINCIPAL (COMPTOIR)',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
  },
  stock_manager: {
    uid: 'USR-STOCK-01',
    email: 'logistique@shekinah-pharma.cd',
    displayName: 'Marc Tshisekedi',
    role: 'stock_manager',
    roleTitle: 'GESTIONNAIRE DES STOCKS & DÉPÔTS',
    siteId: 'site1',
    siteName: 'Dépôt Central Lubumbashi',
  },
  accountant: {
    uid: 'USR-ACCT-01',
    email: 'finance@shekinah-pharma.cd',
    displayName: 'Claire Mutombo',
    role: 'accountant',
    roleTitle: 'COMPTABLE & AUDITEUR FINANCIER',
    siteId: 'site1',
    siteName: 'Direction Financière',
  },
};

const AuthContext = createContext<AuthContextType>({
  firebaseUser: null,
  currentUser: null,
  authReady: false,
  loading: false,
  loginWithGoogle: async () => {},
  loginAsRole: async () => {},
  switchRole: () => {},
  logout: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const localTokenRef = useRef<string | null>(null);

  // Register unified token bridge for PostgreSQL / Firestore router
  useEffect(() => {
    registerErpAuthBridge(
      async () => {
        if (auth.currentUser) {
          try {
            return await auth.currentUser.getIdToken();
          } catch {
            // fall through to local token if any
          }
        }
        return localTokenRef.current;
      },
      () => Boolean(auth.currentUser)
    );
  }, []);

  const buildGoogleProfile = (
    fbUser: FirebaseUser,
    roleKey: string,
    customName?: string
  ): AppUserProfile => {
    const base = defaultProfiles[roleKey] || defaultProfiles.super_admin;
    return {
      ...base,
      uid: fbUser.uid,
      email: fbUser.email || base.email,
      displayName: customName || fbUser.displayName || base.displayName,
      photoURL: fbUser.photoURL || undefined,
      authMode: 'google',
    };
  };

  const syncUserDoc = async (profile: AppUserProfile) => {
    if (!auth.currentUser) return;
    try {
      await setDoc(
        doc(db, 'users', profile.uid),
        {
          uid: profile.uid,
          email: profile.email,
          displayName: profile.displayName,
          role: profile.role,
          siteId: profile.siteId,
          lastLogin: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('User profile sync skipped:', err);
    }
  };

  const refreshBackendLocalToken = async (profile: AppUserProfile) => {
    try {
      const res = await fetch('/api/auth/local-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: profile.username || profile.displayName || 'admin',
          password: '__SESSION_REFRESH__',
          role: profile.role,
          displayName: profile.displayName,
          siteId: profile.siteId,
          siteName: profile.siteName,
          email: profile.email,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.token) {
          localTokenRef.current = data.token;
        }
      }
    } catch {
      // Offline / SQLite mode can still work seamlessly with IndexedDB
    }
  };

  useEffect(() => {
    let mounted = true;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!mounted) return;
      setFirebaseUser(user);

      if (user) {
        localTokenRef.current = null;
        localStorage.removeItem(LOCAL_SESSION_KEY);
        const savedRole = localStorage.getItem(LOCAL_ROLE_KEY) || 'super_admin';
        const profile = buildGoogleProfile(user, savedRole);
        setCurrentUser(profile);
        setAuthReady(true);
        return;
      }

      // No Firebase user: check for restored local workstation session
      try {
        const rawLocal = localStorage.getItem(LOCAL_SESSION_KEY);
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal) as AppUserProfile;
          if (parsed?.uid) {
            await refreshBackendLocalToken(parsed);
            if (!mounted) return;
            setCurrentUser({ ...parsed, authMode: 'local' });
            setAuthReady(true);
            return;
          }
        }
      } catch {
        localStorage.removeItem(LOCAL_SESSION_KEY);
      }

      if (mounted) {
        setCurrentUser(null);
        setAuthReady(true);
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const loginWithGoogle = async (roleKey: string = 'super_admin') => {
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      localTokenRef.current = null;
      localStorage.removeItem(LOCAL_SESSION_KEY);
      localStorage.setItem(LOCAL_ROLE_KEY, roleKey);
      const profile = buildGoogleProfile(cred.user, roleKey);
      setCurrentUser(profile);
      await syncUserDoc(profile);
    } finally {
      setLoading(false);
    }
  };

  const loginAsRole = async (
    roleKey: string,
    customName?: string,
    username?: string,
    password?: string
  ) => {
    setLoading(true);
    try {
      const base = defaultProfiles[roleKey] || defaultProfiles.super_admin;
      const cleanUser = (username || 'admin').trim();
      const cleanPass = (password || '').trim();

      if (cleanUser.length < 2 || cleanPass.length < 4) {
        throw new Error('Identifiant ou mot de passe invalide.');
      }

      let resolvedProfile: AppUserProfile;

      try {
        const res = await fetch('/api/auth/local-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: cleanUser,
            password: cleanPass,
            role: roleKey,
            displayName: customName || base.displayName,
            siteId: base.siteId,
            siteName: base.siteName,
            email: base.email,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'Identifiant ou mot de passe incorrect.');
        }
        localTokenRef.current = data.token;
        resolvedProfile = {
          ...base,
          uid: data.user?.uid || `LOCAL-${cleanUser.toLowerCase()}-${roleKey}`,
          email: data.user?.email || base.email,
          displayName: data.user?.displayName || customName || base.displayName,
          username: cleanUser,
          siteId: data.user?.siteId || base.siteId,
          siteName: data.user?.siteName || base.siteName,
          authMode: 'local',
        };
      } catch (err: any) {
        // Distinguish credential validation errors from pure network offline fallback
        const isNetworkError =
          err instanceof TypeError || String(err?.message || '').includes('Failed to fetch');
        if (!isNetworkError) {
          throw err;
        }
        const expected = DEFAULT_LOCAL_PASSWORDS[cleanUser.toLowerCase()];
        if (expected && cleanPass !== expected) {
          throw new Error(`Mot de passe incorrect pour "${cleanUser}".`);
        }
        localTokenRef.current = null;
        resolvedProfile = {
          ...base,
          uid: `LOCAL-${cleanUser.toLowerCase()}-${roleKey}`,
          displayName: customName || base.displayName,
          username: cleanUser,
          authMode: 'local',
        };
      }

      localStorage.setItem(LOCAL_ROLE_KEY, roleKey);
      localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(resolvedProfile));
      setCurrentUser(resolvedProfile);
    } finally {
      setLoading(false);
    }
  };

  const switchRole = (roleKey: string) => {
    const base = defaultProfiles[roleKey] || defaultProfiles.super_admin;
    localStorage.setItem(LOCAL_ROLE_KEY, roleKey);

    if (firebaseUser) {
      const profile = buildGoogleProfile(firebaseUser, roleKey);
      setCurrentUser(profile);
      syncUserDoc(profile);
      return;
    }

    if (currentUser) {
      const nextProfile: AppUserProfile = {
        ...currentUser,
        role: base.role,
        roleTitle: base.roleTitle,
        siteId: base.siteId,
        siteName: base.siteName,
        authMode: 'local',
      };
      localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(nextProfile));
      setCurrentUser(nextProfile);
      refreshBackendLocalToken(nextProfile);
    }
  };

  const logout = async () => {
    localStorage.removeItem(LOCAL_ROLE_KEY);
    localStorage.removeItem(LOCAL_SESSION_KEY);
    localTokenRef.current = null;
    setCurrentUser(null);
    try {
      if (auth.currentUser) {
        await fbSignOut(auth);
      }
    } catch (e) {
      console.warn('Sign out error:', e);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        currentUser,
        authReady,
        loading,
        loginWithGoogle,
        loginAsRole,
        switchRole,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
