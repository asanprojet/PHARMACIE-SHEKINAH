export type SyncOpType = 'SET' | 'MERGE' | 'PATCH' | 'INCREMENT' | 'DELETE' | 'SETTINGS';
export type SyncItemStatus = 'PENDING' | 'SYNCING' | 'FAILED' | 'SYNCED';

export interface SyncQueueItem {
  id: string;
  siteId: string;
  collectionName: string;
  docId: string;
  opType: SyncOpType;
  payload: Record<string, any>;
  status: SyncItemStatus;
  pgSynced: boolean;
  cloudSynced: boolean;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string | null;
  originDevice?: string;
}

export interface SyncQueueStats {
  pending: number;
  syncing: number;
  failed: number;
  synced: number;
  pgPending: number;
  cloudPending: number;
  total: number;
}

export interface SiteSyncConfig {
  schemaVersion: number;
  hybridEnabled: boolean;
  siteId: string;
  siteName: string;
  deviceId: string;
  onlineSyncTarget: 'firebase_intersite' | 'cloud_sql_postgres' | 'both' | 'none';
  autoSyncIntervalSeconds: number;
  paired: boolean;
  pairedAt: string | null;
  pairedByEmail: string | null;
  pairedByUid: string | null;
  cloudProjectId: string | null;
  authorizedGoogleEmails: string[];
  lastBackupAt: string | null;
  backupCount: number;
  lastSyncAt: string | null;
  lastSyncSummary: string | null;
  syncScopes: {
    inventory: boolean;
    sales: boolean;
    rates: boolean;
    patients: boolean;
  };
  updatedAt: string;
  updatedBy: string;
}

export interface PowerRecoveryEvent {
  id: string;
  timestamp: string;
  type: 'POWER_RECOVERY' | 'CLEAN_BOOT' | 'SITE_PAIRED' | 'QUEUE_RECOVERED';
  message: string;
  recoveredCount: number;
}

export interface ServerRuntimeState {
  bootId: string;
  bootAt: string;
  lastHeartbeatAt: string;
  cleanShutdown: boolean;
  shutdownAt: string | null;
  recoveryCount: number;
  lastRecoveryAt: string | null;
  uncleanShutdownRecovered: boolean;
  events: PowerRecoveryEvent[];
}

export function sanitizeEmailList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const email = item.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    if (!seen.has(email)) {
      seen.add(email);
      out.push(email);
    }
  }
  return out.slice(0, 20);
}

export function isGoogleEmailAuthorized(
  email: string | null | undefined,
  config: SiteSyncConfig
): boolean {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return false;

  const allowlist = sanitizeEmailList(config.authorizedGoogleEmails);
  const pairedEmail = String(config.pairedByEmail || '').trim().toLowerCase();

  // First-time bootstrap: no paired owner and no allowlist yet -> allow first Google Admin/Architecte
  if (allowlist.length === 0 && !pairedEmail) return true;
  if (allowlist.includes(normalized)) return true;
  if (pairedEmail && pairedEmail === normalized) return true;
  return false;
}

export function createDefaultSiteSyncConfig(): SiteSyncConfig {
  const now = new Date().toISOString();
  return {
    schemaVersion: 2,
    hybridEnabled: true,
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
    deviceId: 'srv-main',
    onlineSyncTarget: 'firebase_intersite',
    autoSyncIntervalSeconds: 15,
    paired: false,
    pairedAt: null,
    pairedByEmail: null,
    pairedByUid: null,
    cloudProjectId: null,
    authorizedGoogleEmails: [],
    lastBackupAt: null,
    backupCount: 0,
    lastSyncAt: null,
    lastSyncSummary: null,
    syncScopes: {
      inventory: true,
      sales: true,
      rates: true,
      patients: true,
    },
    updatedAt: now,
    updatedBy: 'Système',
  };
}

export function normalizeSiteSyncConfig(raw: any): SiteSyncConfig {
  const def = createDefaultSiteSyncConfig();
  if (!raw || typeof raw !== 'object') return def;
  const targetRaw = String(raw.onlineSyncTarget || def.onlineSyncTarget);
  const onlineSyncTarget: SiteSyncConfig['onlineSyncTarget'] =
    targetRaw === 'firebase_intersite' ||
    targetRaw === 'cloud_sql_postgres' ||
    targetRaw === 'both' ||
    targetRaw === 'none'
      ? targetRaw
      : def.onlineSyncTarget;

  const intervalNum = Math.floor(Number(raw.autoSyncIntervalSeconds));
  const pairedByEmail =
    typeof raw.pairedByEmail === 'string' && raw.pairedByEmail.trim()
      ? raw.pairedByEmail.trim().toLowerCase()
      : null;

  const parsedAllowlist = sanitizeEmailList(raw.authorizedGoogleEmails);
  if (parsedAllowlist.length === 0 && pairedByEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pairedByEmail)) {
    parsedAllowlist.push(pairedByEmail);
  }

  const backupCountNum = Math.floor(Number(raw.backupCount));

  return {
    schemaVersion: 2,
    hybridEnabled: raw.hybridEnabled !== undefined ? Boolean(raw.hybridEnabled) : def.hybridEnabled,
    siteId:
      typeof raw.siteId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw.siteId.trim())
        ? raw.siteId.trim()
        : def.siteId,
    siteName:
      typeof raw.siteName === 'string' && raw.siteName.trim() ? raw.siteName.trim() : def.siteName,
    deviceId:
      typeof raw.deviceId === 'string' && raw.deviceId.trim() ? raw.deviceId.trim() : def.deviceId,
    onlineSyncTarget,
    autoSyncIntervalSeconds:
      Number.isFinite(intervalNum) && intervalNum >= 5 ? Math.min(intervalNum, 300) : def.autoSyncIntervalSeconds,
    paired: Boolean(raw.paired),
    pairedAt: typeof raw.pairedAt === 'string' ? raw.pairedAt : null,
    pairedByEmail,
    pairedByUid: typeof raw.pairedByUid === 'string' ? raw.pairedByUid : null,
    cloudProjectId: typeof raw.cloudProjectId === 'string' ? raw.cloudProjectId : null,
    authorizedGoogleEmails: parsedAllowlist,
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
    backupCount: Number.isFinite(backupCountNum) && backupCountNum >= 0 ? backupCountNum : 0,
    lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : null,
    lastSyncSummary: typeof raw.lastSyncSummary === 'string' ? raw.lastSyncSummary : null,
    syncScopes: {
      inventory: raw.syncScopes?.inventory ?? def.syncScopes.inventory,
      sales: raw.syncScopes?.sales ?? def.syncScopes.sales,
      rates: raw.syncScopes?.rates ?? def.syncScopes.rates,
      patients: raw.syncScopes?.patients ?? def.syncScopes.patients,
    },
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : def.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : def.updatedBy,
  };
}

export function computeBackoffMs(attempts: number): number {
  const schedule = [2000, 5000, 15000, 30000, 60000, 120000, 300000];
  const idx = Math.max(0, Math.min(schedule.length - 1, attempts - 1));
  return schedule[idx];
}

export function computeQueueStats(items: SyncQueueItem[]): SyncQueueStats {
  let pending = 0;
  let syncing = 0;
  let failed = 0;
  let synced = 0;
  let pgPending = 0;
  let cloudPending = 0;
  for (const item of items) {
    if (item.status === 'PENDING') pending += 1;
    else if (item.status === 'SYNCING') syncing += 1;
    else if (item.status === 'FAILED') failed += 1;
    else if (item.status === 'SYNCED') synced += 1;
    if (item.status !== 'SYNCED') {
      if (!item.pgSynced) pgPending += 1;
      if (!item.cloudSynced) cloudPending += 1;
    }
  }
  return {
    pending,
    syncing,
    failed,
    synced,
    pgPending,
    cloudPending,
    total: items.length,
  };
}
