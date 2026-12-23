import {
  computeBackoffMs,
  computeQueueStats,
  type SyncOpType,
  type SyncQueueItem,
  type SyncQueueStats,
} from './syncTypes';

const OUTBOX_DB_NAME = 'shekinah_sync_outbox_v1';
const OUTBOX_DB_VERSION = 1;
const OUTBOX_STORE = 'outbox';
const LS_FALLBACK_KEY = 'shekinah_sync_outbox_fallback_v1';
const MAX_SYNCED_HISTORY = 60;

let outboxDbPromise: Promise<IDBDatabase> | null = null;
const listeners = new Set<() => void>();
const bc =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('shekinah_sync_outbox') : null;

function notifyListeners(broadcast = true) {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  });
  if (broadcast && bc) {
    try {
      bc.postMessage({ type: 'OUTBOX_CHANGED', ts: Date.now() });
    } catch {
      // ignore
    }
  }
}

if (bc) {
  bc.onmessage = (ev) => {
    if (ev?.data?.type === 'OUTBOX_CHANGED') {
      notifyListeners(false);
    }
  };
}

export function subscribeSyncQueue(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function openOutboxDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB indisponible'));
  }
  if (!outboxDbPromise) {
    outboxDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(OUTBOX_STORE)) {
          database.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        outboxDbPromise = null;
        reject(req.error || new Error('Impossible d’ouvrir la file hors-ligne IndexedDB'));
      };
    });
  }
  return outboxDbPromise;
}

function readFallback(): SyncQueueItem[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallback(items: SyncQueueItem[]) {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export async function listSyncOps(): Promise<SyncQueueItem[]> {
  try {
    const database = await openOutboxDb();
    const rows = await new Promise<SyncQueueItem[]>((resolve, reject) => {
      const tx = database.transaction(OUTBOX_STORE, 'readonly');
      const store = tx.objectStore(OUTBOX_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    return rows.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } catch {
    return readFallback().sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }
}

async function putSyncOps(items: SyncQueueItem[]): Promise<void> {
  if (items.length === 0) return;
  try {
    const database = await openOutboxDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(OUTBOX_STORE, 'readwrite');
      const store = tx.objectStore(OUTBOX_STORE);
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const current = readFallback();
    const map = new Map(current.map((x) => [x.id, x]));
    for (const item of items) map.set(item.id, item);
    writeFallback(Array.from(map.values()));
  }
  notifyListeners();
}

async function deleteSyncOpIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const database = await openOutboxDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(OUTBOX_STORE, 'readwrite');
      const store = tx.objectStore(OUTBOX_STORE);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const set = new Set(ids);
    writeFallback(readFallback().filter((x) => !set.has(x.id)));
  }
  notifyListeners();
}

export async function getSyncQueueStats(): Promise<SyncQueueStats> {
  const all = await listSyncOps();
  return computeQueueStats(all);
}

export async function enqueueSyncOp(params: {
  siteId: string;
  collectionName: string;
  docId: string;
  opType: SyncOpType;
  payload: Record<string, any>;
  pgSynced: boolean;
  cloudSynced: boolean;
  originDevice?: string;
}): Promise<SyncQueueItem> {
  const nowIso = new Date().toISOString();
  const id = `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fullySynced = params.pgSynced && params.cloudSynced;
  const item: SyncQueueItem = {
    id,
    siteId: params.siteId,
    collectionName: params.collectionName,
    docId: params.docId,
    opType: params.opType,
    payload: params.payload,
    status: fullySynced ? 'SYNCED' : 'PENDING',
    pgSynced: params.pgSynced,
    cloudSynced: params.cloudSynced,
    attempts: 0,
    maxAttempts: 8,
    nextRetryAt: null,
    lastError: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    syncedAt: fullySynced ? nowIso : null,
    originDevice: params.originDevice || 'workstation',
  };

  await putSyncOps([item]);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shekinah:sync-enqueue', { detail: item }));
  }

  return item;
}

export async function mergeServerOutboxOps(serverOps: SyncQueueItem[]): Promise<number> {
  if (!Array.isArray(serverOps) || serverOps.length === 0) return 0;
  const local = await listSyncOps();
  const byId = new Map(local.map((i) => [i.id, i]));
  const toPut: SyncQueueItem[] = [];

  for (const op of serverOps) {
    if (!op?.id || op.status === 'SYNCED') continue;
    const existing = byId.get(op.id);
    if (!existing) {
      toPut.push({ ...op, pgSynced: true });
    } else if (existing.status !== 'SYNCED' && !existing.pgSynced && op.pgSynced) {
      toPut.push({ ...existing, pgSynced: true });
    }
  }

  if (toPut.length > 0) {
    await putSyncOps(toPut);
  }
  return toPut.length;
}

// Recover operations interrupted by a sudden power cut, crash, or tab close
export async function resetStuckSyncingOps(staleMs = 10_000): Promise<number> {
  const all = await listSyncOps();
  const now = Date.now();
  const toReset: SyncQueueItem[] = [];

  for (const item of all) {
    if (item.status === 'SYNCING') {
      const updatedMs = new Date(item.updatedAt).getTime();
      if (Number.isNaN(updatedMs) || now - updatedMs >= staleMs) {
        toReset.push({
          ...item,
          status: 'PENDING',
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  if (toReset.length > 0) {
    await putSyncOps(toReset);
  }
  return toReset.length;
}

export async function getReadyPendingOps(limitCount = 25): Promise<SyncQueueItem[]> {
  const all = await listSyncOps();
  const now = Date.now();
  return all
    .filter((item) => {
      if (item.status !== 'PENDING') return false;
      if (item.nextRetryAt) {
        const retryMs = new Date(item.nextRetryAt).getTime();
        if (!Number.isNaN(retryMs) && retryMs > now) return false;
      }
      return true;
    })
    .slice(0, limitCount);
}

export async function markOpsSyncing(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const set = new Set(ids);
  const all = await listSyncOps();
  const nowIso = new Date().toISOString();
  const updated = all
    .filter((item) => set.has(item.id) && item.status !== 'SYNCED')
    .map((item) => ({ ...item, status: 'SYNCING' as const, updatedAt: nowIso }));
  await putSyncOps(updated);
}

export async function updateOpProgress(
  id: string,
  patch: Partial<Pick<SyncQueueItem, 'pgSynced' | 'cloudSynced' | 'lastError'>>
): Promise<SyncQueueItem | null> {
  const all = await listSyncOps();
  const target = all.find((x) => x.id === id);
  if (!target) return null;

  const pgSynced = patch.pgSynced ?? target.pgSynced;
  const cloudSynced = patch.cloudSynced ?? target.cloudSynced;
  const fullySynced = pgSynced && cloudSynced;
  const nowIso = new Date().toISOString();

  const updated: SyncQueueItem = {
    ...target,
    pgSynced,
    cloudSynced,
    status: fullySynced ? 'SYNCED' : 'PENDING',
    lastError: fullySynced ? null : (patch.lastError ?? target.lastError),
    nextRetryAt: fullySynced ? null : target.nextRetryAt,
    syncedAt: fullySynced ? nowIso : null,
    updatedAt: nowIso,
  };

  await putSyncOps([updated]);
  return updated;
}

export async function markOpAttemptFailed(id: string, errorMessage: string): Promise<void> {
  const all = await listSyncOps();
  const target = all.find((x) => x.id === id);
  if (!target) return;

  const attempts = (target.attempts || 0) + 1;
  const maxAttempts = target.maxAttempts || 8;
  const isFinal = attempts >= maxAttempts;
  const nowIso = new Date().toISOString();

  await putSyncOps([
    {
      ...target,
      attempts,
      status: isFinal ? 'FAILED' : 'PENDING',
      lastError: errorMessage,
      nextRetryAt: isFinal ? null : new Date(Date.now() + computeBackoffMs(attempts)).toISOString(),
      updatedAt: nowIso,
    },
  ]);
}

export async function retryAllFailedOps(): Promise<number> {
  const all = await listSyncOps();
  const nowIso = new Date().toISOString();
  const failed = all.filter((i) => i.status === 'FAILED');
  if (failed.length === 0) return 0;
  await putSyncOps(
    failed.map((item) => ({
      ...item,
      status: 'PENDING' as const,
      attempts: 0,
      nextRetryAt: null,
      lastError: null,
      updatedAt: nowIso,
    }))
  );
  return failed.length;
}

export async function pruneSyncedOps(keepLatest = MAX_SYNCED_HISTORY): Promise<number> {
  const all = await listSyncOps();
  const synced = all
    .filter((i) => i.status === 'SYNCED')
    .sort((a, b) => new Date(b.syncedAt || b.updatedAt).getTime() - new Date(a.syncedAt || a.updatedAt).getTime());

  const toDelete = synced.slice(keepLatest).map((i) => i.id);
  if (toDelete.length > 0) {
    await deleteSyncOpIds(toDelete);
  }
  return toDelete.length;
}
