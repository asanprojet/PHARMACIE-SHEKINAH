import { useEffect, useState } from 'react';
import {
  FileText,
  Search,
  Printer,
  X,
  CreditCard,
  UserCheck,
  Edit3,
  Trash2,
  CheckCircle,
} from 'lucide-react';
import Modal from './Modal';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  createErpDoc,
  deleteErpDoc,
  subscribeCollection,
  subscribeErpSettingsDoc,
  toDateValue,
  updateErpDoc,
} from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import {
  buildCreditsReport,
  buildInvoicesReport,
  buildSingleInvoiceReport,
} from './lib/reportExport';
import ExcelImportButton from './components/ExcelImportButton';

interface InvoicesAndCreditsProps {
  initialTab?: 'invoices' | 'credits';
}

export default function InvoicesAndCredits({ initialTab }: InvoicesAndCreditsProps) {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [sales, setSales] = useState<any[]>([]);
  const [credits, setCredits] = useState<any[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<'invoices' | 'credits'>(initialTab || 'invoices');
  const [searchTerm, setSearchTerm] = useState('');
  const [exchangeRate, setExchangeRate] = useState(2230);

  // Invoice detail / print modal
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);

  // Invoice edit modal
  const [editingInvoice, setEditingInvoice] = useState<any | null>(null);
  const [editInvClient, setEditInvClient] = useState('');
  const [editInvPayment, setEditInvPayment] = useState('ESPECES');

  // Credit Create / Edit modal state
  const [isCreditModalOpen, setIsCreditModalOpen] = useState(false);
  const [editingCredit, setEditingCredit] = useState<any | null>(null);
  const [creditClient, setCreditClient] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [creditDueDate, setCreditDueDate] = useState('');
  const [creditReason, setCreditReason] = useState('Traitement chronique / Ordonnance');
  const [creditStatus, setCreditStatus] = useState<'EN_ATTENTE' | 'REGLE'>('EN_ATTENTE');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveSubTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const unsubsSales = subscribeCollection(
      siteId,
      'sales',
      (items) => setSales(items),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'timestamp', orderDirection: 'desc' }
    );

    const unsubsCredits = subscribeCollection(
      siteId,
      'credits',
      (items) => setCredits(items),
      (err) => showToast(formatReadableError(err), 'error')
    );

    const unsubsSettings = subscribeErpSettingsDoc((cfg) => {
      const rate = cfg?.financial?.exchangeRateUSDToCDF;
      if (typeof rate === 'number' && rate > 0) setExchangeRate(rate);
    });

    return () => {
      unsubsSales();
      unsubsCredits();
      unsubsSettings();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const logAction = async (action: string) => {
    try {
      await createErpDoc(siteId, 'auditlogs', {
        userId: currentUser?.email || currentUser?.displayName || 'Comptable',
        action,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.warn('Audit log skipped:', err);
    }
  };

  const viewInvoiceDetail = (sale: any) => {
    setSelectedInvoice(sale);
    setIsInvoiceModalOpen(true);
  };

  const openEditInvoiceModal = (sale: any) => {
    setEditingInvoice(sale);
    setEditInvClient(sale.client || 'Client Comptoir');
    setEditInvPayment(sale.paymentMethod || 'ESPECES');
  };

  const handleSaveInvoiceEdit = async () => {
    if (!editingInvoice) return;
    setIsSubmitting(true);
    try {
      await updateErpDoc(siteId, 'sales', editingInvoice.id, {
        client: editInvClient.trim() || 'Client Comptoir',
        paymentMethod: editInvPayment,
        updatedAt: new Date().toISOString(),
      });
      await logAction(
        `Modification Facture ${editingInvoice.ticketId || editingInvoice.id} : client=${editInvClient}, mode=${editInvPayment}`
      );
      showToast('Facture mise à jour avec succès.', 'success');
      setEditingInvoice(null);
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteInvoice = async (sale: any) => {
    const confirmed = await confirmAction({
      title: 'Annuler et supprimer la facture ?',
      message: `Voulez-vous vraiment supprimer la facture ${sale.ticketId || sale.id} (${sale.name || 'Vente'}) du registre ERP ? Cette action sera tracée dans le journal d'audit.`,
      confirmLabel: 'Supprimer la facture',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteErpDoc(siteId, 'sales', sale.id);
      await logAction(
        `Suppression / Annulation Facture ${sale.ticketId || sale.id} ($${(sale.totalUSD || sale.amount || 0).toFixed(2)})`
      );
      showToast('Facture supprimée du registre.', 'info');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const openCreateCreditModal = () => {
    setEditingCredit(null);
    setCreditClient('');
    setCreditAmount('');
    setCreditDueDate(new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0]);
    setCreditReason('Traitement chronique / Ordonnance');
    setCreditStatus('EN_ATTENTE');
    setIsCreditModalOpen(true);
  };

  const openEditCreditModal = (credit: any) => {
    setEditingCredit(credit);
    setCreditClient(credit.clientName || '');
    setCreditAmount(String(credit.amountUSD ?? 0));
    setCreditDueDate(credit.dueDate || '');
    setCreditReason(credit.reason || '');
    setCreditStatus(credit.status === 'REGLE' ? 'REGLE' : 'EN_ATTENTE');
    setIsCreditModalOpen(true);
  };

  const handleSaveCredit = async () => {
    if (!creditClient.trim() || !creditAmount) {
      showToast('Veuillez renseigner le bénéficiaire et le montant USD.', 'error');
      return;
    }
    const amountUSD = parseFloat(creditAmount);
    if (isNaN(amountUSD) || amountUSD <= 0) {
      showToast('Le montant de la créance doit être supérieur à 0.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      if (editingCredit) {
        await updateErpDoc(siteId, 'credits', editingCredit.id, {
          clientName: creditClient.trim(),
          amountUSD,
          amountCDF: Math.round(amountUSD * exchangeRate),
          dueDate: creditDueDate || editingCredit.dueDate,
          reason: creditReason.trim() || 'Traitement pharmacie',
          status: creditStatus,
          updatedAt: nowIso,
          ...(creditStatus === 'REGLE' ? { settledAt: nowIso } : {}),
        });
        await logAction(
          `Modification Crédit ${editingCredit.code || editingCredit.id} : ${creditClient} ($${amountUSD.toFixed(2)}, ${creditStatus})`
        );
        showToast('Dossier crédit mis à jour.', 'success');
      } else {
        const refCode = `CRD-${Date.now().toString().slice(-6)}`;
        await createErpDoc(siteId, 'credits', {
          code: refCode,
          clientName: creditClient.trim(),
          amountUSD,
          amountCDF: Math.round(amountUSD * exchangeRate),
          status: creditStatus,
          dueDate: creditDueDate || new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
          reason: creditReason.trim() || 'Traitement pharmacie',
          createdAt: nowIso,
        });
        await logAction(`Nouveau crédit accordé : ${refCode} - ${creditClient} ($${amountUSD.toFixed(2)})`);
        showToast(`Créance ${refCode} enregistrée.`, 'success');
      }

      setIsCreditModalOpen(false);
      setEditingCredit(null);
      setCreditClient('');
      setCreditAmount('');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const markCreditPaid = async (creditId: string, clientName: string, amountUSD: number) => {
    try {
      await updateErpDoc(siteId, 'credits', creditId, {
        status: 'REGLE',
        settledAt: new Date().toISOString(),
      });
      await logAction(`Règlement crédit client : ${clientName} ($${(amountUSD || 0).toFixed(2)})`);
      showToast(`Crédit de ${clientName} marqué comme réglé.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const handleDeleteCredit = async (credit: any) => {
    const confirmed = await confirmAction({
      title: 'Supprimer ce dossier crédit ?',
      message: `Voulez-vous supprimer le dossier ${credit.code || credit.id} (${credit.clientName}) ?`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await deleteErpDoc(siteId, 'credits', credit.id);
      await logAction(`Suppression Dossier Crédit ${credit.code || credit.id} (${credit.clientName})`);
      showToast('Dossier crédit supprimé.', 'info');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const filteredSales = sales.filter(
    (s) =>
      s.ticketId?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.client?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredCredits = credits.filter(
    (c) =>
      c.clientName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.code?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5 lg:space-y-6">
      {/* Header and Subnav */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 pb-4 border-b border-slate-800">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            REGISTRE DES FACTURES DE VENTES & CRÉDITS CLIENTS
          </h1>
          <p className="text-xs text-slate-400">
            Journal comptable des encaissements, tickets de caisse et créances assurances / entreprises
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="flex bg-[#0c1220] border border-slate-800 p-1 rounded-xl text-xs font-semibold overflow-x-auto max-w-full scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveSubTab('invoices')}
              className={`px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                activeSubTab === 'invoices' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileText size={15} /> Factures ({sales.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('credits')}
              className={`px-3.5 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                activeSubTab === 'credits' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <CreditCard size={15} /> Crédits & Assurances ({credits.length})
            </button>
          </div>

          {activeSubTab === 'credits' && (
            <button
              type="button"
              onClick={openCreateCreditModal}
              className="min-h-[40px] justify-center px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              + Nouveau Dossier Crédit
            </button>
          )}

          <ExcelImportButton
            entityType={activeSubTab === 'credits' ? 'credits' : 'sales'}
            availableEntities={['sales', 'credits']}
            label="Importer Excel"
            exchangeRate={exchangeRate}
          />
          <ReportExportMenu
            label={activeSubTab === 'invoices' ? 'Exporter Factures' : 'Exporter Créances'}
            buildReport={() => {
              const ctx = {
                operator: currentUser?.displayName || currentUser?.email || 'Comptable',
                siteName: currentUser?.siteName || 'Pharmacie Centrale',
                exchangeRate,
              };
              return activeSubTab === 'invoices'
                ? buildInvoicesReport(filteredSales, ctx)
                : buildCreditsReport(filteredCredits, ctx);
            }}
          />
        </div>
      </div>

      {/* Search Input Bar */}
      <div className="flex items-center bg-[#0d1322] border border-slate-800/90 rounded-xl px-4 min-h-[44px] focus-within:border-blue-500">
        <Search size={18} className="text-slate-400 mr-2.5 shrink-0" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={
            activeSubTab === 'invoices'
              ? 'Recherche par numéro de ticket, médicament ou client...'
              : 'Recherche par patient, entreprise ou référence...'
          }
          className="w-full py-2.5 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none min-w-0"
        />
        {searchTerm && (
          <button
            type="button"
            onClick={() => setSearchTerm('')}
            className="text-slate-400 hover:text-white cursor-pointer p-1"
            aria-label="Effacer recherche"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* VIEW 1: FACTURES VENTES TABLE */}
      {activeSubTab === 'invoices' && (
        <>
          <div className="md:hidden space-y-2.5">
            {filteredSales.length === 0 ? (
              <div className="bg-[#0c1220] rounded-xl border border-slate-800/80 p-8 text-center text-slate-500">
                <p className="text-sm font-semibold text-slate-400">Aucune facture enregistrée pour le moment</p>
                <p className="text-xs mt-1">Les encaissements réalisés à la Caisse s'afficheront ici.</p>
              </div>
            ) : (
              filteredSales.map((sale) => (
                <div key={sale.id} className="bg-[#0c1220] border border-slate-800/80 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-bold text-blue-400">
                        {sale.ticketId || `TCK-${sale.id.slice(-6)}`}
                      </span>
                      <h3 className="font-semibold text-sm text-white truncate">{sale.name}</h3>
                      <p className="text-[11px] text-slate-400 truncate">
                        {sale.client || 'Client Comptoir'} · {toDateValue(sale.timestamp)?.toLocaleString() || 'Récemment'}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 border border-slate-700 text-slate-300 shrink-0">
                      {sale.paymentMethod || 'ESPECES'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 py-2 border-y border-slate-800/70 text-xs tabular-nums">
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Qté</span>
                      <span className="font-mono font-bold text-white">{sale.quantity || 1}</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-400 text-sm block">
                        $ {(sale.totalUSD || sale.amount || 0).toFixed(2)}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {Math.round((sale.totalUSD || sale.amount || 0) * exchangeRate).toLocaleString()} FC
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => viewInvoiceDetail(sale)}
                      className="min-h-[38px] px-2.5 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-lg hover:bg-blue-600 hover:text-white flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Printer size={14} /> Ticket
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditInvoiceModal(sale)}
                      className="min-h-[38px] px-2.5 bg-amber-600/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-600 hover:text-white flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Edit3 size={14} /> Modifier
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteInvoice(sale)}
                      className="min-h-[38px] px-2.5 bg-rose-600/20 text-rose-400 border border-rose-500/30 rounded-lg hover:bg-rose-600 hover:text-white flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 size={14} /> Suppr.
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block bg-[#0c1220] rounded-xl border border-slate-800/80 shadow-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#11192b] border-b border-slate-800/90 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">TICKET / FACTURE</th>
                  <th className="py-3 px-4">DATE & HEURE</th>
                  <th className="py-3 px-4">CLIENT / BÉNÉFICIAIRE</th>
                  <th className="py-3 px-4">ARTICLE DÉLIVRÉ</th>
                  <th className="py-3 px-4 text-center">QUANTITÉ</th>
                  <th className="py-3 px-4 text-center">MODE PAIEMENT</th>
                  <th className="py-3 px-4 text-right">MONTANT USD</th>
                  <th className="py-3 px-4 text-right">MONTANT CDF</th>
                  <th className="py-3 px-4 text-center">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredSales.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-500">
                      <p className="text-sm font-semibold text-slate-400">Aucune facture enregistrée pour le moment</p>
                      <p className="text-xs">Les encaissements réalisés à la Caisse Rapide s'afficheront automatiquement ici.</p>
                    </td>
                  </tr>
                ) : (
                  filteredSales.map((sale) => (
                    <tr key={sale.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-blue-400">
                        {sale.ticketId || `TCK-${sale.id.slice(-6)}`}
                      </td>
                      <td className="py-3 px-4 text-slate-400 font-mono">
                        {toDateValue(sale.timestamp)?.toLocaleString() || 'Récemment'}
                      </td>
                      <td className="py-3 px-4 font-medium text-white">
                        {sale.client || 'Client Comptoir'}
                      </td>
                      <td className="py-3 px-4 text-slate-200">
                        <span className="font-semibold text-white">{sale.name}</span>
                        {sale.productCode && (
                          <span className="text-[10px] text-slate-400 font-mono ml-1.5">({sale.productCode})</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-bold text-white">
                        {sale.quantity || 1}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 border border-slate-700 text-slate-300">
                          {sale.paymentMethod || 'ESPECES'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400 tabular-nums">
                        $ {(sale.totalUSD || sale.amount || 0).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                        {Math.round((sale.totalUSD || sale.amount || 0) * exchangeRate).toLocaleString()} FC
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => viewInvoiceDetail(sale)}
                            className="px-2 py-1 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-lg hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                            title="Voir Ticket / Imprimer"
                          >
                            <Printer size={13} />
                          </button>
                          <button
                            onClick={() => openEditInvoiceModal(sale)}
                            className="px-2 py-1 bg-amber-600/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-600 hover:text-white transition-colors cursor-pointer"
                            title="Modifier client / paiement"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            onClick={() => handleDeleteInvoice(sale)}
                            className="px-2 py-1 bg-rose-600/20 text-rose-400 border border-rose-500/30 rounded-lg hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                            title="Annuler / Supprimer facture"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {/* VIEW 2: CREDITS CLIENTS & ASSURANCES TABLE */}
      {activeSubTab === 'credits' && (
        <>
          <div className="md:hidden space-y-2.5">
            {filteredCredits.length === 0 ? (
              <div className="bg-[#0c1220] rounded-xl border border-slate-800/80 p-8 text-center text-slate-500">
                <p className="text-sm font-semibold text-slate-400">Aucun dossier de crédit enregistré</p>
                <p className="text-xs mt-1">Créez un dossier crédit ci-dessus pour ajouter une créance.</p>
              </div>
            ) : (
              filteredCredits.map((c) => {
                const isPaid = c.status === 'REGLE';
                return (
                  <div key={c.id} className="bg-[#0c1220] border border-slate-800/80 rounded-xl p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-bold text-blue-400">{c.code || 'CRD-0001'}</span>
                        <h3 className="font-semibold text-sm text-white truncate">{c.clientName}</h3>
                        <p className="text-[11px] text-slate-400 truncate">{c.reason || 'Traitement pharmacie'}</p>
                      </div>
                      {isPaid ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
                          RÉGLÉ
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0">
                          EN ATTENTE
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 py-2 border-y border-slate-800/70 text-xs tabular-nums">
                      <div>
                        <span className="text-[10px] text-slate-500 uppercase block">Échéance</span>
                        <span className="font-mono text-slate-300">{c.dueDate || 'Non définie'}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-bold text-white text-sm block">$ {(c.amountUSD || 0).toFixed(2)}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {(c.amountCDF || Math.round((c.amountUSD || 0) * exchangeRate)).toLocaleString()} FC
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isPaid && (
                        <button
                          type="button"
                          onClick={() => markCreditPaid(c.id, c.clientName, c.amountUSD)}
                          className="flex-1 min-h-[38px] px-3 py-1.5 bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle size={14} /> Régler
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditCreditModal(c)}
                        className="min-h-[38px] min-w-[38px] px-2.5 bg-amber-600/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-600 hover:text-white flex items-center justify-center cursor-pointer"
                        aria-label="Modifier crédit"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCredit(c)}
                        className="min-h-[38px] min-w-[38px] px-2.5 bg-rose-600/20 text-rose-400 border border-rose-500/30 rounded-lg hover:bg-rose-600 hover:text-white flex items-center justify-center cursor-pointer"
                        aria-label="Supprimer crédit"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block bg-[#0c1220] rounded-xl border border-slate-800/80 shadow-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#11192b] border-b border-slate-800/90 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">DOSSIER CRÉDIT</th>
                  <th className="py-3 px-4">BÉNÉFICIAIRE / ASSURANCE</th>
                  <th className="py-3 px-4">MOTIF / CONVENTION</th>
                  <th className="py-3 px-4">DATE LIMITE RÈGLEMENT</th>
                  <th className="py-3 px-4 text-right">MONTANT DÛ (USD)</th>
                  <th className="py-3 px-4 text-right">ÉQUIV. CDF</th>
                  <th className="py-3 px-4 text-center">STATUT</th>
                  <th className="py-3 px-4 text-center">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredCredits.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500">
                      <p className="text-sm font-semibold text-slate-400">Aucun dossier de crédit enregistré</p>
                      <p className="text-xs">Utilisez le bouton « + Nouveau Dossier Crédit » ci-dessus pour ajouter une créance.</p>
                    </td>
                  </tr>
                ) : (
                  filteredCredits.map((c) => {
                    const isPaid = c.status === 'REGLE';
                    return (
                      <tr key={c.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-blue-400">
                          {c.code || 'CRD-0001'}
                        </td>
                        <td className="py-3 px-4 font-semibold text-white">
                          {c.clientName}
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          {c.reason || 'Traitement pharmacie'}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400">
                          {c.dueDate || 'Non définie'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-white tabular-nums">
                          $ {(c.amountUSD || 0).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                          {(c.amountCDF || Math.round((c.amountUSD || 0) * exchangeRate)).toLocaleString()} FC
                        </td>
                        <td className="py-3 px-4 text-center">
                          {isPaid ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              RÉGLÉ
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                              EN ATTENTE
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {!isPaid && (
                              <button
                                onClick={() => markCreditPaid(c.id, c.clientName, c.amountUSD)}
                                className="px-2.5 py-1 bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer text-[11px] font-semibold flex items-center gap-1"
                                title="Valider le règlement"
                              >
                                <CheckCircle size={12} /> Régler
                              </button>
                            )}
                            <button
                              onClick={() => openEditCreditModal(c)}
                              className="p-1.5 bg-amber-600/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-600 hover:text-white transition-colors cursor-pointer"
                              title="Modifier ce dossier crédit"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              onClick={() => handleDeleteCredit(c)}
                              className="p-1.5 bg-rose-600/20 text-rose-400 border border-rose-500/30 rounded-lg hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                              title="Supprimer ce dossier crédit"
                            >
                              <Trash2 size={13} />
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
        </>
      )}

      {/* Modal 1: Invoice / Ticket Print View */}
      <Modal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
        title={`Ticket Officiel de Caisse #${selectedInvoice?.ticketId || 'Facture'}`}
      >
        {selectedInvoice && (
          <div className="space-y-4 text-xs font-mono">
            <div className="text-center pb-3 border-b border-slate-800 space-y-1">
              <div className="font-bold text-white text-sm">SHEKINAH PHARMA</div>
              <div className="text-slate-400">Kinshasa - RDC · Tél: +243 81 000 0000</div>
              <div className="text-slate-400 text-[10px]">
                Date : {toDateValue(selectedInvoice.timestamp)?.toLocaleString() || new Date().toLocaleString()}
              </div>
            </div>

            <div className="space-y-1.5 py-2 border-b border-slate-800 text-slate-300">
              <div className="flex justify-between">
                <span>Client :</span>
                <span className="font-bold text-white">{selectedInvoice.client || 'Client Comptoir'}</span>
              </div>
              <div className="flex justify-between">
                <span>Article :</span>
                <span className="font-bold text-white">{selectedInvoice.name}</span>
              </div>
              <div className="flex justify-between">
                <span>Quantité :</span>
                <span>{selectedInvoice.quantity || 1}</span>
              </div>
              <div className="flex justify-between">
                <span>Mode Paiement :</span>
                <span>{selectedInvoice.paymentMethod || 'ESPECES'}</span>
              </div>
            </div>

            <div className="py-2 space-y-1 text-sm font-bold">
              <div className="flex justify-between text-white">
                <span>TOTAL USD :</span>
                <span>$ {(selectedInvoice.totalUSD || selectedInvoice.amount || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-emerald-400">
                <span>TOTAL CDF :</span>
                <span>{Math.round((selectedInvoice.totalUSD || selectedInvoice.amount || 0) * exchangeRate).toLocaleString()} FC</span>
              </div>
            </div>

            <div className="pt-2 space-y-2 border-t border-slate-800">
              <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-slate-400">
                Imprimer ou enregistrer cette facture :
              </div>
              <ReportExportMenu
                variant="inline"
                buildReport={() =>
                  buildSingleInvoiceReport(selectedInvoice, {
                    operator: currentUser?.displayName || currentUser?.email || 'Caissier',
                    siteName: currentUser?.siteName || 'Pharmacie Centrale',
                    exchangeRate,
                  })
                }
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 2: Edit Invoice */}
      <Modal
        isOpen={!!editingInvoice}
        onClose={() => setEditingInvoice(null)}
        title={`Modifier Facture ${editingInvoice?.ticketId || ''}`}
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="block text-slate-300 font-semibold mb-1">Client / Bénéficiaire</label>
            <input
              type="text"
              value={editInvClient}
              onChange={(e) => setEditInvClient(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-semibold mb-1">Mode de Paiement</label>
            <select
              value={editInvPayment}
              onChange={(e) => setEditInvPayment(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-blue-500 focus:outline-none cursor-pointer"
            >
              <option value="ESPECES">ESPECES</option>
              <option value="MOBILE_MONEY">MOBILE_MONEY (M-Pesa / Airtel / Orange)</option>
              <option value="CARTE_BANCAIRE">CARTE_BANCAIRE</option>
              <option value="CREDIT_ASSURANCE">CREDIT_ASSURANCE</option>
            </select>
          </div>

          <button
            onClick={handleSaveInvoiceEdit}
            disabled={isSubmitting}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-lg transition-colors cursor-pointer"
          >
            {isSubmitting ? 'Enregistrement...' : 'Enregistrer les Modifications'}
          </button>
        </div>
      </Modal>

      {/* Modal 3: Create / Edit Credit / Insurance File */}
      <Modal
        isOpen={isCreditModalOpen}
        onClose={() => {
          setIsCreditModalOpen(false);
          setEditingCredit(null);
        }}
        title={editingCredit ? `Modifier Crédit ${editingCredit.code || ''}` : 'Créer une Créance / Dossier Crédit Client'}
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="block text-slate-300 font-semibold mb-1">Nom du Patient ou Organisme Assurance</label>
            <input
              type="text"
              value={creditClient}
              onChange={(e) => setCreditClient(e.target.value)}
              placeholder="Ex: ASCOMA ASSURANCE ou M. KABILA"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-blue-500 focus:outline-none"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Montant de la Créance (USD)</label>
              <input
                type="number"
                step="0.50"
                min="0"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                placeholder="Ex: 85.00"
                className="w-full min-h-[40px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Statut</label>
              <select
                value={creditStatus}
                onChange={(e) => setCreditStatus(e.target.value as 'EN_ATTENTE' | 'REGLE')}
                className="w-full min-h-[40px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-blue-500 focus:outline-none cursor-pointer"
              >
                <option value="EN_ATTENTE">EN ATTENTE</option>
                <option value="REGLE">RÉGLÉ</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-semibold mb-1">Date Limite de Remboursement / Paiement</label>
            <input
              type="date"
              value={creditDueDate}
              onChange={(e) => setCreditDueDate(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-semibold mb-1">Motif Thérapeutique / Référence Ordonnance</label>
            <input
              type="text"
              value={creditReason}
              onChange={(e) => setCreditReason(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleSaveCredit}
            disabled={!creditClient || !creditAmount || isSubmitting}
            className="w-full min-h-[44px] mt-2 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            <UserCheck size={16} />
            {isSubmitting
              ? 'Enregistrement...'
              : editingCredit
              ? 'Mettre à Jour le Dossier Crédit'
              : 'Enregistrer la Créance & Accord'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
