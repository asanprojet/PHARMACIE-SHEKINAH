import { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Lock,
  Unlock,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  Coins,
  TrendingDown,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  createErpDoc,
  deleteErpDoc,
  getErpSettingsDoc,
  subscribeCollection,
  toDateValue,
  updateErpDoc,
} from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import type { ReportPayload } from './lib/reportExport';

interface CashSessionRecord {
  id: string;
  cashier: string;
  openingUSD: number;
  openingCDF: number;
  countedUSD?: number;
  countedCDF?: number;
  expectedCashUSD?: number;
  expectedCashCDF?: number;
  mobileMoneyUSD?: number;
  cardUSD?: number;
  totalSalesUSD?: number;
  expensesUSD?: number;
  varianceUSD?: number;
  status: 'OUVERTE' | 'CLOTUREE';
  notes?: string;
  openedAt: string;
  closedAt?: string;
}

interface CashExpenseRecord {
  id: string;
  category: 'Carburant / Énergie' | 'Transport / Coursier' | 'Fournitures' | 'Entretien' | 'Autre';
  description: string;
  amountUSD: number;
  amountCDF: number;
  currency: 'USD' | 'CDF';
  operator: string;
  timestamp: string;
}

export default function CashRegisterTreasury() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [sessions, setSessions] = useState<CashSessionRecord[]>([]);
  const [expenses, setExpenses] = useState<CashExpenseRecord[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [exchangeRate, setExchangeRate] = useState(2230);

  // Open session form
  const [openingUSD, setOpeningUSD] = useState('100');
  const [openingCDF, setOpeningCDF] = useState('150000');

  // Close session form
  const [countedUSD, setCountedUSD] = useState('');
  const [countedCDF, setCountedCDF] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [busy, setBusy] = useState(false);

  // Expense form
  const [expCategory, setExpCategory] = useState<CashExpenseRecord['category']>('Transport / Coursier');
  const [expDesc, setExpDesc] = useState('');
  const [expCurrency, setExpCurrency] = useState<'USD' | 'CDF'>('USD');
  const [expAmount, setExpAmount] = useState('');

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const u1 = subscribeCollection(
      siteId,
      'cash_sessions',
      (rows) => setSessions(rows as CashSessionRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'openedAt', orderDirection: 'desc' }
    );
    const u2 = subscribeCollection(
      siteId,
      'cash_expenses',
      (rows) => setExpenses(rows as CashExpenseRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'timestamp', orderDirection: 'desc' }
    );
    const u3 = subscribeCollection(
      siteId,
      'sales',
      (rows) => setSales(rows),
      (err) => showToast(formatReadableError(err), 'error')
    );

    getErpSettingsDoc()
      .then((cfg) => {
        if (cfg?.financial?.exchangeRateUSDToCDF) {
          setExchangeRate(Number(cfg.financial.exchangeRateUSDToCDF) || 2230);
        }
      })
      .catch(() => {});

    return () => {
      u1();
      u2();
      u3();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === 'OUVERTE') || null,
    [sessions]
  );

  const sessionMetrics = useMemo(() => {
    const startMs = activeSession
      ? toDateValue(activeSession.openedAt)?.getTime() || 0
      : new Date().setHours(0, 0, 0, 0);

    const periodSales = sales.filter((s) => {
      const t = toDateValue(s.timestamp)?.getTime() || toDateValue(s.createdAt)?.getTime() || 0;
      return t >= startMs;
    });

    const periodExpenses = expenses.filter((e) => {
      const t = toDateValue(e.timestamp)?.getTime() || 0;
      return t >= startMs;
    });

    let cashSalesUSD = 0;
    let mobileMoneyUSD = 0;
    let cardUSD = 0;
    let totalSalesUSD = 0;
    const byMethod: Record<string, number> = {};

    for (const s of periodSales) {
      const amt = Number(s.totalUSD) || 0;
      const method = String(s.paymentMethod || 'ESPECES').toUpperCase();
      totalSalesUSD += amt;
      byMethod[method] = (byMethod[method] || 0) + amt;
      if (method === 'ESPECES') cashSalesUSD += amt;
      else if (method === 'CARTE') cardUSD += amt;
      else mobileMoneyUSD += amt;
    }

    const expensesUSD = periodExpenses.reduce((sum, e) => sum + (Number(e.amountUSD) || 0), 0);
    const openingUsdVal = Number(activeSession?.openingUSD) || 0;
    const openingCdfVal = Number(activeSession?.openingCDF) || 0;
    const expectedCashUSD = Math.max(0, openingUsdVal + cashSalesUSD - expensesUSD);
    const expectedCashCDF = Math.round(openingCdfVal + (cashSalesUSD - expensesUSD) * exchangeRate);

    return {
      periodSalesCount: periodSales.length,
      totalSalesUSD: Number(totalSalesUSD.toFixed(2)),
      cashSalesUSD: Number(cashSalesUSD.toFixed(2)),
      mobileMoneyUSD: Number(mobileMoneyUSD.toFixed(2)),
      cardUSD: Number(cardUSD.toFixed(2)),
      expensesUSD: Number(expensesUSD.toFixed(2)),
      expectedCashUSD: Number(expectedCashUSD.toFixed(2)),
      expectedCashCDF,
      byMethod,
      periodExpenses,
    };
  }, [activeSession, exchangeRate, expenses, sales]);

  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeSession || busy) return;
    const usd = Math.max(0, parseFloat(openingUSD) || 0);
    const cdf = Math.max(0, parseFloat(openingCDF) || 0);
    const cashier = currentUser?.displayName || currentUser?.email || 'Caissier';
    const nowIso = new Date().toISOString();

    setBusy(true);
    try {
      await createErpDoc(siteId, 'cash_sessions', {
        cashier,
        openingUSD: usd,
        openingCDF: cdf,
        status: 'OUVERTE',
        openedAt: nowIso,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: cashier,
        action: `Ouverture caisse : fond initial $${usd.toFixed(2)} + ${cdf.toLocaleString()} CDF`,
        timestamp: nowIso,
      });
      showToast('Session de caisse ouverte avec succès.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || busy) return;
    const cUsd = Math.max(0, parseFloat(countedUSD) || 0);
    const cCdf = Math.max(0, parseFloat(countedCDF) || 0);
    const cTotalEqUSD = cUsd + cCdf / (exchangeRate || 2230);
    const expectedEqUSD =
      sessionMetrics.expectedCashUSD + (Number(activeSession.openingCDF) || 0) / (exchangeRate || 2230);
    const varianceUSD = Number((cTotalEqUSD - expectedEqUSD).toFixed(2));
    const operator = currentUser?.displayName || currentUser?.email || 'Caissier';
    const nowIso = new Date().toISOString();

    const ok = await confirmAction({
      title: 'Clôturer la session de caisse (Rapport Z) ?',
      message: `Montant compté : $${cUsd.toFixed(2)} + ${cCdf.toLocaleString()} FC. Écart estimé : ${
        varianceUSD >= 0 ? '+' : ''
      }$${varianceUSD.toFixed(2)}.`,
      confirmLabel: 'Valider la Clôture Z',
    });
    if (!ok) return;

    setBusy(true);
    try {
      await updateErpDoc(siteId, 'cash_sessions', activeSession.id, {
        countedUSD: cUsd,
        countedCDF: cCdf,
        expectedCashUSD: sessionMetrics.expectedCashUSD,
        expectedCashCDF: sessionMetrics.expectedCashCDF,
        mobileMoneyUSD: sessionMetrics.mobileMoneyUSD,
        cardUSD: sessionMetrics.cardUSD,
        totalSalesUSD: sessionMetrics.totalSalesUSD,
        expensesUSD: sessionMetrics.expensesUSD,
        varianceUSD,
        notes: closeNotes.trim(),
        status: 'CLOTUREE',
        closedAt: nowIso,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Clôture Caisse (Rapport Z) : Ventes $${sessionMetrics.totalSalesUSD.toFixed(
          2
        )} · Dépenses $${sessionMetrics.expensesUSD.toFixed(2)} · Écart $${varianceUSD.toFixed(2)}`,
        timestamp: nowIso,
      });
      setCountedUSD('');
      setCountedCDF('');
      setCloseNotes('');
      showToast('Clôture Z enregistrée et archivée.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawVal = parseFloat(expAmount) || 0;
    if (!expDesc.trim() || rawVal <= 0) {
      showToast('Veuillez saisir un libellé et un montant valide.', 'error');
      return;
    }

    const amountUSD =
      expCurrency === 'USD' ? Number(rawVal.toFixed(2)) : Number((rawVal / (exchangeRate || 2230)).toFixed(2));
    const amountCDF =
      expCurrency === 'CDF' ? Math.round(rawVal) : Math.round(rawVal * (exchangeRate || 2230));
    const operator = currentUser?.displayName || currentUser?.email || 'Caissier';
    const nowIso = new Date().toISOString();

    setBusy(true);
    try {
      await createErpDoc(siteId, 'cash_expenses', {
        category: expCategory,
        description: expDesc.trim(),
        amountUSD,
        amountCDF,
        currency: expCurrency,
        operator,
        timestamp: nowIso,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Sortie petite caisse (${expCategory}) : ${expDesc.trim()} — $${amountUSD.toFixed(2)}`,
        timestamp: nowIso,
      });
      setExpDesc('');
      setExpAmount('');
      showToast('Dépense de petite caisse enregistrée.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteExpense = async (item: CashExpenseRecord) => {
    const ok = await confirmAction({
      title: 'Supprimer cette dépense ?',
      message: `${item.description} ($${item.amountUSD.toFixed(2)}) sera retirée du journal.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteErpDoc(siteId, 'cash_expenses', item.id);
      showToast('Dépense supprimée.', 'info');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const buildRapportZ = (): ReportPayload => ({
    fileNamePrefix: `Rapport_Z_Caisse_${new Date().toISOString().slice(0, 10)}`,
    title: 'Rapport Z — Clôture de Caisse & Trésorerie',
    subtitle: activeSession
      ? `Session ouverte le ${new Date(activeSession.openedAt).toLocaleString('fr-FR')} par ${activeSession.cashier}`
      : 'Synthèse journalière de trésorerie & petite caisse',
    siteName: currentUser?.siteName || 'Pharmacie Centrale',
    operator: currentUser?.displayName || currentUser?.email || 'Caissier',
    periodLabel: new Date().toLocaleDateString('fr-FR'),
    orientation: 'portrait',
    summary: [
      { label: 'Chiffre d’Affaires Session', value: `$ ${sessionMetrics.totalSalesUSD.toFixed(2)}` },
      { label: 'Espèces Attendues', value: `$ ${sessionMetrics.expectedCashUSD.toFixed(2)}` },
      { label: 'Mobile Money & Carte', value: `$ ${(sessionMetrics.mobileMoneyUSD + sessionMetrics.cardUSD).toFixed(2)}` },
      { label: 'Dépenses Petite Caisse', value: `$ ${sessionMetrics.expensesUSD.toFixed(2)}` },
    ],
    sections: [
      {
        title: 'Ventilation des Encaissements par Mode de Règlement',
        columns: [
          { key: 'method', header: 'Mode de Règlement' },
          { key: 'usd', header: 'Montant USD', align: 'right' },
          { key: 'cdf', header: 'Équivalent CDF', align: 'right' },
        ],
        rows: Object.entries(sessionMetrics.byMethod).map(([method, amt]) => ({
          method,
          usd: `$ ${amt.toFixed(2)}`,
          cdf: `${Math.round(amt * exchangeRate).toLocaleString()} FC`,
        })),
      },
      {
        title: 'Sorties Petite Caisse & Dépenses',
        columns: [
          { key: 'date', header: 'Date/Heure' },
          { key: 'category', header: 'Catégorie' },
          { key: 'desc', header: 'Libellé' },
          { key: 'usd', header: 'USD', align: 'right' },
        ],
        rows: sessionMetrics.periodExpenses.map((ex) => ({
          date: new Date(ex.timestamp).toLocaleString('fr-FR'),
          category: ex.category,
          desc: ex.description,
          usd: `$ ${Number(ex.amountUSD).toFixed(2)}`,
        })),
      },
      {
        title: 'Historique des Clôtures Z Précédentes',
        columns: [
          { key: 'cashier', header: 'Caissier' },
          { key: 'closedAt', header: 'Date Clôture' },
          { key: 'sales', header: 'CA Session', align: 'right' },
          { key: 'variance', header: 'Écart USD', align: 'right' },
        ],
        rows: sessions
          .filter((s) => s.status === 'CLOTUREE')
          .slice(0, 15)
          .map((s) => ({
            cashier: s.cashier,
            closedAt: s.closedAt ? new Date(s.closedAt).toLocaleString('fr-FR') : '-',
            sales: `$ ${Number(s.totalSalesUSD || 0).toFixed(2)}`,
            variance: `$ ${Number(s.varianceUSD || 0).toFixed(2)}`,
          })),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Wallet size={14} className="text-emerald-400 shrink-0" />
            <span>Trésorerie &amp; Contrôle Caisse · Taux 1$ = {exchangeRate.toLocaleString()} CDF</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Clôture de Caisse &amp; Petite Caisse (Rapport Z)
          </h1>
        </div>
        <ReportExportMenu label="Rapport Z (PDF / Word / Excel)" buildReport={buildRapportZ} />
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Statut Session Caisse</span>
          <div className="flex items-center gap-2 text-lg font-bold">
            {activeSession ? (
              <>
                <Unlock size={18} className="text-emerald-400" />
                <span className="text-emerald-400">OUVERTE</span>
              </>
            ) : (
              <>
                <Lock size={18} className="text-amber-400" />
                <span className="text-amber-400">FERMÉE</span>
              </>
            )}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {activeSession
              ? `Fond : $${activeSession.openingUSD.toFixed(2)} · ${activeSession.cashier}`
              : 'Ouvrez une session pour encaisser et contrôler'}
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Ventes Période ({sessionMetrics.periodSalesCount} lignes)</span>
          <div className="text-2xl font-mono font-extrabold text-white">
            $ {sessionMetrics.totalSalesUSD.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">
            Espèces : ${sessionMetrics.cashSalesUSD.toFixed(2)} · Mobile/Carte : $
            {(sessionMetrics.mobileMoneyUSD + sessionMetrics.cardUSD).toFixed(2)}
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Dépenses Petite Caisse</span>
          <div className="text-2xl font-mono font-extrabold text-rose-400">
            $ {sessionMetrics.expensesUSD.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">
            {sessionMetrics.periodExpenses.length} décaissement(s) sur la session
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Espèces Théoriques en Tiroir</span>
          <div className="text-2xl font-mono font-extrabold text-blue-400">
            $ {sessionMetrics.expectedCashUSD.toFixed(2)}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            ≈ {sessionMetrics.expectedCashCDF.toLocaleString()} CDF
          </div>
        </div>
      </div>

      {/* Main Split: Session Control + Petite Caisse */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Session Management */}
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Coins size={16} className="text-blue-400" />
              {activeSession ? 'Comptage & Clôture Z en cours' : 'Ouvrir une Nouvelle Session Caisse'}
            </h2>
            {activeSession && (
              <span className="text-[11px] font-mono text-slate-400">
                Depuis {new Date(activeSession.openedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          {!activeSession ? (
            <form onSubmit={handleOpenSession} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Fond de caisse initial (USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={openingUSD}
                    onChange={(e) => setOpeningUSD(e.target.value)}
                    className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Fond de caisse initial (CDF)
                  </label>
                  <input
                    type="number"
                    step="500"
                    min="0"
                    value={openingCDF}
                    onChange={(e) => setOpeningCDF(e.target.value)}
                    className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Unlock size={16} />
                <span>Ouvrir la Caisse &amp; Démarrer la Session</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleCloseSession} className="space-y-4 text-xs">
              <div className="bg-[#080d1a] border border-slate-800 rounded-xl p-3 grid grid-cols-2 gap-2 tabular-nums">
                <div>
                  <span className="text-[10px] text-slate-400 block">Fond Initial</span>
                  <span className="font-mono font-bold text-white">
                    ${activeSession.openingUSD.toFixed(2)} + {activeSession.openingCDF.toLocaleString()} FC
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Ventes Espèces</span>
                  <span className="font-mono font-bold text-emerald-400">
                    +$ {sessionMetrics.cashSalesUSD.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Billets &amp; Pièces comptés (USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={countedUSD}
                    onChange={(e) => setCountedUSD(e.target.value)}
                    placeholder={sessionMetrics.expectedCashUSD.toFixed(2)}
                    className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Billets comptés (CDF)
                  </label>
                  <input
                    type="number"
                    step="500"
                    min="0"
                    value={countedCDF}
                    onChange={(e) => setCountedCDF(e.target.value)}
                    placeholder={String(activeSession.openingCDF)}
                    className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Observations / Justification d’écart (optionnel)
                </label>
                <input
                  type="text"
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="Ex: Versement banque Rawbank effectué..."
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock size={16} />
                <span>Valider Comptage &amp; Clôturer (Rapport Z)</span>
              </button>
            </form>
          )}
        </div>

        {/* Petite Caisse / Dépenses */}
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <TrendingDown size={16} className="text-rose-400" />
              Décaissement Petite Caisse (Frais Courants)
            </h2>
          </div>

          <form onSubmit={handleAddExpense} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as CashExpenseRecord['category'])}
                className="min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="Carburant / Énergie">Carburant / Énergie</option>
                <option value="Transport / Coursier">Transport / Coursier</option>
                <option value="Fournitures">Fournitures</option>
                <option value="Entretien">Entretien</option>
                <option value="Autre">Autre frais</option>
              </select>

              <select
                value={expCurrency}
                onChange={(e) => setExpCurrency(e.target.value as 'USD' | 'CDF')}
                className="min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="USD">Devise : USD ($)</option>
                <option value="CDF">Devise : CDF (FC)</option>
              </select>

              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder={expCurrency === 'USD' ? 'Montant USD' : 'Montant CDF'}
                className="min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Motif exact (ex: Carburant groupe électrogène 20L)"
                className="flex-1 min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:border-blue-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus size={15} /> Enregistrer Sortie
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-800/70 max-h-56 overflow-y-auto border-t border-slate-800/80 pt-2">
            {expenses.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Aucune dépense enregistrée sur ce site.
              </div>
            ) : (
              expenses.slice(0, 12).map((ex) => (
                <div key={ex.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{ex.description}</div>
                    <div className="text-[11px] text-slate-400">
                      {ex.category} · {ex.operator} · {new Date(ex.timestamp).toLocaleDateString('fr-FR')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-bold text-rose-400">- $ {Number(ex.amountUSD).toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500">{Number(ex.amountCDF).toLocaleString()} FC</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteExpense(ex)}
                      className="p-2 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-slate-800/60 cursor-pointer"
                      aria-label="Supprimer dépense"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Closed Z-Reports Table */}
      <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 bg-[#11192b] border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <Receipt size={14} className="text-blue-400" />
            Historique des Clôtures de Caisse (Rapports Z)
          </h3>
          <span className="text-[11px] font-mono text-slate-400">{sessions.length} session(s)</span>
        </div>

        {sessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Aucune clôture enregistrée pour le moment.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase bg-[#090e1b]">
                  <th className="py-3 px-4">Caissier</th>
                  <th className="py-3 px-4">Ouverture</th>
                  <th className="py-3 px-4">Clôture</th>
                  <th className="py-3 px-4 text-right">CA Session</th>
                  <th className="py-3 px-4 text-right">Dépenses</th>
                  <th className="py-3 px-4 text-right">Écart</th>
                  <th className="py-3 px-4">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {sessions.map((s) => {
                  const variance = Number(s.varianceUSD || 0);
                  const isOk = Math.abs(variance) < 1;
                  return (
                    <tr key={s.id} className="hover:bg-slate-800/25">
                      <td className="py-3 px-4 font-semibold text-white whitespace-nowrap">{s.cashier}</td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {new Date(s.openedAt).toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {s.closedAt ? new Date(s.closedAt).toLocaleString('fr-FR') : 'En cours'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-white whitespace-nowrap">
                        $ {Number(s.totalSalesUSD || 0).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-rose-400 whitespace-nowrap">
                        $ {Number(s.expensesUSD || 0).toFixed(2)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-bold whitespace-nowrap ${
                          s.status === 'OUVERTE'
                            ? 'text-slate-400'
                            : isOk
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {s.status === 'OUVERTE'
                          ? '—'
                          : `${variance >= 0 ? '+' : ''}$ ${variance.toFixed(2)}`}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {s.status === 'OUVERTE' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-400">
                            <Unlock size={12} /> OUVERTE
                          </span>
                        ) : isOk ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                            <CheckCircle2 size={12} /> CONFORME
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400">
                            <AlertTriangle size={12} /> ÉCART
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
