import { useState, useEffect, lazy, Suspense } from 'react';
import {
  ShoppingCart,
  Package,
  ShoppingBag,
  FileText,
  CreditCard,
  Clock,
  Layers,
  BarChart3,
  Settings as SettingsIcon,
  LogOut,
  ShieldCheck,
  Cpu,
  Store,
  Menu,
  X,
  Palette,
  Sun,
  Moon,
  Check,
  Printer,
  Blocks,
  Lock,
  Wallet,
  ClipboardCheck,
  ArrowRightLeft,
  Building2,
  ShieldAlert,
  BellRing,
  CalendarClock,
  KeyRound,
  PanelLeft,
  PanelTop,
  ChevronLeft,
  ChevronRight,
  UserCog,
  Eye,
  ShieldOff,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { subscribeCollection, subscribeErpSettingsDoc } from './lib/erpDb';
import { TAB_TO_MODULE_ID, getLicenseStatusLabel } from './lib/modulesCatalog';
import type { RbacResourceId } from './lib/rbacCatalog';
import ModuleLockedGate from './components/ModuleLockedGate';
import AccessDeniedGate from './components/AccessDeniedGate';
import SyncCenterModal from './components/SyncCenterModal';

import Sales from './Sales';

const Inventory = lazy(() => import('./Inventory'));
const Dashboard = lazy(() => import('./Dashboard'));
const Procurement = lazy(() => import('./Procurement'));
const ExpiryManagement = lazy(() => import('./ExpiryManagement'));
const AuditTrail = lazy(() => import('./AuditTrail'));
const InvoicesAndCredits = lazy(() => import('./InvoicesAndCredits'));
const PatientsAndPrescriptions = lazy(() => import('./PatientsAndPrescriptions'));
const ReportsCenter = lazy(() => import('./ReportsCenter'));
const Settings = lazy(() => import('./Settings'));
const ModulesAndSubscriptions = lazy(() => import('./ModulesAndSubscriptions'));
const CashRegisterTreasury = lazy(() => import('./CashRegisterTreasury'));
const PhysicalInventory = lazy(() => import('./PhysicalInventory'));
const InterSiteTransfers = lazy(() => import('./InterSiteTransfers'));
const PayablesAndInsurerBilling = lazy(() => import('./PayablesAndInsurerBilling'));
const NarcoticsAndSafety = lazy(() => import('./NarcoticsAndSafety'));
const NotificationsAndReminders = lazy(() => import('./NotificationsAndReminders'));
const HrAndCommissions = lazy(() => import('./HrAndCommissions'));
const SaasBackoffice = lazy(() => import('./SaasBackoffice'));
const AccessControlCenter = lazy(() => import('./AccessControlCenter'));

import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useTheme, THEME_OPTIONS } from './ThemeContext';
import { useModules } from './ModuleContext';
import { useRbac } from './RbacContext';
import { useSync } from './SyncContext';
import { useNavigate } from 'react-router-dom';
import { formatReadableError } from './firestoreUtils';

type TabId =
  | 'sales'
  | 'cash_register'
  | 'inventory'
  | 'physical_inventory'
  | 'transfers'
  | 'purchases'
  | 'invoices'
  | 'credits'
  | 'payables'
  | 'patients'
  | 'narcotics'
  | 'notifications'
  | 'dashboard'
  | 'expiry'
  | 'audit'
  | 'reports'
  | 'hr'
  | 'saas_admin'
  | 'modules'
  | 'access_control'
  | 'settings';

export default function ProfessionalLayout() {
  const { authReady, firebaseUser, currentUser, logout, loginAsRole } = useAuth();
  const { showToast } = useToast();
  const { theme, setTheme, themeMeta, isLight, menuLayout, setMenuLayout, toggleMenuLayout } = useTheme();
  const { isTabUnlocked, license, effectiveStatus, daysRemaining, isLifetime, isLicenseValid } = useModules();
  const {
    roles: rbacRoles,
    activeRole,
    actualRole,
    simulatedRoleId,
    canSwitchRoles,
    setSimulatedRole,
    hasPermission,
  } = useRbac();
  const {
    syncConfig,
    queueStats,
    isOnline,
    isGoogleSessionActive,
    isFlushing,
  } = useSync();
  const navigate = useNavigate();
  const siteId = currentUser?.siteId || 'site1';

  const [activeTab, setActiveTab] = useState<TabId>('sales');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [screenLocked, setScreenLocked] = useState(false);
  const [unlockUsername, setUnlockUsername] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('shekinah_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString());
  const [exchangeRate, setExchangeRate] = useState(2230);
  const [companyName, setCompanyName] = useState('SHEKINAH PHARMA');
  const [companyAddress, setCompanyAddress] = useState('Av. du Commerce N° 124, Gombe · Lubumbashi, RDC');
  const [alertCount, setAlertCount] = useState(0);
  const [activeDbEngine, setActiveDbEngine] = useState<string>('postgres_local');
  const [interSiteSyncEnabled, setInterSiteSyncEnabled] = useState<boolean>(true);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const applyDbSettings = (dbSettings: any) => {
      if (!dbSettings) return;
      if ((dbSettings.schemaVersion || 0) >= 2 && dbSettings.activeEngine) {
        setActiveDbEngine(dbSettings.activeEngine);
      }
      if (typeof dbSettings.firebaseInterSiteSyncEnabled === 'boolean') {
        setInterSiteSyncEnabled(dbSettings.firebaseInterSiteSyncEnabled);
      }
    };

    try {
      const savedLocal = localStorage.getItem('pharmaflow_erp_settings');
      if (savedLocal) {
        const parsed = JSON.parse(savedLocal);
        applyDbSettings(parsed?.database);
      }
    } catch {
      // ignore parse errors
    }

    const handleSettingsUpdated = (e: Event) => {
      const customEv = e as CustomEvent;
      applyDbSettings(customEv.detail?.database);
    };
    window.addEventListener('shekinah:settings-updated', handleSettingsUpdated);
    return () => window.removeEventListener('shekinah:settings-updated', handleSettingsUpdated);
  }, []);

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const unsubInv = subscribeCollection(
      siteId,
      'inventory',
      (items) => {
        const count = items.filter((data) => (data.stockLevel || 0) < (data.minStock || 5)).length;
        setAlertCount(count);
      },
      (err) => {
        showToast(formatReadableError(err), 'error');
      }
    );

    const unsubSettings = subscribeErpSettingsDoc((data) => {
      if (data?.financial?.exchangeRateUSDToCDF) {
        setExchangeRate(Number(data.financial.exchangeRateUSDToCDF));
      }
      if (data?.general?.companyName) {
        setCompanyName(data.general.companyName);
      }
      if (data?.general?.address) {
        setCompanyAddress(`${data.general.address}${data.general.city ? ` · ${data.general.city}` : ''}`);
      }
      if ((data?.database?.schemaVersion || 0) >= 2 && data?.database?.activeEngine) {
        setActiveDbEngine(data.database.activeEngine);
      }
      if (typeof data?.database?.firebaseInterSiteSyncEnabled === 'boolean') {
        setInterSiteSyncEnabled(data.database.firebaseInterSiteSyncEnabled);
      }
    });

    return () => {
      unsubInv();
      unsubSettings();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await logout();
    navigate('/login');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') { e.preventDefault(); setActiveTab('modules'); }
      else if (e.key === 'F2') { e.preventDefault(); setActiveTab('sales'); }
      else if (e.key === 'F3') { e.preventDefault(); setActiveTab('inventory'); }
      else if (e.key === 'F4') { e.preventDefault(); setActiveTab('purchases'); }
      else if (e.key === 'F5') { e.preventDefault(); setActiveTab('invoices'); }
      else if (e.key === 'F6') { e.preventDefault(); setActiveTab('credits'); }
      else if (e.key === 'F7') { e.preventDefault(); setActiveTab('patients'); }
      else if (e.key === 'F8') { e.preventDefault(); setActiveTab('dashboard'); }
      else if (e.key === 'F9') { e.preventDefault(); setActiveTab('expiry'); }
      else if (e.key === 'F10') { e.preventDefault(); setActiveTab('audit'); }
      else if (e.key === 'F11') { e.preventDefault(); setActiveTab('settings'); }
      else if (e.key === 'F12') { e.preventDefault(); setActiveTab('reports'); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const navItems: Array<{
    id: TabId;
    label: string;
    shortLabel: string;
    shortcut: string;
    icon: any;
    badge?: number;
  }> = [
    { id: 'sales', label: 'Caisse Rapide', shortLabel: 'Caisse', shortcut: 'F2', icon: ShoppingCart },
    { id: 'cash_register', label: 'Clôture & Trésorerie', shortLabel: 'Rapport Z', shortcut: 'C1', icon: Wallet },
    { id: 'inventory', label: 'Stock & Articles', shortLabel: 'Stock', shortcut: 'F3', icon: Package, badge: alertCount },
    { id: 'physical_inventory', label: 'Inventaire Physique', shortLabel: 'Inventaire', shortcut: 'I1', icon: ClipboardCheck },
    { id: 'transfers', label: 'Transferts Multi-Sites', shortLabel: 'Transferts', shortcut: 'T1', icon: ArrowRightLeft },
    { id: 'purchases', label: 'Achats (PUMP)', shortLabel: 'Achats', shortcut: 'F4', icon: ShoppingBag },
    { id: 'invoices', label: 'Factures Ventes', shortLabel: 'Factures', shortcut: 'F5', icon: FileText },
    { id: 'credits', label: 'Crédits Clients', shortLabel: 'Crédits', shortcut: 'F6', icon: CreditCard },
    { id: 'payables', label: 'Dettes & Assureurs', shortLabel: 'Dettes', shortcut: 'P1', icon: Building2 },
    { id: 'patients', label: 'Patients & Ordonnances', shortLabel: 'Patients', shortcut: 'F7', icon: Layers },
    { id: 'narcotics', label: 'Stupéfiants & Sécurité', shortLabel: 'Stupéfiants', shortcut: 'N1', icon: ShieldAlert },
    { id: 'notifications', label: 'Alertes & Relances', shortLabel: 'Relances', shortcut: 'W1', icon: BellRing },
    { id: 'dashboard', label: 'Tableau de Bord', shortLabel: 'Stats', shortcut: 'F8', icon: BarChart3 },
    { id: 'expiry', label: 'Péremptions (Lots)', shortLabel: 'Lots', shortcut: 'F9', icon: Clock },
    { id: 'audit', label: 'Traçabilité (Audit)', shortLabel: 'Audit', shortcut: 'F10', icon: ShieldCheck },
    { id: 'reports', label: 'Rapports & Imports Excel', shortLabel: 'Rapports', shortcut: 'F12', icon: Printer },
    { id: 'hr', label: 'RH, Gardes & Primes', shortLabel: 'RH', shortcut: 'R1', icon: CalendarClock },
    { id: 'saas_admin', label: 'Licences Clients', shortLabel: 'Licences', shortcut: 'S1', icon: KeyRound },
    {
      id: 'modules',
      label: isLicenseValid
        ? isLifetime
          ? 'Licence & Accès (À vie)'
          : `Licence & Accès (${daysRemaining}j)`
        : `Licence (${getLicenseStatusLabel(effectiveStatus)})`,
      shortLabel: 'Licence',
      shortcut: 'F1',
      icon: Blocks,
    },
    { id: 'access_control', label: 'Utilisateurs & Rôles', shortLabel: 'Accès', shortcut: 'U1', icon: UserCog },
    { id: 'settings', label: 'Paramètres ERP', shortLabel: 'Réglages', shortcut: 'F11', icon: SettingsIcon },
  ];

  const allowedNavItems = navItems.filter((item) =>
    hasPermission(item.id as RbacResourceId, 'view')
  );

  // If the current role loses access to activeTab, move gracefully to the first allowed tab
  const firstAllowedTab = allowedNavItems[0]?.id || 'sales';

  const engineLabel =
    activeDbEngine === 'postgres_local'
      ? 'PostgreSQL Local'
      : activeDbEngine === 'cloud_sql_postgres'
      ? 'PostgreSQL Cloud SQL'
      : activeDbEngine === 'sqlite_local'
      ? 'SQLite Local'
      : 'Firestore Cloud';

  const syncLabel =
    activeDbEngine === 'cloud_sql_postgres' || activeDbEngine === 'firestore_hybrid'
      ? 'Cloud En Ligne Actif'
      : interSiteSyncEnabled
      ? 'Sync En Ligne : Active'
      : 'Mode 100% Local';

  const syncPendingCount = queueStats.pending + queueStats.syncing;
  const syncStatusMeta = !isOnline
    ? {
        label: syncPendingCount > 0 ? `Hors-ligne (${syncPendingCount})` : 'Hors-ligne',
        cls: 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20',
        dot: 'bg-amber-400',
        icon: 'offline' as const,
      }
    : queueStats.failed > 0
    ? {
        label: `${queueStats.failed} échec${queueStats.failed > 1 ? 's' : ''}`,
        cls: 'bg-rose-500/10 border-rose-500/30 text-rose-400 hover:bg-rose-500/20',
        dot: 'bg-rose-400',
        icon: 'error' as const,
      }
    : isFlushing
    ? {
        label: syncPendingCount > 0 ? `Sync (${syncPendingCount})…` : 'Sync…',
        cls: 'bg-blue-500/10 border-blue-500/30 text-blue-400 hover:bg-blue-500/20',
        dot: 'bg-blue-400',
        icon: 'syncing' as const,
      }
    : syncPendingCount > 0
    ? {
        label: `${syncPendingCount} en att.`,
        cls: 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20',
        dot: 'bg-amber-400',
        icon: 'pending' as const,
      }
    : !syncConfig.paired || !isGoogleSessionActive
    ? {
        label: 'À appairer',
        cls: 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800',
        dot: 'bg-amber-400',
        icon: 'pair' as const,
      }
    : {
        label: 'Sync OK',
        cls: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20',
        dot: 'bg-emerald-400',
        icon: 'ok' as const,
      };

  const selectTab = (tab: TabId) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const activeNavMeta = navItems.find((n) => n.id === activeTab);

  return (
    <div className="flex flex-col h-[100dvh] w-full bg-[#070b14] text-slate-100 overflow-hidden font-sans select-none">
      {/* 1. TOP HEADER */}
      <header className="h-14 md:h-[68px] bg-[#090d18] border-b border-slate-800/90 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 shrink-0 z-30">
        {/* Left: Hamburger (Mobile) + Brand Identity */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Ouvrir le menu ERP"
            className="md:hidden min-w-[40px] min-h-[40px] rounded-xl bg-slate-900 border border-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <Menu size={20} />
          </button>

          <div className="w-9 h-9 md:w-11 md:h-11 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-600/30 shrink-0">
            <Store size={19} className="md:w-[22px] md:h-[22px] stroke-[2.5]" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-extrabold text-white text-sm md:text-base tracking-tight truncate">
                {companyName}
              </span>
              <span className="hidden sm:inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 tracking-wider whitespace-nowrap shrink-0">
                {currentUser?.siteName || 'KINSHASA / CENTRALE'}
              </span>
            </div>
            <div className="md:hidden text-[11px] text-slate-400 truncate">
              {activeNavMeta?.label} · 1$ = {exchangeRate.toLocaleString()} FC
            </div>
            <div className="hidden md:flex text-[11px] text-slate-400 items-center gap-2 truncate max-w-[260px] xl:max-w-none">
              <span className="truncate">{companyAddress}</span>
            </div>
          </div>
        </div>

        {/* Center: System Status Widgets (Desktop & Large Tablets) */}
        <div className="hidden lg:flex items-center gap-2 xl:gap-3 shrink-0">
          <div className="flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 bg-[#0e1627] border border-slate-800 rounded-lg text-xs font-mono text-slate-300 whitespace-nowrap">
            <Cpu size={14} className="text-blue-400 shrink-0" />
            <span>
              Base : <strong className="text-emerald-400 font-semibold">{engineLabel}</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            title="Ouvrir le Centre de Synchronisation Hybride & File hors-ligne"
            className={`hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition-colors cursor-pointer ${syncStatusMeta.cls}`}
          >
            {syncStatusMeta.icon === 'offline' ? (
              <CloudOff size={14} />
            ) : syncStatusMeta.icon === 'error' ? (
              <AlertTriangle size={14} />
            ) : syncStatusMeta.icon === 'syncing' ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Cloud size={14} />
            )}
            <span>{syncStatusMeta.label}</span>
          </button>

          <div className="hidden 2xl:flex items-center gap-1.5 px-3 py-1.5 bg-[#0e1627] border border-slate-800 rounded-lg text-xs font-mono text-slate-200 whitespace-nowrap tabular-nums">
            <Clock size={14} className="text-slate-400" />
            <span>{currentTime}</span>
          </div>

          <div className="flex items-center gap-2 px-2.5 xl:px-3 py-1.5 bg-[#0f172a] border border-blue-500/30 rounded-lg text-xs whitespace-nowrap">
            <span className="w-5 h-5 rounded bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold text-[10px] font-mono">
              $
            </span>
            <div className="text-[11px] leading-tight font-mono tabular-nums">
              <span className="text-slate-400 block text-[9px] uppercase">TAUX DU JOUR</span>
              <span className="font-bold text-white">
                1 USD = <span className="text-emerald-400">{exchangeRate.toLocaleString()} CDF</span>
              </span>
            </div>
          </div>
        </div>

        {/* Right: Sync Status (< xl), Menu Orientation, Color Mode Picker, User Pill & Logout */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Bouton compact Sync (< xl) */}
          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            aria-label={`Synchronisation : ${syncStatusMeta.label}`}
            title={`Synchronisation : ${syncStatusMeta.label}`}
            className={`relative xl:hidden flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-h-0 px-2 py-2 border rounded-xl text-xs font-bold transition-colors cursor-pointer ${syncStatusMeta.cls}`}
          >
            {syncStatusMeta.icon === 'offline' ? (
              <CloudOff size={15} />
            ) : syncStatusMeta.icon === 'error' ? (
              <AlertTriangle size={15} />
            ) : syncStatusMeta.icon === 'syncing' ? (
              <RefreshCw size={15} className="animate-spin" />
            ) : (
              <Cloud size={15} />
            )}
            <span
              className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${syncStatusMeta.dot}`}
            />
          </button>

          {/* Bascule Menu Horizontal / Vertical (Tablettes & PC) */}
          <button
            type="button"
            onClick={() => {
              const next = menuLayout === 'horizontal' ? 'vertical' : 'horizontal';
              toggleMenuLayout();
              showToast(
                next === 'vertical'
                  ? 'Menu vertical (barre latérale gauche) activé.'
                  : 'Menu horizontal (barre supérieure) activé.',
                'info'
              );
            }}
            aria-label={
              menuLayout === 'horizontal'
                ? 'Passer au menu vertical'
                : 'Passer au menu horizontal'
            }
            title={
              menuLayout === 'horizontal'
                ? 'Menu actuel : Horizontal · Cliquer pour Menu Vertical'
                : 'Menu actuel : Vertical · Cliquer pour Menu Horizontal'
            }
            className="hidden md:flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:min-h-0 px-2.5 py-2 bg-[#0e1627] hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 transition-all cursor-pointer whitespace-nowrap"
          >
            {menuLayout === 'horizontal' ? (
              <PanelLeft size={15} className="text-blue-400 shrink-0" />
            ) : (
              <PanelTop size={15} className="text-emerald-400 shrink-0" />
            )}
            <span className="hidden xl:inline">
              {menuLayout === 'horizontal' ? 'Horizontal' : 'Vertical'}
            </span>
          </button>

          {/* Sélecteur de Mode Couleur Rapide */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((prev) => !prev)}
              aria-label="Choisir le mode couleur"
              title={`Mode couleur actif : ${themeMeta.name}`}
              className="flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:min-h-0 px-2 sm:px-2.5 py-2 bg-[#0e1627] hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 transition-all cursor-pointer"
            >
              {isLight ? (
                <Sun size={15} className="text-amber-500 shrink-0" />
              ) : (
                <Palette size={15} className="text-blue-400 shrink-0" />
              )}
              <span className="hidden xl:inline">{themeMeta.shortName}</span>
            </button>

            {themeMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setThemeMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-72 bg-[#0c1222] border border-slate-800 rounded-2xl shadow-2xl p-2.5 z-50 space-y-1.5">
                  <div className="flex items-center justify-between px-2 py-1 border-b border-slate-800/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Mode Couleur &amp; Texte
                    </span>
                    <span className="text-[10px] font-mono text-blue-400">
                      {themeMeta.isLight ? 'Jour' : 'Nuit'}
                    </span>
                  </div>
                  {THEME_OPTIONS.map((opt) => {
                    const selected = opt.id === theme;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTheme(opt.id);
                          setThemeMenuOpen(false);
                          showToast(`Mode couleur « ${opt.name} » activé.`, 'info');
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs transition-all cursor-pointer ${
                          selected
                            ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-600/20'
                            : 'text-slate-200 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-8 h-8 rounded-lg border flex items-center justify-center text-[11px] font-extrabold shrink-0"
                            style={{
                              backgroundColor: opt.preview.card,
                              borderColor: opt.preview.border,
                              color: opt.preview.textPrimary,
                            }}
                          >
                            Aa
                          </span>
                          <div className="min-w-0">
                            <div className="truncate">{opt.name}</div>
                            <div className={`text-[10px] truncate ${selected ? 'text-blue-100' : 'text-slate-400'}`}>
                              {opt.isLight ? 'Fond clair · Texte foncé' : 'Fond sombre · Texte adapté'}
                            </div>
                          </div>
                        </div>
                        {selected && <Check size={15} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-amber-500/10 to-transparent border border-amber-500/30 rounded-xl">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-xs uppercase shrink-0">
              {(currentUser?.displayName || 'AD').slice(0, 2)}
            </div>
            <div className="text-left text-xs leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-white max-w-[110px] truncate">
                  {currentUser?.displayName || 'Opérateur'}
                </span>
                {canSwitchRoles ? (
                  <select
                    value={activeRole.id}
                    onChange={(e) => {
                      const nextRoleId = e.target.value;
                      setSimulatedRole(nextRoleId === actualRole.id ? null : nextRoleId);
                      const nextMeta = rbacRoles.find((r) => r.id === nextRoleId);
                      showToast(
                        nextRoleId === actualRole.id
                          ? `Retour au rôle ${actualRole.name}.`
                          : `Aperçu actif : rôle « ${nextMeta?.name || nextRoleId} ».`,
                        'info'
                      );
                    }}
                    aria-label="Prévisualiser un rôle actif"
                    className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 focus:outline-none cursor-pointer max-w-[130px] truncate"
                  >
                    {rbacRoles.map((r) => (
                      <option key={r.id} value={r.id} className="bg-slate-900 text-white">
                        {r.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 max-w-[130px] truncate">
                    {activeRole.name}
                  </span>
                )}
              </div>
              <div className="hidden xl:flex text-[10px] text-emerald-400 items-center gap-1 mt-0.5">
                <ShieldCheck size={11} />{' '}
                {firebaseUser?.email ||
                  (currentUser?.authMode === 'local'
                    ? `${currentUser.email} · Poste Local`
                    : currentUser?.email || 'Session Vérifiée')}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setUnlockUsername(currentUser?.email || '');
              setUnlockPassword('');
              setUnlockError(null);
              setScreenLocked(true);
            }}
            className="flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:min-h-0 px-2.5 sm:px-3 py-2 bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
            title="Verrouiller le poste ou changer de caissier rapidement"
          >
            <Lock size={15} />
            <span className="hidden lg:inline">Verrouiller</span>
          </button>

          <button
            onClick={handleLogout}
            className="flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:min-h-0 px-2.5 sm:px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer"
            title="Déconnexion sécurisée"
          >
            <LogOut size={16} />
            <span className="hidden sm:inline">Déconnexion</span>
          </button>
        </div>
      </header>

      {/* LICENSE EXPIRY / SUSPENSION BANNER */}
      {(!isLicenseValid || (!isLifetime && daysRemaining <= 14)) && (
        <div
          className={`shrink-0 z-20 px-3 sm:px-6 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
            !isLicenseValid
              ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound size={14} className="shrink-0" />
            <span className="truncate">
              {!isLicenseValid
                ? `Licence ${getLicenseStatusLabel(effectiveStatus).toLowerCase()} pour « ${license.organizationName} ».`
                : `Votre licence « ${license.planName} » expire dans ${daysRemaining} jour${daysRemaining > 1 ? 's' : ''} (${new Date(license.validUntil).toLocaleDateString('fr-FR')}).`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('modules')}
            className="px-2.5 py-1 rounded-lg bg-slate-900/70 hover:bg-slate-900 border border-white/15 text-[11px] font-bold text-white cursor-pointer shrink-0"
          >
            {!isLicenseValid ? 'Renouveler / Activer' : 'Voir la Licence'}
          </button>
        </div>
      )}

      {/* SIMULATION BANNER WHEN ADMIN PREVIEWS ANOTHER ROLE */}
      {simulatedRoleId && (
        <div className="bg-amber-500/15 border-b border-amber-500/40 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200 shrink-0 z-20">
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-amber-400 shrink-0" />
            <span>
              <strong>Mode Aperçu RBAC :</strong> vous visualisez l&apos;ERP avec les accès du rôle{' '}
              <strong className="text-white">{activeRole.name}</strong> ({allowedNavItems.length}/{navItems.length} modules visibles).
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSimulatedRole(null);
              showToast(`Retour à votre rôle ${actualRole.name}.`, 'info');
            }}
            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
          >
            Quitter l&apos;aperçu ({actualRole.name})
          </button>
        </div>
      )}

      {/* 2. DESKTOP / TABLET HORIZONTAL NAVIGATION BAR (md+, si mode horizontal actif) */}
      {menuLayout === 'horizontal' && (
        <nav
          aria-label="Navigation horizontale"
          className="hidden md:flex h-[50px] bg-[#0c1220] border-b border-slate-800/90 px-4 lg:px-6 items-center gap-1.5 overflow-x-auto shrink-0 z-20 scrollbar-none"
        >
          {allowedNavItems.map((item) => {
            const isActive = activeTab === item.id;
            const Icon = item.icon;
            const locked = !isTabUnlocked(item.id);

            return (
              <button
                key={item.id}
                onClick={() => selectTab(item.id)}
                title={locked ? 'Module non souscrit ou expiré — cliquez pour activer' : item.label}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : locked
                    ? 'text-slate-400 hover:text-amber-300 hover:bg-slate-800/50'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <Icon size={15} className={isActive ? 'text-white' : locked ? 'text-slate-500' : 'text-slate-400'} />
                <span>{item.label}</span>

                {locked && (
                  <Lock size={12} className={isActive ? 'text-amber-200' : 'text-amber-400'} />
                )}

                {!locked && item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-full tabular-nums ${
                      isActive ? 'bg-rose-500 text-white' : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}

                {item.shortcut && (
                  <span
                    className={`hidden xl:inline-block text-[9px] font-mono px-1 py-0.2 rounded font-normal ml-0.5 ${
                      isActive ? 'bg-blue-700 text-blue-100' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {item.shortcut}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* 3. MOBILE SLIDE-OVER NAVIGATION DRAWER (< md) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[85vw] max-w-[320px] h-full bg-[#090d18] border-r border-slate-800 flex flex-col justify-between overflow-y-auto p-4 pb-safe shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shrink-0">
                    <Store size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-extrabold text-sm text-white truncate">{companyName}</div>
                    <div className="text-[10px] text-blue-400 truncate">
                      {currentUser?.siteName || 'KINSHASA / CENTRALE'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fermer le menu"
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* System Info Summary */}
              <div className="p-3 rounded-xl bg-[#0e1627] border border-slate-800 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Base active</span>
                  <span className="font-mono font-bold text-emerald-400">{engineLabel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Synchronisation</span>
                  <span className="font-semibold text-blue-300">{syncLabel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Taux du jour</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    1 $ = {exchangeRate.toLocaleString()} CDF
                  </span>
                </div>
              </div>

              {/* Role Switcher */}
              <div className="p-3 rounded-xl bg-[#0c1222] border border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white truncate">{currentUser?.displayName || 'Opérateur'}</span>
                  <span className="text-[10px] text-emerald-400 font-mono">
                    {currentUser?.authMode === 'local' ? 'Poste Local' : 'Google Cloud'}
                  </span>
                </div>
                {canSwitchRoles ? (
                  <select
                    value={activeRole.id}
                    onChange={(e) => {
                      const nextRoleId = e.target.value;
                      setSimulatedRole(nextRoleId === actualRole.id ? null : nextRoleId);
                      const nextMeta = rbacRoles.find((r) => r.id === nextRoleId);
                      showToast(
                        nextRoleId === actualRole.id
                          ? `Retour au rôle ${actualRole.name}.`
                          : `Aperçu actif : rôle « ${nextMeta?.name || nextRoleId} ».`,
                        'info'
                      );
                    }}
                    aria-label="Prévisualiser un rôle actif"
                    className="w-full min-h-[38px] bg-[#080d1a] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-amber-300 focus:outline-none"
                  >
                    {rbacRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="w-full px-2.5 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-xs font-bold text-blue-300">
                    {activeRole.name}
                  </div>
                )}
              </div>

              {/* Sélecteur Mode Couleur Mobile */}
              <div className="p-3 rounded-xl bg-[#0c1222] border border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    {isLight ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} className="text-blue-400" />}
                    <span>Mode Couleur</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">{themeMeta.shortName}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {THEME_OPTIONS.map((opt) => {
                    const selected = opt.id === theme;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.name}
                        onClick={() => {
                          setTheme(opt.id);
                          showToast(`Mode couleur « ${opt.name} » activé.`, 'info');
                        }}
                        className={`h-9 rounded-lg border flex items-center justify-center text-[11px] font-extrabold transition-all cursor-pointer ${
                          selected ? 'ring-2 ring-blue-500 scale-105' : 'opacity-85 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: opt.preview.card,
                          borderColor: opt.preview.border,
                          color: opt.preview.textPrimary,
                        }}
                      >
                        Aa
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Disposition Menu (pour écran tablette/PC) */}
              <div className="p-3 rounded-xl bg-[#0c1222] border border-slate-800 space-y-2 text-xs">
                <div className="font-bold text-white flex items-center justify-between">
                  <span>Disposition Menu (PC / Tablette)</span>
                  <span className="text-[10px] font-mono text-blue-400 uppercase">{menuLayout}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuLayout('horizontal');
                      showToast('Disposition Menu Horizontal enregistrée.', 'info');
                    }}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      menuLayout === 'horizontal'
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-[#080d1a] border-slate-800 text-slate-300'
                    }`}
                  >
                    <PanelTop size={13} /> Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuLayout('vertical');
                      showToast('Disposition Menu Vertical enregistrée.', 'info');
                    }}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      menuLayout === 'vertical'
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-[#080d1a] border-slate-800 text-slate-300'
                    }`}
                  >
                    <PanelLeft size={13} /> Vertical
                  </button>
                </div>
              </div>

              {/* Allowed ERP Modules */}
              <div className="space-y-1">
                {allowedNavItems.map((item) => {
                  const isActive = activeTab === item.id;
                  const Icon = item.icon;
                  const locked = !isTabUnlocked(item.id);
                  return (
                    <button
                      key={item.id}
                      onClick={() => selectTab(item.id)}
                      className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                          : 'text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon size={17} className={isActive ? 'text-white' : 'text-slate-400'} />
                        <span>{item.label}</span>
                      </span>
                      {locked ? (
                        <Lock size={14} className={isActive ? 'text-amber-200' : 'text-amber-400'} />
                      ) : item.badge !== undefined && item.badge > 0 ? (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-500 text-white tabular-nums">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              onClick={handleLogout}
              className="mt-4 w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl text-xs font-bold cursor-pointer"
            >
              <LogOut size={16} />
              <span>Déconnexion Sécurisée</span>
            </button>
          </aside>
        </div>
      )}

      {/* 4. DESKTOP BODY WRAPPER (Sidebar Verticale Optionnelle + Active Viewport) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {menuLayout === 'vertical' && (
          <aside
            aria-label="Navigation verticale"
            className={`hidden md:flex flex-col bg-[#0c1220] border-r border-slate-800/90 shrink-0 transition-all duration-200 z-20 ${
              sidebarCollapsed ? 'w-[70px]' : 'w-64'
            }`}
          >
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-800/80 shrink-0">
              {!sidebarCollapsed && (
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 truncate">
                  Modules ERP ({allowedNavItems.length})
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = !sidebarCollapsed;
                  setSidebarCollapsed(next);
                  try {
                    localStorage.setItem('shekinah_sidebar_collapsed', String(next));
                  } catch {
                    // ignore
                  }
                }}
                title={sidebarCollapsed ? 'Déplier le menu vertical' : 'Réduire en icônes'}
                aria-label={sidebarCollapsed ? 'Déplier le menu vertical' : 'Réduire en icônes'}
                className={`min-w-[32px] min-h-[32px] rounded-lg bg-[#080d1a] border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer ${
                  sidebarCollapsed ? 'mx-auto' : ''
                }`}
              >
                {sidebarCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-2 space-y-1">
              {allowedNavItems.map((item) => {
                const isActive = activeTab === item.id;
                const Icon = item.icon;
                const locked = !isTabUnlocked(item.id);

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    title={
                      locked
                        ? `${item.label} (Verrouillé — cliquez pour activer)`
                        : `${item.label}${item.shortcut ? ` (${item.shortcut})` : ''}`
                    }
                    className={`relative w-full min-h-[40px] flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                    } py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                        : locked
                        ? 'text-slate-400 hover:text-amber-300 hover:bg-slate-800/50'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        size={16}
                        className={`shrink-0 ${
                          isActive ? 'text-white' : locked ? 'text-slate-500' : 'text-slate-400'
                        }`}
                      />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!sidebarCollapsed && (
                      <span className="flex items-center gap-1 shrink-0 ml-1.5">
                        {locked ? (
                          <Lock size={12} className={isActive ? 'text-amber-200' : 'text-amber-400'} />
                        ) : (
                          item.badge !== undefined &&
                          item.badge > 0 && (
                            <span
                              className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-full tabular-nums ${
                                isActive
                                  ? 'bg-rose-500 text-white'
                                  : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )
                        )}
                        {item.shortcut && (
                          <span
                            className={`text-[9px] font-mono px-1 rounded font-normal ${
                              isActive ? 'bg-blue-700 text-blue-100' : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {item.shortcut}
                          </span>
                        )}
                      </span>
                    )}

                    {sidebarCollapsed && !locked && item.badge !== undefined && item.badge > 0 && (
                      <span className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                    )}
                    {sidebarCollapsed && locked && (
                      <Lock size={10} className="absolute bottom-1 right-1.5 text-amber-400" />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-2 border-t border-slate-800/80 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMenuLayout('horizontal');
                  showToast('Menu horizontal (barre supérieure) activé.', 'info');
                }}
                title="Passer au Menu Horizontal"
                className={`w-full min-h-[36px] flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-center gap-2 px-3'
                } py-1.5 rounded-xl bg-[#080d1a] hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-300 cursor-pointer`}
              >
                <PanelTop size={14} className="text-emerald-400 shrink-0" />
                {!sidebarCollapsed && <span>Passer en Menu Horizontal</span>}
              </button>
            </div>
          </aside>
        )}

        {/* ACTIVE VIEWPORT */}
        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#070b14] relative">
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-64 text-xs text-slate-400 gap-2.5">
              <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
              <span>Chargement du module...</span>
            </div>
          }
        >
          {(() => {
            if (!hasPermission(activeTab as RbacResourceId, 'view')) {
              return (
                <AccessDeniedGate
                  resourceId={activeTab as RbacResourceId}
                  roleName={activeRole.name}
                  isSimulating={Boolean(simulatedRoleId)}
                  onExitSimulation={() => setSimulatedRole(null)}
                  onGoHome={() => setActiveTab(firstAllowedTab)}
                />
              );
            }

            const moduleId = TAB_TO_MODULE_ID[activeTab];
            if (moduleId && !isTabUnlocked(activeTab)) {
              return (
                <ModuleLockedGate
                  moduleId={moduleId}
                  onGoToLicense={() => setActiveTab('modules')}
                />
              );
            }

            if (activeTab === 'sales') return <Sales />;
            if (activeTab === 'cash_register') return <CashRegisterTreasury />;
            if (activeTab === 'inventory') return <Inventory />;
            if (activeTab === 'physical_inventory') return <PhysicalInventory />;
            if (activeTab === 'transfers') return <InterSiteTransfers />;
            if (activeTab === 'dashboard') return <Dashboard />;
            if (activeTab === 'purchases') return <Procurement />;
            if (activeTab === 'invoices' || activeTab === 'credits') {
              return <InvoicesAndCredits initialTab={activeTab === 'credits' ? 'credits' : 'invoices'} />;
            }
            if (activeTab === 'payables') return <PayablesAndInsurerBilling />;
            if (activeTab === 'patients') return <PatientsAndPrescriptions />;
            if (activeTab === 'narcotics') return <NarcoticsAndSafety />;
            if (activeTab === 'notifications') return <NotificationsAndReminders />;
            if (activeTab === 'expiry') return <ExpiryManagement />;
            if (activeTab === 'audit') return <AuditTrail />;
            if (activeTab === 'reports') return <ReportsCenter />;
            if (activeTab === 'hr') return <HrAndCommissions />;
            if (activeTab === 'saas_admin') return <SaasBackoffice />;
            if (activeTab === 'access_control') return <AccessControlCenter />;
            if (activeTab === 'modules') {
              return (
                <ModulesAndSubscriptions
                  exchangeRate={exchangeRate}
                  onNavigateTab={(tab) => setActiveTab(tab as TabId)}
                />
              );
            }
            if (activeTab === 'settings') {
              return <Settings onOpenAccessControl={() => setActiveTab('access_control')} />;
            }
            return null;
          })()}
        </Suspense>
        </main>
      </div>

      {/* 5. MOBILE BOTTOM THUMB-ZONE TAB BAR (< md) */}
      <nav
        aria-label="Navigation rapide mobile"
        className="md:hidden shrink-0 z-30 bg-[#090d18]/95 backdrop-blur-md border-t border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {[
            { id: 'sales' as TabId, label: 'Caisse', icon: ShoppingCart },
            { id: 'inventory' as TabId, label: 'Stock', icon: Package, badge: alertCount },
            { id: 'invoices' as TabId, label: 'Factures', icon: FileText },
            { id: 'dashboard' as TabId, label: 'Stats', icon: BarChart3 },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const forbidden = !hasPermission(tab.id as RbacResourceId, 'view');
            const locked = !isTabUnlocked(tab.id);
            return (
              <button
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                className={`relative flex flex-col items-center justify-center h-full gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                  isActive
                    ? 'text-blue-400'
                    : forbidden
                    ? 'text-slate-600'
                    : locked
                    ? 'text-slate-500'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon size={19} />
                <span className="truncate max-w-[60px]">{tab.label}</span>
                {forbidden ? (
                  <span className="absolute top-1.5 right-3 text-rose-400">
                    <ShieldOff size={11} />
                  </span>
                ) : locked ? (
                  <span className="absolute top-1.5 right-3 text-amber-400">
                    <Lock size={11} />
                  </span>
                ) : (
                  tab.badge !== undefined &&
                  tab.badge > 0 && (
                    <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex flex-col items-center justify-center h-full gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
              !['sales', 'inventory', 'invoices', 'dashboard'].includes(activeTab)
                ? 'text-blue-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Menu size={19} />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      <SyncCenterModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
      />

      {/* QUICK COUNTER LOCK / FAST CASHIER SWITCH OVERLAY */}
      {screenLocked && (
        <div className="fixed inset-0 z-[100] bg-[#050811]/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#0c1222] border border-slate-700 p-6 shadow-2xl space-y-4">
            <div className="flex flex-col items-center text-center gap-2">
              <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
                <Lock size={22} />
              </div>
              <h2 className="text-base font-bold text-white">Poste verrouillé</h2>
              <p className="text-xs text-slate-400">
                La synchronisation du site reste active en arrière-plan. Déverrouillez ou connectez
                un autre opérateur local.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setUnlockError(null);
                setUnlocking(true);
                try {
                  await loginAsRole(
                    currentUser?.role || 'cashier',
                    undefined,
                    unlockUsername.trim(),
                    unlockPassword
                  );
                  setScreenLocked(false);
                  setUnlockPassword('');
                  showToast('Poste déverrouillé.', 'success');
                } catch (err: any) {
                  setUnlockError(err?.message || 'Identifiant ou mot de passe incorrect.');
                } finally {
                  setUnlocking(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Identifiant opérateur
                </label>
                <input
                  type="text"
                  required
                  value={unlockUsername}
                  onChange={(e) => setUnlockUsername(e.target.value)}
                  placeholder="ex. caisse1 ou admin"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Mot de passe / code d’accès
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              {unlockError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px]">
                  {unlockError}
                </div>
              )}

              <button
                type="submit"
                disabled={unlocking || !unlockUsername.trim() || !unlockPassword}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs disabled:opacity-50 cursor-pointer"
              >
                {unlocking ? 'Vérification…' : 'Déverrouiller / Changer d’opérateur'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setScreenLocked(false);
                handleLogout();
              }}
              className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              Retour à l’écran de connexion complet
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
