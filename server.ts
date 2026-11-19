import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import {
  requireAuth,
  signLocalSessionToken,
  type AuthRequest,
} from './src/middleware/auth.ts';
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

const DEFAULT_LOCAL_PASSWORDS: Record<string, string> = {
  admin: 'Admin@2026',
  'dr.mwamba': 'Pharm@2026',
  caisse1: 'Caisse@2026',
};

const ROLE_META: Record<string, { uid: string; email: string; displayName: string; siteId: string; siteName: string }> = {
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

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '4mb' }));

  // Local workstation authentication (PostgreSQL / SQLite local-first without mandatory Firebase login)
  app.post('/api/auth/local-login', async (req, res) => {
    try {
      const { username, password, role = 'super_admin', displayName, siteId, siteName, email } = req.body || {};
      const cleanUser = String(username || '').trim();
      const cleanPass = String(password || '').trim();

      if (cleanUser.length < 2 || cleanPass.length < 4) {
        return res.status(400).json({ error: 'Identifiant ou mot de passe invalide.' });
      }

      const expectedDefault = DEFAULT_LOCAL_PASSWORDS[cleanUser.toLowerCase()];
      if (expectedDefault && cleanPass !== expectedDefault && cleanPass !== '__SESSION_REFRESH__') {
        return res.status(401).json({
          error: `Mot de passe incorrect pour "${cleanUser}".`,
        });
      }

      const meta = ROLE_META[role] || ROLE_META.super_admin;
      const resolvedUid = `LOCAL-${cleanUser.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}-${role}`;
      const resolvedEmail = email || meta.email;
      const resolvedName = displayName || (cleanUser.toLowerCase() === 'admin' ? meta.displayName : cleanUser);

      try {
        await getOrCreateUser(resolvedUid, resolvedEmail, resolvedName);
      } catch (dbErr) {
        console.warn('Local login user upsert skipped (offline/initializing):', dbErr);
      }

      const token = signLocalSessionToken({
        uid: resolvedUid,
        email: resolvedEmail,
        name: resolvedName,
        role,
        authMode: 'local',
      });

      res.json({
        ok: true,
        token,
        user: {
          uid: resolvedUid,
          email: resolvedEmail,
          displayName: resolvedName,
          role,
          siteId: siteId || meta.siteId,
          siteName: siteName || meta.siteName,
          authMode: 'local',
        },
      });
    } catch (error: any) {
      console.error('POST /api/auth/local-login failed:', error);
      res.status(500).json({ error: error.message || 'Erreur lors de la connexion locale' });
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
        typeof payload.id === 'string' && payload.id.trim()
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
      const { siteKey = 'site1', collectionName = 'inventory', recordId = 'batch', direction = 'PG_TO_FIREBASE' } = req.body || {};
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
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SHEKINAH PHARMA ERP server listening on port ${PORT}`);
  });
}

startServer();
