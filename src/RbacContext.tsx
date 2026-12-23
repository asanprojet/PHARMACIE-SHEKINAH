import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { useAuth } from './AuthContext';
import { getBackendAuthToken, registerErpScopeHooks } from './lib/erpDb';
import {
  callerHasDataAccessToRecord,
  createDefaultRbacConfig,
  createEmptyPermissions,
  createFullPermissions,
  normalizePermissionsMap,
  normalizeRbacConfig,
  roleHasPermission,
  type CallerScopeIdentity,
  type DataAccessGrant,
  type RbacActionId,
  type RbacConfigState,
  type RbacResourceId,
  type RbacRole,
  type RbacUserAccount,
  type RoleColorKey,
} from './lib/rbacCatalog';

const RBAC_CACHE_KEY = 'shekinah_rbac_cache_v1';

export interface CreateRoleInput {
  name: string;
  description: string;
  color: RoleColorKey;
  maxDiscountPercent: number;
  baseRoleId?: string;
}

export interface CreateOrUpdateUserInput {
  id?: string;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  roleId: string;
  siteId: string;
  siteName: string;
  active: boolean;
  maxDiscountPercent?: number;
  notes?: string;
  password?: string;
}

export interface CreateDataGrantInput {
  granteeType: 'user' | 'role';
  granteeId: string;
  targetType: 'user' | 'role' | 'all';
  targetId: string;
  collections: string[];
  note?: string;
  expiresAt?: string | null;
}

interface RbacContextValue {
  config: RbacConfigState;
  roles: RbacRole[];
  users: RbacUserAccount[];
  dataGrants: DataAccessGrant[];
  loading: boolean;
  saving: boolean;
  activeRole: RbacRole;
  actualRole: RbacRole;
  simulatedRoleId: string | null;
  canManageAccess: boolean;
  canSwitchRoles: boolean;
  setSimulatedRole: (roleId: string | null) => void;
  hasPermission: (resource: RbacResourceId, action?: RbacActionId) => boolean;
  canAccessRecord: (record: Record<string, any>, collectionName: string) => boolean;
  getRoleById: (roleId: string) => RbacRole | undefined;
  refreshRbac: () => Promise<void>;
  createRole: (input: CreateRoleInput) => Promise<RbacRole>;
  updateRole: (roleId: string, patch: Partial<Pick<RbacRole, 'name' | 'description' | 'color' | 'maxDiscountPercent'>>) => Promise<void>;
  duplicateRole: (roleId: string) => Promise<RbacRole>;
  deleteRole: (roleId: string) => Promise<void>;
  saveRolePermissions: (roleId: string, permissions: Record<RbacResourceId, RbacActionId[]>) => Promise<void>;
  createOrUpdateUser: (input: CreateOrUpdateUserInput) => Promise<void>;
  toggleUserActive: (userId: string) => Promise<void>;
  assignUserRole: (userId: string, roleId: string) => Promise<void>;
  resetUserPassword: (username: string, password: string) => Promise<void>;
  deleteUser: (userId: string) => Promise<void>;
  createDataGrant: (input: CreateDataGrantInput) => Promise<DataAccessGrant>;
  deleteDataGrant: (grantId: string) => Promise<void>;
  resetDefaults: () => Promise<void>;
}

const RbacContext = createContext<RbacContextValue | undefined>(undefined);

function readCachedRbac(): RbacConfigState {
  try {
    const raw = localStorage.getItem(RBAC_CACHE_KEY);
    if (raw) return normalizeRbacConfig(JSON.parse(raw));
  } catch {
    // ignore parse errors
  }
  return createDefaultRbacConfig();
}

function writeCachedRbac(next: RbacConfigState) {
  try {
    localStorage.setItem(RBAC_CACHE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('shekinah:rbac-updated', { detail: next }));
  } catch {
    // ignore quota errors
  }
}

export function RbacProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, firebaseUser, authReady } = useAuth();
  const [config, setConfig] = useState<RbacConfigState>(() => readCachedRbac());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [simulatedRoleId, setSimulatedRoleId] = useState<string | null>(null);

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
    async (nextConfig: RbacConfigState) => {
      if (!firebaseUser) return;
      try {
        // Strip transient credential flag before storing in shared cloud settings
        const safePayload = {
          ...nextConfig,
          users: nextConfig.users.map(({ hasPassword: _ignore, ...rest }) => rest),
        };
        await setDoc(doc(db, 'settings', 'rbac'), safePayload, { merge: true });
      } catch (err) {
        console.warn('Synchronisation RBAC Firestore différée:', err);
      }
    },
    [firebaseUser]
  );

  const refreshRbac = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/rbac/config');
      if (res?.data) {
        const norm = normalizeRbacConfig(res.data);
        setConfig(norm);
        writeCachedRbac(norm);
        return;
      }
    } catch {
      // Fallback to Firestore if signed in with Google
      if (firebaseUser) {
        try {
          const snap = await getDoc(doc(db, 'settings', 'rbac'));
          if (snap.exists()) {
            const norm = normalizeRbacConfig(snap.data());
            setConfig(norm);
            writeCachedRbac(norm);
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
    if (!authReady || !currentUser) {
      setSimulatedRoleId(null);
      return;
    }
    refreshRbac();
  }, [authReady, currentUser, refreshRbac]);

  // Clear preview simulation when logging out or changing accounts
  useEffect(() => {
    setSimulatedRoleId(null);
  }, [currentUser?.uid]);

  const actualRole = useMemo<RbacRole>(() => {
    const roleId = currentUser?.role || 'super_admin';
    const found = config.roles.find((r) => r.id === roleId);
    if (found) return found;
    if (currentUser?.authMode === 'google' || roleId === 'super_admin' || roleId === 'owner') {
      return config.roles.find((r) => r.id === 'super_admin') || config.roles[0];
    }
    return config.roles.find((r) => r.id === 'cashier') || config.roles[0];
  }, [config.roles, currentUser?.role, currentUser?.authMode]);

  const canSwitchRoles = useMemo(() => {
    return (
      Boolean(currentUser) &&
      (currentUser?.authMode === 'google' ||
        actualRole.isProtected ||
        actualRole.id === 'super_admin' ||
        currentUser?.role === 'owner')
    );
  }, [actualRole, currentUser]);

  const activeRole = useMemo<RbacRole>(() => {
    if (simulatedRoleId && canSwitchRoles) {
      const sim = config.roles.find((r) => r.id === simulatedRoleId);
      if (sim) return sim;
    }
    return actualRole;
  }, [actualRole, canSwitchRoles, config.roles, simulatedRoleId]);

  const setSimulatedRole = useCallback(
    (roleId: string | null) => {
      if (!canSwitchRoles) return;
      if (!roleId || roleId === actualRole.id) {
        setSimulatedRoleId(null);
        return;
      }
      if (config.roles.some((r) => r.id === roleId)) {
        setSimulatedRoleId(roleId);
      }
    },
    [actualRole.id, canSwitchRoles, config.roles]
  );

  const hasPermission = useCallback(
    (resource: RbacResourceId, action: RbacActionId = 'view') => {
      // Allow previewing admins to always reach access_control if they exit preview via banner,
      // while accurately simulating what the target role sees in menus and gates!
      return roleHasPermission(activeRole, resource, action);
    },
    [activeRole]
  );

  const canManageAccess = useMemo(() => {
    if (currentUser?.authMode === 'google' && !simulatedRoleId) return true;
    return roleHasPermission(activeRole, 'access_control', 'edit');
  }, [activeRole, currentUser?.authMode, simulatedRoleId]);

  const getRoleById = useCallback(
    (roleId: string) => config.roles.find((r) => r.id === roleId),
    [config.roles]
  );

  const persistRoles = useCallback(
    async (
      nextRoles: RbacRole[],
      auditAction: string,
      auditTarget: string,
      auditDetails?: string
    ) => {
      setSaving(true);
      try {
        const res = await authFetch('/api/rbac/roles', {
          method: 'PUT',
          body: JSON.stringify({ roles: nextRoles, auditAction, auditTarget, auditDetails }),
        });
        const norm = normalizeRbacConfig(res.data);
        setConfig(norm);
        writeCachedRbac(norm);
        await syncToFirestoreIfGoogle(norm);
        return norm;
      } finally {
        setSaving(false);
      }
    },
    [authFetch, syncToFirestoreIfGoogle]
  );

  const persistUsers = useCallback(
    async (
      nextUsers: RbacUserAccount[],
      auditAction: string,
      auditTarget: string,
      auditDetails?: string
    ) => {
      setSaving(true);
      try {
        const res = await authFetch('/api/rbac/users', {
          method: 'PUT',
          body: JSON.stringify({ users: nextUsers, auditAction, auditTarget, auditDetails }),
        });
        const norm = normalizeRbacConfig(res.data);
        setConfig(norm);
        writeCachedRbac(norm);
        await syncToFirestoreIfGoogle(norm);
        return norm;
      } finally {
        setSaving(false);
      }
    },
    [authFetch, syncToFirestoreIfGoogle]
  );

  const createRole = useCallback(
    async (input: CreateRoleInput): Promise<RbacRole> => {
      const cleanName = input.name.trim();
      if (cleanName.length < 2) {
        throw new Error('Le nom du rôle doit contenir au moins 2 caractères.');
      }
      const slug = cleanName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const id =
        config.roles.some((r) => r.id === slug) || !slug
          ? `role_${slug || 'custom'}_${Date.now().toString(36).slice(-4)}`
          : slug;

      const baseRole = input.baseRoleId
        ? config.roles.find((r) => r.id === input.baseRoleId)
        : undefined;

      const now = new Date().toISOString();
      const newRole: RbacRole = {
        id,
        name: cleanName,
        description: input.description.trim() || 'Rôle personnalisé SHEKINAH PHARMA.',
        color: input.color || 'blue',
        isSystem: false,
        isProtected: false,
        maxDiscountPercent: Math.max(0, Math.min(100, Number(input.maxDiscountPercent || 0))),
        permissions: baseRole
          ? normalizePermissionsMap(baseRole.permissions, false)
          : createEmptyPermissions(),
        createdAt: now,
        updatedAt: now,
      };

      await persistRoles(
        [...config.roles, newRole],
        'Création de rôle',
        newRole.name,
        baseRole ? `Droits copiés depuis « ${baseRole.name} ».` : 'Nouveau rôle vierge.'
      );
      return newRole;
    },
    [config.roles, persistRoles]
  );

  const updateRole = useCallback(
    async (
      roleId: string,
      patch: Partial<Pick<RbacRole, 'name' | 'description' | 'color' | 'maxDiscountPercent'>>
    ) => {
      const target = config.roles.find((r) => r.id === roleId);
      if (!target) throw new Error('Rôle introuvable.');

      const nextRoles = config.roles.map((r) =>
        r.id === roleId
          ? {
              ...r,
              ...patch,
              name: patch.name ? patch.name.trim() : r.name,
              description: patch.description !== undefined ? patch.description.trim() : r.description,
              maxDiscountPercent:
                patch.maxDiscountPercent !== undefined
                  ? Math.max(0, Math.min(100, Number(patch.maxDiscountPercent)))
                  : r.maxDiscountPercent,
              updatedAt: new Date().toISOString(),
            }
          : r
      );

      await persistRoles(
        nextRoles,
        'Modification de rôle',
        patch.name?.trim() || target.name,
        'Profil métier et paramètres mis à jour.'
      );
    },
    [config.roles, persistRoles]
  );

  const duplicateRole = useCallback(
    async (roleId: string): Promise<RbacRole> => {
      const source = config.roles.find((r) => r.id === roleId);
      if (!source) throw new Error('Rôle source introuvable.');
      return await createRole({
        name: `${source.name} (Copie)`,
        description: source.description,
        color: source.color,
        maxDiscountPercent: source.maxDiscountPercent,
        baseRoleId: source.id,
      });
    },
    [config.roles, createRole]
  );

  const deleteRole = useCallback(
    async (roleId: string) => {
      const target = config.roles.find((r) => r.id === roleId);
      if (!target) throw new Error('Rôle introuvable.');
      if (target.isProtected || target.id === 'super_admin') {
        throw new Error('Le rôle Super Admin système ne peut pas être supprimé.');
      }
      const assignedCount = config.users.filter((u) => u.roleId === roleId).length;
      if (assignedCount > 0) {
        throw new Error(
          `Impossible de supprimer « ${target.name} » : ${assignedCount} utilisateur(s) y sont encore assignés.`
        );
      }

      const nextRoles = config.roles.filter((r) => r.id !== roleId);
      if (simulatedRoleId === roleId) setSimulatedRoleId(null);
      await persistRoles(
        nextRoles,
        'Suppression de rôle',
        target.name,
        'Rôle personnalisé supprimé.'
      );
    },
    [config.roles, config.users, persistRoles, simulatedRoleId]
  );

  const saveRolePermissions = useCallback(
    async (roleId: string, permissions: Record<RbacResourceId, RbacActionId[]>) => {
      const target = config.roles.find((r) => r.id === roleId);
      if (!target) throw new Error('Rôle introuvable.');
      if (target.isProtected || target.id === 'super_admin') {
        throw new Error('Les droits du Super Admin sont verrouillés pour garantir la sécurité.');
      }

      const normalizedPerms = normalizePermissionsMap(permissions, false);
      const nextRoles = config.roles.map((r) =>
        r.id === roleId
          ? { ...r, permissions: normalizedPerms, updatedAt: new Date().toISOString() }
          : r
      );

      const grantedCount = Object.values(normalizedPerms).reduce((acc, arr) => acc + arr.length, 0);
      await persistRoles(
        nextRoles,
        'Mise à jour des Accès & Permissions',
        target.name,
        `${grantedCount} permission(s) active(s) enregistrée(s).`
      );
    },
    [config.roles, persistRoles]
  );

  const createOrUpdateUser = useCallback(
    async (input: CreateOrUpdateUserInput) => {
      const cleanUser = input.username.trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,64}$/.test(cleanUser)) {
        throw new Error('Identifiant invalide (lettres minuscules, chiffres, ., _, - uniquement).');
      }
      if (!input.fullName.trim()) {
        throw new Error('Le nom complet est obligatoire.');
      }
      if (input.password && input.password.trim().length < 4) {
        throw new Error('Le mot de passe doit contenir au moins 4 caractères.');
      }

      const now = new Date().toISOString();
      const existingById = input.id ? config.users.find((u) => u.id === input.id) : undefined;
      const duplicateUsername = config.users.find(
        (u) => u.username === cleanUser && u.id !== existingById?.id
      );
      if (duplicateUsername) {
        throw new Error(`L'identifiant « @${cleanUser} » est déjà utilisé.`);
      }

      const resolvedRoleId = cleanUser === 'admin' ? 'super_admin' : input.roleId;
      const roleName = config.roles.find((r) => r.id === resolvedRoleId)?.name || resolvedRoleId;

      const updatedUsers: RbacUserAccount[] = existingById
        ? config.users.map((u) =>
            u.id === existingById.id
              ? {
                  ...u,
                  username: cleanUser,
                  fullName: input.fullName.trim(),
                  email: input.email.trim() || `${cleanUser}@shekinah-pharma.cd`,
                  phone: input.phone.trim(),
                  roleId: resolvedRoleId,
                  siteId: input.siteId || u.siteId,
                  siteName: input.siteName || u.siteName,
                  active: cleanUser === 'admin' ? true : input.active,
                  maxDiscountPercent: input.maxDiscountPercent,
                  notes: input.notes?.trim() || '',
                  updatedAt: now,
                }
              : u
          )
        : [
            ...config.users,
            {
              id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              username: cleanUser,
              fullName: input.fullName.trim(),
              email: input.email.trim() || `${cleanUser}@shekinah-pharma.cd`,
              phone: input.phone.trim(),
              roleId: resolvedRoleId,
              siteId: input.siteId || 'site1',
              siteName: input.siteName || 'Pharmacie Centrale (Kinshasa)',
              active: input.active,
              maxDiscountPercent: input.maxDiscountPercent,
              notes: input.notes?.trim() || '',
              hasPassword: Boolean(input.password?.trim()),
              createdAt: now,
              updatedAt: now,
            },
          ];

      await persistUsers(
        updatedUsers,
        existingById ? 'Modification utilisateur' : 'Création utilisateur',
        `@${cleanUser}`,
        `Rôle : ${roleName} · Site : ${input.siteName}`
      );

      if (input.password && input.password.trim().length >= 4) {
        const res = await authFetch(`/api/rbac/users/${encodeURIComponent(cleanUser)}/password`, {
          method: 'POST',
          body: JSON.stringify({
            password: input.password.trim(),
            roleId: resolvedRoleId,
            displayName: input.fullName.trim(),
            siteName: input.siteName,
          }),
        });
        if (res?.data) {
          const norm = normalizeRbacConfig(res.data);
          setConfig(norm);
          writeCachedRbac(norm);
        }
      }
    },
    [authFetch, config.roles, config.users, persistUsers]
  );

  const toggleUserActive = useCallback(
    async (userId: string) => {
      const target = config.users.find((u) => u.id === userId);
      if (!target) return;
      if (target.username === 'admin') {
        throw new Error('Le compte Super Admin principal ne peut pas être suspendu.');
      }
      const nextActive = !target.active;
      const nextUsers = config.users.map((u) =>
        u.id === userId ? { ...u, active: nextActive, updatedAt: new Date().toISOString() } : u
      );
      await persistUsers(
        nextUsers,
        nextActive ? 'Réactivation de compte' : 'Suspension de compte',
        `@${target.username}`,
        nextActive ? 'Connexion réautorisée.' : 'Connexion bloquée par administrateur.'
      );
    },
    [config.users, persistUsers]
  );

  const assignUserRole = useCallback(
    async (userId: string, roleId: string) => {
      const target = config.users.find((u) => u.id === userId);
      const role = config.roles.find((r) => r.id === roleId);
      if (!target || !role) return;
      if (target.username === 'admin' && roleId !== 'super_admin') {
        throw new Error('Le compte @admin doit conserver le rôle Super Admin.');
      }
      const nextUsers = config.users.map((u) =>
        u.id === userId ? { ...u, roleId, updatedAt: new Date().toISOString() } : u
      );
      await persistUsers(
        nextUsers,
        'Changement de rôle utilisateur',
        `@${target.username}`,
        `Nouveau rôle assigné : ${role.name}`
      );
    },
    [config.roles, config.users, persistUsers]
  );

  const resetUserPassword = useCallback(
    async (username: string, password: string) => {
      const cleanUser = username.trim().toLowerCase();
      const cleanPass = password.trim();
      if (cleanPass.length < 4) {
        throw new Error('Le mot de passe doit contenir au moins 4 caractères.');
      }
      const target = config.users.find((u) => u.username === cleanUser);
      const res = await authFetch(`/api/rbac/users/${encodeURIComponent(cleanUser)}/password`, {
        method: 'POST',
        body: JSON.stringify({
          password: cleanPass,
          roleId: target?.roleId || 'cashier',
          displayName: target?.fullName || cleanUser,
          siteName: target?.siteName || 'Pharmacie Centrale (Kinshasa)',
        }),
      });
      if (res?.data) {
        const norm = normalizeRbacConfig(res.data);
        setConfig(norm);
        writeCachedRbac(norm);
      }
    },
    [authFetch, config.users]
  );

  const deleteUser = useCallback(
    async (userId: string) => {
      const target = config.users.find((u) => u.id === userId);
      if (!target) return;
      if (target.username === 'admin') {
        throw new Error('Le compte @admin principal ne peut pas être supprimé.');
      }
      try {
        await authFetch(`/api/rbac/users/${encodeURIComponent(target.username)}/credentials`, {
          method: 'DELETE',
        });
      } catch {
        // ignore if no credentials stored yet
      }
      const nextUsers = config.users.filter((u) => u.id !== userId);
      await persistUsers(
        nextUsers,
        'Suppression de compte utilisateur',
        `@${target.username}`,
        `Compte de ${target.fullName} supprimé.`
      );
    },
    [authFetch, config.users, persistUsers]
  );

  const resetDefaults = useCallback(async () => {
    const defaults = createDefaultRbacConfig();
    await persistRoles(
      defaults.roles.map((r) =>
        r.isProtected ? { ...r, permissions: createFullPermissions() } : r
      ),
      'Réinitialisation des rôles par défaut',
      '6 rôles standards',
      'Les permissions par défaut BPD ont été restaurées.'
    );
  }, [persistRoles]);

  const createDataGrant = useCallback(
    async (input: CreateDataGrantInput): Promise<DataAccessGrant> => {
      setSaving(true);
      try {
        const res = await authFetch('/api/rbac/data-grants', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        if (res?.data) {
          const norm = normalizeRbacConfig(res.data);
          setConfig(norm);
          writeCachedRbac(norm);
        }
        return res.grant as DataAccessGrant;
      } finally {
        setSaving(false);
      }
    },
    [authFetch]
  );

  const deleteDataGrant = useCallback(
    async (grantId: string) => {
      setSaving(true);
      try {
        const res = await authFetch(`/api/rbac/data-grants/${encodeURIComponent(grantId)}`, {
          method: 'DELETE',
        });
        if (res?.data) {
          const norm = normalizeRbacConfig(res.data);
          setConfig(norm);
          writeCachedRbac(norm);
        }
      } finally {
        setSaving(false);
      }
    },
    [authFetch]
  );

  const canAccessRecord = useCallback(
    (record: Record<string, any>, collectionName: string): boolean => {
      if (!currentUser) return false;
      const isAdmin =
        currentUser.authMode === 'google' ||
        currentUser.role === 'super_admin' ||
        currentUser.role === 'owner';
      const caller: CallerScopeIdentity = {
        uid: currentUser.uid,
        username: (currentUser.username || currentUser.email.split('@')[0] || currentUser.uid).toLowerCase(),
        displayName: currentUser.displayName,
        email: currentUser.email,
        roleId: currentUser.role,
        isAdmin,
      };
      return callerHasDataAccessToRecord(record, collectionName, caller, config);
    },
    [config, currentUser]
  );

  // Register scope filter and owner metadata stamper into erpDb so offline cache & Firestore
  // fallback enforce the exact same per-user data isolation as PostgreSQL.
  useEffect(() => {
    registerErpScopeHooks(
      (items, collectionName) => {
        if (!currentUser) return items;
        return items.filter((item) => canAccessRecord(item, collectionName));
      },
      () => {
        if (!currentUser) return null;
        return {
          uid: currentUser.uid,
          username: (currentUser.username || currentUser.email.split('@')[0] || currentUser.uid).toLowerCase(),
          displayName: currentUser.displayName,
          roleId: currentUser.role,
        };
      }
    );
  }, [currentUser, canAccessRecord]);

  return (
    <RbacContext.Provider
      value={{
        config,
        roles: config.roles,
        users: config.users,
        dataGrants: config.dataGrants || [],
        loading,
        saving,
        activeRole,
        actualRole,
        simulatedRoleId,
        canManageAccess,
        canSwitchRoles,
        setSimulatedRole,
        hasPermission,
        canAccessRecord,
        getRoleById,
        refreshRbac,
        createRole,
        updateRole,
        duplicateRole,
        deleteRole,
        saveRolePermissions,
        createOrUpdateUser,
        toggleUserActive,
        assignUserRole,
        resetUserPassword,
        deleteUser,
        createDataGrant,
        deleteDataGrant,
        resetDefaults,
      }}
    >
      {children}
    </RbacContext.Provider>
  );
}

export function useRbac() {
  const ctx = useContext(RbacContext);
  if (!ctx) {
    throw new Error('useRbac must be used within RbacProvider');
  }
  return ctx;
}
