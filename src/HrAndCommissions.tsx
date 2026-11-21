import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Plus, Trash2, Users, TrendingUp } from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import { createErpDoc, deleteErpDoc, subscribeCollection } from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import type { ReportPayload } from './lib/reportExport';

interface HrShiftRecord {
  id: string;
  staffName: string;
  role: string;
  shiftType: 'MATIN' | 'APRES_MIDI' | 'GARDE_NUIT' | 'DIMANCHE_FERIE';
  date: string;
  startTime: string;
  endTime: string;
  commissionRatePercent: number;
  notes?: string;
}

export default function HrAndCommissions() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [shifts, setShifts] = useState<HrShiftRecord[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [defaultCommissionPct, setDefaultCommissionPct] = useState(2.5);

  // Add shift form
  const [staffName, setStaffName] = useState('');
  const [role, setRole] = useState('Pharmacien Assistant');
  const [shiftType, setShiftType] = useState<HrShiftRecord['shiftType']>('MATIN');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('15:00');
  const [commissionPct, setCommissionPct] = useState('2.5');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    const u1 = subscribeCollection(
      siteId,
      'hr_shifts',
      (rows) => setShifts(rows as HrShiftRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'date', orderDirection: 'desc' }
    );
    const u2 = subscribeCollection(siteId, 'sales', setSales, () => {});
    return () => {
      u1();
      u2();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const sellerPerformance = useMemo(() => {
    const rateMap: Record<string, number> = {};
    for (const sh of shifts) {
      if (sh.staffName && typeof sh.commissionRatePercent === 'number') {
        rateMap[sh.staffName] = sh.commissionRatePercent;
      }
    }

    const bySeller: Record<string, { seller: string; salesCount: number; revenueUSD: number }> = {};
    for (const s of sales) {
      const seller = String(s.cashier || 'Opérateur Comptoir');
      if (!bySeller[seller]) {
        bySeller[seller] = { seller, salesCount: 0, revenueUSD: 0 };
      }
      bySeller[seller].salesCount += 1;
      bySeller[seller].revenueUSD += Number(s.totalUSD) || 0;
    }

    return Object.values(bySeller)
      .map((row) => {
        const pct = rateMap[row.seller] ?? defaultCommissionPct;
        const commissionUSD = Number(((row.revenueUSD * pct) / 100).toFixed(2));
        return {
          ...row,
          revenueUSD: Number(row.revenueUSD.toFixed(2)),
          commissionPct: pct,
          commissionUSD,
        };
      })
      .sort((a, b) => b.revenueUSD - a.revenueUSD);
  }, [defaultCommissionPct, sales, shifts]);

  const totalCommissionsUSD = useMemo(
    () => sellerPerformance.reduce((sum, s) => sum + s.commissionUSD, 0),
    [sellerPerformance]
  );

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim()) {
      showToast('Veuillez saisir le nom du membre de l’équipe.', 'error');
      return;
    }
    setBusy(true);
    try {
      await createErpDoc(siteId, 'hr_shifts', {
        staffName: staffName.trim(),
        role,
        shiftType,
        date,
        startTime,
        endTime,
        commissionRatePercent: Math.max(0, parseFloat(commissionPct) || 0),
      });
      setStaffName('');
      showToast('Tranche horaire ajoutée au planning de garde.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteShift = async (sh: HrShiftRecord) => {
    const ok = await confirmAction({
      title: `Supprimer la garde de ${sh.staffName} ?`,
      message: `${sh.date} (${sh.startTime} - ${sh.endTime}) sera retirée du planning.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    await deleteErpDoc(siteId, 'hr_shifts', sh.id);
    showToast('Garde supprimée du planning.', 'info');
  };

  const buildHrReport = (): ReportPayload => ({
    fileNamePrefix: `RH_Gardes_Commissions_${new Date().toISOString().slice(0, 10)}`,
    title: 'Relevé RH : Planning des Gardes & Commissions Vendeurs',
    siteName: currentUser?.siteName || 'Pharmacie Centrale',
    operator: currentUser?.displayName || currentUser?.email || 'Direction',
    orientation: 'landscape',
    summary: [
      { label: 'Gardes Planifiées', value: String(shifts.length) },
      { label: 'Vendeurs Actifs', value: String(sellerPerformance.length) },
      { label: 'Total Primes Calculées', value: `$ ${totalCommissionsUSD.toFixed(2)}` },
    ],
    sections: [
      {
        title: 'Performance & Commissions par Opérateur',
        columns: [
          { key: 'seller', header: 'Vendeur / Caissier' },
          { key: 'count', header: 'Lignes Vendues', align: 'right' },
          { key: 'rev', header: 'CA Réalisé USD', align: 'right' },
          { key: 'pct', header: 'Taux (%)', align: 'right' },
          { key: 'comm', header: 'Prime USD', align: 'right' },
        ],
        rows: sellerPerformance.map((p) => ({
          seller: p.seller,
          count: p.salesCount,
          rev: `$ ${p.revenueUSD.toFixed(2)}`,
          pct: `${p.commissionPct}%`,
          comm: `$ ${p.commissionUSD.toFixed(2)}`,
        })),
      },
      {
        title: 'Planning des Gardes & Permanences',
        columns: [
          { key: 'date', header: 'Date' },
          { key: 'staff', header: 'Personnel' },
          { key: 'role', header: 'Fonction' },
          { key: 'type', header: 'Tranche' },
          { key: 'hours', header: 'Horaires' },
        ],
        rows: shifts.map((s) => ({
          date: s.date,
          staff: s.staffName,
          role: s.role,
          type: s.shiftType,
          hours: `${s.startTime} → ${s.endTime}`,
        })),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <CalendarClock size={14} className="text-blue-400 shrink-0" />
            <span>Gestion d’Équipe Officinale &amp; Motivation Commerciale</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Ressources Humaines, Gardes &amp; Commissions
          </h1>
        </div>
        <ReportExportMenu label="Relevé Primes & Planning" buildReport={buildHrReport} />
      </div>

      {/* Add Shift Form */}
      <form
        onSubmit={handleAddShift}
        className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-3 text-xs"
      >
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Users size={16} className="text-blue-400" />
          Planifier une Garde / Permanence &amp; Taux Commission
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div className="lg:col-span-2">
            <label className="block text-[11px] text-slate-400 mb-1">Nom Complet Personnel</label>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Ex: Pharm. Nadine Ilunga"
              className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Fonction</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
            >
              <option value="Pharmacien Titulaire">Pharmacien Titulaire</option>
              <option value="Pharmacien Assistant">Pharmacien Assistant</option>
              <option value="Caissier Comptoir">Caissier Comptoir</option>
              <option value="Préparateur / Stock">Préparateur / Stock</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Tranche de Garde</label>
            <select
              value={shiftType}
              onChange={(e) => setShiftType(e.target.value as HrShiftRecord['shiftType'])}
              className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
            >
              <option value="MATIN">Matin (08h-15h)</option>
              <option value="APRES_MIDI">Après-Midi (14h-21h)</option>
              <option value="GARDE_NUIT">Garde de Nuit (21h-08h)</option>
              <option value="DIMANCHE_FERIE">Dimanche &amp; Férié</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Début</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-2 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Comm. %</label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="30"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-2 font-mono text-white focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus size={15} /> Planifier
          </button>
        </div>
      </form>

      {/* Split View: Commissions + Shifts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Commissions by Cashier */}
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-[#11192b] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <TrendingUp size={14} className="text-emerald-400" />
              Commissions Calculées sur Ventes Réelles
            </h3>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-slate-400">Taux défaut :</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="30"
                value={defaultCommissionPct}
                onChange={(e) => setDefaultCommissionPct(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-16 bg-[#080d1a] border border-slate-700 rounded-lg px-2 py-1 font-mono text-white"
              />
              <span className="text-slate-400">%</span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase bg-[#090e1b]">
                  <th className="py-2.5 px-4">Vendeur</th>
                  <th className="py-2.5 px-4 text-right">Ventes</th>
                  <th className="py-2.5 px-4 text-right">CA USD</th>
                  <th className="py-2.5 px-4 text-right">Prime USD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {sellerPerformance.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">
                      Aucune vente enregistrée pour calculer les commissions.
                    </td>
                  </tr>
                ) : (
                  sellerPerformance.map((sp) => (
                    <tr key={sp.seller}>
                      <td className="py-2.5 px-4 font-semibold text-white">{sp.seller}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-300">{sp.salesCount}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-white">
                        $ {sp.revenueUSD.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-400">
                        $ {sp.commissionUSD.toFixed(2)} ({sp.commissionPct}%)
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Shifts Table */}
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-[#11192b] border-b border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-300">
            Planning des Gardes &amp; Permanences ({shifts.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase bg-[#090e1b]">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Personnel</th>
                  <th className="py-2.5 px-4">Tranche</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {shifts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">
                      Aucune garde planifiée. Utilisez le formulaire ci-dessus.
                    </td>
                  </tr>
                ) : (
                  shifts.map((sh) => (
                    <tr key={sh.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-300 whitespace-nowrap">{sh.date}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-white">{sh.staffName}</div>
                        <div className="text-[10px] text-slate-400">{sh.role}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-blue-400 font-bold">{sh.shiftType}</span>
                        <div className="text-[10px] font-mono text-slate-400">
                          {sh.startTime} - {sh.endTime}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteShift(sh)}
                          className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                          aria-label="Supprimer garde"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
