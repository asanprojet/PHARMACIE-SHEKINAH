import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { deleteDoc, doc, increment, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import firebaseConfig from '../firebase-applet-config.json';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { getBackendAuthToken } from './lib/erpDb';
import {
  computeQueueStats,
  createDefaultSiteSyncConfig,
  normalizeSiteSyncConfig,
  type ServerRuntimeState,
  type SiteSyncConfig,
  type SyncQueueItem,
  type SyncQueueStats,
} from './lib/syncTypes';
import {
  getReadyPendingOps,
  listSyncOps,
  markOpAttemptFailed,
  markOpsSyncing,
  mergeServerOutboxOps,
  pruneSyncedOps,
  resetStuckSyncingOps,
  retryAllFailedOps,
  subscribeSyncQueue,
  updateOpProgress,
} from './lib/syncQueue';

interface SyncContextValue {
  syncConfig: SiteSyncConfig;
  runtimeState: ServerRuntimeState | null;
  queueItems: SyncQueueItem[];
  queueStats: SyncQueueStats;
  isOnline: boolean;
  isGoogleSessionActive: boolean;
  isFlushing: boolean;
  lastFlushError: string | null;
  refreshSyncStatus: () => Promise<void>;
  updateSyncConfig: (patch: Partial<SiteSyncConfig>) => Promise<void>;
  pairSiteWithGoogle: (siteId?: string, siteName?: string) => Promise<void>;
  unpairSite: () => Promise<void>;
  triggerBackupNow: () => Promise<void>;
  flushQueueNow: (showFeedback?: boolean) => Promise<number>;
  retryFailedNow: () => Promise<void>;
  pruneSyncedNow: () => Promise<void>;
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined);

const EMPTY_STATS: SyncQueueStats = {
  pending: 0,
  syncing: 0,
  failed: 0,
  synced: 0,
  pgPending: 0,
  cloudPending: 0,
  total: 0,
};

const SYNC_CFG_CACHE_KEY = 'shekinah_site_sync_config_v1';

function readCachedSyncConfig(): SiteSyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CFG_CACHE_KEY);
    if (raw) return normalizeSiteSyncConfig(JSON.parse(raw));
  } catch {
    // ignore
  }
  return createDefaultSiteSyncConfig();
}

function writeCachedSyncConfig(cfg: SiteSyncConfig) {
  try {
    localStorage.setItem(SYNC_CFG_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const { authReady, currentUser, firebaseUser, disconnectSiteGoogleSession } = useAuth();
  const { showToast } = useToast();

  const [syncConfig, setSyncConfig] = useState<SiteSyncConfig>(() => readCachedSyncConfig());
  const [runtimeState, setRuntimeState] = useState<ServerRuntimeState | null>(null);
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  const [queueStats, setQueueStats] = useState<SyncQueueStats>(EMPTY_STATS);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isFlushing, setIsFlushing] = useState(false);
  const [lastFlushError, setLastFlushError] = useState<string | null>(null);

  const flushingRef = useRef(false);
  const recoveryNotifiedRef = useRef(false);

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

  const reloadLocalQueue = useCallback(async () => {
    const items = await listSyncOps();
    // Show pending/syncing/failed first, then latest synced
    const sorted = [...items].sort((a, b) => {
      const aDone = a.status === 'SYNCED' ? 1 : 0;
      const bDone = b.status === 'SYNCED' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    setQueueItems(sorted.slice(0, 120));
    setQueueStats(computeQueueStats(items));
  }, []);

  // Subscribe to IndexedDB queue changes (including cross-tab BroadcastChannel)
  useEffect(() => {
    reloadLocalQueue();
    const unsub = subscribeSyncQueue(() => {
      reloadLocalQueue();
    });
    return unsub;
  }, [reloadLocalQueue]);

  // Listen to browser network connectivity changes
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showToast('Connexion réseau rétablie : resynchronisation automatique en cours...', 'info');
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast(
        'Connexion perdue : vos opérations sont enregistrées dans la file d’attente hors-ligne.',
        'info'
      );
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [showToast]);

  const refreshSyncStatus = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await authFetch('/api/sync/status');
      if (res?.siteSyncConfig) {
        const norm = normalizeSiteSyncConfig(res.siteSyncConfig);
        setSyncConfig(norm);
        writeCachedSyncConfig(norm);
      }
      if (res?.runtimeState) {
        const rt = res.runtimeState as ServerRuntimeState;
        setRuntimeState(rt);
        if (rt.uncleanShutdownRecovered && !recoveryNotifiedRef.current) {
          recoveryNotifiedRef.current = true;
          showToast(
            'Reprise automatique après coupure détectée : configuration hybride et file hors-ligne restaurées.',
            'info'
          );
        }
      }
      if (Array.isArray(res?.queue)) {
        await mergeServerOutboxOps(res.queue);
      }
      await reloadLocalQueue();
    } catch {
      // Server temporarily unreachable — keep local cache & queue running
    }
  }, [authFetch, currentUser, reloadLocalQueue, showToast]);

  // Push a single queued op to PostgreSQL backend if not yet persisted there
  const pushOpToPg = useCallback(
    async (op: SyncQueueItem): Promise<void> => {
      if (op.opType === 'SETTINGS') {
        await authFetch('/api/db/settings', {
          method: 'PUT',
          body: JSON.stringify(op.payload),
        });
        return;
      }
      const base = `/api/db/sites/${encodeURIComponent(op.siteId)}/${encodeURIComponent(op.collectionName)}/${encodeURIComponent(op.docId)}`;
      if (op.opType === 'DELETE') {
        await authFetch(base, { method: 'DELETE' });
      } else if (op.opType === 'PATCH') {
        await authFetch(base, { method: 'PATCH', body: JSON.stringify(op.payload) });
      } else if (op.opType === 'INCREMENT') {
        await authFetch(`${base}/increment`, {
          method: 'POST',
          body: JSON.stringify({
            field: op.payload.field,
            delta: Number(op.payload.delta) || 0,
          }),
        });
      } else {
        await authFetch(`${base}${op.opType === 'MERGE' ? '?merge=true' : ''}`, {
          method: 'PUT',
          body: JSON.stringify(op.payload),
        });
      }
    },
    [authFetch]
  );

  // Push a single queued op to Firebase Firestore for inter-site replication
  const pushOpToCloud = useCallback(async (op: SyncQueueItem): Promise<void> => {
    if (!auth.currentUser) {
      throw new Error('Session Google requise pour pousser vers le cloud inter-sites.');
    }
    if (op.opType === 'SETTINGS') {
      await setDoc(doc(db, 'settings', 'config'), op.payload, { merge: true });
      return;
    }
    const ref = doc(db, 'sites', op.siteId, op.collectionName, op.docId);
    if (op.opType === 'DELETE') {
      await deleteDoc(ref);
      return;
    }
    if (op.opType === 'INCREMENT') {
      await updateDoc(ref, {
        [String(op.payload.field)]: increment(Number(op.payload.delta) || 0),
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    const clean = { ...op.payload };
    delete clean.id;
    await setDoc(ref, clean, { merge: op.opType !== 'SET' });
  }, []);

  const flushQueueNow = useCallback(
    async (showFeedback = false): Promise<number> => {
      if (flushingRef.current) return 0;
      if (!navigator.onLine) {
        if (showFeedback) {
          showToast('Hors-ligne : la synchronisation reprendra dès le retour du réseau.', 'info');
        }
        return 0;
      }

      const readyOps = await getReadyPendingOps(25);
      if (readyOps.length === 0) {
        if (showFeedback) {
          showToast('Toutes les opérations sont déjà synchronisées.', 'success');
        }
        return 0;
      }

      flushingRef.current = true;
      setIsFlushing(true);
      setLastFlushError(null);

      let syncedCount = 0;
      const ackSyncedIds: string[] = [];
      const ackFailed: Array<{ id: string; error: string }> = [];

      try {
        await markOpsSyncing(readyOps.map((o) => o.id));

        for (const op of readyOps) {
          let pgSynced = op.pgSynced;
          let cloudSynced = op.cloudSynced;
          let opError: string | null = null;

          // Step A: replay to local PostgreSQL server if it was unreachable/restarting
          if (!pgSynced) {
            try {
              await pushOpToPg(op);
              pgSynced = true;
              await updateOpProgress(op.id, { pgSynced: true });
            } catch (err: any) {
              opError = err?.message || 'Serveur PostgreSQL indisponible';
            }
          }

          // Step B: replay to Firebase Firestore cloud if inter-site sync pending
          if (!cloudSynced) {
            if (auth.currentUser) {
              try {
                await pushOpToCloud(op);
                cloudSynced = true;
                await updateOpProgress(op.id, { cloudSynced: true });
              } catch (err: any) {
                opError = err?.message || 'Erreur réseau Firestore';
              }
            } else {
              // Keep safely queued in IndexedDB & PostgreSQL until the site's Google session is active
              await updateOpProgress(op.id, {
                pgSynced,
                cloudSynced: false,
                lastError: 'En attente de la session Google appairée',
              });
              continue;
            }
          }

          if (pgSynced && cloudSynced) {
            syncedCount += 1;
            ackSyncedIds.push(op.id);
          } else if (opError) {
            await markOpAttemptFailed(op.id, opError);
            ackFailed.push({ id: op.id, error: opError });
            setLastFlushError(opError);
          }
        }

        // Notify PostgreSQL server outbox so server status & lastSyncAt stay accurate
        if (ackSyncedIds.length > 0 || ackFailed.length > 0) {
          const ackRes = await authFetch('/api/sync/ack', {
            method: 'POST',
            body: JSON.stringify({ syncedIds: ackSyncedIds, failed: ackFailed }),
          }).catch(() => null);

          if (ackRes?.lastSyncAt) {
            setSyncConfig((prev) => {
              const next = {
                ...prev,
                lastSyncAt: ackRes.lastSyncAt,
                lastSyncSummary: `${ackSyncedIds.length} opération(s) synchronisée(s)`,
              };
              writeCachedSyncConfig(next);
              return next;
            });
          }
        }

        if (syncedCount > 0 && showFeedback) {
          showToast(`${syncedCount} opération(s) resynchronisée(s) avec succès.`, 'success');
        }
      } finally {
        flushingRef.current = false;
        setIsFlushing(false);
        await reloadLocalQueue();
      }

      return syncedCount;
    },
    [authFetch, pushOpToCloud, pushOpToPg, reloadLocalQueue, showToast]
  );

  // Boot recovery: unstick any interrupted SYNCING ops after power cut / crash, load server status, flush!
  useEffect(() => {
    if (!authReady || !currentUser) return;
    let cancelled = false;
    (async () => {
      const recovered = await resetStuckSyncingOps(0);
      await refreshSyncStatus();
      if (!cancelled) {
        if (recovered > 0) {
          showToast(
            `${recovered} opération(s) interrompue(s) récupérée(s) automatiquement.`,
            'info'
          );
        }
        flushQueueNow(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser, refreshSyncStatus, flushQueueNow, showToast]);

  // Auto-flush immediately whenever a new op is enqueued while online
  useEffect(() => {
    const onEnqueued = () => {
      if (navigator.onLine) {
        setTimeout(() => {
          flushQueueNow(false);
        }, 120);
      }
    };
    window.addEventListener('shekinah:sync-enqueue', onEnqueued);
    return () => window.removeEventListener('shekinah:sync-enqueue', onEnqueued);
  }, [flushQueueNow]);

  // Auto-flush whenever internet returns or Google session is restored
  useEffect(() => {
    if (isOnline && currentUser) {
      flushQueueNow(false);
    }
  }, [isOnline, firebaseUser, currentUser, flushQueueNow]);

  // Periodic background retry loop (backoff-aware)
  useEffect(() => {
    if (!currentUser || !syncConfig.hybridEnabled) return;
    const ms = Math.max(10, syncConfig.autoSyncIntervalSeconds || 15) * 1000;
    const timer = window.setInterval(() => {
      if (navigator.onLine) {
        flushQueueNow(false);
      }
    }, ms);
    return () => window.clearInterval(timer);
  }, [currentUser, syncConfig.autoSyncIntervalSeconds, syncConfig.hybridEnabled, flushQueueNow]);

  const updateSyncConfig = useCallback(
    async (patch: Partial<SiteSyncConfig>) => {
      const res = await authFetch('/api/sync/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      if (res?.siteSyncConfig) {
        const norm = normalizeSiteSyncConfig(res.siteSyncConfig);
        setSyncConfig(norm);
        writeCachedSyncConfig(norm);
      }
    },
    [authFetch]
  );

  const pairSiteWithGoogle = useCallback(
    async (siteId?: string, siteName?: string) => {
      let fbUser = auth.currentUser;
      if (!fbUser) {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const cred = await signInWithPopup(auth, provider);
        fbUser = cred.user;
      }

      const res = await authFetch('/api/sync/pair-site', {
        method: 'POST',
        body: JSON.stringify({
          siteId: siteId || currentUser?.siteId || syncConfig.siteId,
          siteName: siteName || currentUser?.siteName || syncConfig.siteName,
          pairedByEmail: fbUser.email,
          pairedByUid: fbUser.uid,
          cloudProjectId: firebaseConfig.projectId,
        }),
      });
      if (res?.siteSyncConfig) {
        const norm = normalizeSiteSyncConfig(res.siteSyncConfig);
        setSyncConfig(norm);
        writeCachedSyncConfig(norm);
      }
      if (res?.runtimeState) {
        setRuntimeState(res.runtimeState);
      }
      await flushQueueNow(true);
    },
    [authFetch, currentUser, flushQueueNow, syncConfig.siteId, syncConfig.siteName]
  );

  const unpairSite = useCallback(async () => {
    const res = await authFetch('/api/sync/unpair-site', { method: 'POST' });
    if (res?.siteSyncConfig) {
      const norm = normalizeSiteSyncConfig(res.siteSyncConfig);
      setSyncConfig(norm);
      writeCachedSyncConfig(norm);
    }
    await disconnectSiteGoogleSession();
  }, [authFetch, disconnectSiteGoogleSession]);

  const triggerBackupNow = useCallback(async () => {
    const res = await authFetch('/api/sync/backup', { method: 'POST' });
    if (res?.siteSyncConfig) {
      const norm = normalizeSiteSyncConfig(res.siteSyncConfig);
      setSyncConfig(norm);
      writeCachedSyncConfig(norm);
    }
  }, [authFetch]);

  const retryFailedNow = useCallback(async () => {
    await retryAllFailedOps();
    await authFetch('/api/sync/retry-failed', { method: 'POST' }).catch(() => {});
    await reloadLocalQueue();
    await flushQueueNow(true);
  }, [authFetch, flushQueueNow, reloadLocalQueue]);

  const pruneSyncedNow = useCallback(async () => {
    await pruneSyncedOps(0);
    await authFetch('/api/sync/prune-synced', { method: 'POST' }).catch(() => {});
    await reloadLocalQueue();
    showToast('Historique des opérations synchronisées nettoyé.', 'info');
  }, [authFetch, reloadLocalQueue, showToast]);

  return (
    <SyncContext.Provider
      value={{
        syncConfig,
        runtimeState,
        queueItems,
        queueStats,
        isOnline,
        isGoogleSessionActive: Boolean(firebaseUser),
        isFlushing,
        lastFlushError,
        refreshSyncStatus,
        updateSyncConfig,
        pairSiteWithGoogle,
        unpairSite,
        triggerBackupNow,
        flushQueueNow,
        retryFailedNow,
        pruneSyncedNow,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSync doit être utilisé dans un SyncProvider.');
  }
  return ctx;
}
