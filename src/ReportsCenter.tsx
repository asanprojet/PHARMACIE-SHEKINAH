import { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  FileSpreadsheet,
  FileType,
  Printer,
  BarChart3,
  Package,
  AlertTriangle,
  Clock,
  Receipt,
  CreditCard,
  Truck,
  Users,
  FileCheck,
  ShieldCheck,
  Layers,
  Calendar,
  Building2,
  Upload,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import { subscribeCollection, subscribeErpSettingsDoc, toDateValue } from './lib/erpDb';
import ExcelImportCenterPanel from './components/ExcelImportCenterPanel';
import {
  buildAuditReport,
  buildConsolidatedMasterReport,
  buildCreditsReport,
  buildDashboardExecutiveReport,
  buildExpiryReport,
  buildInventoryReport,
  buildInvoicesReport,
  buildPatientsReport,
  buildPrescriptionsReport,
  buildProcurementReport,
  buildStockAlertsReport,
  buildSuppliersOnlyReport,
  exportReportToExcel,
  exportReportToPDF,
  exportReportToWord,
  triggerReportPrint,
  type ReportPayload,
} from './lib/reportExport';

type ReportKind =
  | 'executive'
  | 'inventory'
  | 'stock_alerts'
  | 'expiry'
  | 'invoices'
  | 'credits'
  | 'procurement'
  | 'suppliers'
  | 'patients'
  | 'prescriptions'
  | 'audit'
  | 'consolidated';

interface ReportDescriptor {
  id: ReportKind;
  title: string;
  shortDesc: string;
  category: 'Direction' | 'Stock & Lots' | 'Ventes & Finance' | 'Clinique & BPF';
  icon: any;
  supportsDateRange?: boolean;
}

const REPORT_CATALOG: ReportDescriptor[] = [
  {
    id: 'executive',
    title: 'Rapport Exécutif KPI & Rentabilité',
    shortDesc: 'Chiffre d’affaires, marge brute PUMP, catégories et tendance hebdomadaire.',
    category: 'Direction',
    icon: BarChart3,
    supportsDateRange: true,
  },
  {
    id: 'consolidated',
    title: 'Bilan Global Consolidé (Multi-Sections)',
    shortDesc: 'Dossier complet réunissant tous les rapports de l’officine en un seul document.',
    category: 'Direction',
    icon: Layers,
    supportsDateRange: true,
  },
  {
    id: 'inventory',
    title: 'Inventaire Complet & Valorisation Stock',
    shortDesc: 'Catalogue médicaments, PUMP, prix USD/CDF, seuils minimaux et valeur totale.',
    category: 'Stock & Lots',
    icon: Package,
  },
  {
    id: 'stock_alerts',
    title: 'Ruptures & Alertes Réapprovisionnement',
    shortDesc: 'Articles à zéro ou sous le seuil d’alerte avec quantités recommandées.',
    category: 'Stock & Lots',
    icon: AlertTriangle,
  },
  {
    id: 'expiry',
    title: 'Contrôle Péremptions & Quarantaine FEFO',
    shortDesc: 'Lots expirés, échéances ≤ 30/90 jours, emplacements et statuts BPF.',
    category: 'Stock & Lots',
    icon: Clock,
  },
  {
    id: 'invoices',
    title: 'Journal des Factures & Encaissements',
    shortDesc: 'Historique des ventes comptoir, modes de paiement et totaux USD/CDF.',
    category: 'Ventes & Finance',
    icon: Receipt,
    supportsDateRange: true,
  },
  {
    id: 'credits',
    title: 'État des Créances Clients & Assurances',
    shortDesc: 'Dossiers à recouvrer, échéances et montants déjà réglés.',
    category: 'Ventes & Finance',
    icon: CreditCard,
  },
  {
    id: 'procurement',
    title: 'Achats, Commandes PUMP & Fournisseurs',
    shortDesc: 'Bons de commande grossistes, réceptions stock et partenaires agréés.',
    category: 'Ventes & Finance',
    icon: Truck,
    supportsDateRange: true,
  },
  {
    id: 'suppliers',
    title: 'Annuaire Fournisseurs & Laboratoires',
    shortDesc: 'Répertoire des grossistes agréés, délais de livraison et indices de fiabilité.',
    category: 'Ventes & Finance',
    icon: Building2,
  },
  {
    id: 'patients',
    title: 'Registre Patients & Tiers-Payant',
    shortDesc: 'Dossiers médicaux, allergies, couvertures assurances et fidélité.',
    category: 'Clinique & BPF',
    icon: Users,
  },
  {
    id: 'prescriptions',
    title: 'Ordonnancier & Dispensations',
    shortDesc: 'Ordonnances délivrées, prescripteurs, spécialités et conformité.',
    category: 'Clinique & BPF',
    icon: FileCheck,
    supportsDateRange: true,
  },
  {
    id: 'audit',
    title: 'Journal d’Audit & Traçabilité BPF',
    shortDesc: 'Historique complet des actions opérateurs (caisse, stock, tarifs).',
    category: 'Clinique & BPF',
    icon: ShieldCheck,
    supportsDateRange: true,
  },
];

export default function ReportsCenter() {
  const { authReady, currentUser } = useAuth();
  const { showToast } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [centerMode, setCenterMode] = useState<'reports' | 'import'>('reports');
  const [selectedReport, setSelectedReport] = useState<ReportKind>('executive');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [orientationOverride, setOrientationOverride] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [busyFormat, setBusyFormat] = useState<'print' | 'pdf' | 'word' | 'excel' | null>(null);

  const [exchangeRate, setExchangeRate] = useState(2230);
  const [products, setProducts] = useState<any[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [credits, setCredits] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [lots, setLots] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const handleErr = (err: unknown) => showToast(formatReadableError(err), 'error');

    const unsubs = [
      subscribeCollection(siteId, 'inventory', setProducts, handleErr),
      subscribeCollection(siteId, 'sales', setSales, handleErr, { orderByField: 'timestamp', orderDirection: 'desc' }),
      subscribeCollection(siteId, 'credits', setCredits, handleErr),
      subscribeCollection(siteId, 'procurement', setOrders, handleErr, { orderByField: 'createdAt', orderDirection: 'desc' }),
      subscribeCollection(siteId, 'suppliers', setSuppliers, () => {}),
      subscribeCollection(siteId, 'lots', setLots, handleErr, { orderByField: 'expiryDate', orderDirection: 'asc' }),
      subscribeCollection(siteId, 'patients', setPatients, handleErr),
      subscribeCollection(siteId, 'prescriptions', setPrescriptions, handleErr, { orderByField: 'createdAt', orderDirection: 'desc' }),
      subscribeCollection(siteId, 'auditlogs', setAuditLogs, handleErr, { orderByField: 'timestamp', orderDirection: 'desc', limitCount: 250 }),
      subscribeErpSettingsDoc((cfg) => {
        const rate = cfg?.financial?.exchangeRateUSDToCDF;
        if (typeof rate === 'number' && rate > 0) setExchangeRate(rate);
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, currentUser, siteId, showToast]);

  const filterByDate = <T extends Record<string, any>>(items: T[], fieldCandidates: string[]): T[] => {
    if (!dateFrom && !dateTo) return items;
    const startMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const endMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    return items.filter((item) => {
      let dt: Date | null = null;
      for (const f of fieldCandidates) {
        if (item[f]) {
          dt = toDateValue(item[f]);
          if (dt) break;
        }
      }
      if (!dt) return true;
      const ms = dt.getTime();
      if (startMs !== null && ms < startMs) return false;
      if (endMs !== null && ms > endMs) return false;
      return true;
    });
  };

  const activeDescriptor = REPORT_CATALOG.find((r) => r.id === selectedReport) || REPORT_CATALOG[0];

  const reportPayload: ReportPayload = useMemo(() => {
    const periodLabel =
      dateFrom || dateTo
        ? `${dateFrom || 'Début'} → ${dateTo || "Aujourd'hui"}`
        : undefined;

    const ctx = {
      operator: currentUser?.displayName || currentUser?.email || 'Opérateur',
      siteName: currentUser?.siteName || 'Pharmacie Centrale',
      exchangeRate,
      periodLabel,
    };

    const filteredSales = filterByDate(sales, ['timestamp', 'createdAt']);
    const filteredOrders = filterByDate(orders, ['createdAt', 'timestamp']);
    const filteredRx = filterByDate(prescriptions, ['createdAt', 'date']);
    const filteredAudit = filterByDate(auditLogs, ['timestamp']);

    let built: ReportPayload;
    switch (selectedReport) {
      case 'inventory':
        built = buildInventoryReport(products, ctx);
        break;
      case 'stock_alerts':
        built = buildStockAlertsReport(products, ctx);
        break;
      case 'expiry':
        built = buildExpiryReport(lots, ctx);
        break;
      case 'invoices':
        built = buildInvoicesReport(filteredSales, ctx);
        break;
      case 'credits':
        built = buildCreditsReport(credits, ctx);
        break;
      case 'procurement':
        built = buildProcurementReport(filteredOrders, suppliers, ctx);
        break;
      case 'suppliers':
        built = buildSuppliersOnlyReport(suppliers, ctx);
        break;
      case 'patients':
        built = buildPatientsReport(patients, ctx);
        break;
      case 'prescriptions':
        built = buildPrescriptionsReport(filteredRx, ctx);
        break;
      case 'audit':
        built = buildAuditReport(filteredAudit, ctx);
        break;
      case 'consolidated':
        built = buildConsolidatedMasterReport(
          {
            products,
            sales: filteredSales,
            credits,
            orders: filteredOrders,
            lots,
            patients,
            prescriptions: filteredRx,
          },
          ctx
        );
        break;
      case 'executive':
      default:
        built = buildDashboardExecutiveReport(products, filteredSales, ctx);
        break;
    }

    if (orientationOverride !== 'auto') {
      built = { ...built, orientation: orientationOverride };
    }
    return built;
  }, [
    selectedReport,
    dateFrom,
    dateTo,
    orientationOverride,
    currentUser,
    exchangeRate,
    products,
    sales,
    credits,
    orders,
    suppliers,
    lots,
    patients,
    prescriptions,
    auditLogs,
  ]);

  const handleExport = async (format: 'print' | 'pdf' | 'word' | 'excel') => {
    if (busyFormat) return;
    setBusyFormat(format);
    try {
      if (format === 'print') {
        triggerReportPrint(reportPayload);
        showToast('Ouverture de l’aperçu d’impression...', 'info');
      } else if (format === 'pdf') {
        exportReportToPDF(reportPayload);
        showToast('Rapport exporté au format PDF (.pdf).', 'success');
      } else if (format === 'word') {
        await exportReportToWord(reportPayload);
        showToast('Rapport exporté au format Word (.docx).', 'success');
      } else if (format === 'excel') {
        exportReportToExcel(reportPayload);
        showToast('Rapport exporté au format Excel (.xlsx).', 'success');
      }
    } catch (err: any) {
      console.error('Export center error:', err);
      showToast(err?.message || 'Erreur lors de la génération du document.', 'error');
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5 lg:space-y-6">
      {/* Header */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 pb-4 border-b border-slate-800">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            {centerMode === 'reports'
              ? 'CENTRE D’ÉDITION, IMPRESSION & EXPORTS OFFICIELS (WORD · EXCEL · PDF)'
              : 'CENTRE DE MODÈLES & IMPORTATION EXCEL (.XLSX)'}
          </h1>
          <p className="text-xs text-slate-400">
            {centerMode === 'reports'
              ? 'Générez, prévisualisez, imprimez ou téléchargez en un clic tous les rapports de l’officine SHEKINAH PHARMA'
              : 'Téléchargez les modèles Excel préformatés, remplissez vos données et réimportez-les dans l’application'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 w-full xl:w-auto">
          <div className="flex bg-[#0c1220] border border-slate-800 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setCenterMode('reports')}
              className={`flex-1 sm:flex-none px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                centerMode === 'reports' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Printer size={14} />
              <span>Rapports &amp; Impressions</span>
            </button>
            <button
              type="button"
              onClick={() => setCenterMode('import')}
              className={`flex-1 sm:flex-none px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                centerMode === 'import' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Upload size={14} />
              <span>Modèles &amp; Imports Excel</span>
            </button>
          </div>

          {centerMode === 'reports' && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleExport('print')}
                disabled={busyFormat !== null}
                className="flex-1 sm:flex-none justify-center min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700/80 hover:bg-slate-800 text-slate-100 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Printer size={16} className="text-slate-300 shrink-0" />
                <span>Imprimer</span>
              </button>

              <button
                type="button"
                onClick={() => handleExport('pdf')}
                disabled={busyFormat !== null}
                className="flex-1 sm:flex-none justify-center min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <FileText size={16} className="shrink-0" />
                <span>PDF (.pdf)</span>
              </button>

              <button
                type="button"
                onClick={() => handleExport('word')}
                disabled={busyFormat !== null}
                className="flex-1 sm:flex-none justify-center min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <FileType size={16} className="shrink-0" />
                <span>Word (.docx)</span>
              </button>

              <button
                type="button"
                onClick={() => handleExport('excel')}
                disabled={busyFormat !== null}
                className="flex-1 sm:flex-none justify-center min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <FileSpreadsheet size={16} className="shrink-0" />
                <span>Excel (.xlsx)</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {centerMode === 'import' ? (
        <ExcelImportCenterPanel
          exchangeRate={exchangeRate}
          counts={{
            inventory: products.length,
            lots: lots.length,
            suppliers: suppliers.length,
            patients: patients.length,
            prescriptions: prescriptions.length,
            credits: credits.length,
            procurement: orders.length,
            sales: sales.length,
          }}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Catalogue des 12 rapports possibles */}
        <div className="xl:col-span-4 space-y-4">
          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Choisir un rapport à éditer ({REPORT_CATALOG.length})
            </div>

            <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
              {REPORT_CATALOG.map((item) => {
                const Icon = item.icon;
                const active = item.id === selectedReport;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedReport(item.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
                      active
                        ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/20'
                        : 'bg-[#080d1a] text-slate-200 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        active ? 'bg-blue-700 text-white' : 'bg-slate-900 text-blue-400 border border-slate-800'
                      }`}
                    >
                      <Icon size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold leading-snug">{item.title}</div>
                      <div className={`text-[11px] mt-0.5 leading-snug ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                        {item.shortDesc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Options d'édition */}
          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 space-y-3 text-xs">
            <div className="font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Calendar size={14} className="text-blue-400" />
              <span>Filtres &amp; Mise en Page</span>
            </div>

            {activeDescriptor.supportsDateRange && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Du</label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Au</label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="w-full min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Orientation PDF / Word / Impression</label>
              <div className="grid grid-cols-3 gap-1.5 bg-[#080d1a] p-1 rounded-xl border border-slate-800">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'portrait', label: 'Portrait' },
                    { id: 'landscape', label: 'Paysage' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOrientationOverride(opt.id)}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      orientationOverride === opt.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="w-full py-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white font-semibold cursor-pointer"
              >
                Réinitialiser la période
              </button>
            )}
          </div>
        </div>

        {/* Right: Aperçu en direct du rapport sélectionné */}
        <div className="xl:col-span-8 bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                Aperçu Avant Impression &amp; Export
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-white mt-0.5">
                {reportPayload.title}
              </h2>
              {reportPayload.subtitle && (
                <p className="text-xs text-slate-400 mt-0.5">{reportPayload.subtitle}</p>
              )}
            </div>
            <div className="text-xs font-mono text-slate-400 shrink-0 tabular-nums">
              {reportPayload.sections.length} section(s) ·{' '}
              {reportPayload.sections.reduce((s, sec) => s + sec.rows.length, 0)} ligne(s)
            </div>
          </div>

          {/* KPI Strip */}
          {reportPayload.summary && reportPayload.summary.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              {reportPayload.summary.map((item, idx) => (
                <div
                  key={idx}
                  className="bg-[#080d1a] border border-slate-800 rounded-xl p-3 space-y-1"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {item.label}
                  </div>
                  <div className="text-sm font-mono font-extrabold text-white">
                    {item.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Sections Preview Tables */}
          <div className="space-y-6">
            {reportPayload.sections.map((section, sIdx) => (
              <div key={sIdx} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-blue-400">
                    {section.title}
                  </h3>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {section.rows.length} enregistrement(s)
                  </span>
                </div>

                <div className="bg-[#080d1a] border border-slate-800 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-[360px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                          {section.columns.map((col) => (
                            <th
                              key={col.key}
                              className={`py-2.5 px-3 whitespace-nowrap ${
                                col.align === 'right'
                                  ? 'text-right'
                                  : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                              }`}
                            >
                              {col.header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {section.rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={section.columns.length}
                              className="py-8 text-center text-slate-400 text-xs"
                            >
                              Aucune donnée disponible pour cette section sur la période sélectionnée.
                            </td>
                          </tr>
                        ) : (
                          section.rows.slice(0, 50).map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-slate-800/30 transition-colors">
                              {section.columns.map((col) => (
                                <td
                                  key={col.key}
                                  className={`py-2 px-3 text-slate-200 tabular-nums ${
                                    col.align === 'right'
                                      ? 'text-right font-mono'
                                      : col.align === 'center'
                                      ? 'text-center'
                                      : 'text-left'
                                  }`}
                                >
                                  {String(row[col.key] ?? '')}
                                </td>
                              ))}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {section.rows.length > 50 && (
                    <div className="px-3 py-2 border-t border-slate-800 text-[11px] text-slate-400 text-center">
                      Aperçu limité aux 50 premières lignes — les {section.rows.length} lignes complètes seront incluses dans l’impression et les exports Word, Excel et PDF.
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
