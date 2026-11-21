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

const ROLE_META: Record<
  string,
  { uid: string; email: string; displayName: string; siteId: string; siteName: string }
> = {
  super_admin: {
    uid: 'USR-ADMIN-01',
    email: 'admin@shekinah-pharma.cd',
    displayName: 'Architecte Système',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
  },
  pharmacist: {
    uid: 'USR-PHARM-01',
    email: 'pharmacien.titulaire@shekinah-pharma.cd',
    displayName: 'Dr. Ilunga Mwamba',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
  },
  cashier: {
    uid: 'USR-CASH-01',
    email: 'caisse.jour@shekinah-pharma.cd',
    displayName: 'Aline Kabila',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
  },
  stock_manager: {
    uid: 'USR-STOCK-01',
    email: 'logistique@shekinah-pharma.cd',
    displayName: 'Marc Tshisekedi',
    siteId: 'site1',
    siteName: 'Dépôt Central Lubumbashi',
  },
  accountant: {
    uid: 'USR-ACCT-01',
    email: 'finance@shekinah-pharma.cd',
    displayName: 'Claire Mutombo',
    siteId: 'site1',
    siteName: 'Direction Financière',
  },
};

const VALID_SITE_OR_COLLECTION_RE = /^[a-zA-Z0-9_-]{1,128}$/;

let memoryCredentialsStore: AuthCredentialsStore = { users: {} };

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

function getEnvAdminPasscode(): string {
  return String(process.env.ERP_ADMIN_PASSCODE || '').trim();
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

  // One-time atomic first-run admin setup (locks immediately once claimed or when env passcode is set)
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

      const meta = ROLE_META.super_admin;
      const resolvedName = String(displayName || meta.displayName).trim() || meta.displayName;
      const passwordHash = hashPasswordScrypt(cleanPass);

      const nextStore: AuthCredentialsStore = {
        users: {
          ...store.users,
          admin: {
            username: 'admin',
            passwordHash,
            role: 'super_admin',
            displayName: resolvedName,
            email: meta.email,
            siteId: meta.siteId,
            siteName: meta.siteName,
            updatedAt: new Date().toISOString(),
          },
        },
      };

      await saveCredentialsStore(nextStore, 'bootstrap');

      const resolvedUid = 'LOCAL-admin-super_admin';
      try {
        await getOrCreateUser(resolvedUid, meta.email, resolvedName);
      } catch {
        // Non-blocking in offline mode
      }

      const token = signLocalSessionToken({
        uid: resolvedUid,
        email: meta.email,
        name: resolvedName,
        role: 'super_admin',
        authMode: 'local',
      });

      res.json({
        ok: true,
        token,
        user: {
          uid: resolvedUid,
          email: meta.email,
          displayName: resolvedName,
          role: 'super_admin',
          siteId: meta.siteId,
          siteName: meta.siteName,
          authMode: 'local',
        },
      });
    } catch (error: any) {
      console.error('POST /api/auth/bootstrap-admin failed:', error);
      res.status(500).json({ error: error.message || "Erreur lors de l'initialisation admin." });
    }
  });

  // Server-verified workstation login (no client-side secrets, no unauthenticated bypass)
  app.post('/api/auth/local-login', async (req, res) => {
    try {
      const { username, password, role = 'super_admin', displayName, siteId, siteName, email } =
        req.body || {};
      const cleanUser = String(username || '').trim();
      const userKey = cleanUser.toLowerCase();
      const cleanPass = String(password || '').trim();

      if (cleanUser.length < 2 || cleanPass.length < 4) {
        return res.status(400).json({ error: 'Identifiant ou mot de passe invalide.' });
      }

      const envPasscode = getEnvAdminPasscode();
      const store = await loadCredentialsStore();
      const storedRecord = store.users?.[userKey];

      let authenticated = false;
      let effectiveRole = String(role || 'super_admin');

      if (userKey === 'admin' && envPasscode.length > 0) {
        authenticated = constantTimeCompareSecret(cleanPass, envPasscode);
      } else if (storedRecord?.passwordHash) {
        authenticated = verifyPasswordScrypt(cleanPass, storedRecord.passwordHash);
        if (storedRecord.role && ROLE_META[storedRecord.role]) {
          effectiveRole = storedRecord.role;
        }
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

      const meta = ROLE_META[effectiveRole] || ROLE_META.super_admin;
      const resolvedUid = `LOCAL-${userKey.replace(/[^a-z0-9_-]/g, '_')}-${effectiveRole}`;
      const resolvedEmail = email || storedRecord?.email || meta.email;
      const resolvedName =
        displayName ||
        storedRecord?.displayName ||
        (userKey === 'admin' ? meta.displayName : cleanUser);

      try {
        await getOrCreateUser(resolvedUid, resolvedEmail, resolvedName);
      } catch (dbErr) {
        console.warn('Local login user upsert skipped (offline/initializing):', dbErr);
      }

      const token = signLocalSessionToken({
        uid: resolvedUid,
        email: resolvedEmail,
        name: resolvedName,
        role: effectiveRole,
        authMode: 'local',
      });

      res.json({
        ok: true,
        token,
        user: {
          uid: resolvedUid,
          email: resolvedEmail,
          displayName: resolvedName,
          role: effectiveRole,
          siteId: siteId || storedRecord?.siteId || meta.siteId,
          siteName: siteName || storedRecord?.siteName || meta.siteName,
          authMode: 'local',
        },
      });
    } catch (error: any) {
      console.error('POST /api/auth/local-login failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la connexion locale' });
    }
  });

  // Authenticated role switch for an active local session
  app.post('/api/auth/switch-role', requireAuth, async (req: AuthRequest, res) => {
    try {
      const requestedRole = String(req.body?.role || 'super_admin');
      if (!ROLE_META[requestedRole]) {
        return res.status(400).json({ error: 'Rôle cible invalide.' });
      }
      if (req.user?.authMode !== 'local') {
        return res.status(400).json({ error: 'Opération réservée aux sessions locales.' });
      }
      const meta = ROLE_META[requestedRole];
      const token = signLocalSessionToken({
        uid: req.user.uid,
        email: req.user.email || meta.email,
        name: req.user.name || meta.displayName,
        role: requestedRole,
        authMode: 'local',
      });
      res.json({ ok: true, token, role: requestedRole });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erreur de changement de rôle' });
    }
  });

  // Authenticated admin endpoint to provision/update collaborator credentials (hashed with scrypt)
  app.post('/api/auth/provision-user', requireAuth, async (req: AuthRequest, res) => {
    try {
      const callerRole = req.user?.role;
      const isPrivileged =
        req.user?.authMode === 'firebase' ||
        callerRole === 'super_admin' ||
        callerRole === 'owner';
      if (!isPrivileged) {
        return res.status(403).json({
          error: 'Seul le Super Admin peut définir ou modifier les accès utilisateurs.',
        });
      }

      const { username, password, role = 'cashier', displayName, siteName } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      const cleanPass = String(password || '').trim();
      if (cleanUser.length < 2 || cleanPass.length < 4) {
        return res.status(400).json({
          error: 'Identifiant (>= 2 car.) et code/mot de passe (>= 4 car.) requis.',
        });
      }

      const roleMap: Record<string, string> = {
        'Super Admin': 'super_admin',
        'Pharmacien Titulaire': 'pharmacist',
        'Caissier Comptoir': 'cashier',
        'Gestionnaire Stock': 'stock_manager',
        Comptable: 'accountant',
      };
      const resolvedRole = ROLE_META[role] ? role : roleMap[role] || 'cashier';
      const meta = ROLE_META[resolvedRole] || ROLE_META.cashier;

      const store = await loadCredentialsStore();
      const nextStore: AuthCredentialsStore = {
        users: {
          ...store.users,
          [cleanUser]: {
            username: cleanUser,
            passwordHash: hashPasswordScrypt(cleanPass),
            role: resolvedRole,
            displayName: String(displayName || cleanUser).trim(),
            email: meta.email,
            siteId: meta.siteId,
            siteName: String(siteName || meta.siteName).trim(),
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

  // Return JSON 404 for unknown API endpoints instead of falling through to SPA HTML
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
