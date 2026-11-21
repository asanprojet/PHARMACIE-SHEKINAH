import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Plus,
  Truck,
  CheckCircle2,
  XCircle,
  Package,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  createErpDoc,
  getErpSettingsDoc,
  incrementErpDocField,
  subscribeCollection,
  updateErpDoc,
} from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import type { ReportPayload } from './lib/reportExport';

interface TransferRecord {
  id: string;
  transferNumber: string;
  sourceSiteId: string;
  sourceSiteName: string;
  targetSiteId: string;
  targetSiteName: string;
  productId: string;
  productCode: string;
  productName: string;
  lotNumber: string;
  expiryDate?: string;
  quantity: number;
  status: 'EN_ATTENTE' | 'EN_TRANSIT' | 'RECEPTIONNE' | 'ANNULE';
  requestedBy: string;
  updatedAt: string;
}

const FALLBACK_SITES = [
  { id: 'site1', name: 'Dépôt Central & Pharmacie Gombe (Kinshasa)' },
  { id: 'site2', name: 'Succursale Grand Katanga (Lubumbashi)' },
  { id: 'site3', name: 'Officine Urgence Est-RDC (Goma)' },
];

export default function InterSiteTransfers() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [sites, setSites] = useState(FALLBACK_SITES);

  // Create form
  const [targetSiteId, setTargetSiteId] = useState('site2');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [quantity, setQuantity] = useState('10');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const u1 = subscribeCollection(
      siteId,
      'transfers',
      (rows) => setTransfers(rows as TransferRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'updatedAt', orderDirection: 'desc' }
    );
    const u2 = subscribeCollection(
      siteId,
      'inventory',
      (rows) => {
        setProducts(rows);
        if (rows.length > 0 && !selectedProductId) {
          setSelectedProductId(rows[0].id);
        }
      },
      (err) => showToast(formatReadableError(err), 'error')
    );

    getErpSettingsDoc()
      .then((cfg) => {
        if (Array.isArray(cfg?.sites) && cfg.sites.length > 0) {
          setSites(cfg.sites.map((s: any) => ({ id: s.id, name: s.name || s.id })));
        }
      })
      .catch(() => {});

    return () => {
      u1();
      u2();
    };
  }, [authReady, currentUser, siteId, showToast, selectedProductId]);

  const currentSiteName = useMemo(
    () => sites.find((s) => s.id === siteId)?.name || currentUser?.siteName || 'Site Actif',
    [currentUser?.siteName, siteId, sites]
  );

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || busy) return;
    const qty = Math.max(1, parseInt(quantity, 10) || 0);
    if (qty > Number(selectedProduct.stockLevel || 0)) {
      showToast(
        `Stock insuffisant (${selectedProduct.stockLevel || 0} disponibles) pour expédier ${qty} unités.`,
        'error'
      );
      return;
    }

    const targetSite = sites.find((s) => s.id === targetSiteId) || {
      id: targetSiteId,
      name: targetSiteId,
    };
    const operator = currentUser?.displayName || currentUser?.email || 'Gestionnaire';
    const transferNumber = `TRF-${String(Date.now()).slice(-6)}`;
    const nowIso = new Date().toISOString();

    setBusy(true);
    try {
      await createErpDoc(siteId, 'transfers', {
        transferNumber,
        sourceSiteId: siteId,
        sourceSiteName: currentSiteName,
        targetSiteId: targetSite.id,
        targetSiteName: targetSite.name,
        productId: selectedProduct.id,
        productCode: selectedProduct.code || '',
        productName: selectedProduct.name,
        lotNumber: lotNumber.trim() || `LOT-${String(Date.now()).slice(-4)}`,
        expiryDate: expiryDate || '',
        quantity: qty,
        status: 'EN_ATTENTE',
        requestedBy: operator,
        updatedAt: nowIso,
      });

      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Création bon de transfert ${transferNumber} : ${qty}× ${selectedProduct.name} vers ${targetSite.name}`,
        timestamp: nowIso,
      });

      setLotNumber('');
      setExpiryDate('');
      showToast(`Bon de transfert ${transferNumber} créé.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatch = async (tr: TransferRecord) => {
    if (busy) return;
    const ok = await confirmAction({
      title: `Expédier ${tr.transferNumber} ?`,
      message: `${tr.quantity} unité(s) de ${tr.productName} seront déduites du stock local et passées en transit.`,
      confirmLabel: 'Expédier maintenant',
    });
    if (!ok) return;

    setBusy(true);
    const operator = currentUser?.displayName || currentUser?.email || 'Gestionnaire';
    const nowIso = new Date().toISOString();
    try {
      await incrementErpDocField(siteId, 'inventory', tr.productId, 'stockLevel', -tr.quantity);
      await updateErpDoc(siteId, 'transfers', tr.id, {
        status: 'EN_TRANSIT',
        updatedAt: nowIso,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Expédition transfert ${tr.transferNumber} : -${tr.quantity}× ${tr.productName}`,
        timestamp: nowIso,
      });
      showToast(`${tr.transferNumber} expédié (stock déduit).`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReception = async (tr: TransferRecord) => {
    setBusy(true);
    const operator = currentUser?.displayName || currentUser?.email || 'Gestionnaire';
    const nowIso = new Date().toISOString();
    try {
      await updateErpDoc(siteId, 'transfers', tr.id, {
        status: 'RECEPTIONNE',
        updatedAt: nowIso,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Réception confirmée transfert ${tr.transferNumber} sur ${tr.targetSiteName}`,
        timestamp: nowIso,
      });
      showToast(`Réception confirmée pour ${tr.transferNumber}.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelTransfer = async (tr: TransferRecord) => {
    const ok = await confirmAction({
      title: `Annuler ${tr.transferNumber} ?`,
      message:
        tr.status === 'EN_TRANSIT'
          ? 'Le colis est en transit : les quantités seront recréditées au stock local.'
          : 'Ce bon de transfert sera marqué comme annulé.',
      confirmLabel: 'Confirmer Annulation',
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      if (tr.status === 'EN_TRANSIT') {
        await incrementErpDocField(siteId, 'inventory', tr.productId, 'stockLevel', tr.quantity);
      }
      await updateErpDoc(siteId, 'transfers', tr.id, {
        status: 'ANNULE',
        updatedAt: new Date().toISOString(),
      });
      showToast(`Transfert ${tr.transferNumber} annulé.`, 'info');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const buildTransfersReport = (): ReportPayload => ({
    fileNamePrefix: `Transferts_Inter_Sites_${new Date().toISOString().slice(0, 10)}`,
    title: 'Registre des Transferts Inter-Dépôts & Multi-Sites',
    subtitle: 'Traçabilité des mouvements de lots entre officines & succursales',
    siteName: currentSiteName,
    operator: currentUser?.displayName || currentUser?.email || 'Gestionnaire',
    orientation: 'landscape',
    summary: [
      { label: 'Total Transferts', value: String(transfers.length) },
      {
        label: 'En Transit',
        value: String(transfers.filter((t) => t.status === 'EN_TRANSIT').length),
      },
      {
        label: 'Réceptionnés',
        value: String(transfers.filter((t) => t.status === 'RECEPTIONNE').length),
      },
    ],
    sections: [
      {
        title: 'Bons de Transfert',
        columns: [
          { key: 'num', header: 'N° Bon' },
          { key: 'product', header: 'Médicament' },
          { key: 'lot', header: 'Lot' },
          { key: 'qty', header: 'Qté', align: 'right' },
          { key: 'target', header: 'Destination' },
          { key: 'status', header: 'Statut' },
        ],
        rows: transfers.map((t) => ({
          num: t.transferNumber,
          product: t.productName,
          lot: t.lotNumber,
          qty: t.quantity,
          target: t.targetSiteName,
          status: t.status,
        })),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ArrowRightLeft size={14} className="text-blue-400 shrink-0" />
            <span>Logistique Réseau Multi-Sites · Origine : {currentSiteName}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Transferts Inter-Dépôts &amp; Succursales
          </h1>
        </div>
        <ReportExportMenu label="Exporter Bons" buildReport={buildTransfersReport} />
      </div>

      {/* Create Transfer Form */}
      <form
        onSubmit={handleCreateTransfer}
        className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4 text-xs"
      >
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Package size={16} className="text-blue-400" />
          Nouveau Bon de Transfert Inter-Sites
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Succursale Destination</label>
            <select
              value={targetSiteId}
              onChange={(e) => setTargetSiteId(e.target.value)}
              className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
            >
              {sites
                .filter((s) => s.id !== siteId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="xl:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Médicament à transférer</label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock : {p.stockLevel || 0})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">N° de Lot &amp; DLUO</label>
            <input
              type="text"
              value={lotNumber}
              onChange={(e) => setLotNumber(e.target.value)}
              placeholder="Ex: LOT-2026-A"
              className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex gap-2 items-end">
            <div className="w-24">
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Quantité</label>
              <input
                type="number"
                min="1"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !selectedProduct}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus size={15} /> Créer Bon
            </button>
          </div>
        </div>
      </form>

      {/* Transfers Table */}
      <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
        {transfers.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            Aucun bon de transfert enregistré. Créez votre premier ordre de rééquilibrage ci-dessus.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                  <th className="py-3 px-4">N° Bon</th>
                  <th className="py-3 px-4">Article &amp; Lot</th>
                  <th className="py-3 px-4">Trajet</th>
                  <th className="py-3 px-4 text-right">Qté</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {transfers.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-800/25">
                    <td className="py-3 px-4 font-mono font-bold text-blue-400 whitespace-nowrap">
                      {tr.transferNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{tr.productName}</div>
                      <div className="text-[10px] font-mono text-slate-400">Lot : {tr.lotNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      {tr.sourceSiteName} → <strong className="text-white">{tr.targetSiteName}</strong>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-white">{tr.quantity}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-bold ${
                          tr.status === 'RECEPTIONNE'
                            ? 'text-emerald-400'
                            : tr.status === 'EN_TRANSIT'
                            ? 'text-blue-400'
                            : tr.status === 'ANNULE'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {tr.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {tr.status === 'EN_ATTENTE' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDispatch(tr)}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Truck size={13} /> Expédier
                          </button>
                        )}
                        {tr.status === 'EN_TRANSIT' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConfirmReception(tr)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 size={13} /> Réceptionné
                          </button>
                        )}
                        {(tr.status === 'EN_ATTENTE' || tr.status === 'EN_TRANSIT') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleCancelTransfer(tr)}
                            className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                            title="Annuler le transfert"
                          >
                            <XCircle size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
