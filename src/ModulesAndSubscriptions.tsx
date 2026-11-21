import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  BellRing,
  Blocks,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileCheck,
  FileText,
  KeyRound,
  Lock,
  Package,
  PauseCircle,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useModules } from './ModuleContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  buildSubscriptionInvoiceReportPayload,
  computeEffectiveStatus,
  FULL_PACK_BUNDLE_DISCOUNT,
  getDaysRemaining,
  getPaymentMethodLabel,
  MODULES_CATALOG,
  type BillingCycle,
  type ErpModuleId,
} from './lib/modulesCatalog';
import SubscriptionCheckoutModal from './components/SubscriptionCheckoutModal';
import ReportExportMenu from './components/ReportExportMenu';

interface ModulesAndSubscriptionsProps {
  exchangeRate: number;
  onNavigateTab: (tabId: string) => void;
}

const MODULE_ICONS: Record<ErpModuleId, any> = {
  pos_sales: ShoppingCart,
  cash_register: Wallet,
  inventory_stock: Package,
  physical_inventory: ClipboardCheck,
  inter_site_transfers: ArrowRightLeft,
  procurement_pump: Truck,
  invoices_billing: Receipt,
  credits_insurance: CreditCard,
  supplier_payables: Building2,
  patients_rx: Users,
  narcotics_safety: ShieldAlert,
  alerts_notifications: BellRing,
  dashboard_bi: BarChart3,
  expiry_fefo: Clock,
  audit_bpf: ShieldCheck,
  reports_excel: FileText,
  hr_schedules: CalendarClock,
  saas_admin: KeyRound,
};

export default function ModulesAndSubscriptions({
  exchangeRate,
  onNavigateTab,
}: ModulesAndSubscriptionsProps) {
  const { currentUser } = useAuth();
  const {
    subscriptionsState,
    activeModuleCount,
    trialModuleCount,
    monthlyEquivalentUSD,
    getModuleRecord,
    startModuleTrial,
    activateAllTrials,
    toggleAutoRenew,
    suspendModule,
  } = useModules();
  const { showToast, confirmAction } = useToast();

  const [viewMode, setViewMode] = useState<'catalog' | 'invoices'>('catalog');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'trial' | 'locked'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');

  const [cartModuleIds, setCartModuleIds] = useState<ErpModuleId[]>([]);
  const [checkoutModules, setCheckoutModules] = useState<ErpModuleId[] | null>(null);
  const [busyModuleId, setBusyModuleId] = useState<ErpModuleId | null>(null);

  const fullPackStandardUSD = useMemo(
    () =>
      MODULES_CATALOG.reduce(
        (sum, m) => sum + (billingCycle === 'annual' ? m.annualPriceUSD : m.monthlyPriceUSD),
        0
      ),
    [billingCycle]
  );
  const fullPackDiscountedUSD = Number(
    (fullPackStandardUSD * (1 - FULL_PACK_BUNDLE_DISCOUNT)).toFixed(2)
  );

  const lockedModuleCount = useMemo(
    () =>
      MODULES_CATALOG.filter((m) => {
        const st = computeEffectiveStatus(getModuleRecord(m.id));
        return st === 'inactive' || st === 'expired';
      }).length,
    [getModuleRecord]
  );

  const filteredModules = useMemo(() => {
    return MODULES_CATALOG.filter((mod) => {
      const rec = getModuleRecord(mod.id);
      const eff = computeEffectiveStatus(rec);
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && eff === 'active') ||
        (statusFilter === 'trial' && eff === 'trial') ||
        (statusFilter === 'locked' && (eff === 'inactive' || eff === 'expired'));

      const matchesCategory = categoryFilter === 'all' || mod.category === categoryFilter;

      const q = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !q ||
        mod.name.toLowerCase().includes(q) ||
        mod.category.toLowerCase().includes(q) ||
        mod.tagline.toLowerCase().includes(q);

      return matchesStatus && matchesCategory && matchesSearch;
    });
  }, [categoryFilter, getModuleRecord, searchTerm, statusFilter]);

  const toggleCartModule = (id: ErpModuleId) => {
    setCartModuleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const cartTotalUSD = useMemo(() => {
    const subtotal = cartModuleIds.reduce((sum, id) => {
      const mod = MODULES_CATALOG.find((m) => m.id === id);
      if (!mod) return sum;
      return sum + (billingCycle === 'annual' ? mod.annualPriceUSD : mod.monthlyPriceUSD);
    }, 0);
    if (cartModuleIds.length === MODULES_CATALOG.length) {
      return Number((subtotal * (1 - FULL_PACK_BUNDLE_DISCOUNT)).toFixed(2));
    }
    return Number(subtotal.toFixed(2));
  }, [billingCycle, cartModuleIds]);

  const handleStartTrial = async (moduleId: ErpModuleId, shortName: string) => {
    setBusyModuleId(moduleId);
    try {
      await startModuleTrial(moduleId);
      showToast(`Essai gratuit 14 jours activé pour « ${shortName} ».`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusyModuleId(null);
    }
  };

  const handleSuspend = async (moduleId: ErpModuleId, name: string) => {
    const ok = await confirmAction({
      title: `Suspendre le module « ${name} » ?`,
      message:
        'Vos données déjà enregistrées sont conservées en sécurité, mais l’accès à ce module sera verrouillé jusqu’à sa réactivation.',
      confirmLabel: 'Suspendre le module',
      danger: true,
    });
    if (!ok) return;

    setBusyModuleId(moduleId);
    try {
      await suspendModule(moduleId);
      showToast(`Module « ${name} » suspendu.`, 'info');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusyModuleId(null);
    }
  };

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5 lg:space-y-6">
      {/* Header */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 pb-4 border-b border-slate-800">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Blocks size={14} className="text-blue-400 shrink-0" />
            <span>Licence Modulaire · {subscriptionsState.planLabel}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Modules &amp; Abonnements à la Carte
          </h1>
          <p className="text-xs text-slate-400">
            Activez uniquement les modules utiles à votre officine ou passez au Pack Officine Intégrale (-25%)
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 w-full xl:w-auto">
          {/* Cycle Selector */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0c1220] border border-slate-800 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                billingCycle === 'monthly'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Mensuel
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                billingCycle === 'annual'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Annuel (-20%)
            </button>
          </div>

          {lockedModuleCount > 0 && (
            <button
              type="button"
              onClick={async () => {
                const count = await activateAllTrials();
                showToast(
                  count > 0
                    ? `Essai gratuit 14 jours activé sur ${count} module(s).`
                    : 'Tous les modules sont déjà actifs ou en essai.',
                  'success'
                );
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-blue-600/15 border border-blue-500/40 hover:bg-blue-600/25 text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sparkles size={14} />
              <span>Essai 14j sur Tout</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCheckoutModules(MODULES_CATALOG.map((m) => m.id))}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm whitespace-nowrap shrink-0 tabular-nums"
          >
            <Sparkles size={15} />
            <span>
              Pack Intégral {MODULES_CATALOG.length} Modules ($ {fullPackDiscountedUSD}/
              {billingCycle === 'annual' ? 'an' : 'mois'})
            </span>
          </button>
        </div>
      </div>

      {/* KPI Strip (4 columns max, tabular-nums) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-slate-400 block">Modules débloqués</span>
          <div className="text-2xl font-mono font-extrabold text-white">
            {activeModuleCount + trialModuleCount} / {MODULES_CATALOG.length}
          </div>
          <div className="text-[11px] text-slate-400">
            {activeModuleCount} actif(s) · {trialModuleCount} en essai · {lockedModuleCount} verrouillé(s)
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-slate-400 block">Coût mensuel actif</span>
          <div className="text-2xl font-mono font-extrabold text-emerald-400">
            $ {monthlyEquivalentUSD.toFixed(2)}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            ≈ {Math.round(monthlyEquivalentUSD * exchangeRate).toLocaleString()} CDF / mois
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-slate-400 block">Avantage Pack Intégral</span>
          <div className="text-2xl font-mono font-extrabold text-blue-400">-25%</div>
          <div className="text-[11px] text-slate-400">
            $ {fullPackDiscountedUSD} au lieu de $ {fullPackStandardUSD.toFixed(2)}
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-slate-400 block">Factures d’abonnement</span>
          <div className="text-2xl font-mono font-extrabold text-white">
            {subscriptionsState.invoices.length}
          </div>
          <div className="text-[11px] text-slate-400">
            Dernière maj : {new Date(subscriptionsState.updatedAt).toLocaleDateString('fr-FR')}
          </div>
        </div>
      </div>

      {/* View Switcher & Filters Toolbar */}
      <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-[#0c1220] border border-slate-800 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setViewMode('catalog')}
              className={`px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                viewMode === 'catalog' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Blocks size={14} />
              <span>Catalogue des Modules ({MODULES_CATALOG.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('invoices')}
              className={`px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                viewMode === 'invoices' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileCheck size={14} />
              <span>Factures &amp; Reçus ({subscriptionsState.invoices.length})</span>
            </button>
          </div>

          {viewMode === 'catalog' && (
            <div className="flex bg-[#0c1220] border border-slate-800 p-1 rounded-xl text-xs font-semibold overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `Tous (${MODULES_CATALOG.length})` },
                  { id: 'active', label: `Actifs (${activeModuleCount})` },
                  { id: 'trial', label: `Essai (${trialModuleCount})` },
                  { id: 'locked', label: `À souscrire (${lockedModuleCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {viewMode === 'catalog' && (
          <div className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filtrer par catégorie"
              className="min-h-[42px] bg-[#0d1322] border border-slate-800 rounded-xl px-3 text-xs font-semibold text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">Toutes Catégories</option>
              <option value="Ventes & Finance">Ventes &amp; Finance</option>
              <option value="Stock & Logistique">Stock &amp; Logistique</option>
              <option value="Clinique & Conformité">Clinique &amp; Conformité</option>
              <option value="Pilotage & Données">Pilotage &amp; Données</option>
              <option value="Administration & Réseau">Administration &amp; Réseau</option>
            </select>

            <div className="flex items-center bg-[#0d1322] border border-slate-800 rounded-xl px-3.5 min-h-[42px] w-full lg:w-64 focus-within:border-blue-500">
              <Search size={16} className="text-slate-400 mr-2 shrink-0" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Rechercher un module..."
                className="w-full py-2 bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none min-w-0"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="text-slate-400 hover:text-white cursor-pointer p-1"
                  aria-label="Effacer recherche"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Multi-Module Selection Bar */}
      {viewMode === 'catalog' && cartModuleIds.length > 0 && (
        <div className="bg-blue-600/10 border border-blue-500/40 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-0.5 tabular-nums">
            <div className="font-bold text-white">
              Sélection personnalisée : {cartModuleIds.length} module(s) · Total $ {cartTotalUSD.toFixed(2)}{' '}
              / {billingCycle === 'annual' ? 'an' : 'mois'}
            </div>
            <div className="text-[11px] text-slate-300">
              {cartModuleIds.length === MODULES_CATALOG.length
                ? 'Remise Pack Intégral (-25%) appliquée automatiquement.'
                : `Sélectionnez les ${MODULES_CATALOG.length} modules pour débloquer -25% de remise Pack Intégral.`}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCartModuleIds([])}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
            >
              Vider sélection
            </button>
            <button
              type="button"
              onClick={() => setCheckoutModules([...cartModuleIds])}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <CreditCard size={14} />
              <span>Souscrire à la sélection ($ {cartTotalUSD.toFixed(2)})</span>
            </button>
          </div>
        </div>
      )}

      {/* VIEW 1: CATALOGUE DES MODULES */}
      {viewMode === 'catalog' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredModules.map((mod) => {
            const Icon = MODULE_ICONS[mod.id] || Blocks;
            const rec = getModuleRecord(mod.id);
            const effStatus = computeEffectiveStatus(rec);
            const daysLeft = getDaysRemaining(rec);
            const priceUSD = billingCycle === 'annual' ? mod.annualPriceUSD : mod.monthlyPriceUSD;
            const priceCDF = Math.round(priceUSD * exchangeRate);
            const isChecked = cartModuleIds.includes(mod.id);
            const isBusy = busyModuleId === mod.id;
            const isUnlocked = effStatus === 'active' || effStatus === 'trial';

            return (
              <div
                key={mod.id}
                className={`bg-[#0c1222] border rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isChecked
                    ? 'border-blue-500'
                    : isUnlocked
                    ? 'border-slate-800/90 hover:border-slate-700'
                    : 'border-slate-800/70 hover:border-amber-500/40'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Top Row: Icon + Status Text + Selection Checkbox */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                          isUnlocked
                            ? 'bg-blue-600/15 border-blue-500/30 text-blue-400'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        <Icon size={19} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400 truncate">
                          {mod.category} · Touche {mod.shortcut}
                        </div>
                        <h3 className="text-sm font-bold text-white leading-snug">{mod.name}</h3>
                      </div>
                    </div>

                    <label
                      className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer shrink-0 select-none"
                      title="Ajouter à la sélection groupée"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleCartModule(mod.id)}
                        className="w-4 h-4 rounded text-blue-500 focus:ring-0 cursor-pointer"
                      />
                    </label>
                  </div>

                  {/* Unboxed State & Pricing Strip */}
                  <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-slate-800/80 tabular-nums">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      {effStatus === 'active' ? (
                        <>
                          <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                          <span className="text-emerald-400">
                            Actif · {daysLeft}j restant(s)
                          </span>
                        </>
                      ) : effStatus === 'trial' ? (
                        <>
                          <Sparkles size={14} className="text-blue-400 shrink-0" />
                          <span className="text-blue-300">
                            Essai gratuit · {daysLeft}j restant(s)
                          </span>
                        </>
                      ) : effStatus === 'expired' ? (
                        <>
                          <Clock size={14} className="text-rose-400 shrink-0" />
                          <span className="text-rose-400">Abonnement expiré</span>
                        </>
                      ) : (
                        <>
                          <Lock size={14} className="text-amber-400 shrink-0" />
                          <span className="text-amber-300">Non souscrit</span>
                        </>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-base font-mono font-extrabold text-white">
                        $ {priceUSD}
                        <span className="text-[11px] font-sans font-normal text-slate-400">
                          /{billingCycle === 'annual' ? 'an' : 'mois'}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {priceCDF.toLocaleString()} CDF
                      </div>
                    </div>
                  </div>

                  {/* Description & Included Capabilities */}
                  <p className="text-xs text-slate-300 leading-relaxed">{mod.description}</p>

                  <ul className="space-y-1.5">
                    {mod.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-[11px] text-slate-400">
                        <Check size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Footer Info + Actions */}
                <div className="space-y-3 pt-3 border-t border-slate-800/80">
                  {isUnlocked && (
                    <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span className="flex items-center gap-1">
                        <Calendar size={12} />
                        Échéance : {new Date(rec.expiresAt).toLocaleDateString('fr-FR')}
                      </span>

                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={rec.autoRenew}
                          onChange={() => toggleAutoRenew(mod.id)}
                          className="w-3.5 h-3.5 rounded text-emerald-500 focus:ring-0"
                        />
                        <span>Renouv. auto</span>
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {isUnlocked ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onNavigateTab(mod.tabId)}
                          className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <span>Ouvrir</span>
                          <ArrowRight size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCheckoutModules([mod.id])}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          title="Prolonger ou passer en formule payante"
                        >
                          <RefreshCw size={13} className="text-emerald-400" />
                          <span>{effStatus === 'trial' ? 'Souscrire' : 'Renouveler'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSuspend(mod.id, mod.shortName)}
                          className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold flex items-center justify-center cursor-pointer disabled:opacity-40"
                          title="Suspendre ce module"
                          aria-label={`Suspendre ${mod.shortName}`}
                        >
                          <PauseCircle size={15} />
                        </button>
                      </>
                    ) : (
                      <>
                        {(!rec.trialUsed || effStatus === 'inactive') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStartTrial(mod.id, mod.shortName)}
                            className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-600/15 border border-blue-500/40 hover:bg-blue-600/25 text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Sparkles size={13} />
                            <span>{isBusy ? '...' : 'Essai 14j'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCheckoutModules([mod.id])}
                          className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard size={13} />
                          <span>{effStatus === 'expired' ? 'Renouveler' : 'Souscrire'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: HISTORIQUE DES FACTURES D'ABONNEMENT */}
      {viewMode === 'invoices' && (
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
          {subscriptionsState.invoices.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText size={28} className="mx-auto text-slate-500" />
              <div className="text-sm font-bold text-slate-200">
                Aucune facture d’abonnement enregistrée pour le moment
              </div>
              <p className="text-xs text-slate-400">
                Chaque souscription ou renouvellement d’un module génère automatiquement un reçu officiel exportable en PDF, Word ou Excel.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                    <th className="py-3 px-4 whitespace-nowrap">N° Facture</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date</th>
                    <th className="py-3 px-4">Modules Souscrits</th>
                    <th className="py-3 px-4 whitespace-nowrap">Formule</th>
                    <th className="py-3 px-4 whitespace-nowrap">Règlement</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Montant USD</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {subscriptionsState.invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-blue-400 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {new Date(inv.createdAt).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="py-3 px-4 text-white font-medium max-w-xs">
                        {inv.moduleNames.join(', ')}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {inv.billingCycle === 'annual' ? 'Annuel (12 mois)' : 'Mensuel (30j)'}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {getPaymentMethodLabel(inv.paymentMethod)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                        $ {inv.totalUSD.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex justify-end">
                          <ReportExportMenu
                            label="Reçu"
                            buildReport={() =>
                              buildSubscriptionInvoiceReportPayload(inv, {
                                siteName: currentUser?.siteName || 'Pharmacie Centrale',
                                operator: currentUser?.displayName || currentUser?.email || 'Admin',
                                exchangeRate,
                              })
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Checkout Modal */}
      <SubscriptionCheckoutModal
        isOpen={Boolean(checkoutModules && checkoutModules.length > 0)}
        onClose={() => setCheckoutModules(null)}
        moduleIds={checkoutModules || []}
        initialCycle={billingCycle}
        exchangeRate={exchangeRate}
        onActivated={() => {
          setCartModuleIds([]);
        }}
      />
    </div>
  );
}
