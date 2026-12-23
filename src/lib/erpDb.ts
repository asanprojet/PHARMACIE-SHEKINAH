import { auth, db } from '../firebase';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { enqueueSyncOp } from './syncQueue';

export type ActiveDbEngine =
  | 'postgres_local'
  | 'sqlite_local'
  | 'cloud_sql_postgres'
  | 'firestore_hybrid';

export interface ErpDbRuntimeConfig {
  activeEngine: ActiveDbEngine;
  firebaseInterSiteSyncEnabled: boolean;
  onlineSyncTarget: 'firebase_intersite' | 'cloud_sql_postgres' | 'both' | 'none';
}

export interface CollectionQueryOptions {
  orderByField?: string;
  orderDirection?: 'asc' | 'desc';
  limitCount?: number;
}

type TokenProvider = () => Promise<string | null>;
type ScopeFilterFn = (items: any[], collectionName: string) => any[];
type OwnerProviderFn = () => {
  uid: string;
  username: string;
  displayName: string;
  roleId: string;
} | null;

let registeredTokenProvider: TokenProvider | null = null;
let registeredHasFirebaseSession: () => boolean = () => Boolean(auth.currentUser);
let registeredScopeFilter: ScopeFilterFn | null = null;
let registeredOwnerProvider: OwnerProviderFn | null = null;

export const registerErpAuthBridge = (
  getToken: TokenProvider,
  hasFirebaseSessionFn: () => boolean
) => {
  registeredTokenProvider = getToken;
  registeredHasFirebaseSession = hasFirebaseSessionFn;
};

export const registerErpScopeHooks = (
  filterFn: ScopeFilterFn,
  ownerFn: OwnerProviderFn
) => {
  registeredScopeFilter = filterFn;
  registeredOwnerProvider = ownerFn;
};

const applyScopeFilter = (items: any[], collectionName: string): any[] => {
  if (!registeredScopeFilter || !Array.isArray(items)) return items;
  try {
    return registeredScopeFilter(items, collectionName);
  } catch {
    return items;
  }
};

const applyOwnerStamp = (payload: Record<string, any>): Record<string, any> => {
  if (!registeredOwnerProvider) return payload;
  try {
    const owner = registeredOwnerProvider();
    if (!owner) return payload;
    return {
      ...payload,
      createdByUid: payload.createdByUid || owner.uid,
      createdByUsername: payload.createdByUsername || owner.username,
      createdByName: payload.createdByName || owner.displayName,
      createdByRole: payload.createdByRole || owner.roleId,
    };
  } catch {
    return payload;
  }
};

export const hasFirebaseSession = (): boolean => {
  try {
    return registeredHasFirebaseSession();
  } catch {
    return Boolean(auth.currentUser);
  }
};

export const getBackendAuthToken = async (): Promise<string | null> => {
  if (registeredTokenProvider) {
    try {
      const token = await registeredTokenProvider();
      if (token) return token;
    } catch {
      // fall through
    }
  }
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
};

export const getErpDbConfig = (): ErpDbRuntimeConfig => {
  const defaults: ErpDbRuntimeConfig = {
    activeEngine: 'postgres_local',
    firebaseInterSiteSyncEnabled: true,
    onlineSyncTarget: 'firebase_intersite',
  };
  try {
    const raw = localStorage.getItem('pharmaflow_erp_settings');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const dbCfg = parsed?.database;
    if (!dbCfg) return defaults;

    const isV2OrLater = (dbCfg.schemaVersion || 0) >= 2;
    let activeEngine: ActiveDbEngine = dbCfg.activeEngine || 'postgres_local';
    if (!isV2OrLater && activeEngine === 'firestore_hybrid') {
      activeEngine = 'postgres_local';
    }
    if ((activeEngine as string) === 'external_mysql') {
      activeEngine = 'postgres_local';
    }
    const syncEnabled = dbCfg.firebaseInterSiteSyncEnabled ?? true;
    const onlineSyncTarget =
      dbCfg.onlineSyncTarget || (syncEnabled ? 'firebase_intersite' : 'none');

    return {
      activeEngine,
      firebaseInterSiteSyncEnabled: Boolean(syncEnabled),
      onlineSyncTarget,
    };
  } catch {
    return defaults;
  }
};

export const getEngineDisplayLabel = (engine?: ActiveDbEngine): string => {
  const resolved = engine || getErpDbConfig().activeEngine;
  if (resolved === 'postgres_local') return 'PostgreSQL Local';
  if (resolved === 'sqlite_local') return 'SQLite / IndexedDB Local';
  if (resolved === 'cloud_sql_postgres') return 'PostgreSQL Cloud SQL';
  return 'Google Cloud Firestore';
};

export const toDateValue = (val: any): Date | null => {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};

// Normalize Firestore values (e.g. Timestamp) to plain JSON-friendly values
const normalizeValue = (val: any): any => {
  if (val === undefined || val === null) return val;
  if (typeof val?.toDate === 'function') {
    return val.toDate().toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(normalizeValue);
  }
  if (typeof val === 'object' && !(val instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = normalizeValue(v);
    }
    return out;
  }
  if (val instanceof Date) return val.toISOString();
  return val;
};

const sortAndSlice = <T extends Record<string, any>>(
  items: T[],
  options?: CollectionQueryOptions
): T[] => {
  let result = [...items];
  if (options?.orderByField) {
    const field = options.orderByField;
    const dir = options.orderDirection === 'desc' ? -1 : 1;
    result.sort((a, b) => {
      const va = a[field];
      const vb = b[field];
      const da = toDateValue(va);
      const dbDate = toDateValue(vb);
      if (da && dbDate) return (da.getTime() - dbDate.getTime()) * dir;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      const sa = String(va ?? '');
      const sb = String(vb ?? '');
      return sa.localeCompare(sb) * dir;
    });
  }
  if (options?.limitCount && options.limitCount > 0) {
    result = result.slice(0, options.limitCount);
  }
  return result;
};

// =========================================================================
// Local IndexedDB (+ localStorage fallback) Store for SQLite Local & Cache
// =========================================================================
const IDB_NAME = 'shekinah_pharma_local_db';
const IDB_VERSION = 1;
const IDB_STORE = 'collections';
const LS_FALLBACK_PREFIX = 'shekinah_idb_fallback_';

let idbPromise: Promise<IDBDatabase> | null = null;

const openLocalDb = (): Promise<IDBDatabase> => {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB indisponible'));
  }
  if (!idbPromise) {
    idbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        idbPromise = null;
        reject(req.error || new Error('Erreur ouverture IndexedDB'));
      };
    });
  }
  return idbPromise;
};

const getCollectionKey = (siteId: string, collectionName: string) => `${siteId}::${collectionName}`;

const readLocalCollection = async (siteId: string, collectionName: string): Promise<any[]> => {
  const key = getCollectionKey(siteId, collectionName);
  try {
    const database = await openLocalDb();
    return await new Promise((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result?.items) ? req.result.items : [];
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`${LS_FALLBACK_PREFIX}${key}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
};

const writeLocalCollection = async (
  siteId: string,
  collectionName: string,
  items: any[]
): Promise<void> => {
  const key = getCollectionKey(siteId, collectionName);
  try {
    const database = await openLocalDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put({ key, items, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(`${LS_FALLBACK_PREFIX}${key}`, JSON.stringify(items));
    } catch {
      // ignore quota error
    }
  }
};

// In-window & Cross-Tab Reactivity
type ListenerEntry = {
  siteId: string;
  collectionName: string;
  options?: CollectionQueryOptions;
  callback: (items: any[]) => void;
};

const activeListeners = new Set<ListenerEntry>();
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('shekinah_erp_db') : null;

const notifyLocalListeners = async (siteId: string, collectionName: string, broadcast = true) => {
  const items = await readLocalCollection(siteId, collectionName);
  for (const listener of activeListeners) {
    if (listener.siteId === siteId && listener.collectionName === collectionName) {
      listener.callback(sortAndSlice(items, listener.options));
    }
  }
  if (broadcast && bc) {
    try {
      bc.postMessage({ type: 'COLLECTION_CHANGED', siteId, collectionName });
    } catch {
      // ignore
    }
  }
};

if (bc) {
  bc.onmessage = (ev) => {
    if (ev?.data?.type === 'COLLECTION_CHANGED') {
      notifyLocalListeners(ev.data.siteId, ev.data.collectionName, false);
    }
  };
}

// =========================================================================
// Backend PostgreSQL REST Client Helpers
// =========================================================================
const pgRequest = async (url: string, options: RequestInit = {}) => {
  const token = await getBackendAuthToken();
  if (!token) {
    throw new Error('Jeton de session requis pour communiquer avec PostgreSQL.');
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
    throw new Error(json?.error || `Erreur serveur PostgreSQL (HTTP ${res.status})`);
  }
  return json;
};

const shouldUseBackendPg = (cfg: ErpDbRuntimeConfig): boolean =>
  cfg.activeEngine === 'postgres_local' || cfg.activeEngine === 'cloud_sql_postgres';

const shouldMirrorToBackendPg = (cfg: ErpDbRuntimeConfig): boolean =>
  cfg.activeEngine === 'sqlite_local' &&
  cfg.firebaseInterSiteSyncEnabled &&
  (cfg.onlineSyncTarget === 'cloud_sql_postgres' || cfg.onlineSyncTarget === 'both');

const shouldMirrorToFirebase = (cfg: ErpDbRuntimeConfig): boolean =>
  cfg.activeEngine === 'firestore_hybrid' ||
  (cfg.firebaseInterSiteSyncEnabled &&
    cfg.onlineSyncTarget !== 'cloud_sql_postgres' &&
    cfg.onlineSyncTarget !== 'none');

const upsertInLocalList = (list: any[], record: any) => {
  const idx = list.findIndex((item) => item.id === record.id);
  if (idx >= 0) {
    const next = [...list];
    next[idx] = { ...next[idx], ...record };
    return next;
  }
  return [record, ...list];
};

// =========================================================================
// Unified CRUD & Subscription API
// =========================================================================
export const subscribeCollection = (
  siteId: string,
  collectionName: string,
  onData: (items: any[]) => void,
  onError?: (err: Error) => void,
  options?: CollectionQueryOptions
): (() => void) => {
  const cfg = getErpDbConfig();
  let disposed = false;
  let fbUnsub: (() => void) | null = null;

  const entry: ListenerEntry = {
    siteId,
    collectionName,
    options,
    callback: (items) => {
      if (!disposed) onData(items);
    },
  };
  activeListeners.add(entry);

  // 1. Primary Firestore mode
  if (cfg.activeEngine === 'firestore_hybrid') {
    if (!hasFirebaseSession()) {
      onError?.(
        new Error(
          'Google Cloud Firestore est sélectionné : veuillez vous connecter avec Google ou basculer sur PostgreSQL Local / SQLite Local.'
        )
      );
      return () => {
        disposed = true;
        activeListeners.delete(entry);
      };
    }
    const baseRef = collection(db, 'sites', siteId, collectionName);
    const q = options?.orderByField
      ? options.limitCount
        ? query(
            baseRef,
            orderBy(options.orderByField, options.orderDirection || 'asc'),
            limit(options.limitCount)
          )
        : query(baseRef, orderBy(options.orderByField, options.orderDirection || 'asc'))
      : options?.limitCount
      ? query(baseRef, limit(options.limitCount))
      : baseRef;

    fbUnsub = onSnapshot(
      q,
      async (snap) => {
        const items = snap.docs.map((d) => ({
          ...normalizeValue(d.data()),
          id: d.id,
        }));
        await writeLocalCollection(siteId, collectionName, items);
        if (!disposed) onData(applyScopeFilter(items, collectionName));
      },
      (err) => {
        if (!disposed) onError?.(err);
      }
    );

    return () => {
      disposed = true;
      activeListeners.delete(entry);
      if (fbUnsub) fbUnsub();
    };
  }

  // 2. Local-first (PostgreSQL Local, SQLite Local, or Cloud SQL PostgreSQL)
  const bootstrap = async () => {
    try {
      // Emit cached local items immediately for instant UI responsiveness (scope-filtered)
      const cached = await readLocalCollection(siteId, collectionName);
      if (!disposed) {
        onData(sortAndSlice(applyScopeFilter(cached, collectionName), options));
      }

      // If PostgreSQL Local or Cloud SQL PostgreSQL is active, sync with backend SQL table
      if (shouldUseBackendPg(cfg)) {
        try {
          const res = await pgRequest(`/api/db/sites/${encodeURIComponent(siteId)}/${encodeURIComponent(collectionName)}`);
          if (Array.isArray(res?.items)) {
            await writeLocalCollection(siteId, collectionName, res.items);
            if (!disposed) {
              onData(sortAndSlice(applyScopeFilter(res.items, collectionName), options));
            }
          }
        } catch (pgErr: any) {
          // If backend fails and there is no local cache, report unless offline SQLite
          if (cached.length === 0 && cfg.activeEngine === 'cloud_sql_postgres') {
            if (!disposed) onError?.(pgErr);
          }
        }
      }

      // Optional Firebase Inter-Site Delta Listener (ONLY if Firebase session is active and user opted into online sync)
      if (shouldMirrorToFirebase(cfg) && hasFirebaseSession()) {
        try {
          const baseRef = collection(db, 'sites', siteId, collectionName);
          fbUnsub = onSnapshot(
            baseRef,
            async (snap) => {
              if (snap.empty) return;
              const currentLocal = await readLocalCollection(siteId, collectionName);
              const mergedMap = new Map<string, any>();
              for (const item of currentLocal) {
                mergedMap.set(item.id, item);
              }
              let changed = false;
              snap.docs.forEach((d) => {
                const remoteItem = { ...normalizeValue(d.data()), id: d.id };
                const existing = mergedMap.get(d.id);
                if (!existing) {
                  mergedMap.set(d.id, remoteItem);
                  changed = true;
                } else {
                  const remoteTime = toDateValue(remoteItem.updatedAt)?.getTime() || 0;
                  const localTime = toDateValue(existing.updatedAt)?.getTime() || 0;
                  if (remoteTime > localTime) {
                    mergedMap.set(d.id, remoteItem);
                    changed = true;
                  }
                }
              });
              if (changed) {
                const mergedList = Array.from(mergedMap.values());
                await writeLocalCollection(siteId, collectionName, mergedList);
                if (!disposed) {
                  onData(sortAndSlice(applyScopeFilter(mergedList, collectionName), options));
                }
              }
            },
            () => {
              // Ignore silent Firestore permission/network errors when local engine is primary
            }
          );
        } catch {
          // Ignore optional inter-site listener setup errors
        }
      }
    } catch (err: any) {
      if (!disposed) onError?.(err);
    }
  };

  bootstrap();

  const handleEngineSwitch = () => {
    if (!disposed) bootstrap();
  };
  window.addEventListener('shekinah:settings-updated', handleEngineSwitch);

  return () => {
    disposed = true;
    activeListeners.delete(entry);
    window.removeEventListener('shekinah:settings-updated', handleEngineSwitch);
    if (fbUnsub) fbUnsub();
  };
};

export const generateDocId = (prefix = 'doc'): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const createErpDoc = async (
  siteId: string,
  collectionName: string,
  data: Record<string, any>
): Promise<{ id: string }> => {
  const id = data.id ? String(data.id) : generateDocId(collectionName.slice(0, 3));
  await setErpDoc(siteId, collectionName, id, data);
  return { id };
};

export const setErpDoc = async (
  siteId: string,
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  merge = false
): Promise<void> => {
  const cfg = getErpDbConfig();
  const nowIso = new Date().toISOString();
  const cleanPayload = applyOwnerStamp({
    ...normalizeValue(data),
    id: docId,
    createdAt: normalizeValue(data.createdAt) || nowIso,
    updatedAt: nowIso,
  });

  if (cfg.activeEngine === 'firestore_hybrid') {
    if (!hasFirebaseSession()) {
      throw new Error('Connexion Google requise pour écrire sur Google Cloud Firestore.');
    }
    const { id: _ignore, ...fsPayload } = cleanPayload;
    await setDoc(doc(db, 'sites', siteId, collectionName, docId), fsPayload, { merge });
    const existing = await readLocalCollection(siteId, collectionName);
    await writeLocalCollection(siteId, collectionName, upsertInLocalList(existing, cleanPayload));
    await notifyLocalListeners(siteId, collectionName);
    return;
  }

  // 1. Update local IndexedDB store immediately
  const currentList = await readLocalCollection(siteId, collectionName);
  const existingItem = currentList.find((x) => x.id === docId) || {};
  const finalItem = merge ? { ...existingItem, ...cleanPayload } : cleanPayload;
  await writeLocalCollection(siteId, collectionName, upsertInLocalList(currentList, finalItem));
  await notifyLocalListeners(siteId, collectionName);

  // 2. Persist to PostgreSQL backend if active or configured as sync target
  const needsPg = shouldUseBackendPg(cfg) || shouldMirrorToBackendPg(cfg);
  const needsCloud = shouldMirrorToFirebase(cfg);
  let pgSynced = !needsPg;

  if (needsPg) {
    try {
      await pgRequest(
        `/api/db/sites/${encodeURIComponent(siteId)}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}${merge ? '?merge=true' : ''}`,
        {
          method: 'PUT',
          body: JSON.stringify(finalItem),
        }
      );
      pgSynced = true;
    } catch (err) {
      pgSynced = false;
      console.warn('Écriture PostgreSQL mise en file hors-ligne:', err);
    }
  }

  // 3. Enqueue durably in offline outbox (IndexedDB + server mirror if reachable)
  if (!pgSynced || needsCloud) {
    const op = await enqueueSyncOp({
      siteId,
      collectionName,
      docId,
      opType: merge ? 'MERGE' : 'SET',
      payload: finalItem,
      pgSynced,
      cloudSynced: !needsCloud,
    });
    if (pgSynced && needsCloud) {
      pgRequest('/api/sync/enqueue', {
        method: 'POST',
        body: JSON.stringify({ item: op }),
      }).catch(() => {});
    }
  }
};

export const updateErpDoc = async (
  siteId: string,
  collectionName: string,
  docId: string,
  patch: Record<string, any>
): Promise<void> => {
  const cfg = getErpDbConfig();
  const nowIso = new Date().toISOString();
  const cleanPatch = {
    ...normalizeValue(patch),
    updatedAt: nowIso,
  };
  delete cleanPatch.id;

  if (cfg.activeEngine === 'firestore_hybrid') {
    if (!hasFirebaseSession()) {
      throw new Error('Connexion Google requise pour modifier sur Google Cloud Firestore.');
    }
    await updateDoc(doc(db, 'sites', siteId, collectionName, docId), cleanPatch);
    const current = await readLocalCollection(siteId, collectionName);
    await writeLocalCollection(
      siteId,
      collectionName,
      upsertInLocalList(current, { id: docId, ...cleanPatch })
    );
    await notifyLocalListeners(siteId, collectionName);
    return;
  }

  // 1. Update local store immediately
  const currentList = await readLocalCollection(siteId, collectionName);
  const existing = currentList.find((x) => x.id === docId) || { id: docId };
  const updated = { ...existing, ...cleanPatch, id: docId };
  await writeLocalCollection(siteId, collectionName, upsertInLocalList(currentList, updated));
  await notifyLocalListeners(siteId, collectionName);

  // 2. Persist to PostgreSQL backend
  const needsPg = shouldUseBackendPg(cfg) || shouldMirrorToBackendPg(cfg);
  const needsCloud = shouldMirrorToFirebase(cfg);
  let pgSynced = !needsPg;

  if (needsPg) {
    try {
      await pgRequest(
        `/api/db/sites/${encodeURIComponent(siteId)}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(cleanPatch),
        }
      );
      pgSynced = true;
    } catch (err) {
      pgSynced = false;
      console.warn('Modification PostgreSQL mise en file hors-ligne:', err);
    }
  }

  // 3. Durable offline outbox enqueue
  if (!pgSynced || needsCloud) {
    const op = await enqueueSyncOp({
      siteId,
      collectionName,
      docId,
      opType: 'PATCH',
      payload: cleanPatch,
      pgSynced,
      cloudSynced: !needsCloud,
    });
    if (pgSynced && needsCloud) {
      pgRequest('/api/sync/enqueue', {
        method: 'POST',
        body: JSON.stringify({ item: op }),
      }).catch(() => {});
    }
  }
};

export const incrementErpDocField = async (
  siteId: string,
  collectionName: string,
  docId: string,
  field: string,
  delta: number
): Promise<void> => {
  const cfg = getErpDbConfig();

  if (cfg.activeEngine === 'firestore_hybrid') {
    if (!hasFirebaseSession()) {
      throw new Error('Connexion Google requise pour ajuster le stock sur Firestore.');
    }
    await updateDoc(doc(db, 'sites', siteId, collectionName, docId), {
      [field]: increment(delta),
      updatedAt: new Date().toISOString(),
    });
    return;
  }

  // 1. Update local IndexedDB optimistically
  const currentList = await readLocalCollection(siteId, collectionName);
  const existing = currentList.find((x) => x.id === docId);
  if (existing) {
    const nextVal = Math.max(0, Number(existing[field] || 0) + delta);
    const updated = { ...existing, [field]: nextVal, updatedAt: new Date().toISOString() };
    await writeLocalCollection(siteId, collectionName, upsertInLocalList(currentList, updated));
    await notifyLocalListeners(siteId, collectionName);
  }

  // 2. Persist atomic increment in PostgreSQL
  const needsPg = shouldUseBackendPg(cfg) || shouldMirrorToBackendPg(cfg);
  const needsCloud = shouldMirrorToFirebase(cfg);
  let pgSynced = !needsPg;

  if (needsPg) {
    try {
      const res = await pgRequest(
        `/api/db/sites/${encodeURIComponent(siteId)}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}/increment`,
        {
          method: 'POST',
          body: JSON.stringify({ field, delta }),
        }
      );
      if (res?.item) {
        const latest = await readLocalCollection(siteId, collectionName);
        await writeLocalCollection(siteId, collectionName, upsertInLocalList(latest, res.item));
        await notifyLocalListeners(siteId, collectionName);
      }
      pgSynced = true;
    } catch (err) {
      pgSynced = false;
      console.warn('Incrément PostgreSQL mis en file hors-ligne:', err);
    }
  }

  // 3. Durable offline outbox enqueue
  if (!pgSynced || needsCloud) {
    const op = await enqueueSyncOp({
      siteId,
      collectionName,
      docId,
      opType: 'INCREMENT',
      payload: { field, delta },
      pgSynced,
      cloudSynced: !needsCloud,
    });
    if (pgSynced && needsCloud) {
      pgRequest('/api/sync/enqueue', {
        method: 'POST',
        body: JSON.stringify({ item: op }),
      }).catch(() => {});
    }
  }
};

export const deleteErpDoc = async (
  siteId: string,
  collectionName: string,
  docId: string
): Promise<void> => {
  const cfg = getErpDbConfig();

  if (cfg.activeEngine === 'firestore_hybrid') {
    if (!hasFirebaseSession()) {
      throw new Error('Connexion Google requise pour supprimer sur Google Cloud Firestore.');
    }
    await deleteDoc(doc(db, 'sites', siteId, collectionName, docId));
    const current = await readLocalCollection(siteId, collectionName);
    await writeLocalCollection(
      siteId,
      collectionName,
      current.filter((x) => x.id !== docId)
    );
    await notifyLocalListeners(siteId, collectionName);
    return;
  }

  // 1. Delete from local IndexedDB store immediately
  const currentList = await readLocalCollection(siteId, collectionName);
  await writeLocalCollection(
    siteId,
    collectionName,
    currentList.filter((x) => x.id !== docId)
  );
  await notifyLocalListeners(siteId, collectionName);

  // 2. Delete from PostgreSQL backend
  const needsPg = shouldUseBackendPg(cfg) || shouldMirrorToBackendPg(cfg);
  const needsCloud = shouldMirrorToFirebase(cfg);
  let pgSynced = !needsPg;

  if (needsPg) {
    try {
      await pgRequest(
        `/api/db/sites/${encodeURIComponent(siteId)}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
        { method: 'DELETE' }
      );
      pgSynced = true;
    } catch (err) {
      pgSynced = false;
      console.warn('Suppression PostgreSQL mise en file hors-ligne:', err);
    }
  }

  // 3. Durable offline outbox enqueue
  if (!pgSynced || needsCloud) {
    const op = await enqueueSyncOp({
      siteId,
      collectionName,
      docId,
      opType: 'DELETE',
      payload: {},
      pgSynced,
      cloudSynced: !needsCloud,
    });
    if (pgSynced && needsCloud) {
      pgRequest('/api/sync/enqueue', {
        method: 'POST',
        body: JSON.stringify({ item: op }),
      }).catch(() => {});
    }
  }
};

export const fetchCollectionOnce = async (
  siteId: string,
  collectionName: string
): Promise<any[]> => {
  const cfg = getErpDbConfig();
  if (cfg.activeEngine === 'firestore_hybrid') {
    if (!hasFirebaseSession()) return [];
    const snap = await getDocs(collection(db, 'sites', siteId, collectionName));
    const items = snap.docs.map((d) => ({ ...normalizeValue(d.data()), id: d.id }));
    return applyScopeFilter(items, collectionName);
  }
  if (shouldUseBackendPg(cfg)) {
    try {
      const res = await pgRequest(
        `/api/db/sites/${encodeURIComponent(siteId)}/${encodeURIComponent(collectionName)}`
      );
      if (Array.isArray(res?.items)) {
        await writeLocalCollection(siteId, collectionName, res.items);
        return applyScopeFilter(res.items, collectionName);
      }
    } catch {
      // fall back to IndexedDB cache
    }
  }
  return applyScopeFilter(await readLocalCollection(siteId, collectionName), collectionName);
};

// =========================================================================
// Shared ERP Configuration Helpers (settings/config)
// =========================================================================
export const getErpSettingsDoc = async (): Promise<any | null> => {
  try {
    const raw = localStorage.getItem('pharmaflow_erp_settings');
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore parse error
  }
  const cfg = getErpDbConfig();
  if (shouldUseBackendPg(cfg)) {
    try {
      const res = await pgRequest('/api/db/settings');
      if (res?.exists && res.data) {
        localStorage.setItem('pharmaflow_erp_settings', JSON.stringify(res.data));
        return res.data;
      }
    } catch {
      // ignore
    }
  }
  if (hasFirebaseSession()) {
    try {
      const snap = await getDoc(doc(db, 'settings', 'config'));
      if (snap.exists()) return snap.data();
    } catch {
      // ignore
    }
  }
  return null;
};

export const subscribeErpSettingsDoc = (onData: (data: any) => void): (() => void) => {
  let disposed = false;
  let fbUnsub: (() => void) | null = null;

  const emitLocal = () => {
    try {
      const raw = localStorage.getItem('pharmaflow_erp_settings');
      if (raw && !disposed) {
        onData(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
  };

  emitLocal();

  const handleUpdated = (ev: Event) => {
    const detail = (ev as CustomEvent)?.detail;
    if (detail && !disposed) {
      onData(detail);
    } else {
      emitLocal();
    }
  };
  window.addEventListener('shekinah:settings-updated', handleUpdated);

  const cfg = getErpDbConfig();
  if (shouldUseBackendPg(cfg)) {
    pgRequest('/api/db/settings')
      .then((res) => {
        if (res?.exists && res.data && !disposed) {
          localStorage.setItem('pharmaflow_erp_settings', JSON.stringify(res.data));
          onData(res.data);
        }
      })
      .catch(() => {
        // ignore if offline or unauthenticated
      });
  }

  if (hasFirebaseSession() && (cfg.activeEngine === 'firestore_hybrid' || cfg.firebaseInterSiteSyncEnabled)) {
    try {
      fbUnsub = onSnapshot(
        doc(db, 'settings', 'config'),
        (snap) => {
          if (snap.exists() && !disposed) {
            onData(snap.data());
          }
        },
        () => {
          // ignore
        }
      );
    } catch {
      // ignore
    }
  }

  return () => {
    disposed = true;
    window.removeEventListener('shekinah:settings-updated', handleUpdated);
    if (fbUnsub) fbUnsub();
  };
};

export const saveErpSettingsPartial = async (
  partial: Record<string, any>,
  updatedBy = 'Administrateur'
): Promise<Record<string, any>> => {
  let existing: Record<string, any> = {};
  try {
    const raw = localStorage.getItem('pharmaflow_erp_settings');
    if (raw) existing = JSON.parse(raw);
  } catch {
    // ignore parse error
  }

  const nowIso = new Date().toISOString();
  const merged = {
    ...existing,
    ...partial,
    updatedAt: nowIso,
    updatedBy,
  };

  localStorage.setItem('pharmaflow_erp_settings', JSON.stringify(merged));
  window.dispatchEvent(new CustomEvent('shekinah:settings-updated', { detail: merged }));

  const cfg = getErpDbConfig();
  const shouldSyncPg =
    cfg.activeEngine === 'postgres_local' ||
    cfg.activeEngine === 'cloud_sql_postgres' ||
    (cfg.firebaseInterSiteSyncEnabled &&
      (cfg.onlineSyncTarget === 'cloud_sql_postgres' || cfg.onlineSyncTarget === 'both'));

  let pgSynced = !shouldSyncPg;
  if (shouldSyncPg) {
    const token = await getBackendAuthToken();
    if (token) {
      try {
        const res = await fetch('/api/db/settings', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(merged),
        });
        pgSynced = res.ok;
      } catch (err) {
        pgSynced = false;
        console.warn('Sauvegarde PostgreSQL settings mise en file hors-ligne:', err);
      }
    } else {
      pgSynced = false;
    }
  }

  const shouldSyncFb =
    cfg.activeEngine === 'firestore_hybrid' ||
    (cfg.firebaseInterSiteSyncEnabled && cfg.onlineSyncTarget !== 'cloud_sql_postgres');

  if (!pgSynced || shouldSyncFb) {
    const op = await enqueueSyncOp({
      siteId: 'global',
      collectionName: 'settings',
      docId: 'config',
      opType: 'SETTINGS',
      payload: merged,
      pgSynced,
      cloudSynced: !shouldSyncFb,
    });
    if (pgSynced && shouldSyncFb) {
      pgRequest('/api/sync/enqueue', {
        method: 'POST',
        body: JSON.stringify({ item: op }),
      }).catch(() => {});
    }
  }

  return merged;
};
