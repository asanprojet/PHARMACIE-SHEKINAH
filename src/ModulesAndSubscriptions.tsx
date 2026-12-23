import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  History,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  PlusCircle,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import Modal from './Modal';
import { useAuth } from './AuthContext';
import { useLicense } from './ModuleContext';
import { useRbac } from './RbacContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  addDaysIso,
  ALL_MODULE_IDS,
  buildLicenseCertificateReportPayload,
  getLicenseProgressPercent,
  getLicenseStatusLabel,
  isLifetimeLicense,
  LICENSE_PRESETS,
  LIFETIME_VALID_UNTIL,
  MODULE_CATEGORIES,
  MODULES_CATALOG,
  toDateInputValue,
  type ErpModuleId,
  type LicenseStatus,
} from './lib/modulesCatalog';
import ReportExportMenu from './components/ReportExportMenu';
import SaasBackoffice from './SaasBackoffice';

interface ModulesAndSubscriptionsProps {
  exchangeRate: number;
  onNavigateTab: (tabId: string) => void;
}

type LicenseTab = 'overview' | 'configure' | 'create' | 'history';

export default function ModulesAndSubscriptions({
  exchangeRate,
  onNavigateTab,
}: ModulesAndSubscriptionsProps) {
  const { currentUser } = useAuth();
  const { hasPermission } = useRbac();
  const {
    license,
    effectiveStatus,
    daysRemaining,
    isLifetime,
    isLicenseValid,
    activeUsersCount,
    isSeatsFull,
    includedModuleCount,
    saving,
    updateCurrentLicense,
    extendCurrentLicense,
    activateLicenseKey,
    refreshLicense,
  } = useLicense();
  const { showToast } = useToast();

  const canConfigure =
    hasPermission('modules', 'edit') ||
    hasPermission('saas_admin', 'edit') ||
    currentUser?.authMode === 'google' ||
    currentUser?.role === 'super_admin' ||
    currentUser?.role === 'owner';

  const canOpenIssuer =
    hasPermission('saas_admin', 'view') ||
    currentUser?.authMode === 'google' ||
    currentUser?.role === 'super_admin' ||
    currentUser?.role === 'owner';

  const [tab, setTab] = useState<LicenseTab>('overview');
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [activatingKey, setActivatingKey] = useState(false);

  // Configuration draft state
  const [form, setForm] = useState({
    organizationName: license.organizationName,
    planName: license.planName,
    status: license.status as LicenseStatus,
    validFrom: toDateInputValue(license.validFrom),
    validUntil: toDateInputValue(license.validUntil),
    isLifetime: isLifetimeLicense(license),
    maxUsers: license.maxUsers,
    maxSites: license.maxSites,
    priceUSD: license.priceUSD,
    billingRef: license.billingRef || '',
    contactEmail: license.contactEmail || '',
    contactPhone: license.contactPhone || '',
    notes: license.notes || '',
    allowedModules: [...license.allowedModules] as ErpModuleId[],
  });

  useEffect(() => {
    setForm({
      organizationName: license.organizationName,
      planName: license.planName,
      status: license.status,
      validFrom: toDateInputValue(license.validFrom),
      validUntil: toDateInputValue(license.validUntil),
      isLifetime: isLifetimeLicense(license),
      maxUsers: license.maxUsers,
      maxSites: license.maxSites,
      priceUSD: license.priceUSD,
      billingRef: license.billingRef || '',
      contactEmail: license.contactEmail || '',
      contactPhone: license.contactPhone || '',
      notes: license.notes || '',
      allowedModules: [...license.allowedModules],
    });
  }, [license]);

  const progressPct = useMemo(
    () => getLicenseProgressPercent(license.validFrom, license.validUntil, license.isLifetime),
    [license.validFrom, license.validUntil, license.isLifetime]
  );

  const seatsPct = useMemo(
    () => Math.min(100, Math.round((activeUsersCount / Math.max(1, license.maxUsers)) * 100)),
    [activeUsersCount, license.maxUsers]
  );

  const statusTone =
    effectiveStatus === 'active'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : effectiveStatus === 'trial'
      ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
      : effectiveStatus === 'suspended'
      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
      : 'bg-rose-500/15 text-rose-400 border-rose-500/30';

  const handleCopyKey = async () => {
    try {
      await navigator.clipboard?.writeText(license.licenseKey);
      showToast(`Clé « ${license.licenseKey} » copiée.`, 'success');
    } catch {
      showToast(license.licenseKey, 'info');
    }
  };

  const handleActivateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (licenseKeyInput.trim().length < 6) {
      showToast('Veuillez saisir une clé de licence valide.', 'error');
      return;
    }
    setActivatingKey(true);
    try {
      const updated = await activateLicenseKey(licenseKeyInput);
      setKeyModalOpen(false);
      setLicenseKeyInput('');
      showToast(
        `Licence « ${updated.planName} » activée pour ${updated.organizationName} (${updated.maxUsers} utilisateurs, ${updated.allowedModules.length} modules).`,
        'success'
      );
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setActivatingKey(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.organizationName.trim()) {
      showToast('Le nom de l’organisation est requis.', 'error');
      return;
    }
    if (form.allowedModules.length === 0) {
      showToast('Sélectionnez au moins un accès / module inclus dans la licence.', 'error');
      return;
    }
    const startIso = new Date(`${form.validFrom}T00:00:00.000Z`).toISOString();
    const endIso = form.isLifetime
      ? LIFETIME_VALID_UNTIL
      : new Date(`${form.validUntil}T23:59:59.000Z`).toISOString();
    if (!form.isLifetime && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      showToast('La date de fin doit être postérieure à la date de début.', 'error');
      return;
    }
    try {
      await updateCurrentLicense({
        organizationName: form.organizationName.trim(),
        planName: form.planName.trim() || (form.isLifetime ? 'Licence À Vie' : 'Licence Organisation'),
        status: form.isLifetime && form.status === 'expired' ? 'active' : form.status,
        validFrom: startIso,
        validUntil: endIso,
        isLifetime: form.isLifetime,
        maxUsers: Math.max(1, Math.floor(Number(form.maxUsers) || 1)),
        maxSites: Math.max(1, Math.floor(Number(form.maxSites) || 1)),
        priceUSD: Math.max(0, Number(form.priceUSD) || 0),
        billingRef: form.billingRef.trim(),
        contactEmail: form.contactEmail.trim(),
        contactPhone: form.contactPhone.trim(),
        notes: form.notes.trim(),
        allowedModules: form.allowedModules,
      });
      showToast(
        form.isLifetime
          ? 'Licence à vie enregistrée et appliquée immédiatement.'
          : 'Licence organisation enregistrée et appliquée immédiatement.',
        'success'
      );
      setTab('overview');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleQuickDuration = (days: number) => {
    const startDate = new Date(`${form.validFrom}T00:00:00.000Z`);
    const base = Number.isNaN(startDate.getTime()) ? new Date() : startDate;
    setForm((prev) => ({
      ...prev,
      isLifetime: false,
      validUntil: toDateInputValue(addDaysIso(base, days)),
      status: 'active',
    }));
  };

  const handleToggleLifetimeInDraft = (enabled: boolean) => {
    setForm((prev) => ({
      ...prev,
      isLifetime: enabled,
      validUntil: enabled
        ? toDateInputValue(LIFETIME_VALID_UNTIL)
        : !isLifetimeLicense({ validUntil: `${prev.validUntil}T23:59:59.000Z` })
        ? prev.validUntil
        : toDateInputValue(addDaysIso(new Date(`${prev.validFrom}T00:00:00.000Z`), 365)),
      status: enabled && prev.status === 'expired' ? 'active' : prev.status,
    }));
  };

  const toggleModuleInDraft = (id: ErpModuleId) => {
    setForm((prev) => ({
      ...prev,
      allowedModules: prev.allowedModules.includes(id)
        ? prev.allowedModules.filter((m) => m !== id)
        : [...prev.allowedModules, id],
    }));
  };

  const applyPreset = (presetId: string) => {
    const preset = LICENSE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const now = new Date();
    const presetLifetime = Boolean(preset.isLifetime);
    setForm((prev) => ({
      ...prev,
      planName: preset.name,
      maxUsers: preset.maxUsers,
      maxSites: preset.maxSites,
      priceUSD: preset.suggestedPriceUSD,
      validFrom: toDateInputValue(now.toISOString()),
      isLifetime: presetLifetime,
      validUntil: presetLifetime
        ? toDateInputValue(LIFETIME_VALID_UNTIL)
        : toDateInputValue(addDaysIso(now, preset.defaultDurationDays)),
      allowedModules: [...preset.modules],
      status: 'active',
    }));
    showToast(`Modèle « ${preset.name} » chargé. Cliquez sur Enregistrer pour appliquer.`, 'info');
  };

  const startBlankCustomConfig = () => {
    const now = new Date();
    setForm((prev) => ({
      ...prev,
      planName: 'Licence Sur Mesure',
      status: 'active',
      validFrom: toDateInputValue(now.toISOString()),
      validUntil: toDateInputValue(addDaysIso(now, 365)),
      isLifetime: false,
      maxUsers: 5,
      maxSites: 1,
      priceUSD: 0,
      allowedModules: [...ALL_MODULE_IDS],
    }));
    showToast('Paramètres réinitialisés pour une configuration personnalisée.', 'info');
  };

  const handleExtend = async (days: number) => {
    try {
      await extendCurrentLicense(days);
      showToast(`Licence prolongée de +${days} jours.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5 lg:space-y-6">
      {/* Header */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 pb-4 border-b border-slate-800">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <KeyRound size={14} className="text-blue-400 shrink-0" />
            <span>Licence Globale Organisation · Tout-en-un</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Licence, Accès &amp; Quota Utilisateurs
          </h1>
          <p className="text-xs text-slate-400">
            Une seule licence pour toute l’organisation regroupant les modules autorisés, la durée de validité et le nombre d’utilisateurs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
          <button
            type="button"
            onClick={() => refreshLicense()}
            className="min-h-[38px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} /> Actualiser
          </button>

          <ReportExportMenu
            label="Certificat (PDF/Word/Excel)"
            buildReport={() =>
              buildLicenseCertificateReportPayload(
                {
                  ...license,
                  status: getLicenseStatusLabel(effectiveStatus),
                  activeUsersCount,
                },
                {
                  operator: currentUser?.displayName || currentUser?.email || 'Administrateur',
                  exchangeRate,
                }
              )
            }
          />

          <button
            type="button"
            onClick={() => setKeyModalOpen(true)}
            className="min-h-[38px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <KeyRound size={14} /> Activer une Clé
          </button>

          {canOpenIssuer && (
            <button
              type="button"
              onClick={() => setTab('create')}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <PlusCircle size={14} />
              <span>Créer une Licence</span>
            </button>
          )}
        </div>
      </div>

      {/* Warning banner if invalid or seats exceeded */}
      {(!isLicenseValid || activeUsersCount > license.maxUsers) && (
        <div className="bg-rose-500/10 border border-rose-500/35 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-xs">
            <ShieldAlert size={20} className="text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold text-white">
                {!isLicenseValid
                  ? `Licence ${getLicenseStatusLabel(effectiveStatus).toLowerCase()}`
                  : `Nombre d'utilisateurs actifs (${activeUsersCount}) supérieur au quota (${license.maxUsers})`}
              </div>
              <div className="text-slate-300">
                {!isLicenseValid
                  ? 'Activez une nouvelle clé ou prolongez la période de validité pour rétablir l’accès aux modules.'
                  : 'Augmentez le quota dans la licence ou suspendez des comptes inactifs dans Utilisateurs & Rôles.'}
              </div>
            </div>
          </div>
          {canConfigure && !isLicenseValid && (
            <button
              type="button"
              onClick={() => handleExtend(365)}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Renouveler (+1 an)
            </button>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'overview' as LicenseTab, label: 'Ma Licence Active', icon: ShieldCheck },
          ...(canConfigure
            ? [{ id: 'configure' as LicenseTab, label: 'Configurer Accès & Validité', icon: SlidersHorizontal }]
            : []),
          ...(canOpenIssuer
            ? [{ id: 'create' as LicenseTab, label: 'Créer une Licence', icon: PlusCircle }]
            : []),
          { id: 'history' as LicenseTab, label: `Historique (${license.history?.length || 0})`, icon: History },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-[#0c1222] border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Icon size={15} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400 font-medium">Statut &amp; Organisation</span>
                <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${statusTone}`}>
                  {getLicenseStatusLabel(effectiveStatus)}
                </span>
              </div>
              <div className="text-base font-extrabold text-white truncate">
                {license.organizationName}
              </div>
              <div className="text-xs text-blue-400 font-semibold truncate">{license.planName}</div>
            </div>

            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400 font-medium">Période de Validité</span>
                {isLifetime ? (
                  <InfinityIcon size={16} className="text-violet-400" />
                ) : (
                  <Calendar size={15} className={isLicenseValid ? 'text-emerald-400' : 'text-rose-400'} />
                )}
              </div>
              <div className="text-xl font-mono font-extrabold text-white flex items-center gap-2">
                {isLifetime ? (
                  <span className="text-violet-300">À vie</span>
                ) : isLicenseValid ? (
                  `${daysRemaining} j restant${daysRemaining > 1 ? 's' : ''}`
                ) : (
                  'Expirée'
                )}
              </div>
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isLifetime
                        ? 'bg-violet-500'
                        : !isLicenseValid
                        ? 'bg-rose-500'
                        : daysRemaining <= 14
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-400">
                  {isLifetime ? (
                    <>
                      Active depuis le {new Date(license.validFrom).toLocaleDateString('fr-FR')} ·{' '}
                      <strong className="text-violet-300">Sans expiration</strong>
                    </>
                  ) : (
                    <>
                      {new Date(license.validFrom).toLocaleDateString('fr-FR')} →{' '}
                      <strong className="text-slate-200">
                        {new Date(license.validUntil).toLocaleDateString('fr-FR')}
                      </strong>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400 font-medium">Utilisateurs Actifs</span>
                <Users size={15} className={isSeatsFull ? 'text-amber-400' : 'text-cyan-400'} />
              </div>
              <div className="text-xl font-mono font-extrabold text-white">
                {activeUsersCount}{' '}
                <span className="text-sm font-semibold text-slate-400">/ {license.maxUsers}</span>
              </div>
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      activeUsersCount > license.maxUsers
                        ? 'bg-rose-500'
                        : isSeatsFull
                        ? 'bg-amber-500'
                        : 'bg-cyan-500'
                    }`}
                    style={{ width: `${seatsPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-400">
                  {license.maxSites} site(s) autorisé(s)
                </div>
              </div>
            </div>

            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400 font-medium">Accès &amp; Clé de Licence</span>
                <Building2 size={15} className="text-purple-400" />
              </div>
              <div className="text-xl font-mono font-extrabold text-white">
                {includedModuleCount}{' '}
                <span className="text-sm font-semibold text-slate-400">/ {MODULES_CATALOG.length} modules</span>
              </div>
              <button
                type="button"
                onClick={handleCopyKey}
                className="flex items-center gap-1.5 text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer"
              >
                <span className="truncate">{license.licenseKey}</span>
                <Copy size={12} className="shrink-0 text-slate-400" />
              </button>
            </div>
          </div>

          {/* Quick Admin Actions Bar */}
          {canConfigure && (
            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-white">Actions rapides administrateur</div>
                <div className="text-slate-400">
                  Montant global enregistré :{' '}
                  <strong className="font-mono text-emerald-400">
                    $ {(license.priceUSD || 0).toFixed(2)} USD
                  </strong>{' '}
                  (≈ {Math.round((license.priceUSD || 0) * exchangeRate).toLocaleString()} CDF)
                  {license.billingRef ? ` · Réf. ${license.billingRef}` : ''}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {!isLifetime && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleExtend(30)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      +30 jours
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleExtend(365)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-emerald-400 cursor-pointer disabled:opacity-50"
                    >
                      +1 an
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setTab('configure')}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal size={13} /> Modifier les accès &amp; quota
                </button>
              </div>
            </div>
          )}

          {/* Included Modules Matrix */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">
                Modules &amp; fonctionnalités couverts par cette licence
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('access_control')}
                className="text-xs font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
              >
                <span>Gérer les utilisateurs ({activeUsersCount}/{license.maxUsers})</span>
                <ArrowRight size={13} />
              </button>
            </div>

            <div className="space-y-4">
              {MODULE_CATEGORIES.map((category) => {
                const mods = MODULES_CATALOG.filter((m) => m.category === category);
                return (
                  <div key={category} className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {category}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {mods.map((mod) => {
                        const included = license.allowedModules.includes(mod.id);
                        const unlocked = isLicenseValid && included;
                        return (
                          <div
                            key={mod.id}
                            className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 transition-colors ${
                              unlocked
                                ? 'bg-[#0c1222] border-slate-800 hover:border-slate-700'
                                : 'bg-[#080d1a] border-slate-800/60 opacity-75'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                  unlocked
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-slate-800 text-slate-500'
                                }`}
                              >
                                {unlocked ? <Check size={15} /> : <Lock size={14} />}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-xs font-bold text-white truncate">
                                  {mod.shortName}
                                </div>
                                <div className="text-[11px] text-slate-400 line-clamp-1">
                                  {mod.tagline}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0 flex flex-col items-end gap-1">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                  unlocked
                                    ? 'bg-emerald-500/10 text-emerald-400'
                                    : included
                                    ? 'bg-rose-500/10 text-rose-400'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {unlocked ? 'Autorisé' : included ? 'Licence exp.' : 'Non inclus'}
                              </span>
                              {unlocked && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab(mod.tabId)}
                                  className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                                >
                                  Ouvrir →
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CONFIGURE LICENSE & ACCESS */}
      {tab === 'configure' && canConfigure && (
        <form onSubmit={handleSaveConfig} className="space-y-5">
          {/* Presets */}
          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-white">Modèles de licence rapides</div>
              <button
                type="button"
                onClick={startBlankCustomConfig}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
              >
                <Sparkles size={12} className="text-blue-400" />
                Configuration personnalisée
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {LICENSE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className="text-left p-3.5 rounded-xl bg-[#080d1a] border border-slate-800 hover:border-blue-500/60 transition-colors cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{preset.name}</span>
                    <span className="text-[11px] font-mono text-emerald-400">
                      ${preset.suggestedPriceUSD}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">{preset.description}</p>
                  <div className="text-[10px] text-blue-400 font-semibold">
                    {preset.modules.length} modules · {preset.maxUsers} utilisateurs · {preset.maxSites} site(s)
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Main Details */}
          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
            <h2 className="text-sm font-bold text-white">Informations, validité &amp; quotas</h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Nom de l’organisation</label>
                <input
                  type="text"
                  required
                  value={form.organizationName}
                  onChange={(e) => setForm((p) => ({ ...p, organizationName: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Formule / Nom du plan</label>
                <input
                  type="text"
                  required
                  value={form.planName}
                  onChange={(e) => setForm((p) => ({ ...p, planName: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Statut de la licence</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as LicenseStatus }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="trial">Période d’essai</option>
                  <option value="suspended">Suspendue</option>
                  <option value="expired">Expirée</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Date de début</label>
                <input
                  type="date"
                  required
                  value={form.validFrom}
                  onChange={(e) => setForm((p) => ({ ...p, validFrom: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Date d’expiration</label>
                {form.isLifetime ? (
                  <div className="w-full min-h-[40px] bg-violet-500/10 border border-violet-500/40 rounded-xl px-3 py-2 text-violet-300 font-bold flex items-center gap-2">
                    <InfinityIcon size={15} className="shrink-0" />
                    <span>Illimitée (à vie)</span>
                  </div>
                ) : (
                  <input
                    type="date"
                    required
                    value={form.validUntil}
                    onChange={(e) => setForm((p) => ({ ...p, validUntil: e.target.value }))}
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Nombre max d’utilisateurs actifs</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={form.maxUsers}
                  onChange={(e) => setForm((p) => ({ ...p, maxUsers: Number(e.target.value) }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 font-mono text-white focus:border-blue-500 focus:outline-none"
                />
                {form.maxUsers < activeUsersCount && (
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-400">
                    <AlertTriangle size={11} />
                    <span>{activeUsersCount} comptes actifs actuellement</span>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Nombre max de sites / succursales</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  required
                  value={form.maxSites}
                  onChange={(e) => setForm((p) => ({ ...p, maxSites: Number(e.target.value) }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 font-mono text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Quick Duration & User chips */}
            <div className="flex flex-col lg:flex-row gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Durée rapide :</span>
                {[
                  { label: '30 j', days: 30 },
                  { label: '90 j', days: 90 },
                  { label: '6 mois', days: 180 },
                  { label: '1 an', days: 365 },
                  { label: '2 ans', days: 730 },
                ].map((d) => (
                  <button
                    key={d.days}
                    type="button"
                    onClick={() => handleQuickDuration(d.days)}
                    className="px-2.5 py-1 rounded-lg bg-[#080d1a] border border-slate-700 text-[11px] text-slate-300 hover:border-blue-500 hover:text-white cursor-pointer"
                  >
                    {d.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleToggleLifetimeInDraft(!form.isLifetime)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    form.isLifetime
                      ? 'bg-violet-600/25 border-violet-500 text-violet-200'
                      : 'bg-[#080d1a] border-slate-700 text-violet-300 hover:border-violet-500'
                  }`}
                >
                  <InfinityIcon size={12} />
                  À vie
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Utilisateurs :</span>
                {[3, 5, 10, 20, 50, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, maxUsers: n }))}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono cursor-pointer ${
                      form.maxUsers === n
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-[#080d1a] border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Dedicated lifetime toggle */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#080d1a] border border-violet-500/30 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isLifetime}
                onChange={(e) => handleToggleLifetimeInDraft(e.target.checked)}
                className="w-4 h-4 accent-violet-500 mt-0.5"
              />
              <span>
                <strong className="text-violet-300 block">
                  Attribuer une Licence à vie (sans date d’expiration)
                </strong>
                <span className="text-slate-400 text-[11px]">
                  Accès permanent sans expiration automatique (révocable ou suspendable manuellement
                  si besoin).
                </span>
              </span>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Montant global payé (USD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.priceUSD}
                  onChange={(e) => setForm((p) => ({ ...p, priceUSD: Number(e.target.value) }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 font-mono text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Référence paiement / facture</label>
                <input
                  type="text"
                  value={form.billingRef}
                  onChange={(e) => setForm((p) => ({ ...p, billingRef: e.target.value }))}
                  placeholder="Ex: VIR-2026-0042 / M-Pesa"
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Téléphone / Email contact</label>
                <input
                  type="text"
                  value={form.contactPhone}
                  onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
                  placeholder="+243 ..."
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Module Access Selector */}
          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Accès &amp; Modules inclus ({form.allowedModules.length}/{MODULES_CATALOG.length})
                </h2>
                <p className="text-[11px] text-slate-400">
                  Cochez tous les modules accessibles sous cette licence globale.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, allowedModules: [...ALL_MODULE_IDS] }))}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold cursor-pointer"
                >
                  Tout autoriser
                </button>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, allowedModules: [] }))}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer"
                >
                  Tout décocher
                </button>
              </div>
            </div>

            <div className="space-y-4">
              {MODULE_CATEGORIES.map((category) => {
                const mods = MODULES_CATALOG.filter((m) => m.category === category);
                return (
                  <div key={category} className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {category}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {mods.map((mod) => {
                        const checked = form.allowedModules.includes(mod.id);
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onClick={() => toggleModuleInDraft(mod.id)}
                            className={`p-3 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                              checked
                                ? 'bg-blue-600/15 border-blue-500/60 text-white'
                                : 'bg-[#080d1a] border-slate-800 text-slate-400 hover:border-slate-700'
                            }`}
                          >
                            <div
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-blue-600 border-blue-500 text-white'
                                  : 'border-slate-600 bg-slate-900'
                              }`}
                            >
                              {checked && <Check size={12} />}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">{mod.shortName}</div>
                              <div className="text-[10px] text-slate-400 truncate">{mod.tagline}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setTab('overview')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save size={15} />
                <span>{saving ? 'Enregistrement...' : 'Enregistrer la Licence & les Accès'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB: CREATE NEW LICENSE (EMBEDDED ISSUER) */}
      {tab === 'create' && canOpenIssuer && (
        <div className="bg-[#0c1222]/60 border border-slate-800 rounded-2xl p-4 sm:p-5">
          <SaasBackoffice
            embedded
            initialTab="create"
            onLicenseActivated={() => setTab('overview')}
          />
        </div>
      )}

      {/* TAB 3: HISTORY */}
      {tab === 'history' && (
        <div className="bg-[#0c1222] border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Journal des événements de licence
            </h2>
            <span className="text-[11px] text-slate-400">
              {license.history?.length || 0} entrée(s)
            </span>
          </div>
          {!license.history || license.history.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Aucun événement enregistré pour le moment.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {license.history.map((entry) => (
                <div key={entry.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-white">{entry.action}</div>
                    <div className="text-[11px] text-slate-400">{entry.details}</div>
                  </div>
                  <div className="sm:text-right shrink-0 text-[11px] text-slate-400 font-mono">
                    <div>{new Date(entry.timestamp).toLocaleString('fr-FR')}</div>
                    <div className="font-sans text-blue-400">{entry.actor}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ACTIVATE LICENSE KEY MODAL */}
      <Modal
        isOpen={keyModalOpen}
        onClose={() => {
          if (!activatingKey) setKeyModalOpen(false);
        }}
        title="Activer une Clé de Licence Organisation"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleActivateKey} className="space-y-4 text-xs">
          <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-3.5 text-slate-200 flex items-start gap-2.5">
            <CheckCircle2 size={18} className="text-blue-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Saisissez la clé de licence émise depuis le portail <strong>Licences Clients</strong>.
              Elle appliquera automatiquement les <strong>modules autorisés</strong>, la{' '}
              <strong>période de validité</strong> et le <strong>nombre d’utilisateurs</strong> de l’organisation.
            </p>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Clé de licence</label>
            <input
              type="text"
              required
              autoFocus
              value={licenseKeyInput}
              onChange={(e) => setLicenseKeyInput(e.target.value.toUpperCase())}
              placeholder="SHK-XXXX-XXXX-XXXX"
              className="w-full min-h-[44px] bg-[#080d1a] border border-slate-700 rounded-xl px-4 py-2 font-mono text-sm tracking-wider text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none uppercase"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              disabled={activatingKey}
              onClick={() => setKeyModalOpen(false)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 font-semibold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={activatingKey || licenseKeyInput.trim().length < 6}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <KeyRound size={14} />
              <span>{activatingKey ? 'Vérification...' : 'Vérifier & Activer'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
