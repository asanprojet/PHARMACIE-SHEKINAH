import { useCallback, useEffect, useState } from 'react';
import {
  RotateCcw,
  Camera,
  Trash2,
  ShieldAlert,
  History,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  HardDrive,
  Lock,
  Download,
  Upload,
  ShieldCheck,
  FileJson,
} from 'lucide-react';
import Modal from '../Modal';
import { useAuth } from '../AuthContext';
import { useToast } from '../ToastContext';
import { getBackendAuthToken } from '../lib/erpDb';

interface SnapshotMeta {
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

interface ReadinessPayload {
  checkedAt: string;
  checks: {
    databaseConnected: boolean;
    signingSecretPersistent: boolean;
    signingSecretSource: 'env' | 'postgres' | 'ephemeral';
    envAdminPasscodeSet: boolean;
    rateLimitingActive: boolean;
    legalRegistersImmutable: boolean;
    sitePaired: boolean;
    authorizedGoogleEmailsCount: number;
    lastBackupAt: string | null;
    snapshotsCount: number;
    dataGrantsCount: number;
    erpRecordsCount: number;
    legalRecordsCount: number;
    offlineQueueStats?: {
      pendingCount?: number;
      failedCount?: number;
    };
    powerRecoveryCount: number;
  };
}

interface BackupIntegritySummary {
  schemaVersion: number;
  exportedAt: string | null;
  exportedBy: string;
  service: string;
  validRecordsCount: number;
  legalRecordsInBackup: number;
  skippedInvalidCount: number;
  sitesCount: number;
  settingsKeys: string[];
  warnings: string[];
}

const LAST_EXPORT_STORAGE_KEY = 'shekinah_last_external_backup_at';

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function clearLocalErpCaches(includeSyncConfigCache: boolean) {
  try {
    const keysToRemove = [
      'pharmaflow_erp_settings',
      'shekinah_erp_local_cache_v1',
      'shekinah_sync_outbox_fallback_v1',
    ];
    if (includeSyncConfigCache) {
      keysToRemove.push('shekinah_site_sync_config_v1');
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase('shekinah_sync_outbox_v1');
    }
  } catch {
    // ignore
  }
}

export default function ArchitectResetPanel() {
  const { logout } = useAuth();
  const { showToast } = useToast();

  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Snapshot (État X)
  const [newLabel, setNewLabel] = useState('');
  const [newNote, setNewNote] = useState('');
  const [creating, setCreating] = useState(false);

  // Restore modal state
  const [restoreTarget, setRestoreTarget] = useState<SnapshotMeta | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [includeRbacAndLicense, setIncludeRbacAndLicense] = useState(true);
  const [keepSyncPairing, setKeepSyncPairing] = useState(true);
  const [restoring, setRestoring] = useState(false);

  // Inline delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Factory Reset modal state
  const [factoryModalOpen, setFactoryModalOpen] = useState(false);
  const [factoryScope, setFactoryScope] = useState<'data_only' | 'full_factory'>('data_only');
  const [keepAdminAndPairing, setKeepAdminAndPairing] = useState(true);
  const [preserveLegalRegisters, setPreserveLegalRegisters] = useState(true);
  const [factoryConfirmText, setFactoryConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  // Production readiness & external backup export / import
  const [readiness, setReadiness] = useState<ReadinessPayload | null>(null);
  const [checkingReadiness, setCheckingReadiness] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [lastExternalExportAt, setLastExternalExportAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_EXPORT_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRawBackup, setImportRawBackup] = useState<Record<string, unknown> | null>(null);
  const [importIntegrity, setImportIntegrity] = useState<BackupIntegritySummary | null>(null);
  const [validatingImport, setValidatingImport] = useState(false);
  const [importConfirmText, setImportConfirmText] = useState('');
  const [importPreserveLegal, setImportPreserveLegal] = useState(true);
  const [importIncludeRbac, setImportIncludeRbac] = useState(true);
  const [importKeepSync, setImportKeepSync] = useState(true);
  const [importingBackup, setImportingBackup] = useState(false);

  const authFetch = useCallback(async (url: string, options: RequestInit = {}) => {
    const token = await getBackendAuthToken();
    if (!token) {
      throw new Error('Session Architecte authentifiée requise.');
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

  const loadSnapshots = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const json = await authFetch('/api/system/snapshots');
      setSnapshots(Array.isArray(json?.snapshots) ? json.snapshots : []);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger les points de restauration.');
    } finally {
      setLoadingList(false);
    }
  }, [authFetch]);

  useEffect(() => {
    loadSnapshots();
  }, [loadSnapshots]);

  const handleCheckReadiness = async () => {
    setCheckingReadiness(true);
    try {
      const json = await authFetch('/api/system/readiness');
      if (json?.checks) {
        setReadiness({ checkedAt: json.checkedAt, checks: json.checks });
        showToast('Diagnostic de production mis à jour.', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Impossible de lancer le diagnostic de production.', 'error');
    } finally {
      setCheckingReadiness(false);
    }
  };

  const handleExportBackup = async () => {
    setExportingBackup(true);
    try {
      const token = await getBackendAuthToken();
      if (!token) {
        throw new Error('Session Architecte authentifiée requise.');
      }
      const res = await fetch('/api/system/export-backup', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || `Erreur serveur HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const dateTag = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `shekinah-pharma-backup-${dateTag}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const exportIso = new Date().toISOString();
      setLastExternalExportAt(exportIso);
      try {
        localStorage.setItem(LAST_EXPORT_STORAGE_KEY, exportIso);
      } catch {
        // ignore
      }
      showToast('Sauvegarde JSON externe téléchargée (sans mots de passe ni clés).', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Échec de l’export de la sauvegarde.', 'error');
    } finally {
      setExportingBackup(false);
    }
  };

  const backupIsOverdue = (() => {
    if (!lastExternalExportAt) return true;
    const ms = new Date(lastExternalExportAt).getTime();
    if (Number.isNaN(ms)) return true;
    return Date.now() - ms > 24 * 60 * 60 * 1000;
  })();

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setValidatingImport(true);
    setImportIntegrity(null);
    setImportRawBackup(null);
    setImportFileName(file.name);
    setImportConfirmText('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const checkJson = await authFetch('/api/system/import-backup', {
        method: 'POST',
        body: JSON.stringify({ dryRun: true, backup: parsed }),
      });
      setImportRawBackup(parsed);
      setImportIntegrity(checkJson.integrity as BackupIntegritySummary);
      showToast('Intégrité du fichier vérifiée. Vous pouvez confirmer la restauration.', 'success');
    } catch (err: any) {
      setImportFileName('');
      showToast(err?.message || 'Fichier JSON invalide ou non compatible.', 'error');
    } finally {
      setValidatingImport(false);
      e.target.value = '';
    }
  };

  const handleConfirmImportBackup = async () => {
    if (!importRawBackup || !importIntegrity) return;
    if (importConfirmText.trim().toUpperCase() !== 'IMPORTER') {
      showToast('Saisissez exactement IMPORTER pour confirmer.', 'error');
      return;
    }
    setImportingBackup(true);
    try {
      const json = await authFetch('/api/system/import-backup', {
        method: 'POST',
        body: JSON.stringify({
          dryRun: false,
          confirmation: 'IMPORTER',
          preserveLegalRegisters: importPreserveLegal,
          includeRbacAndLicense: importIncludeRbac,
          keepSyncPairing: importKeepSync,
          backup: importRawBackup,
        }),
      });
      clearLocalErpCaches(!importKeepSync);
      setImportModalOpen(false);
      setImportRawBackup(null);
      setImportIntegrity(null);
      setImportConfirmText('');
      showToast(
        `Sauvegarde restaurée (${json?.restoredRecordsCount ?? 0} enregistrements, ${
          json?.restoredSitesCount ?? 0
        } sites). Rechargement…`,
        'success'
      );
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err: any) {
      showToast(err?.message || 'Impossible de restaurer cette sauvegarde.', 'error');
    } finally {
      setImportingBackup(false);
    }
  };

  const handleCaptureSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    if (label.length < 2) {
      showToast('Veuillez saisir un nom pour cet état (ex. Clôture Janvier).', 'error');
      return;
    }
    setCreating(true);
    try {
      const json = await authFetch('/api/system/snapshots', {
        method: 'POST',
        body: JSON.stringify({ label, note: newNote.trim() }),
      });
      setSnapshots(Array.isArray(json?.snapshots) ? json.snapshots : []);
      setNewLabel('');
      setNewNote('');
      showToast(`État « ${label} » enregistré durablement sur PostgreSQL.`, 'success');
    } catch (err: any) {
      showToast(err?.message || "Impossible de créer l'état de restauration.", 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    setDeletingId(id);
    try {
      const json = await authFetch(`/api/system/snapshots/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      setSnapshots(Array.isArray(json?.snapshots) ? json.snapshots : []);
      setConfirmDeleteId(null);
      showToast('Point de restauration supprimé.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Suppression impossible.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    if (restoreConfirmText.trim().toUpperCase() !== 'RESTAURER') {
      showToast('Saisissez exactement RESTAURER pour confirmer.', 'error');
      return;
    }
    setRestoring(true);
    try {
      const json = await authFetch('/api/system/restore', {
        method: 'POST',
        body: JSON.stringify({
          snapshotId: restoreTarget.id,
          confirmation: 'RESTAURER',
          includeRbacAndLicense,
          keepSyncPairing,
        }),
      });
      clearLocalErpCaches(!keepSyncPairing);
      setRestoreTarget(null);
      setRestoreConfirmText('');
      showToast(
        `Système restauré à l’état « ${restoreTarget.label} » (${json?.restoredRecordsCount ?? 0} enregistrements). Rechargement…`,
        'success'
      );
      window.setTimeout(() => {
        window.location.reload();
      }, 900);
    } catch (err: any) {
      showToast(err?.message || 'Restauration échouée.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const requiredFactoryPhrase = factoryScope === 'full_factory' ? 'USINE' : 'REINITIALISER';

  const handleConfirmFactoryReset = async () => {
    if (factoryConfirmText.trim().toUpperCase() !== requiredFactoryPhrase) {
      showToast(`Saisissez exactement ${requiredFactoryPhrase} pour confirmer.`, 'error');
      return;
    }
    setResetting(true);
    try {
      const json = await authFetch('/api/system/factory-reset', {
        method: 'POST',
        body: JSON.stringify({
          scope: factoryScope,
          keepAdminAndPairing: factoryScope === 'full_factory' ? keepAdminAndPairing : true,
          preserveLegalRegisters,
          confirmation: requiredFactoryPhrase,
        }),
      });
      clearLocalErpCaches(factoryScope === 'full_factory' && !keepAdminAndPairing);
      setFactoryModalOpen(false);
      setFactoryConfirmText('');
      showToast(
        factoryScope === 'full_factory'
          ? 'Réinitialisation aux valeurs d’usine effectuée. Une sauvegarde de sécurité a été créée. Rechargement…'
          : 'Remise à zéro des données opérationnelles effectuée. Rechargement…',
        'success'
      );
      if (json?.requiresRelogin) {
        await logout();
      }
      window.setTimeout(() => {
        window.location.reload();
      }, 900);
    } catch (err: any) {
      showToast(err?.message || 'Réinitialisation impossible.', 'error');
    } finally {
      setResetting(false);
    }
  };

  const getKindBadge = (kind: SnapshotMeta['kind']) => {
    if (kind === 'auto_before_factory') {
      return {
        label: 'Auto (avant usine)',
        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    }
    if (kind === 'auto_before_restore') {
      return {
        label: 'Auto (avant restauration)',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    }
    return {
      label: 'État manuel',
      cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    };
  };

  return (
    <div className="space-y-5 lg:space-y-6 max-w-6xl 2xl:max-w-7xl">
      {/* Restricted banner */}
      <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
        <Lock size={18} className="text-amber-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold text-amber-300 text-sm">
            Zone réservée exclusivement à l’Architecte Système
          </div>
          <p className="mt-1 text-amber-100/90">
            Toutes les opérations de capture, restauration et réinitialisation sont vérifiées côté
            serveur : aucun autre rôle (pharmacien, caissier, comptable, gestionnaire) n’y a accès.
            Une sauvegarde automatique de sécurité est toujours créée sur PostgreSQL avant toute
            restauration ou réinitialisation d’usine.
          </p>
        </div>
      </div>

      {/* 0. DIAGNOSTIC DE PRODUCTION & EXPORT EXTERNE */}
      <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={20} className="text-emerald-400 shrink-0" />
            <div>
              <h3 className="font-bold text-sm sm:text-base text-white">
                État de Production &amp; Sauvegarde Externe
              </h3>
              <p className="text-xs text-slate-400">
                Vérifiez les sécurités actives avant la mise en service et téléchargez une copie
                JSON hors serveur (sans mots de passe ni clés secrètes).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCheckReadiness}
              disabled={checkingReadiness}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw size={13} className={checkingReadiness ? 'animate-spin' : ''} />
              {checkingReadiness ? 'Vérification…' : 'Vérifier l’état de production'}
            </button>
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={exportingBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Download size={13} />
              {exportingBackup ? 'Export…' : 'Exporter (JSON)'}
            </button>
            <button
              type="button"
              onClick={() => {
                setImportModalOpen(true);
                setImportConfirmText('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 text-xs font-bold cursor-pointer"
            >
              <Upload size={13} />
              Restaurer (JSON)
            </button>
          </div>
        </div>

        {/* Daily external backup reminder */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border text-xs ${
            backupIsOverdue
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {backupIsOverdue ? (
              <AlertTriangle size={15} className="text-amber-400 shrink-0" />
            ) : (
              <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
            )}
            <span>
              {lastExternalExportAt
                ? backupIsOverdue
                  ? `Rappel : dernière sauvegarde JSON externe effectuée le ${formatDateTime(
                      lastExternalExportAt
                    )} (> 24 h).`
                  : `Sauvegarde externe à jour (exportée le ${formatDateTime(lastExternalExportAt)}).`
                : 'Rappel quotidien : aucune sauvegarde JSON externe enregistrée sur ce navigateur.'}
            </span>
          </div>
          {backupIsOverdue && (
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={exportingBackup}
              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
            >
              Sauvegarder maintenant
            </button>
          )}
        </div>

        {readiness && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {[
                {
                  label: 'Base PostgreSQL',
                  ok: readiness.checks.databaseConnected,
                  detail: readiness.checks.databaseConnected
                    ? `Connectée (${readiness.checks.erpRecordsCount} enreg.)`
                    : 'Hors ligne',
                },
                {
                  label: 'Clé de signature de session',
                  ok: readiness.checks.signingSecretPersistent,
                  detail:
                    readiness.checks.signingSecretSource === 'env'
                      ? 'Variable d’environnement (recommandé)'
                      : readiness.checks.signingSecretSource === 'postgres'
                      ? 'Persistée sur PostgreSQL'
                      : 'Éphémère (à configurer)',
                },
                {
                  label: 'Code d’accès Admin serveur',
                  ok: readiness.checks.envAdminPasscodeSet,
                  detail: readiness.checks.envAdminPasscodeSet
                    ? 'Configuré dans les secrets'
                    : 'Non défini (à ajouter en prod)',
                },
                {
                  label: 'Protection anti-force brute',
                  ok: readiness.checks.rateLimitingActive,
                  detail: 'Verrouillage temporaire actif',
                },
                {
                  label: 'Registres légaux immuables',
                  ok: readiness.checks.legalRegistersImmutable,
                  detail: `Audit & stupéfiants protégés (${readiness.checks.legalRecordsCount})`,
                },
                {
                  label: 'Appairage Google du site',
                  ok: readiness.checks.sitePaired,
                  detail: readiness.checks.sitePaired
                    ? `${readiness.checks.authorizedGoogleEmailsCount} e-mail(s) autorisé(s)`
                    : 'Non appairé',
                },
                {
                  label: 'Points de restauration',
                  ok: readiness.checks.snapshotsCount > 0,
                  detail: `${readiness.checks.snapshotsCount} état(s) sauvegardé(s)`,
                },
                {
                  label: 'File d’attente hors-ligne',
                  ok: (readiness.checks.offlineQueueStats?.failedCount ?? 0) === 0,
                  detail: `${readiness.checks.offlineQueueStats?.pendingCount ?? 0} en attente · ${
                    readiness.checks.offlineQueueStats?.failedCount ?? 0
                  } en erreur`,
                },
                {
                  label: 'Dernière sauvegarde config',
                  ok: Boolean(readiness.checks.lastBackupAt),
                  detail: readiness.checks.lastBackupAt
                    ? formatDateTime(readiness.checks.lastBackupAt)
                    : 'Aucune sauvegarde récente',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`p-3 rounded-xl border ${
                    item.ok
                      ? 'bg-emerald-500/8 border-emerald-500/25'
                      : 'bg-amber-500/8 border-amber-500/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">{item.label}</span>
                    {item.ok ? (
                      <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">{item.detail}</div>
                </div>
              ))}
            </div>
            <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
              <span>Vérifié le : {formatDateTime(readiness.checkedAt)}</span>
              <span>Délégations actives : {readiness.checks.dataGrantsCount}</span>
              <span>Reprises après coupure : {readiness.checks.powerRecoveryCount}</span>
            </div>
          </div>
        )}
      </div>

      {/* 1. CREATE SNAPSHOT (ÉTAT X) */}
      <form
        onSubmit={handleCaptureSnapshot}
        className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-800">
          <Camera size={20} className="text-blue-400 shrink-0" />
          <div>
            <h3 className="font-bold text-sm sm:text-base text-white">
              Capturer un État X (Point de Restauration)
            </h3>
            <p className="text-xs text-slate-400">
              Enregistre sur PostgreSQL un instantané complet des données ERP, paramètres, rôles
              RBAC, licence et file de synchronisation.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Nom de l’état <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="ex. État avant inventaire annuel / Mise en service"
              maxLength={100}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Note ou commentaire (optionnel)
            </label>
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="ex. Taux 2230 CDF, 3 sites configurés…"
              maxLength={300}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 disabled:opacity-50 cursor-pointer"
          >
            <HardDrive size={14} />
            {creating ? 'Capture en cours…' : 'Enregistrer cet État X sur PostgreSQL'}
          </button>
        </div>
      </form>

      {/* 2. RESTORE TO STATE X */}
      <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <History size={20} className="text-emerald-400 shrink-0" />
            <div>
              <h3 className="font-bold text-sm sm:text-base text-white">
                Réinitialiser à un État X ({snapshots.length})
              </h3>
              <p className="text-xs text-slate-400">
                Choisissez un point de restauration enregistré pour ramener l’application à cet état
                exact (15 derniers états conservés).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadSnapshots}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw size={13} className={loadingList ? 'animate-spin' : ''} />
            Actualiser
          </button>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            <AlertTriangle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loadingList ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Chargement des points de restauration…
          </div>
        ) : snapshots.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
            Aucun État X enregistré pour le moment. Créez votre premier point de restauration
            ci-dessus.
          </div>
        ) : (
          <div className="space-y-2.5">
            {snapshots.map((snap) => {
              const badge = getKindBadge(snap.kind);
              const isDeletingThis = deletingId === snap.id;
              return (
                <div
                  key={snap.id}
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#070b14]/80 border border-slate-800"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-white text-sm truncate">{snap.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    {snap.note && <p className="text-xs text-slate-400">{snap.note}</p>}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 tabular-nums">
                      <span>Date : {formatDateTime(snap.createdAt)}</span>
                      <span>Par : {snap.createdBy}</span>
                      <span>{snap.counts.erpRecords} enregistrements</span>
                      <span>
                        {snap.counts.users} utilisateurs · {snap.counts.roles} rôles
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreTarget(snap);
                        setRestoreConfirmText('');
                        setIncludeRbacAndLicense(true);
                        setKeepSyncPairing(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 text-xs font-bold cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      Restaurer cet état
                    </button>

                    {confirmDeleteId === snap.id ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                        <span className="text-[11px] text-rose-300 font-semibold">Supprimer ?</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSnapshot(snap.id)}
                          disabled={isDeletingThis}
                          className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isDeletingThis ? '…' : 'Oui'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                        >
                          Non
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(snap.id)}
                        aria-label={`Supprimer ${snap.label}`}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. FACTORY RESET DANGER ZONE */}
      <div className="bg-[#0c1222] border border-rose-500/40 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-rose-500/20">
          <ShieldAlert size={20} className="text-rose-400 shrink-0" />
          <div>
            <h3 className="font-bold text-sm sm:text-base text-rose-300">
              Réinitialisation Système &amp; Valeurs d’Usine
            </h3>
            <p className="text-xs text-slate-400">
              Remet à zéro les données métier ou réinitialise l’ensemble de l’ERP à son état
              d’origine. Une sauvegarde automatique de sécurité est créée avant exécution.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-4 rounded-xl bg-[#070b14]/80 border border-slate-800 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="font-bold text-white text-sm">
                Remise à zéro des données métier
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Efface stocks, lots, ventes, crédits, patients, ordonnances, fournisseurs, achats et
                file d’attente. <strong className="text-emerald-400">Conserve</strong> les
                paramètres, utilisateurs, rôles RBAC, licence et appairage Google.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFactoryScope('data_only');
                setKeepAdminAndPairing(true);
                setPreserveLegalRegisters(true);
                setFactoryConfirmText('');
                setFactoryModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300 text-xs font-bold cursor-pointer"
            >
              <RotateCcw size={14} />
              Réinitialiser les données métier
            </button>
          </div>

          <div className="p-4 rounded-xl bg-rose-950/25 border border-rose-500/30 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="font-bold text-rose-300 text-sm">
                Réinitialisation aux valeurs d’usine
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Efface toutes les données opérationnelles <strong className="text-rose-300">ET</strong>{' '}
                réinitialise les paramètres ERP, sites, rôles RBAC et licence aux valeurs d’origine
                (option pour garder votre compte Architecte &amp; la session Google).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFactoryScope('full_factory');
                setKeepAdminAndPairing(true);
                setPreserveLegalRegisters(true);
                setFactoryConfirmText('');
                setFactoryModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/20 cursor-pointer"
            >
              <ShieldAlert size={14} />
              Réinitialiser aux valeurs d’usine
            </button>
          </div>
        </div>
      </div>

      {/* RESTORE TO STATE X CONFIRMATION MODAL */}
      <Modal
        isOpen={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        title="Confirmer la restauration vers un État X"
        maxWidth="max-w-lg"
      >
        {restoreTarget && (
          <div className="space-y-4 text-xs sm:text-sm">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
              Vous allez restaurer l’application vers{' '}
              <strong>« {restoreTarget.label} »</strong> ({formatDateTime(restoreTarget.createdAt)},{' '}
              {restoreTarget.counts.erpRecords} enregistrements). Une sauvegarde automatique de
              l’état actuel sera créée avant la restauration.
            </div>

            <div className="space-y-2 text-xs text-slate-200">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRbacAndLicense}
                  onChange={(e) => setIncludeRbacAndLicense(e.target.checked)}
                  className="w-4 h-4 accent-blue-500"
                />
                <span>Restaurer aussi les rôles, utilisateurs (RBAC) et la licence</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepSyncPairing}
                  onChange={(e) => setKeepSyncPairing(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500"
                />
                <span>Conserver l’appairage Google et la liste des comptes Admin actuels</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Tapez <span className="font-mono text-emerald-400">RESTAURER</span> pour confirmer
              </label>
              <input
                type="text"
                value={restoreConfirmText}
                onChange={(e) => setRestoreConfirmText(e.target.value)}
                placeholder="RESTAURER"
                className="w-full px-3 py-2 rounded-xl bg-[#070b14] border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={restoring || restoreConfirmText.trim().toUpperCase() !== 'RESTAURER'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                {restoring ? 'Restauration…' : 'Restaurer maintenant'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* FACTORY RESET CONFIRMATION MODAL */}
      <Modal
        isOpen={factoryModalOpen}
        onClose={() => setFactoryModalOpen(false)}
        title={
          factoryScope === 'full_factory'
            ? 'Réinitialisation complète aux valeurs d’usine'
            : 'Remise à zéro des données opérationnelles'
        }
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 text-xs sm:text-sm">
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs leading-relaxed">
            Action critique : une sauvegarde automatique de sécurité sera enregistrée sur PostgreSQL
            juste avant la réinitialisation afin de permettre un retour arrière si besoin.
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-[#070b14] border border-emerald-500/30">
            <input
              type="checkbox"
              checked={preserveLegalRegisters}
              onChange={(e) => setPreserveLegalRegisters(e.target.checked)}
              className="w-4 h-4 accent-emerald-500 mt-0.5"
            />
            <span>
              <strong className="text-emerald-300 block">
                Conserver les registres légaux (journal d’audit &amp; registre stupéfiants)
              </strong>
              <span className="text-slate-400 text-[11px]">
                Recommandé pour la conformité réglementaire. Décocher supprime aussi les journaux
                historiques.
              </span>
            </span>
          </label>

          {factoryScope === 'full_factory' && (
            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer p-3 rounded-xl bg-[#070b14] border border-slate-800">
              <input
                type="checkbox"
                checked={keepAdminAndPairing}
                onChange={(e) => setKeepAdminAndPairing(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 mt-0.5"
              />
              <span>
                <strong className="text-white block">
                  Conserver mon accès Architecte / Admin &amp; la session Google du site
                </strong>
                <span className="text-slate-400 text-[11px]">
                  Décocher efface aussi les mots de passe locaux et l’appairage du site (retour à
                  l’assistant de première installation).
                </span>
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Tapez <span className="font-mono text-rose-400">{requiredFactoryPhrase}</span> pour
              confirmer
            </label>
            <input
              type="text"
              value={factoryConfirmText}
              onChange={(e) => setFactoryConfirmText(e.target.value)}
              placeholder={requiredFactoryPhrase}
              className="w-full px-3 py-2 rounded-xl bg-[#070b14] border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFactoryModalOpen(false)}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleConfirmFactoryReset}
              disabled={resetting || factoryConfirmText.trim().toUpperCase() !== requiredFactoryPhrase}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <ShieldAlert size={14} />
              {resetting ? 'Réinitialisation…' : 'Confirmer la réinitialisation'}
            </button>
          </div>
        </div>
      </Modal>
      {/* EXTERNAL JSON BACKUP IMPORT / DISASTER RECOVERY MODAL */}
      <Modal
        isOpen={importModalOpen}
        onClose={() => {
          if (!importingBackup) setImportModalOpen(false);
        }}
        title="Restaurer depuis une Sauvegarde Externe (JSON)"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 text-xs sm:text-sm">
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-100 text-xs leading-relaxed">
            Sélectionnez un fichier <span className="font-mono">.json</span> exporté par SHEKINAH
            PHARMA. Une vérification d’intégrité s’exécute automatiquement avant toute écriture, et
            un point de restauration de sécurité est créé avant l’import.
          </div>

          <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-slate-700 hover:border-blue-500/60 bg-[#070b14] cursor-pointer transition-colors">
            <FileJson size={28} className="text-blue-400" />
            <span className="text-xs font-semibold text-white">
              {validatingImport
                ? 'Vérification d’intégrité en cours…'
                : importFileName || 'Cliquez pour choisir un fichier backup (.json)'}
            </span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleSelectBackupFile}
              disabled={validatingImport || importingBackup}
              className="hidden"
            />
          </label>

          {importIntegrity && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1.5">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 size={15} />
                  Fichier valide et prêt à être restauré
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-slate-200 tabular-nums pt-1">
                  <span>Enregistrements : <strong>{importIntegrity.validRecordsCount}</strong></span>
                  <span>Sites : <strong>{importIntegrity.sitesCount}</strong></span>
                  <span>Journaux légaux : <strong>{importIntegrity.legalRecordsInBackup}</strong></span>
                  <span>Blocs config : <strong>{importIntegrity.settingsKeys.length}</strong></span>
                </div>
                <div className="text-[11px] text-slate-400 pt-1">
                  Exporté le :{' '}
                  {importIntegrity.exportedAt ? formatDateTime(importIntegrity.exportedAt) : '—'} ·
                  Par : {importIntegrity.exportedBy}
                </div>
              </div>

              {importIntegrity.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] space-y-1">
                  {importIntegrity.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 text-xs text-slate-200">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importPreserveLegal}
                    onChange={(e) => setImportPreserveLegal(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Conserver les registres légaux actuels (audit &amp; stupéfiants)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importIncludeRbac}
                    onChange={(e) => setImportIncludeRbac(e.target.checked)}
                    className="w-4 h-4 accent-blue-500"
                  />
                  <span>Restaurer aussi les rôles, utilisateurs (RBAC) et la licence</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importKeepSync}
                    onChange={(e) => setImportKeepSync(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Conserver l’appairage Google actuel de ce site</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Tapez <span className="font-mono text-blue-400">IMPORTER</span> pour confirmer
                </label>
                <input
                  type="text"
                  value={importConfirmText}
                  onChange={(e) => setImportConfirmText(e.target.value)}
                  placeholder="IMPORTER"
                  className="w-full px-3 py-2 rounded-xl bg-[#070b14] border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={importingBackup}
              onClick={() => setImportModalOpen(false)}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleConfirmImportBackup}
              disabled={
                importingBackup ||
                !importIntegrity ||
                importConfirmText.trim().toUpperCase() !== 'IMPORTER'
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <Upload size={14} />
              {importingBackup ? 'Restauration…' : 'Restaurer la sauvegarde'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
