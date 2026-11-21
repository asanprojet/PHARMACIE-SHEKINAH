import { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Search,
  CheckCircle2,
  AlertTriangle,
  Barcode,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import { createErpDoc, subscribeCollection, updateErpDoc } from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import type { ReportPayload } from './lib/reportExport';

type VarianceReason = 'RAS' | 'CASSE' | 'AVARIE' | 'MANQUANT' | 'SURPLUS' | 'ERREUR';

interface InventoryCountRecord {
  id: string;
  campaignCode: string;
  category: string;
  productId: string;
  productCode: string;
  productName: string;
  theoreticalQty: number;
  countedQty: number;
  diffQty: number;
  pumpUSD: number;
  varianceValueUSD: number;
  reason: VarianceReason;
  status: 'BROUILLON' | 'VALIDE';
  countedBy: string;
  createdAt: string;
  validatedAt?: string;
}

export default function PhysicalInventory() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [products, setProducts] = useState<any[]>([]);
  const [history, setHistory] = useState<InventoryCountRecord[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('TOUTES');
  const [searchTerm, setSearchTerm] = useState('');
  const [counts, setCounts] = useState<Record<string, { qty: string; reason: VarianceReason }>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    const u1 = subscribeCollection(
      siteId,
      'inventory',
      (rows) => setProducts(rows),
      (err) => showToast(formatReadableError(err), 'error')
    );
    const u2 = subscribeCollection(
      siteId,
      'inventory_counts',
      (rows) => setHistory(rows as InventoryCountRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'createdAt', orderDirection: 'desc' }
    );
    return () => {
      u1();
      u2();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(String(p.category));
    });
    return ['TOUTES', ...Array.from(set).sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'TOUTES' || p.category === selectedCategory;
      const searchOk =
        !q ||
        p.name?.toLowerCase().includes(q) ||
        p.code?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [products, searchTerm, selectedCategory]);

  const setLineCount = (productId: string, qty: string, reason?: VarianceReason) => {
    setCounts((prev) => ({
      ...prev,
      [productId]: {
        qty,
        reason: reason ?? prev[productId]?.reason ?? 'RAS',
      },
    }));
  };

  const pendingAdjustments = useMemo(() => {
    return products
      .map((p) => {
        const entry = counts[p.id];
        if (!entry || entry.qty === '') return null;
        const counted = Math.max(0, parseInt(entry.qty, 10) || 0);
        const theo = Number(p.stockLevel) || 0;
        const diff = counted - theo;
        const pump = Number(p.purchasePriceUSD) || Number(p.price) * 0.65 || 0;
        const varianceUSD = Number((diff * pump).toFixed(2));
        return {
          product: p,
          theoreticalQty: theo,
          countedQty: counted,
          diffQty: diff,
          pumpUSD: Number(pump.toFixed(2)),
          varianceValueUSD: varianceUSD,
          reason: entry.reason,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [counts, products]);

  const totalVarianceUSD = useMemo(
    () => pendingAdjustments.reduce((sum, item) => sum + item.varianceValueUSD, 0),
    [pendingAdjustments]
  );

  const handleValidateInventory = async () => {
    if (pendingAdjustments.length === 0 || busy) {
      showToast('Saisissez au moins une quantité comptée avant validation.', 'info');
      return;
    }

    const withDiff = pendingAdjustments.filter((a) => a.diffQty !== 0);
    const ok = await confirmAction({
      title: 'Valider et Régulariser l’Inventaire Physique ?',
      message: `${pendingAdjustments.length} article(s) compté(s), dont ${withDiff.length} écart(s) (${
        totalVarianceUSD >= 0 ? '+' : ''
      }$${totalVarianceUSD.toFixed(2)}). Le stock système sera mis à jour.`,
      confirmLabel: 'Appliquer Régularisation',
    });
    if (!ok) return;

    setBusy(true);
    const operator = currentUser?.displayName || currentUser?.email || 'Gestionnaire Stock';
    const campaignCode = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(
      Date.now()
    ).slice(-3)}`;
    const nowIso = new Date().toISOString();

    try {
      for (const adj of pendingAdjustments) {
        if (adj.diffQty !== 0) {
          await updateErpDoc(siteId, 'inventory', adj.product.id, {
            stockLevel: adj.countedQty,
          });
        }
        await createErpDoc(siteId, 'inventory_counts', {
          campaignCode,
          category: adj.product.category || 'Général',
          productId: adj.product.id,
          productCode: adj.product.code || '',
          productName: adj.product.name,
          theoreticalQty: adj.theoreticalQty,
          countedQty: adj.countedQty,
          diffQty: adj.diffQty,
          pumpUSD: adj.pumpUSD,
          varianceValueUSD: adj.varianceValueUSD,
          reason: adj.diffQty === 0 ? 'RAS' : adj.reason,
          status: 'VALIDE',
          countedBy: operator,
          createdAt: nowIso,
          validatedAt: nowIso,
        });
      }

      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Inventaire Physique ${campaignCode} : ${pendingAdjustments.length} comptés, ${withDiff.length} écart(s) valorisé(s) $${totalVarianceUSD.toFixed(
          2
        )}`,
        timestamp: nowIso,
      });

      setCounts({});
      showToast(`Inventaire ${campaignCode} validé et stocks régularisés.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const buildInventoryPVReport = (): ReportPayload => ({
    fileNamePrefix: `PV_Inventaire_Physique_${new Date().toISOString().slice(0, 10)}`,
    title: 'Procès-Verbal d’Inventaire Physique & Régularisation',
    subtitle: 'Comparatif Stock Théorique vs Stock Physique Compté & Valorisation PUMP',
    siteName: currentUser?.siteName || 'Pharmacie Centrale',
    operator: currentUser?.displayName || currentUser?.email || 'Gestionnaire',
    periodLabel: new Date().toLocaleDateString('fr-FR'),
    orientation: 'landscape',
    summary: [
      { label: 'Lignes Saisies (Session)', value: String(pendingAdjustments.length) },
      { label: 'Écart Valorisé Session', value: `$ ${totalVarianceUSD.toFixed(2)}` },
      { label: 'Historique Validations', value: String(history.length) },
    ],
    sections: [
      {
        title: 'Comptages en cours / Écarts relevés',
        columns: [
          { key: 'code', header: 'Code' },
          { key: 'name', header: 'Médicament' },
          { key: 'theo', header: 'Théorique', align: 'right' },
          { key: 'counted', header: 'Compté', align: 'right' },
          { key: 'diff', header: 'Écart', align: 'right' },
          { key: 'value', header: 'Valeur USD', align: 'right' },
          { key: 'reason', header: 'Motif' },
        ],
        rows: (pendingAdjustments.length > 0
          ? pendingAdjustments.map((a) => ({
              code: a.product.code || '-',
              name: a.product.name,
              theo: a.theoreticalQty,
              counted: a.countedQty,
              diff: a.diffQty,
              value: `$ ${a.varianceValueUSD.toFixed(2)}`,
              reason: a.reason,
            }))
          : history.slice(0, 40).map((h) => ({
              code: h.productCode || '-',
              name: h.productName,
              theo: h.theoreticalQty,
              counted: h.countedQty,
              diff: h.diffQty,
              value: `$ ${Number(h.varianceValueUSD).toFixed(2)}`,
              reason: h.reason,
            }))),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ClipboardCheck size={14} className="text-blue-400 shrink-0" />
            <span>Contrôle Stock Tournant &amp; Valorisation des Écarts</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Inventaire Physique &amp; Régularisation
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <ReportExportMenu label="PV d’Inventaire" buildReport={buildInventoryPVReport} />
          <button
            type="button"
            disabled={busy || pendingAdjustments.length === 0}
            onClick={handleValidateInventory}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            {busy ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle2 size={15} />}
            <span>Valider &amp; Régulariser ({pendingAdjustments.length})</span>
          </button>
        </div>
      </div>

      {/* Filters & Live Variance Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 sm:gap-4 items-center">
        <div className="lg:col-span-2 flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 flex items-center bg-[#0c1222] border border-slate-800 rounded-xl px-3 min-h-[42px]">
            <Search size={15} className="text-slate-400 mr-2 shrink-0" />
            <Barcode size={15} className="text-slate-500 mr-2 shrink-0" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Scanner code-barres ou chercher article..."
              className="w-full bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
            />
          </div>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="min-h-[42px] bg-[#0c1222] border border-slate-800 rounded-xl px-3 text-xs font-semibold text-slate-200 focus:outline-none"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                Catégorie : {c}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl px-4 py-2.5 tabular-nums">
          <span className="text-[11px] text-slate-400 block">Articles comptés (en attente)</span>
          <span className="text-base font-mono font-bold text-white">
            {pendingAdjustments.length} / {products.length}
          </span>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl px-4 py-2.5 tabular-nums">
          <span className="text-[11px] text-slate-400 block">Impact Financier Écart</span>
          <span
            className={`text-base font-mono font-bold ${
              totalVarianceUSD === 0
                ? 'text-emerald-400'
                : totalVarianceUSD > 0
                ? 'text-blue-400'
                : 'text-rose-400'
            }`}
          >
            {totalVarianceUSD >= 0 ? '+' : ''}$ {totalVarianceUSD.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Counting Sheet Table */}
      <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                <th className="py-3 px-4">Code &amp; Médicament</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4 text-right">Stock Théorique</th>
                <th className="py-3 px-4 text-center">Quantité Comptée</th>
                <th className="py-3 px-4 text-right">Écart</th>
                <th className="py-3 px-4">Motif Écart</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredProducts.map((p) => {
                const entry = counts[p.id];
                const theo = Number(p.stockLevel) || 0;
                const hasVal = entry !== undefined && entry.qty !== '';
                const counted = hasVal ? Math.max(0, parseInt(entry.qty, 10) || 0) : null;
                const diff = counted !== null ? counted - theo : null;

                return (
                  <tr key={p.id} className="hover:bg-slate-800/25">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-white">{p.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">{p.code || 'SANS CODE'}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">{p.category || 'Général'}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-200">{theo}</td>
                    <td className="py-2.5 px-4 text-center">
                      <input
                        type="number"
                        min="0"
                        value={entry?.qty ?? ''}
                        onChange={(e) => setLineCount(p.id, e.target.value)}
                        placeholder={String(theo)}
                        className="w-24 min-h-[36px] text-center bg-[#080d1a] border border-slate-700 rounded-lg px-2 font-mono text-white focus:border-blue-500 focus:outline-none"
                      />
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-bold ${
                        diff === null
                          ? 'text-slate-500'
                          : diff === 0
                          ? 'text-emerald-400'
                          : diff > 0
                          ? 'text-blue-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {diff === null ? '—' : `${diff > 0 ? '+' : ''}${diff}`}
                    </td>
                    <td className="py-2.5 px-4">
                      <select
                        value={entry?.reason ?? 'RAS'}
                        onChange={(e) =>
                          setLineCount(p.id, entry?.qty ?? String(theo), e.target.value as VarianceReason)
                        }
                        className="min-h-[36px] bg-[#080d1a] border border-slate-800 rounded-lg px-2 text-xs text-slate-200 focus:outline-none"
                      >
                        <option value="RAS">Conforme (RAS)</option>
                        <option value="CASSE">Casse comptoir / rayon</option>
                        <option value="AVARIE">Avarie / Humidité</option>
                        <option value="MANQUANT">Manquant / Écart vol</option>
                        <option value="SURPLUS">Surplus non enregistré</option>
                        <option value="ERREUR">Erreur saisie antérieure</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Historical Validations */}
      {history.length > 0 && (
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-[#11192b] border-b border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <AlertTriangle size={14} className="text-amber-400" />
            Dernières Régularisations Validées
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase bg-[#090e1b]">
                  <th className="py-2.5 px-4">Campagne</th>
                  <th className="py-2.5 px-4">Produit</th>
                  <th className="py-2.5 px-4 text-right">Théo → Compté</th>
                  <th className="py-2.5 px-4 text-right">Écart</th>
                  <th className="py-2.5 px-4">Motif</th>
                  <th className="py-2.5 px-4">Opérateur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {history.slice(0, 15).map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-mono text-blue-400">{h.campaignCode}</td>
                    <td className="py-2.5 px-4 text-white font-medium">{h.productName}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-300">
                      {h.theoreticalQty} → {h.countedQty}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-bold ${
                        h.diffQty === 0
                          ? 'text-emerald-400'
                          : h.diffQty > 0
                          ? 'text-blue-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {h.diffQty > 0 ? '+' : ''}
                      {h.diffQty} ($ {Number(h.varianceValueUSD).toFixed(2)})
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">{h.reason}</td>
                    <td className="py-2.5 px-4 text-slate-400">{h.countedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
