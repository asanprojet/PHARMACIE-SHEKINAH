import { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  Plus,
  Sparkles,
  Trash2,
  CheckCircle2,
  FileText,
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

interface NarcoticsLogRecord {
  id: string;
  productId: string;
  productName: string;
  lotNumber: string;
  movementType: 'ENTREE' | 'SORTIE_ORDONNANCE' | 'DESTRUCTION';
  quantity: number;
  balanceAfter: number;
  patientName: string;
  rxNumber: string;
  doctorName: string;
  operator: string;
  timestamp: string;
}

interface ClinicalRuleRecord {
  id: string;
  substanceA: string;
  substanceBOrAllergy: string;
  severity: 'CONTRE_INDICATION' | 'PRECAUTION';
  advice: string;
  active: boolean;
}

const DEFAULT_RULES_PRESETS: Array<Omit<ClinicalRuleRecord, 'id'>> = [
  {
    substanceA: 'Amoxicilline',
    substanceBOrAllergy: 'Pénicilline',
    severity: 'CONTRE_INDICATION',
    advice: 'Risque de choc anaphylactique : substituer par Macrolide (Azithromycine).',
    active: true,
  },
  {
    substanceA: 'Ibuprofène',
    substanceBOrAllergy: 'Warfarine',
    severity: 'CONTRE_INDICATION',
    advice: 'Risque hémorragique majeur par potentialisation anticoagulante.',
    active: true,
  },
  {
    substanceA: 'Ciprofloxacine',
    substanceBOrAllergy: 'Théophylline',
    severity: 'PRECAUTION',
    advice: 'Majoration de la toxicité de la théophylline : ajuster la posologie.',
    active: true,
  },
  {
    substanceA: 'Cotrimoxazole',
    substanceBOrAllergy: 'Sulfamide',
    severity: 'CONTRE_INDICATION',
    advice: 'Allergie croisée aux sulfamides : ne pas délivrer.',
    active: true,
  },
  {
    substanceA: 'Diclofénac',
    substanceBOrAllergy: 'AINS',
    severity: 'CONTRE_INDICATION',
    advice: 'Éviter en cas d’antécédent allergique ou ulcère gastrique actif.',
    active: true,
  },
];

export default function NarcoticsAndSafety() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [tab, setTab] = useState<'narcotics' | 'safety'>('narcotics');
  const [logs, setLogs] = useState<NarcoticsLogRecord[]>([]);
  const [rules, setRules] = useState<ClinicalRuleRecord[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  // Narcotic movement form
  const [selectedProductId, setSelectedProductId] = useState('');
  const [customProdName, setCustomProdName] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [movementType, setMovementType] = useState<NarcoticsLogRecord['movementType']>('SORTIE_ORDONNANCE');
  const [qty, setQty] = useState('1');
  const [patientName, setPatientName] = useState('');
  const [rxNumber, setRxNumber] = useState('');
  const [doctorName, setDoctorName] = useState('');

  // Clinical rule form
  const [substanceA, setSubstanceA] = useState('');
  const [substanceB, setSubstanceB] = useState('');
  const [severity, setSeverity] = useState<ClinicalRuleRecord['severity']>('CONTRE_INDICATION');
  const [advice, setAdvice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    const u1 = subscribeCollection(
      siteId,
      'narcotics_logs',
      (rows) => setLogs(rows as NarcoticsLogRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'timestamp', orderDirection: 'desc' }
    );
    const u2 = subscribeCollection(
      siteId,
      'clinical_rules',
      (rows) => setRules(rows as ClinicalRuleRecord[]),
      (err) => showToast(formatReadableError(err), 'error')
    );
    const u3 = subscribeCollection(
      siteId,
      'inventory',
      (rows) => {
        setProducts(rows);
        if (rows.length > 0 && !selectedProductId) {
          setSelectedProductId(rows[0].id);
        }
      },
      () => {}
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [authReady, currentUser, siteId, showToast, selectedProductId]);

  const currentBalances = useMemo(() => {
    const map: Record<string, number> = {};
    // compute chronological balance per product name
    const chrono = [...logs].reverse();
    for (const l of chrono) {
      const k = l.productName;
      const cur = map[k] || 0;
      map[k] = l.movementType === 'ENTREE' ? cur + Number(l.quantity) : Math.max(0, cur - Number(l.quantity));
    }
    return map;
  }, [logs]);

  const handleAddNarcoticLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedProd = products.find((p) => p.id === selectedProductId);
    const prodName = customProdName.trim() || matchedProd?.name || '';
    const q = Math.max(1, parseInt(qty, 10) || 1);
    if (!prodName) {
      showToast('Sélectionnez ou saisissez une substance réglementée.', 'error');
      return;
    }
    if (movementType === 'SORTIE_ORDONNANCE' && (!patientName.trim() || !doctorName.trim())) {
      showToast('Nom du patient et du médecin prescripteur obligatoires pour une délivrance.', 'error');
      return;
    }

    const prevBal = currentBalances[prodName] || 0;
    const balanceAfter = movementType === 'ENTREE' ? prevBal + q : Math.max(0, prevBal - q);
    const operator = currentUser?.displayName || currentUser?.email || 'Pharmacien Titulaire';
    const nowIso = new Date().toISOString();

    setBusy(true);
    try {
      await createErpDoc(siteId, 'narcotics_logs', {
        productId: matchedProd?.id || 'custom',
        productName: prodName,
        lotNumber: lotNumber.trim() || 'LOT-REG-01',
        movementType,
        quantity: q,
        balanceAfter,
        patientName: patientName.trim() || 'Dépôt Officinal',
        rxNumber: rxNumber.trim() || '-',
        doctorName: doctorName.trim() || '-',
        operator,
        timestamp: nowIso,
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: operator,
        action: `Registre Stupéfiants [${movementType}] : ${q}× ${prodName} (Solde : ${balanceAfter})`,
        timestamp: nowIso,
      });
      setPatientName('');
      setRxNumber('');
      setDoctorName('');
      setCustomProdName('');
      showToast('Mouvement inscrit au registre officiel des stupéfiants.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedRules = async () => {
    setBusy(true);
    try {
      for (const preset of DEFAULT_RULES_PRESETS) {
        await createErpDoc(siteId, 'clinical_rules', preset);
      }
      showToast('5 règles cliniques pharmaceutiques initialisées.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!substanceA.trim() || !substanceB.trim()) {
      showToast('Indiquez les deux substances ou l’allergène à surveiller.', 'error');
      return;
    }
    setBusy(true);
    try {
      await createErpDoc(siteId, 'clinical_rules', {
        substanceA: substanceA.trim(),
        substanceBOrAllergy: substanceB.trim(),
        severity,
        advice: advice.trim() || 'Vérifier la tolérance patient avant validation comptoir.',
        active: true,
      });
      setSubstanceA('');
      setSubstanceB('');
      setAdvice('');
      showToast('Règle d’alerte clinique ajoutée au moteur POS.', 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (rule: ClinicalRuleRecord) => {
    const ok = await confirmAction({
      title: `Supprimer la règle ${rule.substanceA} / ${rule.substanceBOrAllergy} ?`,
      message: 'Cette règle ne sera plus contrôlée lors de la vente au comptoir.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    await deleteErpDoc(siteId, 'clinical_rules', rule.id);
    showToast('Règle clinique supprimée.', 'info');
  };

  const buildNarcoticsReport = (): ReportPayload => ({
    fileNamePrefix: `Registre_Stupefiants_${new Date().toISOString().slice(0, 10)}`,
    title: 'Registre Réglementaire des Stupéfiants & Psychotropes',
    subtitle: 'Document officiel de traçabilité officinale (Inspection Sanitaire)',
    siteName: currentUser?.siteName || 'Pharmacie Centrale',
    operator: currentUser?.displayName || currentUser?.email || 'Pharmacien Titulaire',
    orientation: 'landscape',
    summary: [
      { label: 'Écritures au Registre', value: String(logs.length) },
      { label: 'Règles Cliniques Actives', value: String(rules.filter((r) => r.active).length) },
    ],
    sections: [
      {
        title: 'Journal des Mouvements Réglementés',
        columns: [
          { key: 'date', header: 'Date/Heure' },
          { key: 'product', header: 'Substance / Spécialité' },
          { key: 'type', header: 'Mouvement' },
          { key: 'qty', header: 'Qté', align: 'right' },
          { key: 'balance', header: 'Solde', align: 'right' },
          { key: 'patient', header: 'Patient / Bénéficiaire' },
          { key: 'rx', header: 'Ordonnance & Prescripteur' },
        ],
        rows: logs.map((l) => ({
          date: new Date(l.timestamp).toLocaleString('fr-FR'),
          product: `${l.productName} (${l.lotNumber})`,
          type: l.movementType,
          qty: l.quantity,
          balance: l.balanceAfter,
          patient: l.patientName,
          rx: `${l.rxNumber} · Dr ${l.doctorName}`,
        })),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldAlert size={14} className="text-amber-400 shrink-0" />
            <span>Conformité Pharmacovigilance &amp; Substances Contrôlées</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Registre Stupéfiants &amp; Sécurité Clinique
          </h1>
        </div>
        <ReportExportMenu label="Registre Officiel" buildReport={buildNarcoticsReport} />
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 bg-[#0c1222] border border-slate-800 p-1.5 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setTab('narcotics')}
          className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-2 ${
            tab === 'narcotics' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <FileText size={14} /> Registre Stupéfiants ({logs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('safety')}
          className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-2 ${
            tab === 'safety' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <ShieldAlert size={14} /> Allergies &amp; Interactions POS ({rules.filter((r) => r.active).length})
        </button>
      </div>

      {tab === 'narcotics' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleAddNarcoticLog}
            className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-bold text-white">Inscrire un Mouvement Réglementé</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Produit du Stock</label>
                <select
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                >
                  <option value="">-- Saisie libre ci-contre --</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Ou Dénomination Stupéfiant</label>
                <input
                  type="text"
                  value={customProdName}
                  onChange={(e) => setCustomProdName(e.target.value)}
                  placeholder="Ex: Morphine Sulfate 10mg / Diazépam"
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Type de Mouvement</label>
                <select
                  value={movementType}
                  onChange={(e) => setMovementType(e.target.value as NarcoticsLogRecord['movementType'])}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                >
                  <option value="SORTIE_ORDONNANCE">Sortie sur Ordonnance</option>
                  <option value="ENTREE">Entrée / Réception Coffre</option>
                  <option value="DESTRUCTION">Destruction Périmé / Procès-Verbal</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Quantité</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">N° Lot</label>
                  <input
                    type="text"
                    value={lotNumber}
                    onChange={(e) => setLotNumber(e.target.value)}
                    placeholder="LOT-01"
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Nom Complet Patient</label>
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Patient bénéficiaire"
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">N° Ordonnance Sécurisée</label>
                <input
                  type="text"
                  value={rxNumber}
                  onChange={(e) => setRxNumber(e.target.value)}
                  placeholder="ORD-2026-..."
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Médecin Prescripteur &amp; N° Ordre</label>
                <input
                  type="text"
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  placeholder="Dr. Mukendi (CNOM 4821)"
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus size={15} /> Inscrire au Registre
              </button>
            </div>
          </form>

          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                    <th className="py-3 px-4">Date &amp; Heure</th>
                    <th className="py-3 px-4">Substance &amp; Lot</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Qté</th>
                    <th className="py-3 px-4 text-right">Solde Coffre</th>
                    <th className="py-3 px-4">Patient &amp; Ordonnance</th>
                    <th className="py-3 px-4">Pharmacien</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Aucune inscription au registre des stupéfiants.
                      </td>
                    </tr>
                  ) : (
                    logs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-800/25">
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                          {new Date(l.timestamp).toLocaleString('fr-FR')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white">{l.productName}</div>
                          <div className="text-[10px] font-mono text-slate-400">{l.lotNumber}</div>
                        </td>
                        <td className="py-3 px-4 font-bold">
                          <span
                            className={
                              l.movementType === 'ENTREE'
                                ? 'text-emerald-400'
                                : l.movementType === 'DESTRUCTION'
                                ? 'text-rose-400'
                                : 'text-amber-400'
                            }
                          >
                            {l.movementType}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-white">{l.quantity}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-blue-400">
                          {l.balanceAfter}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-white">{l.patientName}</div>
                          <div className="text-[10px] text-slate-400">
                            {l.rxNumber} · Dr {l.doctorName}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300">{l.operator}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-blue-600/10 border border-blue-500/30 rounded-xl p-3.5 text-xs">
            <div className="text-slate-200">
              Les règles actives ci-dessous déclenchent automatiquement un bandeau d’alerte clinique en{' '}
              <strong className="text-white">Caisse Rapide (POS)</strong> lorsqu’un patient allergique ou deux molécules incompatibles sont ajoutées au panier.
            </div>
            {rules.length === 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSeedRules}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Sparkles size={14} /> Charger 5 Règles Pharmaceutiques
              </button>
            )}
          </div>

          <form
            onSubmit={handleAddRule}
            className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Molécule / Produit A</label>
              <input
                type="text"
                required
                value={substanceA}
                onChange={(e) => setSubstanceA(e.target.value)}
                placeholder="Ex: Amoxicilline"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Allergie ou Molécule B</label>
              <input
                type="text"
                required
                value={substanceB}
                onChange={(e) => setSubstanceB(e.target.value)}
                placeholder="Ex: Pénicilline"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Niveau de Risque</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as ClinicalRuleRecord['severity'])}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              >
                <option value="CONTRE_INDICATION">Contre-Indication Absolue</option>
                <option value="PRECAUTION">Précaution d’Emploi</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Conduite à Tenir / Conseil</label>
              <input
                type="text"
                value={advice}
                onChange={(e) => setAdvice(e.target.value)}
                placeholder="Alternative ou ajustement posologie..."
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} /> Ajouter Règle
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {rules.map((r) => (
              <div
                key={r.id}
                className={`bg-[#0c1222] border rounded-2xl p-4 flex flex-col justify-between gap-3 text-xs ${
                  r.active ? 'border-slate-800/90' : 'border-slate-800/40 opacity-60'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-bold text-[11px] ${
                        r.severity === 'CONTRE_INDICATION' ? 'text-rose-400' : 'text-amber-400'
                      }`}
                    >
                      {r.severity === 'CONTRE_INDICATION'
                        ? 'CONTRE-INDICATION'
                        : 'PRÉCAUTION CLINIQUE'}
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={r.active}
                          onChange={() =>
                            updateErpDoc(siteId, 'clinical_rules', r.id, { active: !r.active })
                          }
                          className="rounded text-blue-500"
                        />
                        <span>Active</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(r)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        aria-label="Supprimer règle"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-blue-400 shrink-0" />
                    <span>
                      {r.substanceA} ↔ {r.substanceBOrAllergy}
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{r.advice}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
