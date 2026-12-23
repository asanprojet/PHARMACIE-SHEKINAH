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
  role: string;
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
  bootstrapAdmin: (password: string, displayName?: string) => Promise<void>;
  loginAsRole: (
    roleKey: string,
    customName?: string,
    username?: string,
    password?: string
  ) => Promise<void>;
  switchRole: (roleKey: string) => void;
  logout: () => Promise<void>;
  disconnectSiteGoogleSession: () => Promise<void>;
}

const LOCAL_ROLE_KEY = 'pharmaflow_active_role_v2';
const ACTIVE_MODE_KEY = 'shekinah_active_auth_mode_v1';
const ERP_LOGGED_OUT_KEY = 'shekinah_erp_signed_out_v1';
const LEGACY_LOCAL_SESSION_KEY = 'shekinah_local_session_v1';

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
  bootstrapAdmin: async () => {},
  loginAsRole: async () => {},
  switchRole: () => {},
  logout: async () => {},
  disconnectSiteGoogleSession: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const localTokenRef = useRef<string | null>(null);
  const currentUserRef = useRef<AppUserProfile | null>(null);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Register unified token bridge for PostgreSQL / Firestore router.
  // IMPORTANT: when an employee works in local mode, ALWAYS send their local RBAC token
  // to backend APIs even if the site's paired Google sync session is active in the background.
  useEffect(() => {
    registerErpAuthBridge(
      async () => {
        if (currentUserRef.current?.authMode === 'local' && localTokenRef.current) {
          return localTokenRef.current;
        }
        if (auth.currentUser) {
          try {
            return await auth.currentUser.getIdToken();
          } catch {
            // fall through to in-memory local token if present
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

  useEffect(() => {
    let mounted = true;
    // Remove any legacy persisted local session payload so tokens live strictly in memory
    try {
      localStorage.removeItem(LEGACY_LOCAL_SESSION_KEY);
    } catch {
      // ignore storage restrictions
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!mounted) return;
      setFirebaseUser(user);

      if (user) {
        const explicitlyLoggedOut = (() => {
          try {
            return localStorage.getItem(ERP_LOGGED_OUT_KEY) === '1';
          } catch {
            return false;
          }
        })();
        const activeMode = (() => {
          try {
            return localStorage.getItem(ACTIVE_MODE_KEY);
          } catch {
            return null;
          }
        })();

        // Keep the paired site Google session alive silently without forcing auto-login
        // after a user logout or while a local cashier/pharmacist session is active.
        if (explicitlyLoggedOut || activeMode === 'local') {
          setAuthReady(true);
          return;
        }

        // Verify allowlist silently before restoring an automatic Google Admin/Architecte ERP session
        try {
          const idToken = await user.getIdToken();
          const verifyRes = await fetch('/api/auth/verify-google-admin', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({}),
          });
          if (!mounted) return;
          if (!verifyRes.ok) {
            setCurrentUser(null);
            setAuthReady(true);
            return;
          }
        } catch {
          // Backend temporarily unreachable on boot — allow paired Google admin session restore
        }

        localTokenRef.current = null;
        const savedRole = localStorage.getItem(LOCAL_ROLE_KEY) || 'super_admin';
        const profile = buildGoogleProfile(user, savedRole);
        setCurrentUser(profile);
        setAuthReady(true);
        return;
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
      const idToken = await cred.user.getIdToken();

      const verifyRes = await fetch('/api/auth/verify-google-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });
      const verifyJson = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        if (auth.currentUser?.uid === cred.user.uid) {
          await fbSignOut(auth).catch(() => {});
        }
        throw new Error(
          verifyJson?.error ||
            "Ce compte Google n'est pas autorisé comme Admin / Architecte pour ce site."
        );
      }

      localTokenRef.current = null;
      localStorage.removeItem(ERP_LOGGED_OUT_KEY);
      localStorage.setItem(ACTIVE_MODE_KEY, 'google');
      localStorage.setItem(LOCAL_ROLE_KEY, roleKey);
      const profile = buildGoogleProfile(cred.user, roleKey);
      setCurrentUser(profile);
      await syncUserDoc(profile);
    } finally {
      setLoading(false);
    }
  };

  const bootstrapAdmin = async (password: string, displayName?: string) => {
    setLoading(true);
    try {
      const cleanPass = (password || '').trim();
      if (cleanPass.length < 6) {
        throw new Error('Le mot de passe administrateur doit contenir au moins 6 caractères.');
      }

      const res = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: cleanPass,
          displayName: displayName || defaultProfiles.super_admin.displayName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        throw new Error(data?.error || "Impossible d'initialiser le compte administrateur.");
      }

      localTokenRef.current = data.token;
      const base = defaultProfiles.super_admin;
      const resolvedProfile: AppUserProfile = {
        ...base,
        uid: data.user?.uid || 'LOCAL-admin-super_admin',
        email: data.user?.email || base.email,
        displayName: data.user?.displayName || base.displayName,
        username: 'admin',
        siteId: data.user?.siteId || base.siteId,
        siteName: data.user?.siteName || base.siteName,
        authMode: 'local',
      };

      localStorage.removeItem(ERP_LOGGED_OUT_KEY);
      localStorage.setItem(ACTIVE_MODE_KEY, 'local');
      localStorage.setItem(LOCAL_ROLE_KEY, 'super_admin');
      setCurrentUser(resolvedProfile);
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

      const res = await fetch('/api/auth/local-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUser,
          password: cleanPass,
          role: roleKey,
          displayName: customName || undefined,
          siteId: base.siteId,
          siteName: base.siteName,
          email: base.email,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        throw new Error(data?.error || 'Identifiant ou mot de passe incorrect.');
      }

      localTokenRef.current = data.token;
      const resolvedRoleKey = String(data.user?.role || roleKey || 'cashier');
      const roleBase = defaultProfiles[resolvedRoleKey] || base;
      const resolvedProfile: AppUserProfile = {
        ...roleBase,
        uid: data.user?.uid || `LOCAL-${cleanUser.toLowerCase()}-${resolvedRoleKey}`,
        role: resolvedRoleKey,
        roleTitle: data.user?.roleTitle || roleBase.roleTitle,
        email: data.user?.email || roleBase.email,
        displayName: data.user?.displayName || customName || roleBase.displayName,
        username: data.user?.username || cleanUser,
        siteId: data.user?.siteId || roleBase.siteId,
        siteName: data.user?.siteName || roleBase.siteName,
        authMode: 'local',
      };

      localStorage.removeItem(ERP_LOGGED_OUT_KEY);
      localStorage.setItem(ACTIVE_MODE_KEY, 'local');
      localStorage.setItem(LOCAL_ROLE_KEY, resolvedRoleKey);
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

    if (currentUser && localTokenRef.current) {
      const existingToken = localTokenRef.current;
      const nextProfile: AppUserProfile = {
        ...currentUser,
        role: base.role,
        roleTitle: base.roleTitle,
        siteId: base.siteId,
        siteName: base.siteName,
        authMode: 'local',
      };
      setCurrentUser(nextProfile);

      fetch('/api/auth/switch-role', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${existingToken}`,
        },
        body: JSON.stringify({ role: roleKey }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.token) {
            localTokenRef.current = data.token;
          }
        })
        .catch(() => {
          // ignore network hiccup on role switch
        });
    }
  };

  const logout = async () => {
    // End ONLY the active ERP user session.
    // The paired site Google synchronization session remains alive in the background
    // until an administrator explicitly disconnects it from the Sync Center.
    localStorage.removeItem(LOCAL_ROLE_KEY);
    localStorage.removeItem(ACTIVE_MODE_KEY);
    localStorage.removeItem(LEGACY_LOCAL_SESSION_KEY);
    localStorage.setItem(ERP_LOGGED_OUT_KEY, '1');
    localTokenRef.current = null;
    setCurrentUser(null);
  };

  const disconnectSiteGoogleSession = async () => {
    try {
      if (auth.currentUser) {
        await fbSignOut(auth);
      }
    } catch (e) {
      console.warn('Site Google sign out error:', e);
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
        bootstrapAdmin,
        loginAsRole,
        switchRole,
        logout,
        disconnectSiteGoogleSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
