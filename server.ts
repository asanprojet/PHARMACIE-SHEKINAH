import crypto from 'crypto';
import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import {
  requireAuth,
  signLocalSessionToken,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { createPool, db } from './src/db/index.ts';
import { appSettings } from './src/db/schema.ts';
import {
  deleteErpRecord,
  getErpSettingsFromPg,
  getOrCreateUser,
  getRecentSyncEventsFromPg,
  incrementErpRecordField,
  listErpRecords,
  recordSyncEventToPg,
  saveErpSettingsToPg,
  updateErpRecord,
  upsertErpRecord,
} from './src/db/queries.ts';
import {
  createDefaultRbacConfig,
  normalizeRbacConfig,
  roleHasPermission,
  type RbacConfigState,
  type RbacActionId,
  type RbacResourceId,
} from './src/lib/rbacCatalog.ts';

dotenv.config();

interface StoredCredentialRecord {
  username: string;
  passwordHash: string;
  role: string;
  displayName?: string;
  email?: string;
  siteId?: string;
  siteName?: string;
  updatedAt: string;
}

interface AuthCredentialsStore {
  users: Record<string, StoredCredentialRecord>;
}

const VALID_SITE_OR_COLLECTION_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_USERNAME_RE = /^[a-z0-9._-]{2,64}$/;

let memoryCredentialsStore: AuthCredentialsStore = { users: {} };
let memoryRbacConfig: RbacConfigState = createDefaultRbacConfig();

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function constantTimeCompareSecret(provided: string, expected: string): boolean {
  const h1 = crypto.createHash('sha256').update(provided).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

async function loadCredentialsStore(): Promise<AuthCredentialsStore> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'auth_credentials'))
      .limit(1);
    const payload = rows[0]?.payload as AuthCredentialsStore | undefined;
    if (payload && typeof payload === 'object' && payload.users) {
      memoryCredentialsStore = payload;
      return payload;
    }
  } catch {
    // Fall back to in-memory store when DB is offline
  }
  return memoryCredentialsStore;
}

async function saveCredentialsStore(store: AuthCredentialsStore, updatedBy: string): Promise<void> {
  memoryCredentialsStore = store;
  try {
    await db
      .insert(appSettings)
      .values({
        id: 'auth_credentials',
        payload: store as unknown as Record<string, unknown>,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload: store as unknown as Record<string, unknown>,
          updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.warn('Credential persistence to PostgreSQL deferred:', err);
  }
}

async function loadRbacConfig(): Promise<RbacConfigState> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'rbac_config'))
      .limit(1);
    if (rows[0]?.payload && typeof rows[0].payload === 'object') {
      const normalized = normalizeRbacConfig(rows[0].payload);
      memoryRbacConfig = normalized;
      return normalized;
    }
  } catch {
    // Fall back to in-memory RBAC config when DB is offline
  }
  return memoryRbacConfig;
}

async function saveRbacConfig(config: RbacConfigState, updatedBy: string): Promise<RbacConfigState> {
  const normalized = normalizeRbacConfig({
    ...config,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  memoryRbacConfig = normalized;
  try {
    await db
      .insert(appSettings)
      .values({
        id: 'rbac_config',
        payload: normalized as unknown as Record<string, unknown>,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload: normalized as unknown as Record<string, unknown>,
          updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.warn('RBAC persistence to PostgreSQL deferred:', err);
  }
  return normalized;
}

function getEnvAdminPasscode(): string {
  return String(process.env.ERP_ADMIN_PASSCODE || '').trim();
}

function attachHasPasswordFlags(config: RbacConfigState, creds: AuthCredentialsStore): RbacConfigState {
  const envPasscodeSet = getEnvAdminPasscode().length > 0;
  return {
    ...config,
    users: config.users.map((u) => ({
      ...u,
      hasPassword:
        (u.username === 'admin' && envPasscodeSet) ||
        Boolean(creds.users?.[u.username]?.passwordHash),
    })),
  };
}

function normalizeRoleIdInput(rawRole: string, rbac: RbacConfigState): string {
  const clean = String(rawRole || '').trim();
  if (rbac.roles.some((r) => r.id === clean)) return clean;
  const byName = rbac.roles.find((r) => r.name.toLowerCase() === clean.toLowerCase());
  if (byName) return byName.id;
  const legacyMap: Record<string, string> = {
    'super admin': 'super_admin',
    owner: 'super_admin',
    admin: 'super_admin',
    'pharmacien titulaire': 'pharmacist',
    'caissier comptoir': 'cashier',
    'gestionnaire stock': 'stock_manager',
    comptable: 'accountant',
    'préparateur / assistant': 'assistant_pharmacist',
  };
  const mapped = legacyMap[clean.toLowerCase()];
  if (mapped && rbac.roles.some((r) => r.id === mapped)) return mapped;
  return 'cashier';
}

async function callerHasPermission(
  req: AuthRequest,
  resource: RbacResourceId,
  action: RbacActionId
): Promise<boolean> {
  if (!req.user) return false;
  if (req.user.authMode === 'firebase') return true;
  if (req.user.role === 'super_admin' || req.user.role === 'owner') return true;
  const rbac = await loadRbacConfig();
  const role = rbac.roles.find((r) => r.id === req.user?.role);
  return roleHasPermission(role, resource, action);
}

function appendRbacAudit(
  rbac: RbacConfigState,
  req: AuthRequest,
  category: 'USER' | 'ROLE' | 'PERMISSION' | 'SECURITY',
  action: string,
  target: string,
  details?: string
): RbacConfigState {
  const entry = {
    id: `rbac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: req.user?.name || req.user?.email || 'Administrateur',
    actorRole: req.user?.role || (req.user?.authMode === 'firebase' ? 'super_admin' : 'operator'),
    category,
    action,
    target,
    details,
  };
  return {
    ...rbac,
    audit: [entry, ...(rbac.audit || [])].slice(0, 120),
  };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Production security headers (iframe-safe for preview and embedded ERP deployment)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // Liveness & database readiness healthcheck
  app.get('/api/health', async (_req, res) => {
    let database: 'connected' | 'offline_fallback' = 'offline_fallback';
    try {
      const pool = createPool();
      await pool.query('SELECT 1');
      database = 'connected';
    } catch {
      database = 'offline_fallback';
    }

    res.json({
      status: 'ok',
      service: 'SHEKINAH PHARMA ERP',
      version: '2.4.0',
      mode: process.env.NODE_ENV || 'development',
      database,
      timestamp: new Date().toISOString(),
    });
  });

  // Public non-sensitive list of active roles for the login screen selector
  app.get('/api/auth/public-roles', async (_req, res) => {
    try {
      const rbac = await loadRbacConfig();
      res.json({
        ok: true,
        roles: rbac.roles.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          color: r.color,
        })),
      });
    } catch {
      const defaults = createDefaultRbacConfig();
      res.json({
        ok: true,
        roles: defaults.roles.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          color: r.color,
        })),
      });
    }
  });

  // Check whether first-run admin password setup is required
  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    const envPasscode = getEnvAdminPasscode();
    if (envPasscode.length > 0) {
      return res.json({ requiresSetup: false, envPasscodeConfigured: true });
    }
    const store = await loadCredentialsStore();
    const hasAdmin = Boolean(store.users?.admin?.passwordHash);
    res.json({ requiresSetup: !hasAdmin, envPasscodeConfigured: false });
  });

  // One-time atomic first-run admin setup
  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    try {
      const envPasscode = getEnvAdminPasscode();
      if (envPasscode.length > 0) {
        return res.status(409).json({
          error: 'Un mot de passe administrateur est déjà défini dans la configuration serveur.',
        });
      }

      const store = await loadCredentialsStore();
      if (store.users?.admin?.passwordHash) {
        return res.status(409).json({
          error: 'Le compte administrateur initial a déjà été activé.',
        });
      }

      const { password, displayName } = req.body || {};
      const cleanPass = String(password || '').trim();
      if (cleanPass.length < 6) {
        return res.status(400).json({
          error: 'Le mot de passe administrateur doit contenir au moins 6 caractères.',
        });
      }

      const resolvedName = String(displayName || 'Architecte Système').trim() || 'Architecte Système';
      const email = 'admin@shekinah-pharma.cd';
      const passwordHash = hashPasswordScrypt(cleanPass);

      const nextStore: AuthCredentialsStore = {
        users: {
          ...store.users,
          admin: {
            username: 'admin',
            passwordHash,
            role: 'super_admin',
            displayName: resolvedName,
            email,
            siteId: 'site1',
            siteName: 'Pharmacie Centrale (Kinshasa)',
            updatedAt: new Date().toISOString(),
          },
        },
      };

      await saveCredentialsStore(nextStore, 'bootstrap');

      const resolvedUid = 'LOCAL-admin-super_admin';
      try {
        await getOrCreateUser(resolvedUid, email, resolvedName);
      } catch {
        // Non-blocking in offline mode
      }

      const token = signLocalSessionToken({
        uid: resolvedUid,
        email,
        name: resolvedName,
        role: 'super_admin',
        authMode: 'local',
      });

      res.json({
        ok: true,
        token,
        user: {
          uid: resolvedUid,
          email,
          displayName: resolvedName,
          role: 'super_admin',
          siteId: 'site1',
          siteName: 'Pharmacie Centrale (Kinshasa)',
          authMode: 'local',
        },
      });
    } catch (error: any) {
      console.error('POST /api/auth/bootstrap-admin failed:', error);
      res.status(500).json({ error: error.message || "Erreur lors de l'initialisation admin." });
    }
  });

  // Server-verified workstation login honoring RBAC roles & active status
  app.post('/api/auth/local-login', async (req, res) => {
    try {
      const { username, password } = req.body || {};
      const cleanUser = String(username || '').trim();
      const userKey = cleanUser.toLowerCase();
      const cleanPass = String(password || '').trim();

      if (cleanUser.length < 2 || cleanPass.length < 4) {
        return res.status(400).json({ error: 'Identifiant ou mot de passe invalide.' });
      }

      const envPasscode = getEnvAdminPasscode();
      const [store, rbac] = await Promise.all([loadCredentialsStore(), loadRbacConfig()]);
      const storedRecord = store.users?.[userKey];
      const rbacUser = rbac.users.find((u) => u.username === userKey);

      if (rbacUser && !rbacUser.active && userKey !== 'admin') {
        return res.status(403).json({
          error: 'Ce compte utilisateur est suspendu. Contactez le Super Admin.',
        });
      }

      let authenticated = false;
      if (userKey === 'admin' && envPasscode.length > 0) {
        authenticated = constantTimeCompareSecret(cleanPass, envPasscode);
      } else if (storedRecord?.passwordHash) {
        authenticated = verifyPasswordScrypt(cleanPass, storedRecord.passwordHash);
      }

      if (!authenticated) {
        const hasAdminSetup = envPasscode.length > 0 || Boolean(store.users?.admin?.passwordHash);
        if (!hasAdminSetup) {
          return res.status(403).json({
            error: 'Veuillez d’abord définir le mot de passe administrateur initial.',
          });
        }
        return res.status(401).json({
          error: 'Identifiant ou mot de passe incorrect.',
        });
      }

      const effectiveRoleId =
        userKey === 'admin'
          ? 'super_admin'
          : rbacUser?.roleId || normalizeRoleIdInput(storedRecord?.role || 'cashier', rbac);

      const resolvedRole =
        rbac.roles.find((r) => r.id === effectiveRoleId) ||
        rbac.roles.find((r) => r.id === 'cashier') ||
        rbac.roles[0];

      const resolvedUid = `LOCAL-${userKey.replace(/[^a-z0-9_-]/g, '_')}-${resolvedRole.id}`;
      const resolvedEmail =
        rbacUser?.email || storedRecord?.email || `${userKey}@shekinah-pharma.cd`;
      const resolvedName =
        rbacUser?.fullName ||
        storedRecord?.displayName ||
        (userKey === 'admin' ? 'Architecte Système' : cleanUser);
      const resolvedSiteId = rbacUser?.siteId || storedRecord?.siteId || 'site1';
      const resolvedSiteName =
        rbacUser?.siteName || storedRecord?.siteName || 'Pharmacie Centrale (Kinshasa)';

      // Record last login timestamp (non-blocking)
      if (rbacUser) {
        const nextRbac: RbacConfigState = {
          ...rbac,
          users: rbac.users.map((u) =>
            u.username === userKey ? { ...u, lastLoginAt: new Date().toISOString() } : u
          ),
        };
        saveRbacConfig(nextRbac, userKey).catch(() => {});
      }

      try {
        await getOrCreateUser(resolvedUid, resolvedEmail, resolvedName);
      } catch (dbErr) {
        console.warn('Local login user upsert skipped (offline/initializing):', dbErr);
      }

      const token = signLocalSessionToken({
        uid: resolvedUid,
        email: resolvedEmail,
        name: resolvedName,
        role: resolvedRole.id,
        authMode: 'local',
      });

      res.json({
        ok: true,
        token,
        user: {
          uid: resolvedUid,
          username: userKey,
          email: resolvedEmail,
          displayName: resolvedName,
          role: resolvedRole.id,
          roleTitle: resolvedRole.name.toUpperCase(),
          siteId: resolvedSiteId,
          siteName: resolvedSiteName,
          authMode: 'local',
        },
      });
    } catch (error: any) {
      console.error('POST /api/auth/local-login failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la connexion locale' });
    }
  });

  // Privileged role preview switch (restricted strictly to Super Admin / owner)
  app.post('/api/auth/switch-role', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.user?.authMode !== 'local') {
        return res.status(400).json({ error: 'Opération réservée aux sessions locales.' });
      }
      const isSuperAdmin = req.user.role === 'super_admin' || req.user.role === 'owner';
      if (!isSuperAdmin) {
        return res.status(403).json({
          error: 'Seul le Super Admin peut simuler un autre rôle.',
        });
      }
      const rbac = await loadRbacConfig();
      const requestedRole = String(req.body?.role || 'super_admin');
      if (!rbac.roles.some((r) => r.id === requestedRole)) {
        return res.status(400).json({ error: 'Rôle cible invalide.' });
      }
      const token = signLocalSessionToken({
        uid: req.user.uid,
        email: req.user.email,
        name: req.user.name,
        role: requestedRole,
        authMode: 'local',
      });
      res.json({ ok: true, token, role: requestedRole });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur de changement de rôle' });
    }
  });

  // =========================================================================
  // RBAC: Users, Roles & Access Matrix Endpoints
  // =========================================================================
  app.get('/api/rbac/config', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [rbac, creds] = await Promise.all([loadRbacConfig(), loadCredentialsStore()]);
      res.json({ ok: true, data: attachHasPasswordFlags(rbac, creds) });
    } catch (error: any) {
      console.error('GET /api/rbac/config failed:', error);
      res.status(500).json({ error: error.message || 'Impossible de charger la configuration RBAC.' });
    }
  });

  app.put('/api/rbac/roles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'access_control', 'edit');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit de gestion des rôles requis.' });
      }
      const { roles, auditAction, auditTarget, auditDetails } = req.body || {};
      if (!Array.isArray(roles) || roles.length === 0) {
        return res.status(400).json({ error: 'Liste de rôles invalide.' });
      }

      const [current, creds] = await Promise.all([loadRbacConfig(), loadCredentialsStore()]);
      let nextConfig: RbacConfigState = normalizeRbacConfig({
        ...current,
        roles,
      });

      if (auditAction) {
        nextConfig = appendRbacAudit(
          nextConfig,
          req,
          auditAction.includes('Permission') || auditAction.includes('Accès') ? 'PERMISSION' : 'ROLE',
          String(auditAction),
          String(auditTarget || 'Rôles ERP'),
          auditDetails ? String(auditDetails) : undefined
        );
      }

      const saved = await saveRbacConfig(nextConfig, req.user?.email || req.user?.name || 'admin');
      res.json({ ok: true, data: attachHasPasswordFlags(saved, creds) });
    } catch (error: any) {
      console.error('PUT /api/rbac/roles failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la sauvegarde des rôles.' });
    }
  });

  app.put('/api/rbac/users', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'access_control', 'edit');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit de gestion des utilisateurs requis.' });
      }
      const { users, auditAction, auditTarget, auditDetails } = req.body || {};
      if (!Array.isArray(users) || users.length === 0) {
        return res.status(400).json({ error: 'Liste d’utilisateurs invalide.' });
      }

      const [current, creds] = await Promise.all([loadRbacConfig(), loadCredentialsStore()]);
      // Strip any accidental password fields before saving metadata
      const sanitizedUsers = users.map((u: Record<string, unknown>) => {
        const copy = { ...u };
        delete copy.password;
        delete copy.passwordHash;
        delete copy.pin;
        return copy;
      });

      let nextConfig: RbacConfigState = normalizeRbacConfig({
        ...current,
        users: sanitizedUsers,
      });

      // Keep credential store role metadata synchronized
      let credsChanged = false;
      const nextCredsUsers = { ...creds.users };
      for (const u of nextConfig.users) {
        if (nextCredsUsers[u.username]) {
          nextCredsUsers[u.username] = {
            ...nextCredsUsers[u.username],
            role: u.roleId,
            displayName: u.fullName,
            email: u.email,
            siteId: u.siteId,
            siteName: u.siteName,
          };
          credsChanged = true;
        }
      }
      if (credsChanged) {
        await saveCredentialsStore({ users: nextCredsUsers }, req.user?.email || 'admin');
      }

      if (auditAction) {
        nextConfig = appendRbacAudit(
          nextConfig,
          req,
          'USER',
          String(auditAction),
          String(auditTarget || 'Utilisateurs ERP'),
          auditDetails ? String(auditDetails) : undefined
        );
      }

      const saved = await saveRbacConfig(nextConfig, req.user?.email || req.user?.name || 'admin');
      res.json({
        ok: true,
        data: attachHasPasswordFlags(saved, credsChanged ? { users: nextCredsUsers } : creds),
      });
    } catch (error: any) {
      console.error('PUT /api/rbac/users failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la sauvegarde des utilisateurs.' });
    }
  });

  app.post('/api/rbac/users/:username/password', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'access_control', 'edit');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit de réinitialisation requis.' });
      }
      const cleanUser = String(req.params.username || '').trim().toLowerCase();
      const cleanPass = String(req.body?.password || '').trim();
      if (!VALID_USERNAME_RE.test(cleanUser) || cleanPass.length < 4) {
        return res.status(400).json({
          error: 'Identifiant invalide ou mot de passe trop court (minimum 4 caractères).',
        });
      }

      const [store, rbac] = await Promise.all([loadCredentialsStore(), loadRbacConfig()]);
      const rbacUser = rbac.users.find((u) => u.username === cleanUser);
      const resolvedRole = normalizeRoleIdInput(
        String(req.body?.roleId || req.body?.role || rbacUser?.roleId || 'cashier'),
        rbac
      );

      const nextStore: AuthCredentialsStore = {
        users: {
          ...store.users,
          [cleanUser]: {
            username: cleanUser,
            passwordHash: hashPasswordScrypt(cleanPass),
            role: cleanUser === 'admin' ? 'super_admin' : resolvedRole,
            displayName: String(req.body?.displayName || rbacUser?.fullName || cleanUser).trim(),
            email: rbacUser?.email || `${cleanUser}@shekinah-pharma.cd`,
            siteId: rbacUser?.siteId || 'site1',
            siteName: String(req.body?.siteName || rbacUser?.siteName || 'Pharmacie Centrale (Kinshasa)').trim(),
            updatedAt: new Date().toISOString(),
          },
        },
      };

      await saveCredentialsStore(nextStore, req.user?.email || 'admin');
      const nextRbac = appendRbacAudit(
        rbac,
        req,
        'SECURITY',
        'Mot de passe défini / réinitialisé',
        `@${cleanUser}`,
        'Mot de passe chiffré (scrypt) mis à jour côté serveur.'
      );
      const saved = await saveRbacConfig(nextRbac, req.user?.email || 'admin');
      res.json({ ok: true, username: cleanUser, data: attachHasPasswordFlags(saved, nextStore) });
    } catch (error: any) {
      console.error('POST /api/rbac/users/:username/password failed:', error);
      res.status(500).json({ error: error.message || 'Impossible de mettre à jour le mot de passe.' });
    }
  });

  app.delete('/api/rbac/users/:username/credentials', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'access_control', 'delete');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé.' });
      }
      const cleanUser = String(req.params.username || '').trim().toLowerCase();
      if (cleanUser === 'admin') {
        return res.status(400).json({ error: 'Le compte Super Admin principal ne peut pas être révoqué.' });
      }
      const store = await loadCredentialsStore();
      if (store.users?.[cleanUser]) {
        const nextUsers = { ...store.users };
        delete nextUsers[cleanUser];
        await saveCredentialsStore({ users: nextUsers }, req.user?.email || 'admin');
      }
      res.json({ ok: true, username: cleanUser });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur de révocation.' });
    }
  });

  // Backward-compatible authenticated admin endpoint to provision/update collaborator credentials
  app.post('/api/auth/provision-user', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'access_control', 'edit');
      if (!allowed) {
        return res.status(403).json({
          error: 'Seul un administrateur autorisé peut définir ou modifier les accès utilisateurs.',
        });
      }

      const { username, password, role = 'cashier', displayName, siteName } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      const cleanPass = String(password || '').trim();
      if (!VALID_USERNAME_RE.test(cleanUser) || cleanPass.length < 4) {
        return res.status(400).json({
          error: 'Identifiant (>= 2 car.) et code/mot de passe (>= 4 car.) requis.',
        });
      }

      const [store, rbac] = await Promise.all([loadCredentialsStore(), loadRbacConfig()]);
      const resolvedRole = normalizeRoleIdInput(String(role), rbac);

      const nextStore: AuthCredentialsStore = {
        users: {
          ...store.users,
          [cleanUser]: {
            username: cleanUser,
            passwordHash: hashPasswordScrypt(cleanPass),
            role: cleanUser === 'admin' ? 'super_admin' : resolvedRole,
            displayName: String(displayName || cleanUser).trim(),
            email: `${cleanUser}@shekinah-pharma.cd`,
            siteId: 'site1',
            siteName: String(siteName || 'Pharmacie Centrale (Kinshasa)').trim(),
            updatedAt: new Date().toISOString(),
          },
        },
      };

      await saveCredentialsStore(nextStore, req.user?.email || 'admin');
      res.json({ ok: true, username: cleanUser, role: resolvedRole });
    } catch (error: any) {
      console.error('POST /api/auth/provision-user failed:', error);
      res.status(500).json({ error: error.message || 'Impossible de sécuriser le compte.' });
    }
  });

  // Authenticated PostgreSQL Settings endpoints
  app.get('/api/db/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || 'operator@shekinah-pharma.cd';
      if (uid) {
        await getOrCreateUser(uid, email, req.user?.name);
      }
      const record = await getErpSettingsFromPg();
      res.json({ exists: !!record, data: record?.payload || null });
    } catch (error: any) {
      console.error('GET /api/db/settings failed:', error);
      res.status(500).json({ error: error.message || 'Database settings error' });
    }
  });

  app.put('/api/db/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || 'operator@shekinah-pharma.cd';
      const dbUser = uid ? await getOrCreateUser(uid, email, req.user?.name) : null;
      const saved = await saveErpSettingsToPg(req.body || {}, email);
      await recordSyncEventToPg({
        siteKey: 'global',
        collectionName: 'settings',
        recordId: 'config',
        direction: 'PG_TO_FIREBASE',
        userId: dbUser?.id,
      });
      res.json({ ok: true, updatedAt: saved?.updatedAt });
    } catch (error: any) {
      console.error('PUT /api/db/settings failed:', error);
      res.status(500).json({ error: error.message || 'Failed to persist settings in PostgreSQL' });
    }
  });

  // Validate route identifiers for site collections
  app.param('siteKey', (_req, res, next, value) => {
    if (!VALID_SITE_OR_COLLECTION_RE.test(String(value || ''))) {
      return res.status(400).json({ error: 'Identifiant de site invalide.' });
    }
    next();
  });

  app.param('collection', (_req, res, next, value) => {
    if (!VALID_SITE_OR_COLLECTION_RE.test(String(value || ''))) {
      return res.status(400).json({ error: 'Nom de collection invalide.' });
    }
    next();
  });

  app.param('docId', (_req, res, next, value) => {
    if (!VALID_SITE_OR_COLLECTION_RE.test(String(value || ''))) {
      return res.status(400).json({ error: 'Identifiant de document invalide.' });
    }
    next();
  });

  // PostgreSQL Generic Site Collection CRUD endpoints
  app.get('/api/db/sites/:siteKey/:collection', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection } = req.params;
      const items = await listErpRecords(siteKey, collection);
      res.json({ ok: true, items });
    } catch (error: any) {
      console.error('GET /api/db/sites/:siteKey/:collection failed:', error);
      res.status(500).json({ error: error.message || 'Failed to list records from PostgreSQL' });
    }
  });

  app.post('/api/db/sites/:siteKey/:collection', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection } = req.params;
      const payload = (req.body || {}) as Record<string, unknown>;
      const docId =
        typeof payload.id === 'string' && VALID_SITE_OR_COLLECTION_RE.test(payload.id.trim())
          ? payload.id.trim()
          : `${collection.slice(0, 3)}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const item = await upsertErpRecord(siteKey, collection, docId, payload);
      res.json({ ok: true, id: item.id, item });
    } catch (error: any) {
      console.error('POST /api/db/sites/:siteKey/:collection failed:', error);
      res.status(500).json({ error: error.message || 'Failed to create record in PostgreSQL' });
    }
  });

  app.put('/api/db/sites/:siteKey/:collection/:docId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection, docId } = req.params;
      const merge = req.query.merge === 'true';
      const payload = (req.body || {}) as Record<string, unknown>;
      const item = merge
        ? await updateErpRecord(siteKey, collection, docId, payload)
        : await upsertErpRecord(siteKey, collection, docId, payload);
      res.json({ ok: true, id: item.id, item });
    } catch (error: any) {
      console.error('PUT /api/db/sites/:siteKey/:collection/:docId failed:', error);
      res.status(500).json({ error: error.message || 'Failed to save record in PostgreSQL' });
    }
  });

  app.patch('/api/db/sites/:siteKey/:collection/:docId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection, docId } = req.params;
      const patch = (req.body || {}) as Record<string, unknown>;
      const item = await updateErpRecord(siteKey, collection, docId, patch);
      res.json({ ok: true, id: item.id, item });
    } catch (error: any) {
      console.error('PATCH /api/db/sites/:siteKey/:collection/:docId failed:', error);
      res.status(500).json({ error: error.message || 'Failed to update record in PostgreSQL' });
    }
  });

  app.post('/api/db/sites/:siteKey/:collection/:docId/increment', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection, docId } = req.params;
      const { field, delta } = req.body || {};
      if (!field || typeof field !== 'string') {
        return res.status(400).json({ error: 'Champ numérique requis.' });
      }
      const item = await incrementErpRecordField(siteKey, collection, docId, field, Number(delta || 0));
      res.json({ ok: true, id: item.id, item });
    } catch (error: any) {
      console.error('POST /api/db/sites/:siteKey/:collection/:docId/increment failed:', error);
      res.status(500).json({ error: error.message || 'Failed to increment field in PostgreSQL' });
    }
  });

  app.delete('/api/db/sites/:siteKey/:collection/:docId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection, docId } = req.params;
      const result = await deleteErpRecord(siteKey, collection, docId);
      res.json(result);
    } catch (error: any) {
      console.error('DELETE /api/db/sites/:siteKey/:collection/:docId failed:', error);
      res.status(500).json({ error: error.message || 'Failed to delete record from PostgreSQL' });
    }
  });

  // Inter-site Firebase sync checkpoint endpoint
  app.get('/api/db/sync-status', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const events = await getRecentSyncEventsFromPg();
      res.json({ primaryEngine: 'postgresql', syncBus: 'firebase', recentEvents: events });
    } catch (error: any) {
      console.error('GET /api/db/sync-status failed:', error);
      res.status(500).json({ error: error.message || 'Failed to read sync status' });
    }
  });

  app.post('/api/db/sync-event', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || 'operator@shekinah-pharma.cd';
      const dbUser = uid ? await getOrCreateUser(uid, email, req.user?.name) : null;
      const {
        siteKey = 'site1',
        collectionName = 'inventory',
        recordId = 'batch',
        direction = 'PG_TO_FIREBASE',
      } = req.body || {};
      const ev = await recordSyncEventToPg({
        siteKey,
        collectionName,
        recordId,
        direction,
        userId: dbUser?.id,
      });
      res.json({ ok: true, event: ev });
    } catch (error: any) {
      console.error('POST /api/db/sync-event failed:', error);
      res.status(500).json({ error: error.message || 'Failed to record sync event' });
    }
  });

  // Return JSON 404 for unknown API endpoints
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    let viteMiddleware: express.RequestHandler | null = null;
    const viteReady = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
        return vite;
      });

    viteReady.catch((err) => {
      console.error('Vite middleware initialization failed:', err);
    });

    app.use(async (req, res, next) => {
      try {
        if (!viteMiddleware) {
          await viteReady;
        }
        return viteMiddleware!(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    const distPath = path.resolve(import.meta.dirname, 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `SHEKINAH PHARMA ERP server listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down SHEKINAH PHARMA server gracefully...`);
    server.close(async () => {
      try {
        await createPool().end();
      } catch {
        // ignore pool close errors on shutdown
      }
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();
