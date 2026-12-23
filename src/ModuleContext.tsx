import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { useAuth } from './AuthContext';
import { useRbac } from './RbacContext';
import { getBackendAuthToken } from './lib/erpDb';
import {
  addDaysIso,
  computeLicenseEffectiveStatus,
  createDefaultLicenseState,
  getLicenseDaysRemaining,
  isLicenseUsable,
  isLifetimeLicense,
  LIFETIME_VALID_UNTIL,
  MODULES_CATALOG,
  normalizeIssuedLicense,
  normalizeLicenseRecord,
  normalizeLicenseState,
  sanitizeAllowedModules,
  TAB_TO_MODULE_ID,
  type ErpLicenseState,
  type ErpModuleId,
  type IssuedLicenseRecord,
  type LicenseStatus,
  type OrganizationLicenseRecord,
} from './lib/modulesCatalog';

const LICENSE_CACHE_KEY = 'shekinah_org_license_v3';

export interface UpdateCurrentLicenseInput {
  organizationName?: string;
  planName?: string;
  status?: LicenseStatus;
  validFrom?: string;
  validUntil?: string;
  isLifetime?: boolean;
  maxUsers?: number;
  maxSites?: number;
  allowedModules?: ErpModuleId[];
  priceUSD?: number;
  billingRef?: string;
  contactEmail?: string;
  contactPhone?: string;
  notes?: string;
  auditAction?: string;
  auditDetails?: string;
}

export interface IssueLicenseInput {
  organizationName: string;
  city?: string;
  contactName?: string;
  contactPhone?: string;
  planName: string;
  allowedModules: ErpModuleId[];
  maxUsers: number;
  maxSites: number;
  validFrom: string;
  validUntil: string;
  isLifetime?: boolean;
  priceUSD: number;
  notes?: string;
}

interface LicenseContextValue {
  license: OrganizationLicenseRecord;
  issuedLicenses: IssuedLicenseRecord[];
  effectiveStatus: LicenseStatus;
  daysRemaining: number;
  isLifetime: boolean;
  isLicenseValid: boolean;
  activeUsersCount: number;
  isSeatsFull: boolean;
  includedModuleCount: number;
  loading: boolean;
  saving: boolean;
  isModuleUnlocked: (moduleId: ErpModuleId) => boolean;
  isTabUnlocked: (tabId: string) => boolean;
  refreshLicense: () => Promise<void>;
  updateCurrentLicense: (patch: UpdateCurrentLicenseInput) => Promise<void>;
  extendCurrentLicense: (days: number) => Promise<void>;
  activateLicenseKey: (licenseKey: string) => Promise<OrganizationLicenseRecord>;
  issueLicense: (input: IssueLicenseInput) => Promise<IssuedLicenseRecord>;
  updateIssuedLicense: (id: string, patch: Partial<IssuedLicenseRecord>) => Promise<void>;
  deleteIssuedLicense: (id: string) => Promise<void>;
}

const ModuleContext = createContext<LicenseContextValue | undefined>(undefined);

function readCachedLicense(): ErpLicenseState {
  try {
    const raw = localStorage.getItem(LICENSE_CACHE_KEY);
    if (raw) return normalizeLicenseState(JSON.parse(raw));
  } catch {
    // ignore parse errors
  }
  return createDefaultLicenseState();
}

function writeCachedLicense(state: ErpLicenseState) {
  try {
    localStorage.setItem(LICENSE_CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function ModuleProvider({ children }: { children: ReactNode }) {
  const { authReady, currentUser, firebaseUser } = useAuth();
  const { users: rbacUsers } = useRbac();

  const [state, setState] = useState<ErpLicenseState>(() => readCachedLicense());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const authFetch = useCallback(async (url: string, options: RequestInit = {}) => {
    const token = await getBackendAuthToken();
    if (!token) {
      throw new Error('Session authentifiée requise.');
    }
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Erreur serveur HTTP ${res.status}`);
    }
    return json;
  }, []);

  const syncToFirestoreIfGoogle = useCallback(
    async (nextState: ErpLicenseState) => {
      if (!firebaseUser) return;
      try {
        await setDoc(doc(db, 'settings', 'license'), nextState, { merge: true });
      } catch (err) {
        console.warn('Synchronisation licence Firestore différée:', err);
      }
    },
    [firebaseUser]
  );

  const refreshLicense = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/license/status');
      if (res?.currentLicense) {
        const defaults = createDefaultLicenseState();
        const nextState: ErpLicenseState = {
          schemaVersion: 3,
          currentLicense: normalizeLicenseRecord(res.currentLicense, defaults.currentLicense),
          issuedLicenses: Array.isArray(res.issuedLicenses)
            ? (res.issuedLicenses.map(normalizeIssuedLicense).filter(Boolean) as IssuedLicenseRecord[])
            : [],
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        writeCachedLicense(nextState);
        return;
      }
    } catch {
      if (firebaseUser) {
        try {
          const snap = await getDoc(doc(db, 'settings', 'license'));
          if (snap.exists()) {
            const norm = normalizeLicenseState(snap.data());
            setState(norm);
            writeCachedLicense(norm);
          }
        } catch {
          // keep local cache
        }
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, currentUser, firebaseUser]);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    refreshLicense();
  }, [authReady, currentUser, refreshLicense]);

  const license = state.currentLicense;
  const isLifetime = useMemo(() => isLifetimeLicense(license), [license]);
  const effectiveStatus = useMemo(() => computeLicenseEffectiveStatus(license), [license]);
  const daysRemaining = useMemo(
    () => getLicenseDaysRemaining(license.validUntil, license.isLifetime),
    [license.validUntil, license.isLifetime]
  );
  const isLicenseValid = useMemo(() => isLicenseUsable(license), [license]);
  const activeUsersCount = useMemo(() => rbacUsers.filter((u) => u.active).length, [rbacUsers]);
  const isSeatsFull = activeUsersCount >= license.maxUsers;
  const includedModuleCount = license.allowedModules.length;

  const isModuleUnlocked = useCallback(
    (moduleId: ErpModuleId): boolean => {
      if (!isLicenseValid) return false;
      return license.allowedModules.includes(moduleId);
    },
    [isLicenseValid, license.allowedModules]
  );

  const isTabUnlocked = useCallback(
    (tabId: string): boolean => {
      // License management, Settings, and Access Control stay reachable so admins can renew/manage seats even if expired
      if (tabId === 'modules' || tabId === 'settings' || tabId === 'access_control') return true;
      const moduleId = TAB_TO_MODULE_ID[tabId];
      if (!moduleId) return true;
      return isModuleUnlocked(moduleId);
    },
    [isModuleUnlocked]
  );

  const updateCurrentLicense = useCallback(
    async (patch: UpdateCurrentLicenseInput) => {
      setSaving(true);
      try {
        const res = await authFetch('/api/license/current', {
          method: 'PUT',
          body: JSON.stringify({
            ...patch,
            allowedModules: patch.allowedModules
              ? sanitizeAllowedModules(patch.allowedModules)
              : undefined,
          }),
        });
        const nextLicense = normalizeLicenseRecord(res.currentLicense, state.currentLicense);
        const nextState: ErpLicenseState = {
          ...state,
          currentLicense: nextLicense,
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        writeCachedLicense(nextState);
        await syncToFirestoreIfGoogle(nextState);
      } finally {
        setSaving(false);
      }
    },
    [authFetch, state, syncToFirestoreIfGoogle]
  );

  const extendCurrentLicense = useCallback(
    async (days: number) => {
      if (isLifetime) {
        await updateCurrentLicense({
          status: 'active',
          isLifetime: true,
          validUntil: LIFETIME_VALID_UNTIL,
          auditAction: 'Vérification licence à vie',
          auditDetails: 'Licence déjà perpétuelle (sans expiration).',
        });
        return;
      }
      const now = new Date();
      const currentEndMs = new Date(license.validUntil).getTime();
      const baseDate = !Number.isNaN(currentEndMs) && currentEndMs > now.getTime() ? new Date(currentEndMs) : now;
      const newValidUntil = addDaysIso(baseDate, days);
      await updateCurrentLicense({
        status: 'active',
        isLifetime: false,
        validUntil: newValidUntil,
        auditAction: `Prolongation de la licence (+${days} jours)`,
        auditDetails: `Nouvelle échéance : ${new Date(newValidUntil).toLocaleDateString('fr-FR')}`,
      });
    },
    [isLifetime, license.validUntil, updateCurrentLicense]
  );

  const activateLicenseKey = useCallback(
    async (licenseKey: string): Promise<OrganizationLicenseRecord> => {
      setSaving(true);
      try {
        const res = await authFetch('/api/license/activate', {
          method: 'POST',
          body: JSON.stringify({ licenseKey: licenseKey.trim().toUpperCase() }),
        });
        const nextLicense = normalizeLicenseRecord(res.currentLicense, state.currentLicense);
        const nextIssued = Array.isArray(res.issuedLicenses)
          ? (res.issuedLicenses.map(normalizeIssuedLicense).filter(Boolean) as IssuedLicenseRecord[])
          : state.issuedLicenses;
        const nextState: ErpLicenseState = {
          schemaVersion: 3,
          currentLicense: nextLicense,
          issuedLicenses: nextIssued,
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        writeCachedLicense(nextState);
        await syncToFirestoreIfGoogle(nextState);
        return nextLicense;
      } finally {
        setSaving(false);
      }
    },
    [authFetch, state, syncToFirestoreIfGoogle]
  );

  const issueLicense = useCallback(
    async (input: IssueLicenseInput): Promise<IssuedLicenseRecord> => {
      setSaving(true);
      try {
        const res = await authFetch('/api/license/issued', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        const created = normalizeIssuedLicense(res.issued) as IssuedLicenseRecord;
        const nextIssued = Array.isArray(res.issuedLicenses)
          ? (res.issuedLicenses.map(normalizeIssuedLicense).filter(Boolean) as IssuedLicenseRecord[])
          : [created, ...state.issuedLicenses];
        const nextState: ErpLicenseState = {
          ...state,
          issuedLicenses: nextIssued,
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        writeCachedLicense(nextState);
        await syncToFirestoreIfGoogle(nextState);
        return created;
      } finally {
        setSaving(false);
      }
    },
    [authFetch, state, syncToFirestoreIfGoogle]
  );

  const updateIssuedLicense = useCallback(
    async (id: string, patch: Partial<IssuedLicenseRecord>) => {
      setSaving(true);
      try {
        const res = await authFetch(`/api/license/issued/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        const nextIssued = Array.isArray(res.issuedLicenses)
          ? (res.issuedLicenses.map(normalizeIssuedLicense).filter(Boolean) as IssuedLicenseRecord[])
          : state.issuedLicenses;
        const nextState: ErpLicenseState = {
          ...state,
          issuedLicenses: nextIssued,
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        writeCachedLicense(nextState);
        await syncToFirestoreIfGoogle(nextState);
      } finally {
        setSaving(false);
      }
    },
    [authFetch, state, syncToFirestoreIfGoogle]
  );

  const deleteIssuedLicense = useCallback(
    async (id: string) => {
      setSaving(true);
      try {
        const res = await authFetch(`/api/license/issued/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        const nextIssued = Array.isArray(res.issuedLicenses)
          ? (res.issuedLicenses.map(normalizeIssuedLicense).filter(Boolean) as IssuedLicenseRecord[])
          : state.issuedLicenses.filter((i) => i.id !== id);
        const nextState: ErpLicenseState = {
          ...state,
          issuedLicenses: nextIssued,
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        writeCachedLicense(nextState);
        await syncToFirestoreIfGoogle(nextState);
      } finally {
        setSaving(false);
      }
    },
    [authFetch, state, syncToFirestoreIfGoogle]
  );

  // Keep included count synced accurately with catalog
  const safeIncludedCount = useMemo(
    () => MODULES_CATALOG.filter((m) => license.allowedModules.includes(m.id)).length,
    [license.allowedModules]
  );

  return (
    <ModuleContext.Provider
      value={{
        license,
        issuedLicenses: state.issuedLicenses,
        effectiveStatus,
        daysRemaining,
        isLifetime,
        isLicenseValid,
        activeUsersCount,
        isSeatsFull,
        includedModuleCount: safeIncludedCount || includedModuleCount,
        loading,
        saving,
        isModuleUnlocked,
        isTabUnlocked,
        refreshLicense,
        updateCurrentLicense,
        extendCurrentLicense,
        activateLicenseKey,
        issueLicense,
        updateIssuedLicense,
        deleteIssuedLicense,
      }}
    >
      {children}
    </ModuleContext.Provider>
  );
}

export function useModules(): LicenseContextValue {
  const ctx = useContext(ModuleContext);
  if (!ctx) {
    throw new Error('useModules / useLicense doit être utilisé dans un ModuleProvider.');
  }
  return ctx;
}

export const useLicense = useModules;
