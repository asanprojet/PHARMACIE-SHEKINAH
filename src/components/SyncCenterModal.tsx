import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudOff,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Database,
  ShieldCheck,
  Zap,
  Trash2,
  RotateCcw,
  Unlink,
  Link2,
  Clock,
  Server,
  HardDrive,
  Plus,
  X,
} from 'lucide-react';
import Modal from '../Modal';
import { useSync } from '../SyncContext';
import { useRbac } from '../RbacContext';
import { useToast } from '../ToastContext';
import { useAuth } from '../AuthContext';
import type { SiteSyncConfig, SyncQueueItem } from '../lib/syncTypes';

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getStatusBadge(status: SyncQueueItem['status']) {
  switch (status) {
    case 'SYNCED':
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    case 'SYNCING':
      return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
    case 'FAILED':
      return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
    default:
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  }
}

function getStatusLabel(status: SyncQueueItem['status']) {
  switch (status) {
    case 'SYNCED':
      return 'Synchronisée';
    case 'SYNCING':
      return 'En cours…';
    case 'FAILED':
      return 'Échec';
    default:
      return 'En attente';
  }
}

function getEventBadge(type: string) {
  switch (type) {
    case 'POWER_RECOVERY':
      return {
        cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        label: 'Reprise coupure',
      };
    case 'SITE_PAIRED':
      return {
        cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
        label: 'Appairage site',
      };
    case 'QUEUE_RECOVERED':
      return {
        cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        label: 'File restaurée',
      };
    default:
      return {
        cls: 'bg-slate-700/60 text-slate-300 border-slate-600/50',
        label: 'Démarrage propre',
      };
  }
}

export default function SyncCenterModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const {
    syncConfig,
    runtimeState,
    queueItems,
    queueStats,
    isOnline,
    isGoogleSessionActive,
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
  } = useSync();
  const { hasPermission, actualRole } = useRbac();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const canManageSync =
    hasPermission('settings', 'edit') ||
    actualRole?.id === 'super_admin' ||
    actualRole?.id === 'owner' ||
    currentUser?.role === 'super_admin';

  const [siteIdInput, setSiteIdInput] = useState(syncConfig.siteId);
  const [siteNameInput, setSiteNameInput] = useState(syncConfig.siteName);
  const [deviceIdInput, setDeviceIdInput] = useState(syncConfig.deviceId);
  const [hybridEnabled, setHybridEnabled] = useState(syncConfig.hybridEnabled);
  const [target, setTarget] = useState<SiteSyncConfig['onlineSyncTarget']>(
    syncConfig.onlineSyncTarget
  );
  const [intervalSec, setIntervalSec] = useState(syncConfig.autoSyncIntervalSeconds);
  const [scopes, setScopes] = useState(syncConfig.syncScopes);
  const [authorizedEmails, setAuthorizedEmails] = useState<string[]>(
    syncConfig.authorizedGoogleEmails || []
  );
  const [newEmailInput, setNewEmailInput] = useState('');

  const [pairing, setPairing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const [unpairing, setUnpairing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSiteIdInput(syncConfig.siteId);
    setSiteNameInput(syncConfig.siteName);
    setDeviceIdInput(syncConfig.deviceId);
    setHybridEnabled(syncConfig.hybridEnabled);
    setTarget(syncConfig.onlineSyncTarget);
    setIntervalSec(syncConfig.autoSyncIntervalSeconds);
    setScopes(syncConfig.syncScopes);
    setAuthorizedEmails(syncConfig.authorizedGoogleEmails || []);
    setNewEmailInput('');
    setConfirmUnpair(false);
  }, [isOpen, syncConfig]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshSyncStatus();
    } finally {
      setRefreshing(false);
    }
  };

  const handlePair = async () => {
    setPairing(true);
    try {
      await pairSiteWithGoogle(siteIdInput.trim() || undefined, siteNameInput.trim() || undefined);
      showToast('Site connecté et appairé avec Google. La session est conservée sur ce poste.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible de connecter le compte Google pour ce site.', 'error');
    } finally {
      setPairing(false);
    }
  };

  const handleUnpair = async () => {
    setUnpairing(true);
    try {
      await unpairSite();
      setConfirmUnpair(false);
      showToast('Appairage Google dissocié pour ce site.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Impossible de dissocier le site.', 'error');
    } finally {
      setUnpairing(false);
    }
  };

  const handleAddAuthorizedEmail = () => {
    const clean = newEmailInput.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      showToast('Veuillez saisir une adresse e-mail Google valide.', 'error');
      return;
    }
    if (authorizedEmails.includes(clean)) {
      setNewEmailInput('');
      return;
    }
    setAuthorizedEmails((prev) => [...prev, clean]);
    setNewEmailInput('');
  };

  const handleRemoveAuthorizedEmail = (email: string) => {
    setAuthorizedEmails((prev) => prev.filter((e) => e !== email));
  };

  const handleBackupPg = async () => {
    setBackingUp(true);
    try {
      await triggerBackupNow();
      showToast(
        'Configuration hybride, liste des comptes Admin et file d’attente sauvegardées sur PostgreSQL.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la sauvegarde PostgreSQL.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await updateSyncConfig({
        siteId: siteIdInput.trim() || syncConfig.siteId,
        siteName: siteNameInput.trim() || syncConfig.siteName,
        deviceId: deviceIdInput.trim() || syncConfig.deviceId,
        hybridEnabled,
        onlineSyncTarget: target,
        autoSyncIntervalSeconds: intervalSec,
        authorizedGoogleEmails: authorizedEmails,
        syncScopes: scopes,
      });
      showToast('Configuration hybride et sauvegarde PostgreSQL mises à jour.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la sauvegarde de la configuration hybride.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const pendingTotal = queueStats.pending + queueStats.syncing;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Centre de Synchronisation Hybride & Reprise Hors-Ligne"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-5 text-xs sm:text-sm">
        {/* 1. KPI STATUS STRIP */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              {isOnline ? (
                <Cloud size={14} className="text-emerald-400" />
              ) : (
                <CloudOff size={14} className="text-amber-400" />
              )}
              <span>État réseau</span>
            </div>
            <div className={`text-sm font-bold ${isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
              {isOnline ? 'En ligne' : 'Hors-ligne'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {isOnline ? 'Auto-synchro active' : 'Écriture locale sécurisée'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <ShieldCheck
                size={14}
                className={isGoogleSessionActive ? 'text-blue-400' : 'text-amber-400'}
              />
              <span>Session Google</span>
            </div>
            <div
              className={`text-sm font-bold ${
                isGoogleSessionActive ? 'text-blue-400' : 'text-amber-400'
              }`}
            >
              {isGoogleSessionActive ? 'Active (persistante)' : syncConfig.paired ? 'À reconnecter' : 'Non appairée'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {syncConfig.pairedByEmail || 'Connexion unique au 1er lancement'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Database size={14} className="text-indigo-400" />
              <span>File d’attente</span>
            </div>
            <div className="text-sm font-bold text-white tabular-nums">
              {pendingTotal > 0 || queueStats.failed > 0 ? (
                <span className={queueStats.failed > 0 ? 'text-rose-400' : 'text-amber-400'}>
                  {pendingTotal} en att. · {queueStats.failed} échec(s)
                </span>
              ) : (
                <span className="text-emerald-400">À jour</span>
              )}
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums truncate">
              {queueStats.synced} synchronisée(s) · {queueStats.pgPending} PG en att.
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Zap size={14} className="text-amber-400" />
              <span>Dernière synchro</span>
            </div>
            <div className="text-xs font-bold text-slate-100 truncate">
              {formatDateTime(syncConfig.lastSyncAt)}
            </div>
            <div className="text-[11px] text-slate-400 truncate tabular-nums">
              {runtimeState?.recoveryCount
                ? `${runtimeState.recoveryCount} reprise(s) après coupure`
                : 'Aucune coupure détectée'}
            </div>
          </div>
        </div>

        {/* 1b. NEW SITE DEPLOYMENT CHECKLIST */}
        <section className="rounded-2xl bg-slate-900/50 border border-slate-800 p-3.5 space-y-2.5">
          <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
            <ShieldCheck size={15} className="text-emerald-400" />
            Checklist de mise en service de ce site
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
            {[
              {
                label: 'Réseau & poste actif',
                ok: isOnline,
                hint: isOnline ? 'Connecté' : 'Mode hors-ligne actif',
              },
              {
                label: 'Appairage Google du site',
                ok: syncConfig.paired,
                hint: syncConfig.paired ? 'Effectué (unique)' : 'À faire 1 seule fois',
              },
              {
                label: 'E-mails Admin autorisés',
                ok: syncConfig.authorizedGoogleEmails.length > 0,
                hint: `${syncConfig.authorizedGoogleEmails.length} compte(s) autorisé(s)`,
              },
              {
                label: 'Sauvegarde config PostgreSQL',
                ok: Boolean(syncConfig.lastBackupAt),
                hint: syncConfig.lastBackupAt ? 'À jour' : 'Cliquez Sauvegarder',
              },
              {
                label: 'File d’attente hors-ligne',
                ok: queueStats.failed === 0,
                hint: queueStats.failed === 0 ? 'Aucune erreur' : `${queueStats.failed} en échec`,
              },
              {
                label: 'Identité site définie',
                ok: Boolean(syncConfig.siteId && syncConfig.siteName),
                hint: syncConfig.siteName || 'À nommer',
              },
            ].map((step) => (
              <div
                key={step.label}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border ${
                  step.ok
                    ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-200'
                    : 'bg-amber-500/8 border-amber-500/25 text-amber-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{step.label}</div>
                  <div className="text-[10px] opacity-80 truncate">{step.hint}</div>
                </div>
                {step.ok ? (
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                )}
              </div>
            ))}
          </div>
        </section>

        {/* 2. FIRST-LAUNCH GOOGLE PAIRING */}
        <section className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 size={16} className="text-blue-400" />
              <h4 className="font-bold text-white text-sm">
                Appairage initial du site (1 seule connexion Google)
              </h4>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                syncConfig.paired && isGoogleSessionActive
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : syncConfig.paired
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              {syncConfig.paired && isGoogleSessionActive
                ? 'Site appairé & actif'
                : syncConfig.paired
                ? 'Appairé (session locale requise)'
                : 'À appairer'}
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Les utilisateurs standards se connectent en local uniquement ; seuls les comptes{' '}
            <strong className="text-slate-200">Admin / Architecte</strong> autorisés peuvent se
            connecter avec Google. Une fois le site appairé, la session Google{' '}
            <strong className="text-slate-200">reste active même après déconnexion</strong> d’un
            utilisateur, fermeture du navigateur ou redémarrage du serveur (elle n’est coupée que
            via le bouton <strong>Dissocier</strong>). PostgreSQL sauvegarde de façon redondante
            l’état d’appairage, la liste autorisée, la configuration hybride et la file d’attente —
            sans jamais stocker de mot de passe ni de jeton OAuth brut.
          </p>

          <div className="rounded-xl bg-[#070b14]/70 border border-slate-800 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
                <HardDrive size={13} className="text-emerald-400" />
                <span>Sauvegarde PostgreSQL redondante</span>
              </div>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {syncConfig.lastBackupAt
                  ? `Dernière : ${formatDateTime(syncConfig.lastBackupAt)} (#${syncConfig.backupCount || 1})`
                  : 'Aucune sauvegarde manuelle encore enregistrée'}
              </span>
            </div>
            {canManageSync && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBackupPg}
                  disabled={backingUp}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <HardDrive size={12} />
                  {backingUp ? 'Sauvegarde…' : 'Sauvegarder sur PostgreSQL'}
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#070b14]/70 border border-slate-800 p-3 space-y-2">
            <div className="text-[11px] font-bold text-slate-200">
              Comptes Google Admin / Architecte autorisés
            </div>
            <div className="flex flex-wrap gap-1.5">
              {authorizedEmails.length === 0 ? (
                <span className="text-[11px] text-amber-400">
                  Aucun e-mail restreint pour le moment : le premier compte Google qui s’appaire deviendra automatiquement l’Admin autorisé.
                </span>
              ) : (
                authorizedEmails.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[11px] font-medium"
                  >
                    <span>{email}</span>
                    {canManageSync && (
                      <button
                        type="button"
                        onClick={() => handleRemoveAuthorizedEmail(email)}
                        aria-label={`Retirer ${email}`}
                        className="text-blue-300 hover:text-rose-300 cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
            {canManageSync && (
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  type="email"
                  value={newEmailInput}
                  onChange={(e) => setNewEmailInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddAuthorizedEmail();
                    }
                  }}
                  placeholder="ex. admin@votre-domaine.com"
                  className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={handleAddAuthorizedEmail}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  <Plus size={13} />
                  Ajouter
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Identifiant du site
              </label>
              <input
                type="text"
                value={siteIdInput}
                onChange={(e) => setSiteIdInput(e.target.value)}
                disabled={!canManageSync}
                placeholder="site1"
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Nom du site
              </label>
              <input
                type="text"
                value={siteNameInput}
                onChange={(e) => setSiteNameInput(e.target.value)}
                disabled={!canManageSync}
                placeholder="Pharmacie Centrale"
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Identifiant serveur / poste
              </label>
              <input
                type="text"
                value={deviceIdInput}
                onChange={(e) => setDeviceIdInput(e.target.value)}
                disabled={!canManageSync}
                placeholder="srv-main"
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500 disabled:opacity-60"
              />
            </div>
          </div>

          {syncConfig.paired && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-300 bg-[#070b14]/70 border border-slate-800 rounded-lg px-3 py-2">
              <span>
                Compte : <strong className="text-white">{syncConfig.pairedByEmail || '—'}</strong>
              </span>
              <span>
                Appairé le : <strong className="text-white">{formatDateTime(syncConfig.pairedAt)}</strong>
              </span>
              {syncConfig.cloudProjectId && (
                <span>
                  Projet cloud : <strong className="text-blue-400">{syncConfig.cloudProjectId}</strong>
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {canManageSync && (
              <button
                type="button"
                onClick={handlePair}
                disabled={pairing}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck size={14} />
                {pairing
                  ? 'Connexion en cours…'
                  : syncConfig.paired && isGoogleSessionActive
                  ? 'Ré-appairer avec Google'
                  : syncConfig.paired
                  ? 'Reconnecter Google'
                  : 'Connecter & Appairer ce Site avec Google'}
              </button>
            )}

            {canManageSync && syncConfig.paired && !confirmUnpair && (
              <button
                type="button"
                onClick={() => setConfirmUnpair(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 cursor-pointer"
              >
                <Unlink size={13} />
                Dissocier
              </button>
            )}

            {canManageSync && confirmUnpair && (
              <div className="inline-flex items-center gap-2 bg-rose-500/10 border border-rose-500/30 rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] text-rose-300 font-semibold">
                  Confirmer la dissociation ?
                </span>
                <button
                  type="button"
                  onClick={handleUnpair}
                  disabled={unpairing}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {unpairing ? '…' : 'Oui'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmUnpair(false)}
                  className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 3. PERSISTENT HYBRID CONFIGURATION */}
        <section className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server size={16} className="text-emerald-400" />
              <h4 className="font-bold text-white text-sm">
                Configuration hybride persistante (conservée au redémarrage)
              </h4>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={hybridEnabled}
                onChange={(e) => setHybridEnabled(e.target.checked)}
                disabled={!canManageSync}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
              Mode hybride actif
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Destination de synchronisation en ligne
              </label>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value as SiteSyncConfig['onlineSyncTarget'])}
                disabled={!canManageSync}
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500 disabled:opacity-60"
              >
                <option value="firebase_intersite">Cloud inter-sites (recommandé)</option>
                <option value="both">Cloud inter-sites + PostgreSQL distant</option>
                <option value="cloud_sql_postgres">PostgreSQL uniquement</option>
                <option value="none">Local uniquement (aucun envoi distant)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Fréquence de reprise automatique
              </label>
              <select
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                disabled={!canManageSync}
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500 disabled:opacity-60"
              >
                <option value={10}>Toutes les 10 secondes</option>
                <option value={15}>Toutes les 15 secondes</option>
                <option value={30}>Toutes les 30 secondes</option>
                <option value={60}>Toutes les 60 secondes</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              {(
                [
                  ['inventory', 'Stocks'],
                  ['sales', 'Ventes'],
                  ['rates', 'Taux'],
                  ['patients', 'Patients'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scopes[key]}
                    disabled={!canManageSync}
                    onChange={(e) =>
                      setScopes((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="w-3.5 h-3.5 accent-blue-500 rounded"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {canManageSync && (
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                {savingConfig ? 'Sauvegarde…' : 'Enregistrer la config'}
              </button>
            )}
          </div>
        </section>

        {/* 4. LIVE OFFLINE QUEUE */}
        <section className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database size={16} className="text-indigo-400" />
              <h4 className="font-bold text-white text-sm">
                File d’attente hors-ligne en direct ({queueStats.total})
              </h4>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => flushQueueNow(true)}
                disabled={isFlushing || !isOnline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={12} className={isFlushing ? 'animate-spin' : ''} />
                Synchroniser maintenant
              </button>
              <button
                type="button"
                onClick={retryFailedNow}
                disabled={queueStats.failed === 0 && pendingTotal === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/30 text-amber-300 text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw size={12} />
                Réessayer échecs
              </button>
              <button
                type="button"
                onClick={pruneSyncedNow}
                disabled={queueStats.synced === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                <Trash2 size={12} />
                Nettoyer
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                aria-label="Actualiser le statut de synchronisation"
                className="inline-flex items-center justify-center p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 cursor-pointer"
              >
                <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {lastFlushError && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 text-[11px]">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>Dernière erreur de synchronisation : {lastFlushError}</span>
            </div>
          )}

          {queueItems.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
              Aucune opération en attente. Toutes les données locales et distantes sont à jour.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-60 overflow-y-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="sticky top-0 bg-[#0b1220] text-slate-400 uppercase tracking-wider border-b border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Opération</th>
                    <th className="px-2.5 py-2 font-semibold">Cible</th>
                    <th className="px-2.5 py-2 font-semibold">Site</th>
                    <th className="px-2.5 py-2 font-semibold text-center">PG</th>
                    <th className="px-2.5 py-2 font-semibold text-center">Cloud</th>
                    <th className="px-2.5 py-2 font-semibold">Statut</th>
                    <th className="px-2.5 py-2 font-semibold text-right">Essais</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {queueItems.map((op) => (
                    <tr key={op.id} className="hover:bg-slate-800/30">
                      <td className="px-2.5 py-2 font-mono font-bold text-slate-200 whitespace-nowrap">
                        {op.opType}
                      </td>
                      <td className="px-2.5 py-2 text-slate-300 max-w-[200px]">
                        <div className="truncate font-mono">
                          {op.collectionName}/{op.docId}
                        </div>
                        {op.lastError && op.status !== 'SYNCED' && (
                          <div className="text-[10px] text-rose-400 truncate" title={op.lastError}>
                            {op.lastError}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-slate-400 whitespace-nowrap">{op.siteId}</td>
                      <td className="px-2.5 py-2 text-center">
                        <span
                          className={`inline-block w-2 h-2 rounded-full ${
                            op.pgSynced ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                          title={op.pgSynced ? 'Enregistré PostgreSQL' : 'En attente PostgreSQL'}
                        />
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <span
                          className={`inline-block w-2 h-2 rounded-full ${
                            op.cloudSynced ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                          title={op.cloudSynced ? 'Synchronisé cloud' : 'En attente cloud'}
                        />
                      </td>
                      <td className="px-2.5 py-2 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full border font-semibold ${getStatusBadge(
                            op.status
                          )}`}
                        >
                          {getStatusLabel(op.status)}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-400">
                        {op.attempts}/{op.maxAttempts}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 5. POWER-OUTAGE RECOVERY & BOOT LOG */}
        <section className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock size={16} className="text-amber-400" />
              <h4 className="font-bold text-white text-sm">
                Journal de reprise après coupure &amp; démarrages serveur
              </h4>
            </div>
            {runtimeState && (
              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                Démarré : {formatDateTime(runtimeState.bootAt)}
              </span>
            )}
          </div>

          {!runtimeState?.events?.length ? (
            <div className="text-xs text-slate-400 py-2">
              Aucun événement serveur récupéré pour le moment.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {runtimeState.events.slice(0, 15).map((ev) => {
                const badge = getEventBadge(ev.type);
                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#070b14]/70 border border-slate-800 text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap shrink-0 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-slate-200 truncate">{ev.message}</span>
                    </div>
                    <span className="text-slate-400 font-mono whitespace-nowrap shrink-0 tabular-nums">
                      {formatDateTime(ev.timestamp)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
