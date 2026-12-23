import { useMemo, useState } from 'react';
import {
  Building2,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Infinity as InfinityIcon,
  KeyRound,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useLicense } from './ModuleContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  addDaysIso,
  ALL_MODULE_IDS,
  buildLicenseCertificateReportPayload,
  getIssuedLicenseEffectiveStatus,
  isLifetimeLicense,
  LICENSE_PRESETS,
  LIFETIME_VALID_UNTIL,
  MODULE_CATEGORIES,
  MODULES_CATALOG,
  toDateInputValue,
  type ErpModuleId,
  type IssuedLicenseRecord,
} from './lib/modulesCatalog';
import ReportExportMenu from './components/ReportExportMenu';

interface SaasBackofficeProps {
  embedded?: boolean;
  initialTab?: 'list' | 'create';
  onLicenseActivated?: () => void;
}

export default function SaasBackoffice({
  embedded = false,
  initialTab = 'list',
  onLicenseActivated,
}: SaasBackofficeProps) {
  const { currentUser } = useAuth();
  const {
    issuedLicenses,
    saving,
    issueLicense,
    updateIssuedLicense,
    deleteIssuedLicense,
    activateLicenseKey,
    refreshLicense,
  } = useLicense();
  const { showToast, confirmAction } = useToast();

  const [tab, setTab] = useState<'list' | 'create'>(initialTab);

  const todayStr = toDateInputValue(new Date().toISOString());
  const nextYearStr = toDateInputValue(addDaysIso(new Date(), 365));

  const [form, setForm] = useState({
    organizationName: '',
    city: 'Kinshasa',
    contactName: '',
    contactPhone: '+243',
    planName: 'Licence Personnalisée',
    maxUsers: 10,
    maxSites: 2,
    validFrom: todayStr,
    validUntil: nextYearStr,
    isLifetime: false,
    priceUSD: 0,
    notes: '',
    allowedModules: [...ALL_MODULE_IDS] as ErpModuleId[],
  });

  const stats = useMemo(() => {
    const active = issuedLicenses.filter((l) => getIssuedLicenseEffectiveStatus(l) === 'ACTIVE').length;
    const redeemed = issuedLicenses.filter((l) => getIssuedLicenseEffectiveStatus(l) === 'UTILISEE').length;
    const revenueUSD = issuedLicenses
      .filter((l) => getIssuedLicenseEffectiveStatus(l) !== 'REVOQUEE')
      .reduce((sum, l) => sum + (Number(l.priceUSD) || 0), 0);
    return { active, redeemed, revenueUSD };
  }, [issuedLicenses]);

  const applyPreset = (presetId: string) => {
    const preset = LICENSE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const start = new Date(`${form.validFrom}T00:00:00.000Z`);
    const base = Number.isNaN(start.getTime()) ? new Date() : start;
    const presetLifetime = Boolean(preset.isLifetime);
    setForm((p) => ({
      ...p,
      planName: preset.name,
      maxUsers: preset.maxUsers,
      maxSites: preset.maxSites,
      priceUSD: preset.suggestedPriceUSD,
      isLifetime: presetLifetime,
      validUntil: presetLifetime
        ? toDateInputValue(LIFETIME_VALID_UNTIL)
        : toDateInputValue(addDaysIso(base, preset.defaultDurationDays)),
      allowedModules: [...preset.modules],
    }));
  };

  const resetToCustomBlank = () => {
    const nowStr = toDateInputValue(new Date().toISOString());
    setForm({
      organizationName: '',
      city: 'Kinshasa',
      contactName: '',
      contactPhone: '+243',
      planName: 'Licence Sur Mesure',
      maxUsers: 5,
      maxSites: 1,
      validFrom: nowStr,
      validUntil: toDateInputValue(addDaysIso(new Date(), 365)),
      isLifetime: false,
      priceUSD: 0,
      notes: '',
      allowedModules: [...ALL_MODULE_IDS],
    });
    showToast('Formulaire vierge prêt pour créer une licence personnalisée.', 'info');
  };

  const setQuickDuration = (days: number) => {
    const start = new Date(`${form.validFrom}T00:00:00.000Z`);
    const base = Number.isNaN(start.getTime()) ? new Date() : start;
    setForm((p) => ({
      ...p,
      isLifetime: false,
      validUntil: toDateInputValue(addDaysIso(base, days)),
    }));
  };

  const setLifetimeOption = (enabled: boolean) => {
    setForm((p) => ({
      ...p,
      isLifetime: enabled,
      validUntil: enabled
        ? toDateInputValue(LIFETIME_VALID_UNTIL)
        : p.validUntil && !isLifetimeLicense({ validUntil: `${p.validUntil}T23:59:59.000Z` })
        ? p.validUntil
        : toDateInputValue(addDaysIso(new Date(`${p.validFrom}T00:00:00.000Z`), 365)),
    }));
  };

  const toggleModule = (id: ErpModuleId) => {
    setForm((p) => ({
      ...p,
      allowedModules: p.allowedModules.includes(id)
        ? p.allowedModules.filter((m) => m !== id)
        : [...p.allowedModules, id],
    }));
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.organizationName.trim()) {
      showToast('Veuillez indiquer le nom de l’organisation cliente.', 'error');
      return;
    }
    if (form.allowedModules.length === 0) {
      showToast('Sélectionnez au moins un module à inclure dans cette licence.', 'error');
      return;
    }
    const validFromIso = new Date(`${form.validFrom}T00:00:00.000Z`).toISOString();
    const validUntilIso = form.isLifetime
      ? LIFETIME_VALID_UNTIL
      : new Date(`${form.validUntil}T23:59:59.000Z`).toISOString();
    if (!form.isLifetime && new Date(validUntilIso).getTime() <= new Date(validFromIso).getTime()) {
      showToast('La date d’expiration doit être postérieure à la date de début.', 'error');
      return;
    }
    try {
      const created = await issueLicense({
        organizationName: form.organizationName.trim(),
        city: form.city.trim(),
        contactName: form.contactName.trim(),
        contactPhone: form.contactPhone.trim(),
        planName: form.planName.trim() || (form.isLifetime ? 'Licence À Vie' : 'Licence Organisation'),
        maxUsers: Math.max(1, Math.floor(Number(form.maxUsers) || 5)),
        maxSites: Math.max(1, Math.floor(Number(form.maxSites) || 1)),
        validFrom: validFromIso,
        validUntil: validUntilIso,
        isLifetime: form.isLifetime,
        priceUSD: Math.max(0, Number(form.priceUSD) || 0),
        notes: form.notes.trim(),
        allowedModules: form.allowedModules,
      });
      setForm((p) => ({ ...p, organizationName: '', contactName: '', notes: '' }));
      setTab('list');
      showToast(
        `Clé de licence ${created.isLifetime ? 'à vie ' : ''}générée : ${created.licenseKey}`,
        'success'
      );
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleCopyKey = async (key: string) => {
    try {
      await navigator.clipboard?.writeText(key);
      showToast(`Clé ${key} copiée.`, 'success');
    } catch {
      showToast(key, 'info');
    }
  };

  const handleExtendIssued = async (lic: IssuedLicenseRecord, days: number) => {
    try {
      const baseMs = new Date(lic.validUntil).getTime();
      const baseDate =
        !isLifetimeLicense(lic) && !Number.isNaN(baseMs) && baseMs > Date.now()
          ? new Date(baseMs)
          : new Date();
      await updateIssuedLicense(lic.id, {
        isLifetime: false,
        validUntil: addDaysIso(baseDate, days),
        status: lic.status === 'EXPIREE' ? 'ACTIVE' : lic.status,
      });
      showToast(`Licence ${lic.licenseKey} prolongée de +${days} jours.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleMakeLifetime = async (lic: IssuedLicenseRecord) => {
    try {
      await updateIssuedLicense(lic.id, {
        isLifetime: true,
        validUntil: LIFETIME_VALID_UNTIL,
        status: lic.status === 'EXPIREE' ? 'ACTIVE' : lic.status,
      });
      showToast(`Licence ${lic.licenseKey} convertie en Licence à vie.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleActivateHere = async (lic: IssuedLicenseRecord) => {
    const ok = await confirmAction({
      title: `Activer la clé ${lic.licenseKey} sur ce site ?`,
      message: `La licence « ${lic.organizationName} » (${
        isLifetimeLicense(lic) ? 'À vie' : `${new Date(lic.validUntil).toLocaleDateString('fr-FR')}`
      }, ${lic.maxUsers} utilisateurs) sera immédiatement appliquée à cette installation.`,
      confirmLabel: 'Activer maintenant',
    });
    if (!ok) return;
    try {
      const activated = await activateLicenseKey(lic.licenseKey);
      showToast(`Licence « ${activated.planName} » activée sur ce site.`, 'success');
      onLicenseActivated?.();
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleToggleRevoke = async (lic: IssuedLicenseRecord) => {
    const revoking = lic.status !== 'REVOQUEE';
    try {
      await updateIssuedLicense(lic.id, { status: revoking ? 'REVOQUEE' : 'ACTIVE' });
      showToast(
        revoking ? `Licence ${lic.licenseKey} révoquée.` : `Licence ${lic.licenseKey} réactivée.`,
        'info'
      );
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleDelete = async (lic: IssuedLicenseRecord) => {
    const ok = await confirmAction({
      title: `Supprimer la licence ${lic.licenseKey} ?`,
      message: `La clé pour « ${lic.organizationName} » sera supprimée définitivement.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteIssuedLicense(lic.id);
      showToast('Licence supprimée.', 'info');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  return (
    <div
      className={
        embedded
          ? 'text-slate-100 font-sans space-y-5'
          : 'p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5'
      }
    >
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck size={14} className="text-blue-400 shrink-0" />
            <span>Portail Éditeur · Licences Globales Organisations</span>
          </div>
          <h2 className={embedded ? 'text-base sm:text-lg font-bold text-white tracking-tight' : 'text-lg sm:text-xl font-bold text-white tracking-tight'}>
            Créer &amp; Gérer les Licences Clients
          </h2>
          <p className="text-xs text-slate-400">
            Créez une licence sur mesure (durée limitée ou à vie) incluant modules autorisés et quota d’utilisateurs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setTab(tab === 'list' ? 'create' : 'list')}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          {tab === 'list' ? (
            <>
              <Plus size={15} /> Créer une nouvelle licence
            </>
          ) : (
            <>
              <KeyRound size={15} /> Licences créées ({issuedLicenses.length})
            </>
          )}
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0c1222] border border-slate-800 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Licences Émises</span>
          <div className="text-2xl font-mono font-extrabold text-white">{issuedLicenses.length}</div>
          <div className="text-[11px] text-slate-400">
            {stats.active} active(s) · {stats.redeemed} activée(s)
          </div>
        </div>
        <div className="bg-[#0c1222] border border-slate-800 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Montant Cumulé Licences</span>
          <div className="text-2xl font-mono font-extrabold text-emerald-400">
            $ {stats.revenueUSD.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">Hors licences révoquées</div>
        </div>
        <div className="bg-[#0c1222] border border-slate-800 rounded-xl p-4 space-y-1 flex flex-col justify-between">
          <span className="text-xs text-slate-400">Vérification Serveur</span>
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-emerald-400">Active</span>
            <button
              type="button"
              onClick={() => refreshLicense()}
              className="text-xs text-blue-400 hover:underline cursor-pointer"
            >
              Actualiser
            </button>
          </div>
          <div className="text-[11px] text-slate-400">Clés vérifiées avant activation</div>
        </div>
      </div>

      {tab === 'create' ? (
        <form onSubmit={handleIssue} className="space-y-5 text-xs">
          {/* Presets + Blank Custom */}
          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-white">
                Pré-remplir avec un modèle <span className="text-slate-400 font-normal">(optionnel)</span>
              </div>
              <button
                type="button"
                onClick={resetToCustomBlank}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
              >
                <Sparkles size={12} className="text-blue-400" />
                Partir de zéro (Sur mesure)
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {LICENSE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className="text-left p-3 rounded-xl bg-[#080d1a] border border-slate-800 hover:border-blue-500/60 cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{preset.name}</span>
                    <span className="font-mono text-emerald-400">${preset.suggestedPriceUSD}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {preset.modules.length} modules · {preset.maxUsers} utilisateurs · {preset.maxSites} site(s)
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-white">Organisation &amp; paramètres de validité</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="md:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">Nom de l’organisation cliente *</label>
                <input
                  type="text"
                  required
                  value={form.organizationName}
                  onChange={(e) => setForm((p) => ({ ...p, organizationName: e.target.value }))}
                  placeholder="Ex: Pharmacie Espoir Gombe"
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Ville</label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Formule / Plan</label>
                <input
                  type="text"
                  value={form.planName}
                  onChange={(e) => setForm((p) => ({ ...p, planName: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Contact / Titulaire</label>
                <input
                  type="text"
                  value={form.contactName}
                  onChange={(e) => setForm((p) => ({ ...p, contactName: e.target.value }))}
                  placeholder="Dr. ..."
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Téléphone</label>
                <input
                  type="text"
                  value={form.contactPhone}
                  onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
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
                <label className="block text-[11px] text-slate-400 mb-1">Nombre max d’utilisateurs *</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={form.maxUsers}
                  onChange={(e) => setForm((p) => ({ ...p, maxUsers: Number(e.target.value) }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 font-mono text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Nombre max de sites</label>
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
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Prix global licence (USD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.priceUSD}
                  onChange={(e) => setForm((p) => ({ ...p, priceUSD: Number(e.target.value) }))}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-2 font-mono text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-end gap-1.5">
                {[
                  { label: '30j', days: 30 },
                  { label: '90j', days: 90 },
                  { label: '1 an', days: 365 },
                  { label: '2 ans', days: 730 },
                ].map((d) => (
                  <button
                    key={d.days}
                    type="button"
                    onClick={() => setQuickDuration(d.days)}
                    className="min-h-[40px] px-2.5 rounded-xl bg-[#080d1a] border border-slate-700 text-[11px] text-slate-300 hover:border-blue-500 hover:text-white cursor-pointer"
                  >
                    {d.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setLifetimeOption(!form.isLifetime)}
                  className={`min-h-[40px] px-3 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                    form.isLifetime
                      ? 'bg-violet-600/25 border-violet-500 text-violet-200'
                      : 'bg-[#080d1a] border-slate-700 text-violet-300 hover:border-violet-500'
                  }`}
                >
                  <InfinityIcon size={13} />
                  À vie
                </button>
              </div>
            </div>

            {/* Dedicated lifetime toggle */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#080d1a] border border-violet-500/30 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isLifetime}
                onChange={(e) => setLifetimeOption(e.target.checked)}
                className="w-4 h-4 accent-violet-500 mt-0.5"
              />
              <span>
                <strong className="text-violet-300 block">
                  Attribuer une Licence à vie (sans date d’expiration)
                </strong>
                <span className="text-slate-400 text-[11px]">
                  L’organisation gardera un accès permanent aux modules et quotas sélectionnés tant que
                  la licence n’est pas révoquée manuellement.
                </span>
              </span>
            </label>
          </div>

          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-white text-sm">
                Modules inclus dans la clé ({form.allowedModules.length}/{MODULES_CATALOG.length})
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, allowedModules: [...ALL_MODULE_IDS] }))}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold cursor-pointer"
                >
                  Tout inclure
                </button>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, allowedModules: [] }))}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 text-[11px] cursor-pointer"
                >
                  Tout décocher
                </button>
              </div>
            </div>

            {MODULE_CATEGORIES.map((category) => (
              <div key={category} className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {category}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {MODULES_CATALOG.filter((m) => m.category === category).map((mod) => {
                    const checked = form.allowedModules.includes(mod.id);
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => toggleModule(mod.id)}
                        className={`p-2.5 rounded-xl border text-left flex items-center gap-2 cursor-pointer ${
                          checked
                            ? 'bg-blue-600/15 border-blue-500/60 text-white'
                            : 'bg-[#080d1a] border-slate-800 text-slate-400'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked ? 'bg-blue-600 border-blue-500 text-white' : 'border-slate-600'
                          }`}
                        >
                          {checked && <Check size={11} />}
                        </div>
                        <span className="text-xs font-semibold truncate">{mod.shortName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setTab('list')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <KeyRound size={15} />
                <span>{saving ? 'Génération...' : 'Générer la Clé de Licence'}</span>
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          {issuedLicenses.length === 0 ? (
            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-10 text-center space-y-3">
              <Building2 size={32} className="text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-white">Aucune licence émise pour le moment</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Créez une clé de licence complète pour une pharmacie cliente en précisant ses modules autorisés, sa durée de validité et son nombre maximal d’utilisateurs.
              </p>
              <button
                type="button"
                onClick={() => setTab('create')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} /> Émettre ma première licence
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {issuedLicenses.map((lic) => {
                const eff = getIssuedLicenseEffectiveStatus(lic);
                const licLifetime = isLifetimeLicense(lic);
                const badgeClass =
                  eff === 'ACTIVE'
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : eff === 'UTILISEE'
                    ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                    : eff === 'REVOQUEE'
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : 'bg-amber-500/15 text-amber-400 border-amber-500/30';

                return (
                  <div
                    key={lic.id}
                    className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white text-sm">{lic.organizationName}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${badgeClass}`}>
                          {eff}
                        </span>
                        {licLifetime && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border bg-violet-500/15 text-violet-300 border-violet-500/35 inline-flex items-center gap-1">
                            <InfinityIcon size={11} /> À VIE
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">{lic.planName}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 tabular-nums">
                        <button
                          type="button"
                          onClick={() => handleCopyKey(lic.licenseKey)}
                          className="font-mono font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
                        >
                          {lic.licenseKey}
                          <Copy size={12} />
                        </button>
                        <span className="flex items-center gap-1 text-slate-400">
                          <Users size={13} /> {lic.maxUsers} util. max
                        </span>
                        <span className="text-slate-400">
                          {lic.allowedModules.length}/{MODULES_CATALOG.length} modules
                        </span>
                        <span className="text-slate-400">
                          {licLifetime ? (
                            <strong className="text-violet-300">Validité illimitée (à vie)</strong>
                          ) : (
                            <>
                              {new Date(lic.validFrom).toLocaleDateString('fr-FR')} →{' '}
                              <strong className="text-slate-200">
                                {new Date(lic.validUntil).toLocaleDateString('fr-FR')}
                              </strong>
                            </>
                          )}
                        </span>
                        <span className="font-mono font-bold text-emerald-400">
                          $ {(lic.priceUSD || 0).toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <ReportExportMenu
                        label="Certificat"
                        buildReport={() =>
                          buildLicenseCertificateReportPayload(
                            { ...lic, status: eff },
                            { operator: currentUser?.displayName || 'Éditeur' }
                          )
                        }
                      />
                      {eff === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => handleActivateHere(lic)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 size={13} /> Activer ici
                        </button>
                      )}
                      {!licLifetime && lic.status !== 'REVOQUEE' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleExtendIssued(lic, 365)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-emerald-400 flex items-center gap-1 cursor-pointer"
                          >
                            <CalendarPlus size={13} /> +1 an
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMakeLifetime(lic)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-violet-600/15 border border-violet-500/35 hover:bg-violet-600/25 text-xs font-semibold text-violet-300 flex items-center gap-1 cursor-pointer"
                          >
                            <InfinityIcon size={13} /> Passer à vie
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleRevoke(lic)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-amber-400 flex items-center gap-1 cursor-pointer"
                      >
                        {lic.status === 'REVOQUEE' ? (
                          <>
                            <CheckCircle2 size={13} /> Réactiver
                          </>
                        ) : (
                          <>
                            <XCircle size={13} /> Révoquer
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(lic)}
                        aria-label="Supprimer la licence"
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-rose-500/50 text-rose-400 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
