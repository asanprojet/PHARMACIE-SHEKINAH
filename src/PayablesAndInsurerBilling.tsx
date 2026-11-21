import { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Building2,
  Plus,
  CheckCircle2,
  DollarSign,
  Send,
  Trash2,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  createErpDoc,
  deleteErpDoc,
  subscribeCollection,
  updateErpDoc,
} from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import type { ReportPayload } from './lib/reportExport';

interface SupplierInvoiceRecord {
  id: string;
  invoiceRef: string;
  supplierName: string;
  issueDate: string;
  dueDate: string;
  totalUSD: number;
  paidUSD: number;
  status: 'IMPAYE' | 'PARTIEL' | 'PAYE';
  notes?: string;
}

interface InsurerBatchRecord {
  id: string;
  batchNumber: string;
  insurerName: string;
  periodLabel: string;
  prescriptionCount: number;
  totalAmountUSD: number;
  status: 'BROUILLON' | 'ENVOYE' | 'REGLE';
  createdAt: string;
}

export default function PayablesAndInsurerBilling() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [tab, setTab] = useState<'payables' | 'insurers'>('payables');
  const [supplierInvoices, setSupplierInvoices] = useState<SupplierInvoiceRecord[]>([]);
  const [insurerBatches, setInsurerBatches] = useState<InsurerBatchRecord[]>([]);
  const [credits, setCredits] = useState<any[]>([]);

  // Supplier invoice form
  const [invRef, setInvRef] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [dueDate, setDueDate] = useState(
    new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0]
  );
  const [totalUSD, setTotalUSD] = useState('');
  const [paymentInputs, setPaymentInputs] = useState<Record<string, string>>({});

  // Insurer batch form
  const [insurerName, setInsurerName] = useState('ASCOMA');
  const [periodLabel, setPeriodLabel] = useState(
    new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  );
  const [rxCount, setRxCount] = useState('12');
  const [batchAmountUSD, setBatchAmountUSD] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const u1 = subscribeCollection(
      siteId,
      'supplier_invoices',
      (rows) => setSupplierInvoices(rows as SupplierInvoiceRecord[]),
      (err) => showToast(formatReadableError(err), 'error')
    );
    const u2 = subscribeCollection(
      siteId,
      'insurer_batches',
      (rows) => setInsurerBatches(rows as InsurerBatchRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'createdAt', orderDirection: 'desc' }
    );
    const u3 = subscribeCollection(
      siteId,
      'credits',
      (rows) => setCredits(rows),
      () => {}
    );

    return () => {
      u1();
      u2();
      u3();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const totalDebtUSD = useMemo(
    () =>
      supplierInvoices.reduce(
        (sum, inv) => sum + Math.max(0, Number(inv.totalUSD) - Number(inv.paidUSD || 0)),
        0
      ),
    [supplierInvoices]
  );

  const pendingInsuranceReceivableUSD = useMemo(
    () =>
      insurerBatches
        .filter((b) => b.status !== 'REGLE')
        .reduce((sum, b) => sum + (Number(b.totalAmountUSD) || 0), 0),
    [insurerBatches]
  );

  const handleCreateSupplierInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(totalUSD) || 0;
    if (!invRef.trim() || !supplierName.trim() || amt <= 0) {
      showToast('Référence, fournisseur et montant USD requis.', 'error');
      return;
    }

    setBusy(true);
    const operator = currentUser?.displayName || currentUser?.email || 'Comptable';
    try {
      await createErpDoc(siteId, 'supplier_invoices', {
        invoiceRef: invRef.trim().toUpperCase(),
        supplierName: supplierName.trim(),
        issueDate: new Date().toISOString().split('T')[0],
        dueDate,
        totalUSD: Number(amt.toFixed(2)),
        paidUSD: 0,
        status: 'IMPAYE',
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Enregistrement facture fournisseur ${invRef.trim()} (${supplierName.trim()}) : $${amt.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
      setInvRef('');
      setSupplierName('');
      setTotalUSD('');
      showToast('Facture fournisseur enregistrée.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (inv: SupplierInvoiceRecord) => {
    const remaining = Math.max(0, Number(inv.totalUSD) - Number(inv.paidUSD || 0));
    const amt = Math.min(remaining, Math.max(0, parseFloat(paymentInputs[inv.id] || String(remaining)) || 0));
    if (amt <= 0) return;

    const newPaid = Number((Number(inv.paidUSD || 0) + amt).toFixed(2));
    const nextStatus: SupplierInvoiceRecord['status'] =
      newPaid >= inv.totalUSD - 0.01 ? 'PAYE' : 'PARTIEL';
    const operator = currentUser?.displayName || currentUser?.email || 'Comptable';

    setBusy(true);
    try {
      await updateErpDoc(siteId, 'supplier_invoices', inv.id, {
        paidUSD: newPaid,
        status: nextStatus,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Paiement fournisseur ${inv.supplierName} (${inv.invoiceRef}) : $${amt.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
      setPaymentInputs((prev) => ({ ...prev, [inv.id]: '' }));
      showToast(`Paiement de $${amt.toFixed(2)} enregistré.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateBatchFromCredits = () => {
    const matching = credits.filter(
      (c) =>
        c.status !== 'PAYE' &&
        String(c.clientName || '').toLowerCase().includes(insurerName.toLowerCase())
    );
    const total = matching.reduce((s, c) => s + (Number(c.amountUSD) || 0), 0);
    if (matching.length > 0) {
      setRxCount(String(matching.length));
      setBatchAmountUSD(total.toFixed(2));
      showToast(`${matching.length} créance(s) ${insurerName} détectée(s) : $${total.toFixed(2)}.`, 'info');
    } else {
      showToast(`Aucune créance ouverte trouvée contenant « ${insurerName} ».`, 'info');
    }
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(batchAmountUSD) || 0;
    if (!insurerName.trim() || amt <= 0) {
      showToast('Assureur et montant total requis.', 'error');
      return;
    }

    setBusy(true);
    const batchNumber = `BRD-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    try {
      await createErpDoc(siteId, 'insurer_batches', {
        batchNumber,
        insurerName: insurerName.trim(),
        periodLabel: periodLabel.trim(),
        prescriptionCount: Math.max(1, parseInt(rxCount, 10) || 1),
        totalAmountUSD: Number(amt.toFixed(2)),
        status: 'BROUILLON',
        createdAt: new Date().toISOString(),
      });
      setBatchAmountUSD('');
      showToast(`Bordereau ${batchNumber} généré.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceBatchStatus = async (batch: InsurerBatchRecord, nextStatus: 'ENVOYE' | 'REGLE') => {
    try {
      await updateErpDoc(siteId, 'insurer_batches', batch.id, { status: nextStatus });
      showToast(`Bordereau ${batch.batchNumber} marqué ${nextStatus}.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleDeleteInvoice = async (inv: SupplierInvoiceRecord) => {
    const ok = await confirmAction({
      title: `Supprimer la facture ${inv.invoiceRef} ?`,
      message: 'Cette écriture fournisseur sera supprimée définitivement.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    await deleteErpDoc(siteId, 'supplier_invoices', inv.id);
    showToast('Facture supprimée.', 'info');
  };

  const buildReport = (): ReportPayload => ({
    fileNamePrefix: tab === 'payables' ? 'Dettes_Fournisseurs' : 'Bordereaux_Assurances',
    title:
      tab === 'payables'
        ? 'État des Dettes Fournisseurs & Grossistes'
        : 'Bordereaux Consolidés de Facturation Assurances',
    siteName: currentUser?.siteName || 'Pharmacie Centrale',
    operator: currentUser?.displayName || currentUser?.email || 'Comptable',
    orientation: 'landscape',
    summary: [
      { label: 'Total Dettes Fournisseurs', value: `$ ${totalDebtUSD.toFixed(2)}` },
      { label: 'À Recevoir Assurances', value: `$ ${pendingInsuranceReceivableUSD.toFixed(2)}` },
    ],
    sections: [
      {
        title: tab === 'payables' ? 'Factures Grossistes' : 'Bordereaux Tiers-Payant',
        columns:
          tab === 'payables'
            ? [
                { key: 'ref', header: 'Référence' },
                { key: 'supplier', header: 'Fournisseur' },
                { key: 'due', header: 'Échéance' },
                { key: 'total', header: 'Total USD', align: 'right' },
                { key: 'paid', header: 'Payé USD', align: 'right' },
                { key: 'status', header: 'Statut' },
              ]
            : [
                { key: 'num', header: 'N° Bordereau' },
                { key: 'insurer', header: 'Assureur / Mutuelle' },
                { key: 'period', header: 'Période' },
                { key: 'count', header: 'Dossiers', align: 'right' },
                { key: 'total', header: 'Montant USD', align: 'right' },
                { key: 'status', header: 'Statut' },
              ],
        rows:
          tab === 'payables'
            ? supplierInvoices.map((i) => ({
                ref: i.invoiceRef,
                supplier: i.supplierName,
                due: i.dueDate,
                total: `$ ${Number(i.totalUSD).toFixed(2)}`,
                paid: `$ ${Number(i.paidUSD || 0).toFixed(2)}`,
                status: i.status,
              }))
            : insurerBatches.map((b) => ({
                num: b.batchNumber,
                insurer: b.insurerName,
                period: b.periodLabel,
                count: b.prescriptionCount,
                total: `$ ${Number(b.totalAmountUSD).toFixed(2)}`,
                status: b.status,
              })),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Building2 size={14} className="text-blue-400 shrink-0" />
            <span>Comptabilité Tiers · Grossistes &amp; Mutuelles</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Dettes Fournisseurs &amp; Bordereaux Assurances
          </h1>
        </div>
        <ReportExportMenu label="Exporter État Financier" buildReport={buildReport} />
      </div>

      {/* KPI Strip + Tab Switcher */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Solde Dû aux Fournisseurs</span>
          <div className="text-2xl font-mono font-extrabold text-rose-400">
            $ {totalDebtUSD.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">{supplierInvoices.length} facture(s) suivie(s)</div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Bordereaux Assurances En Attente</span>
          <div className="text-2xl font-mono font-extrabold text-emerald-400">
            $ {pendingInsuranceReceivableUSD.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">{insurerBatches.length} bordereau(x) généré(s)</div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('payables')}
            className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              tab === 'payables' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Dettes Grossistes ({supplierInvoices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('insurers')}
            className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              tab === 'insurers' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Bordereaux Assurances ({insurerBatches.length})
          </button>
        </div>
      </div>

      {tab === 'payables' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateSupplierInvoice}
            className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">N° Facture Grossiste</label>
              <input
                type="text"
                required
                value={invRef}
                onChange={(e) => setInvRef(e.target.value)}
                placeholder="FAC-2026-091"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Fournisseur / Grossiste</label>
              <input
                type="text"
                required
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Ex: Copharma RDC / Ubipharm"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Date d’Échéance</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Montant Total (USD)</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={totalUSD}
                onChange={(e) => setTotalUSD(e.target.value)}
                placeholder="1500.00"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} /> Ajouter Facture
            </button>
          </form>

          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-4">Fournisseur</th>
                    <th className="py-3 px-4">Échéance</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                    <th className="py-3 px-4 text-right">Reste Dû</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Règlement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {supplierInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Aucune facture fournisseur enregistrée.
                      </td>
                    </tr>
                  ) : (
                    supplierInvoices.map((inv) => {
                      const rem = Math.max(0, Number(inv.totalUSD) - Number(inv.paidUSD || 0));
                      return (
                        <tr key={inv.id} className="hover:bg-slate-800/25">
                          <td className="py-3 px-4 font-mono font-bold text-blue-400">{inv.invoiceRef}</td>
                          <td className="py-3 px-4 font-semibold text-white">{inv.supplierName}</td>
                          <td className="py-3 px-4 text-slate-300">{inv.dueDate}</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-300">
                            $ {Number(inv.totalUSD).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-rose-400">
                            $ {rem.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 font-bold">
                            <span
                              className={
                                inv.status === 'PAYE'
                                  ? 'text-emerald-400'
                                  : inv.status === 'PARTIEL'
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                              }
                            >
                              {inv.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {inv.status !== 'PAYE' && (
                                <>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={paymentInputs[inv.id] ?? ''}
                                    onChange={(e) =>
                                      setPaymentInputs((p) => ({ ...p, [inv.id]: e.target.value }))
                                    }
                                    placeholder={rem.toFixed(2)}
                                    className="w-24 min-h-[34px] bg-[#080d1a] border border-slate-700 rounded-lg px-2 font-mono text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRecordPayment(inv)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <DollarSign size={13} /> Payer
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteInvoice(inv)}
                                className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                                aria-label="Supprimer facture"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateBatch}
            className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Assureur / Mutuelle</label>
              <input
                type="text"
                required
                value={insurerName}
                onChange={(e) => setInsurerName(e.target.value)}
                placeholder="ASCOMA / SONAS / CNSS"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Période Facturée</label>
              <input
                type="text"
                required
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Nb Dossiers / Ordonnances</label>
              <input
                type="number"
                min="1"
                value={rxCount}
                onChange={(e) => setRxCount(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
              />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] text-slate-400">Montant Bordereau (USD)</label>
                <button
                  type="button"
                  onClick={handleGenerateBatchFromCredits}
                  className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                >
                  Calculer depuis Crédits
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={batchAmountUSD}
                onChange={(e) => setBatchAmountUSD(e.target.value)}
                placeholder="840.00"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileText size={15} /> Créer Bordereau
            </button>
          </form>

          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                    <th className="py-3 px-4">N° Bordereau</th>
                    <th className="py-3 px-4">Assureur</th>
                    <th className="py-3 px-4">Période</th>
                    <th className="py-3 px-4 text-right">Dossiers</th>
                    <th className="py-3 px-4 text-right">Montant USD</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Suivi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {insurerBatches.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Aucun bordereau d’assurance généré.
                      </td>
                    </tr>
                  ) : (
                    insurerBatches.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-800/25">
                        <td className="py-3 px-4 font-mono font-bold text-blue-400">{b.batchNumber}</td>
                        <td className="py-3 px-4 font-semibold text-white">{b.insurerName}</td>
                        <td className="py-3 px-4 text-slate-300">{b.periodLabel}</td>
                        <td className="py-3 px-4 text-right font-mono">{b.prescriptionCount}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">
                          $ {Number(b.totalAmountUSD).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 font-bold">
                          <span
                            className={
                              b.status === 'REGLE'
                                ? 'text-emerald-400'
                                : b.status === 'ENVOYE'
                                ? 'text-blue-400'
                                : 'text-amber-400'
                            }
                          >
                            {b.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {b.status === 'BROUILLON' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceBatchStatus(b, 'ENVOYE')}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send size={13} /> Marquer Envoyé
                            </button>
                          )}
                          {b.status === 'ENVOYE' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceBatchStatus(b, 'REGLE')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 size={13} /> Encaissé / Réglé
                            </button>
                          )}
                          {b.status === 'REGLE' && (
                            <span className="text-[11px] text-emerald-400 font-semibold">Soldé</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
