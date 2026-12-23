import crypto from 'crypto';
import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { eq, inArray, notInArray } from 'drizzle-orm';
import {
  getSigningSecretSource,
  requireAuth,
  setPersistedSigningSecret,
  signLocalSessionToken,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { createPool, db } from './src/db/index.ts';
import {
  appSettings,
  auditLogs,
  credits,
  erpRecords,
  inventory,
  lots,
  patients,
  prescriptions,
  purchaseOrders,
  sales,
  sites,
  suppliers,
  syncEvents,
} from './src/db/schema.ts';
import {
  deleteErpRecord,
  getErpRecord,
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
  callerHasDataAccessToRecord,
  createDefaultRbacConfig,
  isScopedCollection,
  normalizeDataGrants,
  normalizeRbacConfig,
  roleHasPermission,
  type CallerScopeIdentity,
  type DataAccessGrant,
  type RbacConfigState,
  type RbacActionId,
  type RbacResourceId,
} from './src/lib/rbacCatalog.ts';
import {
  addDaysIso,
  computeLicenseEffectiveStatus,
  createDefaultLicenseState,
  getIssuedLicenseEffectiveStatus,
  getLicenseDaysRemaining,
  isLifetimeLicense,
  LIFETIME_VALID_UNTIL,
  normalizeIssuedLicense,
  normalizeLicenseRecord,
  normalizeLicenseState,
  sanitizeAllowedModules,
  type ErpLicenseState,
  type IssuedLicenseRecord,
  type LicenseHistoryEntry,
} from './src/lib/modulesCatalog.ts';
import {
  computeBackoffMs,
  computeQueueStats,
  createDefaultSiteSyncConfig,
  isGoogleEmailAuthorized,
  normalizeSiteSyncConfig,
  sanitizeEmailList,
  type PowerRecoveryEvent,
  type ServerRuntimeState,
  type SiteSyncConfig,
  type SyncOpType,
  type SyncQueueItem,
} from './src/lib/syncTypes.ts';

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
let memoryLicenseState: ErpLicenseState = createDefaultLicenseState();
let memorySiteSyncConfig: SiteSyncConfig = createDefaultSiteSyncConfig();
let memorySyncOutbox: SyncQueueItem[] = [];
let memoryRuntimeState: ServerRuntimeState = {
  bootId: `boot-${Date.now()}`,
  bootAt: new Date().toISOString(),
  lastHeartbeatAt: new Date().toISOString(),
  cleanShutdown: false,
  shutdownAt: null,
  recoveryCount: 0,
  lastRecoveryAt: null,
  uncleanShutdownRecovered: false,
  events: [],
};

function generateServerLicenseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i++) {
    raw += chars[bytes[i] % chars.length];
  }
  return `SHK-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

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

async function loadLicenseState(): Promise<ErpLicenseState> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'org_license'))
      .limit(1);
    if (rows[0]?.payload && typeof rows[0].payload === 'object') {
      const normalized = normalizeLicenseState(rows[0].payload);
      memoryLicenseState = normalized;
      return normalized;
    }
  } catch {
    // Fall back to in-memory license state when DB is offline
  }
  return memoryLicenseState;
}

async function saveLicenseState(state: ErpLicenseState, updatedBy: string): Promise<ErpLicenseState> {
  const normalized = normalizeLicenseState({
    ...state,
    updatedAt: new Date().toISOString(),
  });
  memoryLicenseState = normalized;
  try {
    await db
      .insert(appSettings)
      .values({
        id: 'org_license',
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
    console.warn('License persistence to PostgreSQL deferred:', err);
  }
  return normalized;
}

function appendLicenseHistory(
  state: ErpLicenseState,
  actor: string,
  action: string,
  details: string
): ErpLicenseState {
  const entry: LicenseHistoryEntry = {
    id: `lich-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actor,
    action,
    details,
  };
  return {
    ...state,
    currentLicense: {
      ...state.currentLicense,
      history: [entry, ...(state.currentLicense.history || [])].slice(0, 100),
    },
  };
}

// =========================================================================
// Persistent Hybrid Site Sync, Durable Outbox & Power-Cut Recovery Storage
// =========================================================================
async function writeSyncBackupSnapshot(
  config: SiteSyncConfig,
  updatedBy: string
): Promise<void> {
  const outbox = memorySyncOutbox;
  const stats = computeQueueStats(outbox);
  const snapshot = {
    schemaVersion: 2,
    snapshotAt: new Date().toISOString(),
    updatedBy,
    siteSyncConfig: config,
    queueStats: stats,
    recoveryCount: memoryRuntimeState.recoveryCount || 0,
    lastRecoveryAt: memoryRuntimeState.lastRecoveryAt || null,
    note: 'Métadonnées de session, configuration hybride et file d’attente persistées sur PostgreSQL (aucun mot de passe ni jeton OAuth stocké).',
  };
  await db
    .insert(appSettings)
    .values({
      id: 'site_sync_config_backup',
      payload: snapshot as unknown as Record<string, unknown>,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: {
        payload: snapshot as unknown as Record<string, unknown>,
        updatedBy,
        updatedAt: new Date(),
      },
    });
}

async function loadSiteSyncConfig(): Promise<SiteSyncConfig> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'site_sync_config'))
      .limit(1);
    if (rows[0]?.payload && typeof rows[0].payload === 'object') {
      const norm = normalizeSiteSyncConfig(rows[0].payload);
      memorySiteSyncConfig = norm;
      return norm;
    }

    // Automatic recovery from PostgreSQL redundant backup if primary row is missing after outage/restart
    const backupRows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'site_sync_config_backup'))
      .limit(1);
    const backupPayload = backupRows[0]?.payload as { siteSyncConfig?: unknown } | undefined;
    if (backupPayload?.siteSyncConfig && typeof backupPayload.siteSyncConfig === 'object') {
      const restored = normalizeSiteSyncConfig(backupPayload.siteSyncConfig);
      memorySiteSyncConfig = restored;
      await db
        .insert(appSettings)
        .values({
          id: 'site_sync_config',
          payload: restored as unknown as Record<string, unknown>,
          updatedBy: 'pg-backup-recovery',
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: appSettings.id,
          set: {
            payload: restored as unknown as Record<string, unknown>,
            updatedBy: 'pg-backup-recovery',
            updatedAt: new Date(),
          },
        });
      return restored;
    }
  } catch {
    // Fall back to in-memory config when DB is offline
  }
  return memorySiteSyncConfig;
}

async function saveSiteSyncConfig(config: SiteSyncConfig, updatedBy: string): Promise<SiteSyncConfig> {
  const nowIso = new Date().toISOString();
  const prevBackupCount = Math.max(0, Math.floor(Number(config.backupCount) || 0));
  const norm = normalizeSiteSyncConfig({
    ...config,
    lastBackupAt: nowIso,
    backupCount: prevBackupCount + 1,
    updatedAt: nowIso,
    updatedBy,
  });
  memorySiteSyncConfig = norm;
  try {
    await db
      .insert(appSettings)
      .values({
        id: 'site_sync_config',
        payload: norm as unknown as Record<string, unknown>,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload: norm as unknown as Record<string, unknown>,
          updatedBy,
          updatedAt: new Date(),
        },
      });
    await writeSyncBackupSnapshot(norm, updatedBy);
  } catch (err) {
    console.warn('Site sync config persistence deferred:', err);
  }
  return norm;
}

async function loadSyncOutbox(): Promise<SyncQueueItem[]> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'sync_outbox_queue'))
      .limit(1);
    const payload = rows[0]?.payload as { items?: SyncQueueItem[] } | undefined;
    if (payload && Array.isArray(payload.items)) {
      memorySyncOutbox = payload.items;
      return payload.items;
    }
  } catch {
    // Fall back to in-memory queue when DB is offline
  }
  return memorySyncOutbox;
}

async function saveSyncOutbox(items: SyncQueueItem[], updatedBy = 'sync-engine'): Promise<SyncQueueItem[]> {
  // Keep all pending/syncing/failed items plus the latest 60 synced items
  const unsynced = items.filter((i) => i.status !== 'SYNCED');
  const synced = items
    .filter((i) => i.status === 'SYNCED')
    .sort((a, b) => new Date(b.syncedAt || b.updatedAt).getTime() - new Date(a.syncedAt || a.updatedAt).getTime())
    .slice(0, 60);
  const bounded = [...unsynced.slice(-500), ...synced];
  memorySyncOutbox = bounded;
  try {
    await db
      .insert(appSettings)
      .values({
        id: 'sync_outbox_queue',
        payload: { items: bounded, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload: { items: bounded, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>,
          updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.warn('Sync outbox persistence deferred:', err);
  }
  return bounded;
}

async function loadRuntimeState(): Promise<ServerRuntimeState | null> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'server_runtime_state'))
      .limit(1);
    if (rows[0]?.payload && typeof rows[0].payload === 'object') {
      return rows[0].payload as unknown as ServerRuntimeState;
    }
  } catch {
    // ignore
  }
  return null;
}

async function saveRuntimeState(state: ServerRuntimeState): Promise<void> {
  memoryRuntimeState = state;
  try {
    await db
      .insert(appSettings)
      .values({
        id: 'server_runtime_state',
        payload: state as unknown as Record<string, unknown>,
        updatedBy: 'server-lifecycle',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload: state as unknown as Record<string, unknown>,
          updatedBy: 'server-lifecycle',
          updatedAt: new Date(),
        },
      });
  } catch {
    // ignore in offline fallback
  }
}

const LEGAL_IMMUTABLE_COLLECTIONS = new Set<string>([
  'audit',
  'auditlogs',
  'audit_logs',
  'narcotics',
  'narcotics_logs',
]);

async function initPersistentSigningSecret(): Promise<void> {
  if (getSigningSecretSource() === 'env') return;
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'local_auth_secret'))
      .limit(1);
    const existing = rows[0]?.payload as { secret?: string } | undefined;
    if (existing?.secret && existing.secret.length >= 32) {
      setPersistedSigningSecret(existing.secret);
      return;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await db
      .insert(appSettings)
      .values({
        id: 'local_auth_secret',
        payload: { secret: generated, createdAt: new Date().toISOString() } as unknown as Record<string, unknown>,
        updatedBy: 'server-security-init',
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
    const confirmRows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'local_auth_secret'))
      .limit(1);
    const resolved = (confirmRows[0]?.payload as { secret?: string } | undefined)?.secret || generated;
    setPersistedSigningSecret(resolved);
    console.warn(
      'SECURITY NOTICE: LOCAL_AUTH_SECRET env var not set; using persisted PostgreSQL HMAC secret so local sessions survive restarts. Configure LOCAL_AUTH_SECRET in Secrets for production.'
    );
  } catch (err) {
    console.warn('Could not persist local auth signing secret (using ephemeral fallback):', err);
  }
}

async function initializeBootAndPowerRecovery(): Promise<void> {
  await initPersistentSigningSecret();
  const nowIso = new Date().toISOString();
  const bootId = `boot-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  await loadSiteSyncConfig();
  const [prevRuntime, outbox] = await Promise.all([loadRuntimeState(), loadSyncOutbox()]);

  let recoveredQueueCount = 0;
  const resetOutbox = outbox.map((item) => {
    if (item.status === 'SYNCING') {
      recoveredQueueCount += 1;
      return { ...item, status: 'PENDING' as const, updatedAt: nowIso };
    }
    return item;
  });
  if (recoveredQueueCount > 0) {
    await saveSyncOutbox(resetOutbox, 'power-recovery');
  }

  const wasUnclean = Boolean(prevRuntime && prevRuntime.cleanShutdown === false);
  const events: PowerRecoveryEvent[] = Array.isArray(prevRuntime?.events)
    ? [...prevRuntime.events]
    : [];

  if (wasUnclean) {
    events.unshift({
      id: `evt-${Date.now()}`,
      timestamp: nowIso,
      type: 'POWER_RECOVERY',
      message:
        recoveredQueueCount > 0
          ? `Reprise automatique après arrêt brutal / coupure détectée. ${recoveredQueueCount} opération(s) interrompue(s) remise(s) en file d'attente.`
          : 'Reprise automatique après arrêt brutal / coupure détectée. Configuration et synchronisation restaurées.',
      recoveredCount: recoveredQueueCount,
    });
  } else {
    events.unshift({
      id: `evt-${Date.now()}`,
      timestamp: nowIso,
      type: 'CLEAN_BOOT',
      message:
        recoveredQueueCount > 0
          ? `Démarrage serveur. ${recoveredQueueCount} opération(s) remise(s) en attente de synchro.`
          : 'Démarrage normal du serveur. Configuration hybride restaurée.',
      recoveredCount: recoveredQueueCount,
    });
  }

  const nextRuntime: ServerRuntimeState = {
    bootId,
    bootAt: nowIso,
    lastHeartbeatAt: nowIso,
    cleanShutdown: false,
    shutdownAt: null,
    recoveryCount: (prevRuntime?.recoveryCount || 0) + (wasUnclean ? 1 : 0),
    lastRecoveryAt: wasUnclean ? nowIso : prevRuntime?.lastRecoveryAt || null,
    uncleanShutdownRecovered: wasUnclean,
    events: events.slice(0, 40),
  };

  await saveRuntimeState(nextRuntime);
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

  const defaultJsonParser = express.json({ limit: '4mb' });
  const backupJsonParser = express.json({ limit: '25mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/system/import-backup') return next();
    return defaultJsonParser(req, res, next);
  });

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

  // Public non-sensitive status: whether Google Admin/Architecte login is restricted to allowlisted accounts
  app.get('/api/auth/google-allowlist-status', async (_req, res) => {
    try {
      const cfg = await loadSiteSyncConfig();
      res.json({
        ok: true,
        sitePaired: Boolean(cfg.paired),
        restricted: cfg.authorizedGoogleEmails.length > 0 || Boolean(cfg.pairedByEmail),
      });
    } catch {
      res.json({ ok: true, sitePaired: false, restricted: false });
    }
  });

  // Verify Google Sign-In strictly for authorized Admin / Architecte accounts and persist initial site pairing
  app.post('/api/auth/verify-google-admin', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.user?.authMode !== 'firebase') {
        return res.status(403).json({ error: 'Authentification Google requise.' });
      }
      const email = String(req.user.email || '').trim().toLowerCase();
      if (!email) {
        return res.status(403).json({ error: 'Adresse e-mail Google vérifiée introuvable.' });
      }

      const current = await loadSiteSyncConfig();
      if (!isGoogleEmailAuthorized(email, current)) {
        return res.status(403).json({
          error:
            "Ce compte Google n'est pas autorisé comme Admin / Architecte sur ce site. Utilisez un compte local ou contactez l'administrateur.",
        });
      }

      const nowIso = new Date().toISOString();
      const nextAllowlist = sanitizeEmailList([...current.authorizedGoogleEmails, email]);
      const shouldPairFirstTime = !current.paired && current.authorizedGoogleEmails.length === 0;
      const nextCfg = await saveSiteSyncConfig(
        {
          ...current,
          authorizedGoogleEmails: nextAllowlist,
          paired: shouldPairFirstTime ? true : current.paired,
          pairedAt: shouldPairFirstTime ? nowIso : current.pairedAt,
          pairedByEmail: shouldPairFirstTime ? email : current.pairedByEmail || email,
          pairedByUid: shouldPairFirstTime ? req.user.uid : current.pairedByUid || req.user.uid,
          cloudProjectId:
            typeof req.body?.cloudProjectId === 'string' && req.body.cloudProjectId.trim()
              ? req.body.cloudProjectId.trim()
              : current.cloudProjectId,
        },
        email
      );

      if (shouldPairFirstTime) {
        const nextRuntime: ServerRuntimeState = {
          ...memoryRuntimeState,
          events: [
            {
              id: `evt-${Date.now()}`,
              timestamp: nowIso,
              type: 'SITE_PAIRED' as const,
              message: `Site « ${nextCfg.siteName} » (${nextCfg.siteId}) appairé automatiquement via le compte Admin/Architecte ${email}. Sauvegarde PostgreSQL créée.`,
              recoveredCount: 0,
            },
            ...(memoryRuntimeState.events || []),
          ].slice(0, 40),
        };
        await saveRuntimeState(nextRuntime);
      }

      res.json({
        ok: true,
        authorized: true,
        email,
        siteSyncConfig: nextCfg,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors de la vérification du compte Google.' });
    }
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

  // Public non-sensitive organization license status summary for login banner
  app.get('/api/auth/public-license-summary', async (_req, res) => {
    try {
      const state = await loadLicenseState();
      const lic = state.currentLicense;
      res.json({
        ok: true,
        license: {
          organizationName: lic.organizationName,
          planName: lic.planName,
          status: computeLicenseEffectiveStatus(lic),
          validUntil: lic.validUntil,
          daysRemaining: getLicenseDaysRemaining(lic.validUntil),
        },
      });
    } catch {
      const lic = createDefaultLicenseState().currentLicense;
      res.json({
        ok: true,
        license: {
          organizationName: lic.organizationName,
          planName: lic.planName,
          status: computeLicenseEffectiveStatus(lic),
          validUntil: lic.validUntil,
          daysRemaining: getLicenseDaysRemaining(lic.validUntil),
        },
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

  // Brute-force protection (sliding-window rate limiter by IP + username and global IP)
  const LOGIN_WINDOW_MS = 15 * 60 * 1000;
  const MAX_FAILED_PER_ACCOUNT = 5;
  const MAX_FAILED_PER_IP = 20;
  const loginFailures = new Map<string, { count: number; firstAt: number; lockedUntil: number }>();

  function getClientIp(req: express.Request): string {
    return String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
  }

  function checkLoginLockout(key: string): number {
    const entry = loginFailures.get(key);
    if (!entry) return 0;
    const now = Date.now();
    if (entry.lockedUntil > now) {
      return Math.ceil((entry.lockedUntil - now) / 1000);
    }
    if (now - entry.firstAt > LOGIN_WINDOW_MS) {
      loginFailures.delete(key);
    }
    return 0;
  }

  function recordLoginFailure(key: string, maxAttempts: number) {
    const now = Date.now();
    const prev = loginFailures.get(key);
    if (!prev || now - prev.firstAt > LOGIN_WINDOW_MS) {
      loginFailures.set(key, { count: 1, firstAt: now, lockedUntil: 0 });
      return;
    }
    const nextCount = prev.count + 1;
    const lockedUntil = nextCount >= maxAttempts ? now + LOGIN_WINDOW_MS : 0;
    loginFailures.set(key, { count: nextCount, firstAt: prev.firstAt, lockedUntil });
  }

  // Server-verified workstation login honoring RBAC roles, active status & brute-force lockout
  app.post('/api/auth/local-login', async (req, res) => {
    try {
      const { username, password } = req.body || {};
      const cleanUser = String(username || '').trim();
      const userKey = cleanUser.toLowerCase();
      const cleanPass = String(password || '').trim();
      const clientIp = getClientIp(req);
      const ipKey = `ip:${clientIp}`;
      const acctKey = `acct:${clientIp}:${userKey}`;

      const ipWait = checkLoginLockout(ipKey);
      const acctWait = checkLoginLockout(acctKey);
      const maxWait = Math.max(ipWait, acctWait);
      if (maxWait > 0) {
        const mins = Math.max(1, Math.ceil(maxWait / 60));
        return res.status(429).json({
          error: `Trop de tentatives échouées. Connexion temporairement verrouillée pendant ${mins} minute(s).`,
          retryAfterSeconds: maxWait,
        });
      }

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
        recordLoginFailure(ipKey, MAX_FAILED_PER_IP);
        recordLoginFailure(acctKey, MAX_FAILED_PER_ACCOUNT);
        return res.status(401).json({
          error: 'Identifiant ou mot de passe incorrect.',
        });
      }

      loginFailures.delete(acctKey);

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

      const [current, creds, licenseState] = await Promise.all([
        loadRbacConfig(),
        loadCredentialsStore(),
        loadLicenseState(),
      ]);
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

      // Enforce organization license active user seat limit when adding or reactivating users
      const prevActiveCount = current.users.filter((u) => u.active).length;
      const nextActiveCount = nextConfig.users.filter((u) => u.active).length;
      const maxUsers = licenseState.currentLicense.maxUsers;
      if (nextActiveCount > prevActiveCount && nextActiveCount > maxUsers) {
        return res.status(403).json({
          error: `Quota utilisateurs de la licence atteint (${nextActiveCount}/${maxUsers} actifs). Augmentez la limite d'utilisateurs dans la licence ou suspendez un compte inactif.`,
        });
      }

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

  // Helper: map authenticated caller to data-scope ownership identity
  function buildCallerScopeIdentity(
    req: AuthRequest,
    rbac: RbacConfigState
  ): CallerScopeIdentity {
    const uid = String(req.user?.uid || '').trim();
    const email = String(req.user?.email || '').trim().toLowerCase();
    const name = String(req.user?.name || '').trim();
    const isAdmin =
      req.user?.authMode === 'firebase' ||
      req.user?.role === 'super_admin' ||
      req.user?.role === 'owner';

    // Try extracting username from LOCAL-<username>-<role> uid or matching rbac.users
    let username = '';
    if (uid.startsWith('LOCAL-')) {
      const parts = uid.slice('LOCAL-'.length).split('-');
      if (parts.length >= 2) {
        username = parts.slice(0, -1).join('-').toLowerCase();
      }
    }
    const matchedUser = rbac.users.find(
      (u) =>
        (username && u.username.toLowerCase() === username) ||
        (email && u.email.toLowerCase() === email) ||
        u.id.toLowerCase() === uid.toLowerCase()
    );
    return {
      uid,
      username: (matchedUser?.username || username || email.split('@')[0] || uid).toLowerCase(),
      displayName: matchedUser?.fullName || name || email || username || uid,
      email: matchedUser?.email || email,
      roleId: matchedUser?.roleId || String(req.user?.role || (isAdmin ? 'super_admin' : 'cashier')),
      isAdmin,
    };
  }

  function stampOwnershipOnPayload(
    payload: Record<string, unknown>,
    caller: CallerScopeIdentity,
    existing?: Record<string, unknown> | null
  ): Record<string, unknown> {
    const next = { ...payload };
    // Non-admin callers cannot forge ownership onto another user's account
    if (!caller.isAdmin && !existing) {
      next.createdByUid = caller.uid;
      next.createdByUsername = caller.username;
      next.createdByName = caller.displayName;
      next.createdByRole = caller.roleId;
      return next;
    }
    if (!existing) {
      if (!next.createdByUid) next.createdByUid = caller.uid;
      if (!next.createdByUsername) next.createdByUsername = caller.username;
      if (!next.createdByName) next.createdByName = caller.displayName;
      if (!next.createdByRole) next.createdByRole = caller.roleId;
    } else if (!caller.isAdmin) {
      // Preserve original ownership fields on edits by non-admin delegated users
      for (const k of ['createdByUid', 'createdByUsername', 'createdByName', 'createdByRole']) {
        if (existing[k] !== undefined) next[k] = existing[k];
      }
    }
    return next;
  }

  // Architecte / Admin-only Data Delegation Grants endpoints
  app.get('/api/rbac/data-grants', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rbac = await loadRbacConfig();
      const caller = buildCallerScopeIdentity(req, rbac);
      if (caller.isAdmin || (await callerHasPermission(req, 'access_control', 'view'))) {
        return res.json({ ok: true, grants: rbac.dataGrants || [] });
      }
      // Regular users may only read grants that apply to their own account or role
      const ownGrants = (rbac.dataGrants || []).filter(
        (g) =>
          (g.granteeType === 'user' &&
            (g.granteeId === caller.username || g.granteeId === caller.uid.toLowerCase())) ||
          (g.granteeType === 'role' && g.granteeId === caller.roleId.toLowerCase())
      );
      res.json({ ok: true, grants: ownGrants });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Impossible de charger les délégations.' });
    }
  });

  app.post('/api/rbac/data-grants', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req)) && !(await callerHasPermission(req, 'access_control', 'edit'))) {
        return res.status(403).json({
          error: "Seuls l'Architecte ou l'Administrateur peuvent accorder un accès aux données d'un autre compte ou rôle.",
        });
      }
      const rbac = await loadRbacConfig();
      const body = req.body || {};
      const granteeType: 'user' | 'role' = body.granteeType === 'role' ? 'role' : 'user';
      const granteeId = String(body.granteeId || '').trim().toLowerCase();
      const targetType: 'user' | 'role' | 'all' =
        body.targetType === 'all' ? 'all' : body.targetType === 'role' ? 'role' : 'user';
      const targetId = targetType === 'all' ? '*' : String(body.targetId || '').trim().toLowerCase();

      if (!granteeId || !targetId) {
        return res.status(400).json({ error: 'Bénéficiaire et cible (compte ou rôle) requis.' });
      }

      const rawCols = Array.isArray(body.collections) ? body.collections : ['*'];
      const collections = rawCols
        .map((c: unknown) => String(c || '').trim().toLowerCase())
        .filter(Boolean);
      const normalizedCols = collections.length === 0 || collections.includes('*')
        ? ['*']
        : Array.from(new Set(collections));

      const actor = req.user?.email || req.user?.name || 'Architecte';
      const grant: DataAccessGrant = normalizeDataGrants([
        {
          id: `grant-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          granteeType,
          granteeId,
          targetType,
          targetId,
          collections: normalizedCols,
          note: typeof body.note === 'string' ? body.note : '',
          expiresAt: typeof body.expiresAt === 'string' && body.expiresAt.trim() ? body.expiresAt.trim() : null,
          grantedBy: actor,
          grantedAt: new Date().toISOString(),
        },
      ])[0];

      if (!grant) {
        return res.status(400).json({ error: 'Délégation invalide.' });
      }

      const nextRbac = appendRbacAudit(
        {
          ...rbac,
          dataGrants: [grant, ...(rbac.dataGrants || [])],
        },
        req,
        'PERMISSION',
        'Délégation d’accès données',
        `${granteeType}:${granteeId} -> ${targetType}:${targetId}`,
        `Données : ${grant.collections.join(', ')}${grant.note ? ` · ${grant.note}` : ''}`
      );
      const saved = await saveRbacConfig(nextRbac, actor);
      const creds = await loadCredentialsStore();
      res.json({
        ok: true,
        grant,
        grants: saved.dataGrants,
        data: attachHasPasswordFlags(saved, creds),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de la création de la délégation." });
    }
  });

  app.delete('/api/rbac/data-grants/:grantId', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req)) && !(await callerHasPermission(req, 'access_control', 'edit'))) {
        return res.status(403).json({
          error: "Seuls l'Architecte ou l'Administrateur peuvent révoquer une délégation.",
        });
      }
      const grantId = String(req.params.grantId || '').trim();
      const rbac = await loadRbacConfig();
      const target = (rbac.dataGrants || []).find((g) => g.id === grantId);
      if (!target) {
        return res.status(404).json({ error: 'Délégation introuvable.' });
      }
      const actor = req.user?.email || req.user?.name || 'Architecte';
      const nextRbac = appendRbacAudit(
        {
          ...rbac,
          dataGrants: (rbac.dataGrants || []).filter((g) => g.id !== grantId),
        },
        req,
        'PERMISSION',
        'Révocation délégation données',
        `${target.granteeType}:${target.granteeId} -> ${target.targetType}:${target.targetId}`,
        `Données retirées : ${target.collections.join(', ')}`
      );
      const saved = await saveRbacConfig(nextRbac, actor);
      const creds = await loadCredentialsStore();
      res.json({
        ok: true,
        grants: saved.dataGrants,
        data: attachHasPasswordFlags(saved, creds),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors de la révocation.' });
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

  // =========================================================================
  // Unified Organization License System Endpoints
  // =========================================================================
  app.get('/api/license/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [state, rbac, canManageIssued] = await Promise.all([
        loadLicenseState(),
        loadRbacConfig(),
        callerHasPermission(req, 'saas_admin', 'view'),
      ]);
      const lic = state.currentLicense;
      const activeUsersCount = rbac.users.filter((u) => u.active).length;
      const effectiveStatus = computeLicenseEffectiveStatus(lic);
      const isLifetime = isLifetimeLicense(lic);
      const daysRemaining = getLicenseDaysRemaining(lic.validUntil, isLifetime);
      const isSuperAdmin =
        req.user?.authMode === 'firebase' ||
        req.user?.role === 'super_admin' ||
        req.user?.role === 'owner';

      res.json({
        ok: true,
        currentLicense: lic,
        effectiveStatus,
        isLifetime,
        daysRemaining,
        activeUsersCount,
        isSeatsFull: activeUsersCount >= lic.maxUsers,
        issuedLicenses:
          isSuperAdmin || canManageIssued
            ? state.issuedLicenses.map((item) => ({
                ...item,
                status: getIssuedLicenseEffectiveStatus(item),
              }))
            : [],
      });
    } catch (error: any) {
      console.error('GET /api/license/status failed:', error);
      res.status(500).json({ error: error.message || 'Impossible de charger la licence.' });
    }
  });

  app.put('/api/license/current', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [canEditModules, canEditSaas] = await Promise.all([
        callerHasPermission(req, 'modules', 'edit'),
        callerHasPermission(req, 'saas_admin', 'edit'),
      ]);
      if (!canEditModules && !canEditSaas) {
        return res.status(403).json({
          error: 'Accès refusé : droit de configuration de la licence requis.',
        });
      }

      const [state, rbac] = await Promise.all([loadLicenseState(), loadRbacConfig()]);
      const patch = req.body || {};
      const actor = req.user?.name || req.user?.email || 'Administrateur';
      const nowIso = new Date().toISOString();

      const requestedLifetime =
        typeof patch.isLifetime === 'boolean'
          ? patch.isLifetime
          : patch.validUntil !== undefined
          ? isLifetimeLicense({ validUntil: patch.validUntil })
          : Boolean(state.currentLicense.isLifetime);

      const nextLicense = normalizeLicenseRecord(
        {
          ...state.currentLicense,
          organizationName: patch.organizationName ?? state.currentLicense.organizationName,
          planName: patch.planName ?? state.currentLicense.planName,
          status: patch.status ?? state.currentLicense.status,
          validFrom: patch.validFrom ?? state.currentLicense.validFrom,
          isLifetime: requestedLifetime,
          validUntil: requestedLifetime
            ? LIFETIME_VALID_UNTIL
            : patch.validUntil ?? state.currentLicense.validUntil,
          maxUsers: patch.maxUsers ?? state.currentLicense.maxUsers,
          maxSites: patch.maxSites ?? state.currentLicense.maxSites,
          allowedModules: Array.isArray(patch.allowedModules)
            ? sanitizeAllowedModules(patch.allowedModules)
            : state.currentLicense.allowedModules,
          priceUSD: patch.priceUSD ?? state.currentLicense.priceUSD,
          billingRef: patch.billingRef ?? state.currentLicense.billingRef,
          contactEmail: patch.contactEmail ?? state.currentLicense.contactEmail,
          contactPhone: patch.contactPhone ?? state.currentLicense.contactPhone,
          notes: patch.notes ?? state.currentLicense.notes,
          updatedAt: nowIso,
          updatedBy: actor,
        },
        state.currentLicense
      );

      if (
        !nextLicense.isLifetime &&
        new Date(nextLicense.validUntil).getTime() <= new Date(nextLicense.validFrom).getTime()
      ) {
        return res.status(400).json({
          error: 'La date de fin de validité doit être postérieure à la date de début.',
        });
      }

      const validityDesc = nextLicense.isLifetime
        ? 'Validité : À vie (illimitée)'
        : `Valable jusqu'au ${new Date(nextLicense.validUntil).toLocaleDateString('fr-FR')}`;
      const actionLabel = String(patch.auditAction || 'Mise à jour de la licence organisation');
      const details =
        String(patch.auditDetails || '').trim() ||
        `${nextLicense.planName} · ${nextLicense.allowedModules.length} modules · ${nextLicense.maxUsers} utilisateurs max · ${validityDesc}`;

      const nextState = appendLicenseHistory(
        {
          ...state,
          currentLicense: nextLicense,
        },
        actor,
        actionLabel,
        details
      );

      const saved = await saveLicenseState(nextState, actor);
      const activeUsersCount = rbac.users.filter((u) => u.active).length;

      res.json({
        ok: true,
        currentLicense: saved.currentLicense,
        effectiveStatus: computeLicenseEffectiveStatus(saved.currentLicense),
        isLifetime: isLifetimeLicense(saved.currentLicense),
        daysRemaining: getLicenseDaysRemaining(saved.currentLicense.validUntil, saved.currentLicense.isLifetime),
        activeUsersCount,
        isSeatsFull: activeUsersCount >= saved.currentLicense.maxUsers,
      });
    } catch (error: any) {
      console.error('PUT /api/license/current failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la mise à jour de la licence.' });
    }
  });

  app.post('/api/license/activate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const cleanKey = String(req.body?.licenseKey || '').trim().toUpperCase();
      if (cleanKey.length < 6) {
        return res.status(400).json({ error: 'Veuillez saisir une clé de licence valide.' });
      }

      const [state, rbac] = await Promise.all([loadLicenseState(), loadRbacConfig()]);
      const matchIndex = state.issuedLicenses.findIndex((item) =>
        constantTimeCompareSecret(item.licenseKey.toUpperCase(), cleanKey)
      );

      if (matchIndex < 0) {
        return res.status(404).json({
          error: `Clé de licence « ${cleanKey} » introuvable. Vérifiez la saisie ou émettez la clé depuis le portail Licences Clients.`,
        });
      }

      const issued = state.issuedLicenses[matchIndex];
      const effIssued = getIssuedLicenseEffectiveStatus(issued);
      if (effIssued === 'REVOQUEE') {
        return res.status(403).json({
          error: `La clé de licence « ${cleanKey} » a été révoquée par l’éditeur.`,
        });
      }
      if (effIssued === 'UTILISEE') {
        return res.status(409).json({
          error: `La clé de licence « ${cleanKey} » a déjà été activée.`,
        });
      }
      if (effIssued === 'EXPIREE') {
        return res.status(400).json({
          error: `La clé de licence « ${cleanKey} » est déjà expirée.`,
        });
      }

      const actor = req.user?.name || req.user?.email || 'Administrateur';
      const nowIso = new Date().toISOString();

      const updatedIssued = [...state.issuedLicenses];
      updatedIssued[matchIndex] = {
        ...issued,
        status: 'UTILISEE',
        activatedAt: nowIso,
        activatedBy: actor,
      };

      const issuedIsLifetime = isLifetimeLicense(issued);
      const nextLicense = normalizeLicenseRecord(
        {
          ...state.currentLicense,
          licenseKey: issued.licenseKey,
          organizationName: issued.organizationName,
          planName: issued.planName,
          status: 'active',
          validFrom: issued.validFrom,
          isLifetime: issuedIsLifetime,
          validUntil: issuedIsLifetime ? LIFETIME_VALID_UNTIL : issued.validUntil,
          maxUsers: issued.maxUsers,
          maxSites: issued.maxSites,
          allowedModules: issued.allowedModules,
          priceUSD: issued.priceUSD,
          billingRef: `Clé activée : ${issued.licenseKey}`,
          contactPhone: issued.contactPhone || state.currentLicense.contactPhone,
          notes: issued.notes || state.currentLicense.notes,
          issuedAt: issued.createdAt,
          issuedBy: issued.createdBy,
          updatedAt: nowIso,
          updatedBy: actor,
        },
        state.currentLicense
      );

      const activatedValidityLabel = issuedIsLifetime
        ? 'Validité : À vie (illimitée)'
        : `Jusqu’au ${new Date(issued.validUntil).toLocaleDateString('fr-FR')}`;
      const nextState = appendLicenseHistory(
        {
          ...state,
          currentLicense: nextLicense,
          issuedLicenses: updatedIssued,
        },
        actor,
        `Activation de la clé ${issued.licenseKey}`,
        `${issued.organizationName} · ${issued.planName} · ${issued.allowedModules.length} modules · ${issued.maxUsers} utilisateurs max · ${activatedValidityLabel}`
      );

      const saved = await saveLicenseState(nextState, actor);
      const activeUsersCount = rbac.users.filter((u) => u.active).length;

      res.json({
        ok: true,
        currentLicense: saved.currentLicense,
        effectiveStatus: computeLicenseEffectiveStatus(saved.currentLicense),
        isLifetime: isLifetimeLicense(saved.currentLicense),
        daysRemaining: getLicenseDaysRemaining(saved.currentLicense.validUntil, saved.currentLicense.isLifetime),
        activeUsersCount,
        isSeatsFull: activeUsersCount >= saved.currentLicense.maxUsers,
        issuedLicenses: saved.issuedLicenses,
      });
    } catch (error: any) {
      console.error('POST /api/license/activate failed:', error);
      res.status(500).json({ error: error.message || "Erreur lors de l'activation de la licence." });
    }
  });

  app.post('/api/license/issued', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'saas_admin', 'create');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit d’émission de licence requis.' });
      }
      const body = req.body || {};
      const organizationName = String(body.organizationName || '').trim();
      if (!organizationName) {
        return res.status(400).json({ error: 'Le nom de l’organisation cliente est obligatoire.' });
      }

      const actor = req.user?.name || req.user?.email || 'Éditeur';
      const now = new Date();
      const isLifetime = body.isLifetime === true || isLifetimeLicense({ validUntil: body.validUntil });
      const validFrom =
        typeof body.validFrom === 'string' && !Number.isNaN(new Date(body.validFrom).getTime())
          ? body.validFrom
          : now.toISOString();
      const validUntil = isLifetime
        ? LIFETIME_VALID_UNTIL
        : typeof body.validUntil === 'string' && !Number.isNaN(new Date(body.validUntil).getTime())
        ? body.validUntil
        : addDaysIso(new Date(validFrom), 365);

      if (!isLifetime && new Date(validUntil).getTime() <= new Date(validFrom).getTime()) {
        return res.status(400).json({
          error: 'La date de fin doit être postérieure à la date de début.',
        });
      }

      const allowedModules = sanitizeAllowedModules(body.allowedModules);
      if (allowedModules.length === 0) {
        return res.status(400).json({ error: 'Sélectionnez au moins un module autorisé.' });
      }

      const state = await loadLicenseState();
      const newKey = generateServerLicenseKey();
      const record = normalizeIssuedLicense({
        id: `lic-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        licenseKey: newKey,
        organizationName,
        city: String(body.city || 'Kinshasa').trim(),
        contactName: String(body.contactName || '').trim(),
        contactPhone: String(body.contactPhone || '').trim(),
        planName: String(body.planName || (isLifetime ? 'Licence À Vie' : 'Licence Organisation')).trim(),
        allowedModules,
        maxUsers: Math.max(1, Math.min(10000, Math.floor(Number(body.maxUsers) || 5))),
        maxSites: Math.max(1, Math.min(1000, Math.floor(Number(body.maxSites) || 1))),
        validFrom,
        validUntil,
        isLifetime,
        priceUSD: Math.max(0, Number(body.priceUSD) || 0),
        status: 'ACTIVE',
        notes: String(body.notes || '').trim(),
        createdAt: now.toISOString(),
        createdBy: actor,
      }) as IssuedLicenseRecord;

      const issuedValidityDesc = isLifetime
        ? 'À vie (illimitée)'
        : `Jusqu’au ${new Date(validUntil).toLocaleDateString('fr-FR')}`;
      const nextState = appendLicenseHistory(
        {
          ...state,
          issuedLicenses: [record, ...state.issuedLicenses].slice(0, 500),
        },
        actor,
        `Émission clé licence ${newKey}`,
        `${organizationName} · ${record.allowedModules.length} modules · ${record.maxUsers} utilisateurs · ${issuedValidityDesc}`
      );

      const saved = await saveLicenseState(nextState, actor);
      res.json({ ok: true, issued: record, issuedLicenses: saved.issuedLicenses });
    } catch (error: any) {
      console.error('POST /api/license/issued failed:', error);
      res.status(500).json({ error: error.message || "Erreur lors de l'émission de la licence." });
    }
  });

  app.patch('/api/license/issued/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'saas_admin', 'edit');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé.' });
      }
      const targetId = String(req.params.id || '').trim();
      const state = await loadLicenseState();
      const idx = state.issuedLicenses.findIndex((i) => i.id === targetId);
      if (idx < 0) {
        return res.status(404).json({ error: 'Licence émise introuvable.' });
      }

      const existing = state.issuedLicenses[idx];
      const patch = req.body || {};
      const actor = req.user?.name || req.user?.email || 'Éditeur';

      const patchIsLifetime =
        typeof patch.isLifetime === 'boolean'
          ? patch.isLifetime
          : patch.validUntil !== undefined
          ? isLifetimeLicense({ validUntil: patch.validUntil })
          : Boolean(existing.isLifetime);

      const updated = normalizeIssuedLicense({
        ...existing,
        ...patch,
        id: existing.id,
        licenseKey: existing.licenseKey,
        isLifetime: patchIsLifetime,
        validUntil: patchIsLifetime
          ? LIFETIME_VALID_UNTIL
          : patch.validUntil ?? existing.validUntil,
        allowedModules: Array.isArray(patch.allowedModules)
          ? sanitizeAllowedModules(patch.allowedModules)
          : existing.allowedModules,
      }) as IssuedLicenseRecord;

      const nextIssued = [...state.issuedLicenses];
      nextIssued[idx] = updated;

      const patchValidityDesc = updated.isLifetime
        ? 'À vie (illimitée)'
        : `Fin : ${new Date(updated.validUntil).toLocaleDateString('fr-FR')}`;
      const nextState = appendLicenseHistory(
        { ...state, issuedLicenses: nextIssued },
        actor,
        `Modification licence ${existing.licenseKey}`,
        `${existing.organizationName} · Statut : ${updated.status} · ${updated.maxUsers} utilisateurs · ${patchValidityDesc}`
      );

      const saved = await saveLicenseState(nextState, actor);
      res.json({ ok: true, issued: updated, issuedLicenses: saved.issuedLicenses });
    } catch (error: any) {
      console.error('PATCH /api/license/issued/:id failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la mise à jour.' });
    }
  });

  app.delete('/api/license/issued/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'saas_admin', 'delete');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé.' });
      }
      const targetId = String(req.params.id || '').trim();
      const state = await loadLicenseState();
      const existing = state.issuedLicenses.find((i) => i.id === targetId);
      if (!existing) {
        return res.status(404).json({ error: 'Licence introuvable.' });
      }
      const actor = req.user?.name || req.user?.email || 'Éditeur';
      const nextState = appendLicenseHistory(
        {
          ...state,
          issuedLicenses: state.issuedLicenses.filter((i) => i.id !== targetId),
        },
        actor,
        `Suppression licence ${existing.licenseKey}`,
        `Organisation : ${existing.organizationName}`
      );
      const saved = await saveLicenseState(nextState, actor);
      res.json({ ok: true, issuedLicenses: saved.issuedLicenses });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur de suppression.' });
    }
  });

  // =========================================================================
  // Persistent Hybrid Site Sync, Offline Outbox Queue & Power-Cut Recovery
  // =========================================================================
  app.get('/api/sync/status', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [config, outbox] = await Promise.all([loadSiteSyncConfig(), loadSyncOutbox()]);
      const stats = computeQueueStats(outbox);
      const recentEvents = await getRecentSyncEventsFromPg().catch(() => []);
      res.json({
        ok: true,
        siteSyncConfig: config,
        runtimeState: memoryRuntimeState,
        queueStats: stats,
        queue: outbox.slice(0, 120),
        recentEvents,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Impossible de lire le statut de synchronisation.' });
    }
  });

  app.put('/api/sync/config', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'settings', 'edit');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit de configuration requis.' });
      }
      const current = await loadSiteSyncConfig();
      const body = req.body || {};
      const actor = req.user?.name || req.user?.email || 'Administrateur';
      const nextAllowlist = Array.isArray(body.authorizedGoogleEmails)
        ? sanitizeEmailList(body.authorizedGoogleEmails)
        : current.authorizedGoogleEmails;
      const next = await saveSiteSyncConfig(
        {
          ...current,
          hybridEnabled: body.hybridEnabled !== undefined ? Boolean(body.hybridEnabled) : current.hybridEnabled,
          siteId: body.siteId ?? current.siteId,
          siteName: body.siteName ?? current.siteName,
          deviceId: body.deviceId ?? current.deviceId,
          onlineSyncTarget: body.onlineSyncTarget ?? current.onlineSyncTarget,
          autoSyncIntervalSeconds: body.autoSyncIntervalSeconds ?? current.autoSyncIntervalSeconds,
          authorizedGoogleEmails: nextAllowlist,
          syncScopes: body.syncScopes ? { ...current.syncScopes, ...body.syncScopes } : current.syncScopes,
        },
        actor
      );
      res.json({ ok: true, siteSyncConfig: next });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors de la sauvegarde de la config sync.' });
    }
  });

  app.post('/api/sync/backup', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed =
        req.user?.authMode === 'firebase' ||
        req.user?.role === 'super_admin' ||
        req.user?.role === 'owner' ||
        (await callerHasPermission(req, 'settings', 'edit'));
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit administrateur requis.' });
      }
      const current = await loadSiteSyncConfig();
      const actor = req.user?.email || req.user?.name || 'Administrateur';
      const saved = await saveSiteSyncConfig(current, actor);
      await saveSyncOutbox(await loadSyncOutbox(), actor);
      res.json({ ok: true, siteSyncConfig: saved, backedUpAt: saved.lastBackupAt });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors de la sauvegarde PostgreSQL.' });
    }
  });

  app.post('/api/sync/pair-site', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed =
        req.user?.authMode === 'firebase' ||
        req.user?.role === 'super_admin' ||
        req.user?.role === 'owner' ||
        (await callerHasPermission(req, 'settings', 'edit'));
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé : droit administrateur requis pour appairer ce site.' });
      }
      const current = await loadSiteSyncConfig();
      const body = req.body || {};
      const nowIso = new Date().toISOString();
      const actor = req.user?.email || req.user?.name || 'Administrateur';
      const pairedEmail = String(body.pairedByEmail || req.user?.email || '').trim().toLowerCase();
      const pairedUid = String(body.pairedByUid || req.user?.uid || '').trim();

      if (pairedEmail && !isGoogleEmailAuthorized(pairedEmail, current)) {
        return res.status(403).json({
          error:
            "Ce compte Google n'est pas dans la liste des Admin / Architecte autorisés pour ce site.",
        });
      }

      const nextAllowlist = sanitizeEmailList([...current.authorizedGoogleEmails, pairedEmail]);

      const next = await saveSiteSyncConfig(
        {
          ...current,
          hybridEnabled: true,
          onlineSyncTarget:
            body.onlineSyncTarget === 'cloud_sql_postgres' ||
            body.onlineSyncTarget === 'both' ||
            body.onlineSyncTarget === 'firebase_intersite'
              ? body.onlineSyncTarget
              : current.onlineSyncTarget === 'none'
              ? 'firebase_intersite'
              : current.onlineSyncTarget,
          siteId: body.siteId || current.siteId,
          siteName: body.siteName || current.siteName,
          paired: true,
          pairedAt: nowIso,
          pairedByEmail: pairedEmail || current.pairedByEmail,
          pairedByUid: pairedUid || current.pairedByUid,
          authorizedGoogleEmails: nextAllowlist,
          cloudProjectId: body.cloudProjectId || current.cloudProjectId,
        },
        actor
      );

      const nextRuntime: ServerRuntimeState = {
        ...memoryRuntimeState,
        events: [
          {
            id: `evt-${Date.now()}`,
            timestamp: nowIso,
            type: 'SITE_PAIRED' as const,
            message: `Site « ${next.siteName} » (${next.siteId}) appairé au cloud via ${pairedEmail || 'Google'}. Configuration sauvegardée sur PostgreSQL.`,
            recoveredCount: 0,
          },
          ...(memoryRuntimeState.events || []),
        ].slice(0, 40),
      };
      await saveRuntimeState(nextRuntime);

      res.json({ ok: true, siteSyncConfig: next, runtimeState: nextRuntime });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de l'appairage du site." });
    }
  });

  app.post('/api/sync/unpair-site', requireAuth, async (req: AuthRequest, res) => {
    try {
      const allowed = await callerHasPermission(req, 'settings', 'edit');
      if (!allowed) {
        return res.status(403).json({ error: 'Accès refusé.' });
      }
      const current = await loadSiteSyncConfig();
      const actor = req.user?.email || req.user?.name || 'Administrateur';
      const next = await saveSiteSyncConfig(
        {
          ...current,
          paired: false,
          pairedAt: null,
          pairedByEmail: null,
          pairedByUid: null,
          // Keep authorizedGoogleEmails so unauthorized accounts remain blocked
        },
        actor
      );
      res.json({ ok: true, siteSyncConfig: next });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors du dégroupage du site.' });
    }
  });

  app.post('/api/sync/enqueue', requireAuth, async (req: AuthRequest, res) => {
    try {
      const itemsInput = Array.isArray(req.body?.items)
        ? req.body.items
        : req.body?.item
        ? [req.body.item]
        : [];
      if (itemsInput.length === 0) {
        return res.status(400).json({ error: 'Aucune opération à mettre en file.' });
      }

      const validOps = new Set<SyncOpType>(['SET', 'MERGE', 'PATCH', 'INCREMENT', 'DELETE', 'SETTINGS']);
      const current = await loadSyncOutbox();
      const byId = new Map<string, SyncQueueItem>(current.map((i) => [i.id, i]));
      const nowIso = new Date().toISOString();

      for (const raw of itemsInput) {
        if (!raw || !raw.id || !raw.siteId || !raw.collectionName || !raw.docId) continue;
        const opType = validOps.has(raw.opType) ? (raw.opType as SyncOpType) : 'MERGE';
        const existing = byId.get(String(raw.id));
        if (existing?.status === 'SYNCED') continue;
        byId.set(String(raw.id), {
          id: String(raw.id),
          siteId: String(raw.siteId),
          collectionName: String(raw.collectionName),
          docId: String(raw.docId),
          opType,
          payload: raw.payload && typeof raw.payload === 'object' ? raw.payload : {},
          status: raw.cloudSynced ? 'SYNCED' : 'PENDING',
          pgSynced: true,
          cloudSynced: Boolean(raw.cloudSynced),
          attempts: Number(raw.attempts) || existing?.attempts || 0,
          maxAttempts: Number(raw.maxAttempts) || 8,
          nextRetryAt: raw.nextRetryAt || null,
          lastError: raw.lastError || null,
          createdAt: raw.createdAt || existing?.createdAt || nowIso,
          updatedAt: nowIso,
          syncedAt: raw.cloudSynced ? nowIso : null,
          originDevice: raw.originDevice || memorySiteSyncConfig.deviceId,
        });
      }

      const nextList = await saveSyncOutbox(Array.from(byId.values()), req.user?.email || 'sync');
      res.json({ ok: true, queueStats: computeQueueStats(nextList) });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur d'enregistrement dans la file hors-ligne." });
    }
  });

  app.post('/api/sync/ack', requireAuth, async (req: AuthRequest, res) => {
    try {
      const syncedIds: string[] = Array.isArray(req.body?.syncedIds) ? req.body.syncedIds : [];
      const failedItems: Array<{ id: string; error: string }> = Array.isArray(req.body?.failed)
        ? req.body.failed
        : [];
      const nowIso = new Date().toISOString();

      const outbox = await loadSyncOutbox();
      const syncSet = new Set(syncedIds.map(String));
      const failMap = new Map(failedItems.map((f) => [String(f.id), String(f.error || 'Erreur réseau')]));

      const updated = outbox.map((item) => {
        if (syncSet.has(item.id)) {
          return {
            ...item,
            status: 'SYNCED' as const,
            pgSynced: true,
            cloudSynced: true,
            syncedAt: nowIso,
            updatedAt: nowIso,
            lastError: null,
            nextRetryAt: null,
          };
        }
        if (failMap.has(item.id)) {
          const attempts = (item.attempts || 0) + 1;
          const isFinal = attempts >= (item.maxAttempts || 8);
          return {
            ...item,
            status: isFinal ? ('FAILED' as const) : ('PENDING' as const),
            attempts,
            lastError: failMap.get(item.id) || 'Erreur réseau',
            nextRetryAt: isFinal ? null : new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
            updatedAt: nowIso,
          };
        }
        return item;
      });

      const savedOutbox = await saveSyncOutbox(updated, req.user?.email || 'sync');
      if (syncedIds.length > 0) {
        const cfg = await loadSiteSyncConfig();
        await saveSiteSyncConfig(
          {
            ...cfg,
            lastSyncAt: nowIso,
            lastSyncSummary: `${syncedIds.length} opération(s) synchronisée(s)`,
          },
          req.user?.email || 'sync'
        );
      }

      res.json({
        ok: true,
        queueStats: computeQueueStats(savedOutbox),
        lastSyncAt: syncedIds.length > 0 ? nowIso : memorySiteSyncConfig.lastSyncAt,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur d'acquittement synchro." });
    }
  });

  app.post('/api/sync/retry-failed', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const outbox = await loadSyncOutbox();
      const nowIso = new Date().toISOString();
      const next = outbox.map((item) =>
        item.status === 'FAILED'
          ? { ...item, status: 'PENDING' as const, attempts: 0, nextRetryAt: null, lastError: null, updatedAt: nowIso }
          : item
      );
      const saved = await saveSyncOutbox(next, 'manual-retry');
      res.json({ ok: true, queueStats: computeQueueStats(saved), queue: saved.slice(0, 120) });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors de la relance.' });
    }
  });

  app.post('/api/sync/prune-synced', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const outbox = await loadSyncOutbox();
      const kept = outbox.filter((item) => item.status !== 'SYNCED');
      const saved = await saveSyncOutbox(kept, 'prune');
      res.json({ ok: true, queueStats: computeQueueStats(saved), queue: saved.slice(0, 120) });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors du nettoyage.' });
    }
  });

  app.post('/api/sync/heartbeat', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const outbox = await loadSyncOutbox();
      res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        queueStats: computeQueueStats(outbox),
        uncleanShutdownRecovered: memoryRuntimeState.uncleanShutdownRecovered,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur heartbeat.' });
    }
  });

  // =========================================================================
  // Architecte-Only System Snapshots (État X), Restore & Factory Reset
  // =========================================================================
  interface SystemSnapshotMeta {
    id: string;
    label: string;
    note: string;
    kind: 'manual' | 'auto_before_restore' | 'auto_before_factory';
    createdAt: string;
    createdBy: string;
    counts: {
      erpRecords: number;
      users: number;
      roles: number;
      settingsKeys: number;
    };
  }

  const SNAPSHOT_INDEX_ID = 'system_snapshots_index';
  const SNAPSHOT_PREFIX = 'system_snapshot_';
  const SNAPSHOT_SETTINGS_KEYS = [
    'config',
    'rbac_config',
    'org_license',
    'site_sync_config',
    'sync_outbox_queue',
  ] as const;

  const isValidSnapshotId = (raw: string): boolean => /^[a-zA-Z0-9_-]{4,80}$/.test(raw);

  async function isCallerArchitect(req: AuthRequest): Promise<boolean> {
    if (!req.user) return false;
    if (req.user.authMode === 'firebase') {
      const cfg = await loadSiteSyncConfig();
      return isGoogleEmailAuthorized(req.user.email, cfg);
    }
    return req.user.role === 'super_admin' || req.user.role === 'owner';
  }

  async function loadSnapshotIndex(): Promise<SystemSnapshotMeta[]> {
    try {
      const rows = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.id, SNAPSHOT_INDEX_ID))
        .limit(1);
      const payload = rows[0]?.payload as { items?: SystemSnapshotMeta[] } | undefined;
      if (payload && Array.isArray(payload.items)) {
        return payload.items;
      }
    } catch {
      // ignore
    }
    return [];
  }

  async function saveSnapshotIndex(items: SystemSnapshotMeta[], updatedBy: string): Promise<void> {
    await db
      .insert(appSettings)
      .values({
        id: SNAPSHOT_INDEX_ID,
        payload: { items, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload: { items, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>,
          updatedBy,
          updatedAt: new Date(),
        },
      });
  }

  async function captureSystemSnapshot(
    label: string,
    note: string,
    createdBy: string,
    kind: SystemSnapshotMeta['kind'] = 'manual'
  ): Promise<SystemSnapshotMeta> {
    const nowIso = new Date().toISOString();
    const id = `snap_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const [records, settingsRows] = await Promise.all([
      db.select().from(erpRecords),
      db
        .select()
        .from(appSettings)
        .where(inArray(appSettings.id, [...SNAPSHOT_SETTINGS_KEYS])),
    ]);

    const settingsMap: Record<string, unknown> = {};
    for (const row of settingsRows) {
      settingsMap[row.id] = row.payload;
    }

    const rbacPayload = settingsMap.rbac_config as { users?: unknown[]; roles?: unknown[] } | undefined;
    const meta: SystemSnapshotMeta = {
      id,
      label: label.trim().slice(0, 100) || `État du ${new Date().toLocaleString('fr-FR')}`,
      note: note.trim().slice(0, 300),
      kind,
      createdAt: nowIso,
      createdBy,
      counts: {
        erpRecords: records.length,
        users: Array.isArray(rbacPayload?.users) ? rbacPayload.users.length : 0,
        roles: Array.isArray(rbacPayload?.roles) ? rbacPayload.roles.length : 0,
        settingsKeys: Object.keys(settingsMap).length,
      },
    };

    const payload = {
      schemaVersion: 1,
      meta,
      erpRecords: records.map((r) => ({
        siteKey: r.siteKey,
        collectionName: r.collectionName,
        docId: r.docId,
        payload: r.payload,
      })),
      settings: settingsMap,
    };

    await db.insert(appSettings).values({
      id: `${SNAPSHOT_PREFIX}${id}`,
      payload: payload as unknown as Record<string, unknown>,
      updatedBy: createdBy,
      updatedAt: new Date(),
    });

    const currentIndex = await loadSnapshotIndex();
    const nextIndex = [meta, ...currentIndex];
    const MAX_SNAPSHOTS = 15;
    if (nextIndex.length > MAX_SNAPSHOTS) {
      const removed = nextIndex.splice(MAX_SNAPSHOTS);
      for (const old of removed) {
        await db.delete(appSettings).where(eq(appSettings.id, `${SNAPSHOT_PREFIX}${old.id}`)).catch(() => {});
      }
    }
    await saveSnapshotIndex(nextIndex, createdBy);
    return meta;
  }

  app.get('/api/system/snapshots', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      const items = await loadSnapshotIndex();
      res.json({ ok: true, snapshots: items });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Impossible de charger les états sauvegardés.' });
    }
  });

  app.post('/api/system/snapshots', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      const label = String(req.body?.label || '').trim();
      if (!label || label.length < 2) {
        return res.status(400).json({ error: "Veuillez donner un nom à l'état de restauration." });
      }
      const note = String(req.body?.note || '').trim();
      const actor = req.user?.email || req.user?.name || 'Architecte';
      const meta = await captureSystemSnapshot(label, note, actor, 'manual');
      const items = await loadSnapshotIndex();
      res.json({ ok: true, snapshot: meta, snapshots: items });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de la capture de l'état." });
    }
  });

  app.delete('/api/system/snapshots/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      const snapId = String(req.params.id || '').trim();
      if (!isValidSnapshotId(snapId)) {
        return res.status(400).json({ error: "Identifiant d'état invalide." });
      }
      const actor = req.user?.email || req.user?.name || 'Architecte';
      await db.delete(appSettings).where(eq(appSettings.id, `${SNAPSHOT_PREFIX}${snapId}`));
      const nextIndex = (await loadSnapshotIndex()).filter((s) => s.id !== snapId);
      await saveSnapshotIndex(nextIndex, actor);
      res.json({ ok: true, snapshots: nextIndex });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Impossible de supprimer cet état." });
    }
  });

  app.post('/api/system/restore', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      const snapId = String(req.body?.snapshotId || '').trim();
      const confirmation = String(req.body?.confirmation || '').trim().toUpperCase();
      const includeRbacAndLicense = req.body?.includeRbacAndLicense !== false;
      const keepSyncPairing = req.body?.keepSyncPairing !== false;

      if (!isValidSnapshotId(snapId)) {
        return res.status(400).json({ error: "Identifiant d'état invalide." });
      }
      if (confirmation !== 'RESTAURER') {
        return res.status(400).json({ error: 'Confirmation requise : saisissez RESTAURER.' });
      }

      const rows = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.id, `${SNAPSHOT_PREFIX}${snapId}`))
        .limit(1);
      const snapshotPayload = rows[0]?.payload as {
        meta?: SystemSnapshotMeta;
        erpRecords?: Array<{
          siteKey: string;
          collectionName: string;
          docId: string;
          payload: Record<string, unknown>;
        }>;
        settings?: Record<string, unknown>;
      } | undefined;

      if (!snapshotPayload || !snapshotPayload.meta) {
        return res.status(404).json({ error: 'État de restauration introuvable.' });
      }

      const actor = req.user?.email || req.user?.name || 'Architecte';

      // Safety snapshot before overwriting live data
      const safetyMeta = await captureSystemSnapshot(
        `Sauvegarde auto avant restauration (${snapshotPayload.meta.label})`,
        'Créée automatiquement par le système avant restauration.',
        actor,
        'auto_before_restore'
      );

      // Restore erp_records cleanly
      await db.delete(erpRecords);
      const recordsToRestore = Array.isArray(snapshotPayload.erpRecords)
        ? snapshotPayload.erpRecords
        : [];
      const BATCH_SIZE = 100;
      for (let i = 0; i < recordsToRestore.length; i += BATCH_SIZE) {
        const chunk = recordsToRestore.slice(i, i + BATCH_SIZE).map((r) => ({
          siteKey: String(r.siteKey || 'site1'),
          collectionName: String(r.collectionName || 'general'),
          docId: String(r.docId),
          payload: (r.payload || {}) as Record<string, unknown>,
          updatedAt: new Date(),
        }));
        if (chunk.length > 0) {
          await db.insert(erpRecords).values(chunk).onConflictDoNothing();
        }
      }

      // Restore selected settings
      const settingsMap = snapshotPayload.settings || {};
      if (settingsMap.config && typeof settingsMap.config === 'object') {
        await saveErpSettingsToPg(settingsMap.config as Record<string, unknown>, actor);
      }
      if (includeRbacAndLicense) {
        if (settingsMap.rbac_config && typeof settingsMap.rbac_config === 'object') {
          await saveRbacConfig(normalizeRbacConfig(settingsMap.rbac_config), actor);
        }
        if (settingsMap.org_license && typeof settingsMap.org_license === 'object') {
          await saveLicenseState(normalizeLicenseState(settingsMap.org_license), actor);
        }
      }
      if (!keepSyncPairing && settingsMap.site_sync_config && typeof settingsMap.site_sync_config === 'object') {
        await saveSiteSyncConfig(normalizeSiteSyncConfig(settingsMap.site_sync_config), actor);
      }
      if (settingsMap.sync_outbox_queue && typeof settingsMap.sync_outbox_queue === 'object') {
        const qItems = (settingsMap.sync_outbox_queue as { items?: SyncQueueItem[] }).items;
        if (Array.isArray(qItems)) {
          await saveSyncOutbox(qItems, actor);
        }
      }

      await db.insert(auditLogs).values({
        siteKey: 'all',
        userId: actor,
        action: `RESTAURATION ÉTAT X : « ${snapshotPayload.meta.label} » (${recordsToRestore.length} enregistrements)`,
      }).catch(() => {});

      res.json({
        ok: true,
        restoredSnapshot: snapshotPayload.meta,
        safetySnapshot: safetyMeta,
        restoredRecordsCount: recordsToRestore.length,
        snapshots: await loadSnapshotIndex(),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de la restauration de l'état." });
    }
  });

  app.post('/api/system/factory-reset', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      const scope: 'data_only' | 'full_factory' =
        req.body?.scope === 'full_factory' ? 'full_factory' : 'data_only';
      const confirmation = String(req.body?.confirmation || '').trim().toUpperCase();
      const keepAdminAndPairing = req.body?.keepAdminAndPairing !== false;
      const preserveLegalRegisters = req.body?.preserveLegalRegisters !== false;
      const requiredPhrase = scope === 'full_factory' ? 'USINE' : 'REINITIALISER';

      if (confirmation !== requiredPhrase) {
        return res.status(400).json({
          error: `Confirmation invalide : saisissez exactement ${requiredPhrase}.`,
        });
      }

      const actor = req.user?.email || req.user?.name || 'Architecte';

      // Always take an automatic safety snapshot before factory wipe so the Architecte can recover
      const safetyMeta = await captureSystemSnapshot(
        scope === 'full_factory'
          ? 'Sauvegarde auto avant réinitialisation d’usine'
          : 'Sauvegarde auto avant remise à zéro des données',
        'Créée automatiquement par le système avant réinitialisation.',
        actor,
        'auto_before_factory'
      );

      // Clear operational data tables safely with Drizzle (preserving legal registers by default)
      const legalCols = Array.from(LEGAL_IMMUTABLE_COLLECTIONS);
      await Promise.all([
        preserveLegalRegisters
          ? db.delete(erpRecords).where(notInArray(erpRecords.collectionName, legalCols))
          : db.delete(erpRecords),
        db.delete(inventory),
        db.delete(lots),
        db.delete(sales),
        db.delete(credits),
        db.delete(patients),
        db.delete(prescriptions),
        db.delete(suppliers),
        db.delete(purchaseOrders),
        db.delete(syncEvents),
      ]);

      // Clear durable offline queue
      await saveSyncOutbox([], actor);

      let requiresRelogin = false;

      if (scope === 'full_factory') {
        await db.delete(sites);
        await db.delete(appSettings).where(eq(appSettings.id, 'config'));
        await saveRbacConfig(createDefaultRbacConfig(), actor);
        await saveLicenseState(createDefaultLicenseState(), actor);

        if (!keepAdminAndPairing) {
          await db.delete(appSettings).where(eq(appSettings.id, 'auth_credentials'));
          memoryCredentialsStore = { users: {} };
          await saveSiteSyncConfig(createDefaultSiteSyncConfig(), actor);
          requiresRelogin = true;
        }
      }

      await db.insert(auditLogs).values({
        siteKey: 'all',
        userId: actor,
        action:
          scope === 'full_factory'
            ? `RÉINITIALISATION USINE COMPLÈTE (Admin/Synchro conservés : ${keepAdminAndPairing ? 'Oui' : 'Non'})`
            : 'REMISE À ZÉRO DES DONNÉES OPÉRATIONNELLES',
      }).catch(() => {});

      res.json({
        ok: true,
        scope,
        keepAdminAndPairing,
        preserveLegalRegisters,
        requiresRelogin,
        safetySnapshot: safetyMeta,
        snapshots: await loadSnapshotIndex(),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de la réinitialisation système." });
    }
  });

  // Architecte-only downloadable external JSON backup (never exports raw password hashes or HMAC secrets)
  app.get('/api/system/export-backup', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      const [records, settingsRows, siteRows, snapshots] = await Promise.all([
        db.select().from(erpRecords),
        db
          .select()
          .from(appSettings)
          .where(inArray(appSettings.id, ['config', 'rbac_config', 'org_license', 'site_sync_config', 'sync_outbox_queue'])),
        db.select().from(sites),
        loadSnapshotIndex(),
      ]);

      const settingsMap: Record<string, unknown> = {};
      for (const row of settingsRows) {
        settingsMap[row.id] = row.payload;
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      const exportPayload = {
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        exportedBy: req.user?.email || req.user?.name || 'Architecte',
        service: 'SHEKINAH PHARMA ERP',
        securityNote: 'Les mots de passe et clés secrètes de session ne sont jamais inclus dans cet export.',
        counts: {
          erpRecords: records.length,
          sites: siteRows.length,
          settingsKeys: Object.keys(settingsMap).length,
          snapshots: snapshots.length,
        },
        sites: siteRows,
        settings: settingsMap,
        erpRecords: records.map((r) => ({
          siteKey: r.siteKey,
          collectionName: r.collectionName,
          docId: r.docId,
          payload: r.payload,
        })),
      };

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="shekinah-pharma-backup-${dateTag}.json"`
      );
      res.send(JSON.stringify(exportPayload, null, 2));
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de l'export de sauvegarde." });
    }
  });

  // Architecte-only external JSON backup integrity check & restore (never overwrites passwords or HMAC secrets)
  app.post('/api/system/import-backup', backupJsonParser, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }

      const dryRun = req.body?.dryRun === true;
      const preserveLegalRegisters = req.body?.preserveLegalRegisters !== false;
      const keepSyncPairing = req.body?.keepSyncPairing !== false;
      const includeRbacAndLicense = req.body?.includeRbacAndLicense !== false;
      const confirmation = String(req.body?.confirmation || '').trim().toUpperCase();
      const backup = req.body?.backup;

      if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
        return res.status(400).json({ error: 'Fichier de sauvegarde JSON invalide ou corrompu.' });
      }
      if (!Array.isArray(backup.erpRecords)) {
        return res.status(400).json({
          error: "Format de sauvegarde non reconnu : la liste des enregistrements ERP est absente.",
        });
      }

      const warnings: string[] = [];
      const seenKeys = new Set<string>();
      const validRecords: Array<{
        siteKey: string;
        collectionName: string;
        docId: string;
        payload: Record<string, unknown>;
      }> = [];
      let skippedInvalid = 0;

      for (const raw of backup.erpRecords) {
        if (!raw || typeof raw !== 'object' || !raw.docId || !raw.collectionName) {
          skippedInvalid += 1;
          continue;
        }
        const siteKey = String(raw.siteKey || 'site1').trim();
        const collectionName = String(raw.collectionName).trim();
        const docId = String(raw.docId).trim();
        if (!siteKey || !collectionName || !docId) {
          skippedInvalid += 1;
          continue;
        }
        const dedup = `${siteKey}::${collectionName}::${docId}`;
        if (seenKeys.has(dedup)) {
          continue;
        }
        seenKeys.add(dedup);
        const payload =
          raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload)
            ? (raw.payload as Record<string, unknown>)
            : {};
        validRecords.push({ siteKey, collectionName, docId, payload });
      }

      if (skippedInvalid > 0) {
        warnings.push(`${skippedInvalid} enregistrement(s) incomplet(s) seront ignoré(s).`);
      }

      const allowedSettingsKeys = ['config', 'rbac_config', 'org_license', 'site_sync_config', 'sync_outbox_queue'];
      const rawSettings =
        backup.settings && typeof backup.settings === 'object' && !Array.isArray(backup.settings)
          ? (backup.settings as Record<string, unknown>)
          : {};
      const presentSettingsKeys = allowedSettingsKeys.filter(
        (k) => rawSettings[k] && typeof rawSettings[k] === 'object'
      );

      const rawSites = Array.isArray(backup.sites) ? backup.sites : [];
      const validSites = rawSites
        .filter((s: any) => s && typeof s === 'object' && typeof s.siteKey === 'string' && s.siteKey.trim())
        .map((s: any) => ({
          siteKey: String(s.siteKey).trim(),
          code: String(s.code || s.siteKey).trim(),
          name: String(s.name || s.siteKey).trim(),
          city: s.city ? String(s.city) : null,
          address: s.address ? String(s.address) : null,
          manager: s.manager ? String(s.manager) : null,
          posCount: Number.isFinite(Number(s.posCount)) ? Math.max(1, Math.floor(Number(s.posCount))) : 1,
          isPrimary: Boolean(s.isPrimary),
          status: String(s.status || 'Actif'),
        }));

      const legalRecordsInBackup = validRecords.filter((r) =>
        LEGAL_IMMUTABLE_COLLECTIONS.has(r.collectionName.toLowerCase())
      ).length;

      if (backup.service && String(backup.service).indexOf('SHEKINAH') === -1) {
        warnings.push("L'en-tête du fichier ne correspond pas exactement à SHEKINAH PHARMA ERP.");
      }

      const integritySummary = {
        schemaVersion: Number(backup.schemaVersion) || 1,
        exportedAt: typeof backup.exportedAt === 'string' ? backup.exportedAt : null,
        exportedBy: typeof backup.exportedBy === 'string' ? backup.exportedBy : 'Inconnu',
        service: typeof backup.service === 'string' ? backup.service : 'SHEKINAH PHARMA ERP',
        validRecordsCount: validRecords.length,
        legalRecordsInBackup,
        skippedInvalidCount: skippedInvalid,
        sitesCount: validSites.length,
        settingsKeys: presentSettingsKeys,
        warnings,
      };

      if (dryRun) {
        return res.json({ ok: true, dryRun: true, integrity: integritySummary });
      }

      if (confirmation !== 'IMPORTER') {
        return res.status(400).json({ error: 'Confirmation requise : saisissez IMPORTER.' });
      }

      const actor = req.user?.email || req.user?.name || 'Architecte';

      // Safety snapshot before applying external backup
      const safetyMeta = await captureSystemSnapshot(
        'Sauvegarde auto avant import JSON externe',
        `Créée automatiquement avant import du fichier exporté le ${integritySummary.exportedAt || 'date inconnue'}.`,
        actor,
        'auto_before_restore'
      );

      const legalCols = Array.from(LEGAL_IMMUTABLE_COLLECTIONS);
      const recordsToInsert = preserveLegalRegisters
        ? validRecords.filter((r) => !LEGAL_IMMUTABLE_COLLECTIONS.has(r.collectionName.toLowerCase()))
        : validRecords;

      if (preserveLegalRegisters) {
        await db.delete(erpRecords).where(notInArray(erpRecords.collectionName, legalCols));
      } else {
        await db.delete(erpRecords);
      }

      const BATCH_SIZE = 100;
      for (let i = 0; i < recordsToInsert.length; i += BATCH_SIZE) {
        const chunk = recordsToInsert.slice(i, i + BATCH_SIZE).map((r) => ({
          siteKey: r.siteKey,
          collectionName: r.collectionName,
          docId: r.docId,
          payload: r.payload,
          updatedAt: new Date(),
        }));
        if (chunk.length > 0) {
          await db.insert(erpRecords).values(chunk).onConflictDoNothing();
        }
      }

      // Restore sites table safely (upsert)
      for (const s of validSites) {
        await db
          .insert(sites)
          .values({
            ...s,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: sites.siteKey,
            set: {
              code: s.code,
              name: s.name,
              city: s.city,
              address: s.address,
              manager: s.manager,
              posCount: s.posCount,
              isPrimary: s.isPrimary,
              status: s.status,
              updatedAt: new Date(),
            },
          });
      }

      // Restore allowed settings (never auth_credentials or local_auth_secret)
      if (rawSettings.config && typeof rawSettings.config === 'object') {
        await saveErpSettingsToPg(rawSettings.config as Record<string, unknown>, actor);
      }
      if (includeRbacAndLicense) {
        if (rawSettings.rbac_config && typeof rawSettings.rbac_config === 'object') {
          await saveRbacConfig(normalizeRbacConfig(rawSettings.rbac_config), actor);
        }
        if (rawSettings.org_license && typeof rawSettings.org_license === 'object') {
          await saveLicenseState(normalizeLicenseState(rawSettings.org_license), actor);
        }
      }
      if (!keepSyncPairing && rawSettings.site_sync_config && typeof rawSettings.site_sync_config === 'object') {
        await saveSiteSyncConfig(normalizeSiteSyncConfig(rawSettings.site_sync_config), actor);
      }
      if (rawSettings.sync_outbox_queue && typeof rawSettings.sync_outbox_queue === 'object') {
        const qRaw = rawSettings.sync_outbox_queue as { items?: unknown } | unknown[];
        const qItems = Array.isArray(qRaw)
          ? qRaw
          : Array.isArray(qRaw.items)
          ? qRaw.items
          : null;
        if (qItems) {
          const validQueue = qItems.filter(
            (item): item is SyncQueueItem => Boolean(item && typeof item === 'object' && 'id' in item)
          );
          await saveSyncOutbox(validQueue, actor);
        }
      }

      res.json({
        ok: true,
        dryRun: false,
        safetySnapshot: safetyMeta,
        restoredRecordsCount: recordsToInsert.length,
        restoredSitesCount: validSites.length,
        preserveLegalRegisters,
        integrity: integritySummary,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Erreur lors de l'import de la sauvegarde." });
    }
  });

  // Architecte-only live production readiness checklist
  app.get('/api/system/readiness', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!(await isCallerArchitect(req))) {
        return res.status(403).json({ error: "Accès réservé exclusivement à l'Architecte système." });
      }
      let dbConnected = false;
      let erpRecordsCount = 0;
      let legalRecordsCount = 0;
      try {
        const pool = createPool();
        await pool.query('SELECT 1');
        dbConnected = true;
        const [allRecs, legalRecs] = await Promise.all([
          db.select({ id: erpRecords.id }).from(erpRecords),
          db
            .select({ id: erpRecords.id })
            .from(erpRecords)
            .where(inArray(erpRecords.collectionName, Array.from(LEGAL_IMMUTABLE_COLLECTIONS))),
        ]);
        erpRecordsCount = allRecs.length;
        legalRecordsCount = legalRecs.length;
      } catch {
        dbConnected = false;
      }

      const [syncCfg, outbox, snapshots, rbac] = await Promise.all([
        loadSiteSyncConfig(),
        loadSyncOutbox(),
        loadSnapshotIndex(),
        loadRbacConfig(),
      ]);

      const secretSource = getSigningSecretSource();
      res.json({
        ok: true,
        checkedAt: new Date().toISOString(),
        checks: {
          databaseConnected: dbConnected,
          signingSecretPersistent: secretSource !== 'ephemeral',
          signingSecretSource: secretSource,
          envAdminPasscodeSet: getEnvAdminPasscode().length > 0,
          rateLimitingActive: true,
          legalRegistersImmutable: true,
          sitePaired: syncCfg.paired,
          authorizedGoogleEmailsCount: syncCfg.authorizedGoogleEmails.length,
          lastBackupAt: syncCfg.lastBackupAt,
          snapshotsCount: snapshots.length,
          dataGrantsCount: rbac.dataGrants?.length || 0,
          erpRecordsCount,
          legalRecordsCount,
          offlineQueueStats: computeQueueStats(outbox),
          powerRecoveryCount: memoryRuntimeState.recoveryCount || 0,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur lors du diagnostic de production.' });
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

  // PostgreSQL Generic Site Collection CRUD endpoints (with per-user data isolation & delegation checks)
  app.get('/api/db/sites/:siteKey/:collection', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection } = req.params;
      const items = await listErpRecords(siteKey, collection);
      if (!isScopedCollection(collection)) {
        return res.json({ ok: true, items });
      }
      const rbac = await loadRbacConfig();
      const caller = buildCallerScopeIdentity(req, rbac);
      if (caller.isAdmin) {
        return res.json({ ok: true, items });
      }
      const scopedItems = items.filter((item) =>
        callerHasDataAccessToRecord(item as Record<string, any>, collection, caller, rbac)
      );
      res.json({ ok: true, items: scopedItems });
    } catch (error: any) {
      console.error('GET /api/db/sites/:siteKey/:collection failed:', error);
      res.status(500).json({ error: error.message || 'Failed to list records from PostgreSQL' });
    }
  });

  app.post('/api/db/sites/:siteKey/:collection', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { siteKey, collection } = req.params;
      const rawPayload = (req.body || {}) as Record<string, unknown>;
      const rbac = await loadRbacConfig();
      const caller = buildCallerScopeIdentity(req, rbac);
      const payload = isScopedCollection(collection)
        ? stampOwnershipOnPayload(rawPayload, caller, null)
        : rawPayload;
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
      const rawPayload = (req.body || {}) as Record<string, unknown>;
      let payload = rawPayload;
      const colLower = collection.trim().toLowerCase();

      if (isScopedCollection(collection) || LEGAL_IMMUTABLE_COLLECTIONS.has(colLower)) {
        const rbac = await loadRbacConfig();
        const caller = buildCallerScopeIdentity(req, rbac);
        const existing = await getErpRecord(siteKey, collection, docId);
        if (existing && LEGAL_IMMUTABLE_COLLECTIONS.has(colLower) && !caller.isAdmin) {
          return res.status(403).json({
            error: "Registre légal inaltérable : les entrées d'audit et stupéfiants ne peuvent pas être modifiées.",
          });
        }
        if (existing && !caller.isAdmin && !callerHasDataAccessToRecord(existing, collection, caller, rbac)) {
          return res.status(403).json({
            error: "Accès refusé : cette donnée appartient à un autre compte ou rôle.",
          });
        }
        payload = stampOwnershipOnPayload(rawPayload, caller, existing || null);
      }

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
      const rawPatch = (req.body || {}) as Record<string, unknown>;
      let patch = rawPatch;
      const colLower = collection.trim().toLowerCase();

      if (isScopedCollection(collection) || LEGAL_IMMUTABLE_COLLECTIONS.has(colLower)) {
        const rbac = await loadRbacConfig();
        const caller = buildCallerScopeIdentity(req, rbac);
        const existing = await getErpRecord(siteKey, collection, docId);
        if (existing && LEGAL_IMMUTABLE_COLLECTIONS.has(colLower)) {
          return res.status(403).json({
            error: "Registre légal inaltérable : les entrées d'audit et stupéfiants ne peuvent pas être modifiées.",
          });
        }
        if (existing && !caller.isAdmin && !callerHasDataAccessToRecord(existing, collection, caller, rbac)) {
          return res.status(403).json({
            error: "Accès refusé : vous n'avez pas l'autorisation de modifier cette donnée.",
          });
        }
        patch = stampOwnershipOnPayload(rawPatch, caller, existing || null);
      }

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
      if (isScopedCollection(collection)) {
        const rbac = await loadRbacConfig();
        const caller = buildCallerScopeIdentity(req, rbac);
        const existing = await getErpRecord(siteKey, collection, docId);
        if (existing && !caller.isAdmin && !callerHasDataAccessToRecord(existing, collection, caller, rbac)) {
          return res.status(403).json({
            error: "Accès refusé : cette donnée appartient à un autre compte ou rôle.",
          });
        }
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
      const colLower = collection.trim().toLowerCase();
      if (LEGAL_IMMUTABLE_COLLECTIONS.has(colLower)) {
        return res.status(403).json({
          error: "Suppression interdite : les registres légaux (audit et stupéfiants) sont inaltérables.",
        });
      }
      if (isScopedCollection(collection)) {
        const rbac = await loadRbacConfig();
        const caller = buildCallerScopeIdentity(req, rbac);
        const existing = await getErpRecord(siteKey, collection, docId);
        if (existing && !caller.isAdmin && !callerHasDataAccessToRecord(existing, collection, caller, rbac)) {
          return res.status(403).json({
            error: "Accès refusé : vous ne pouvez pas supprimer la donnée d'un autre compte ou rôle.",
          });
        }
      }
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

  // Recover any interrupted sync operations and detect power outage before accepting traffic
  await initializeBootAndPowerRecovery();

  const heartbeatInterval = setInterval(() => {
    saveRuntimeState({
      ...memoryRuntimeState,
      lastHeartbeatAt: new Date().toISOString(),
      cleanShutdown: false,
    }).catch(() => {});
  }, 30_000);
  heartbeatInterval.unref?.();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `SHEKINAH PHARMA ERP server listening on port ${PORT} (${process.env.NODE_ENV || 'development'}) · recovery=${memoryRuntimeState.uncleanShutdownRecovered}`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down SHEKINAH PHARMA server gracefully...`);
    clearInterval(heartbeatInterval);
    saveRuntimeState({
      ...memoryRuntimeState,
      cleanShutdown: true,
      shutdownAt: new Date().toISOString(),
      lastHeartbeatAt: new Date().toISOString(),
    }).finally(() => {
      server.close(async () => {
        try {
          await createPool().end();
        } catch {
          // ignore pool close errors on shutdown
        }
        process.exit(0);
      });
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();
