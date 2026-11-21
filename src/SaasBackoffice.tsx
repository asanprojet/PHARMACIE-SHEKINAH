import { useEffect, useMemo, useState } from 'react';
import {
  KeyRound,
  Building2,
  Plus,
  Copy,
  ShieldCheck,
  XCircle,
  CheckCircle2,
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
import { MODULES_CATALOG, type BillingCycle, type ErpModuleId } from './lib/modulesCatalog';

interface SaasTenantRecord {
  id: string;
  tenantCode: string;
  pharmacyName: string;
  city: string;
  ownerName: string;
  ownerPhone: string;
  planType: string;
  activeModulesCount: number;
  monthlyFeeUSD: number;
  status: 'ACTIF' | 'ESSAI' | 'SUSPENDU';
  expiresAt: string;
}

interface SaasLicenseRecord {
  id: string;
  licenseKey: string;
  tenantId: string;
  tenantName: string;
  moduleIds: ErpModuleId[];
  cycle: BillingCycle;
  status: 'ACTIVE' | 'UTILISEE' | 'REVOQUEE';
  createdAt: string;
  usedAt?: string;
}

export default function SaasBackoffice() {
  const { authReady, currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [tab, setTab] = useState<'tenants' | 'licenses'>('tenants');
  const [tenants, setTenants] = useState<SaasTenantRecord[]>([]);
  const [licenses, setLicenses] = useState<SaasLicenseRecord[]>([]);

  // New Tenant Form
  const [pharmacyName, setPharmacyName] = useState('');
  const [city, setCity] = useState('Kinshasa');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('+243');
  const [monthlyFeeUSD, setMonthlyFeeUSD] = useState('145');

  // New License Key Generator Form
  const [licTenantName, setLicTenantName] = useState('Officine Partenaire');
  const [licCycle, setLicCycle] = useState<BillingCycle>('monthly');
  const [selectedModules, setSelectedModules] = useState<ErpModuleId[]>([
    'pos_sales',
    'cash_register',
    'inventory_stock',
    'reports_excel',
  ]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    const u1 = subscribeCollection(
      siteId,
      'saas_tenants',
      (rows) => setTenants(rows as SaasTenantRecord[]),
      (err) => showToast(formatReadableError(err), 'error')
    );
    const u2 = subscribeCollection(
      siteId,
      'saas_licenses',
      (rows) => setLicenses(rows as SaasLicenseRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'createdAt', orderDirection: 'desc' }
    );
    return () => {
      u1();
      u2();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const mrrUSD = useMemo(
    () =>
      tenants
        .filter((t) => t.status === 'ACTIF')
        .reduce((sum, t) => sum + (Number(t.monthlyFeeUSD) || 0), 0),
    [tenants]
  );

  const handleAddTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pharmacyName.trim() || !ownerName.trim()) {
      showToast('Nom de l’officine et titulaire requis.', 'error');
      return;
    }
    setBusy(true);
    const tenantCode = `PHM-${String(Date.now()).slice(-4)}`;
    try {
      await createErpDoc(siteId, 'saas_tenants', {
        tenantCode,
        pharmacyName: pharmacyName.trim(),
        city: city.trim(),
        ownerName: ownerName.trim(),
        ownerPhone: ownerPhone.trim(),
        planType: 'Modulaire Pro',
        activeModulesCount: 8,
        monthlyFeeUSD: Math.max(0, parseFloat(monthlyFeeUSD) || 0),
        status: 'ACTIF',
        expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
      });
      setPharmacyName('');
      setOwnerName('');
      showToast(`Officine cliente ${tenantCode} enregistrée.`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleModuleSelection = (id: ErpModuleId) => {
    setSelectedModules((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const handleGenerateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedModules.length === 0) {
      showToast('Sélectionnez au moins un module à inclure dans la licence.', 'error');
      return;
    }
    setBusy(true);
    const seg1 = Math.random().toString(36).slice(2, 6).toUpperCase();
    const seg2 = Math.random().toString(36).slice(2, 6).toUpperCase();
    const licenseKey = `SHK-${seg1}-${seg2}`;
    try {
      await createErpDoc(siteId, 'saas_licenses', {
        licenseKey,
        tenantId: 'partner',
        tenantName: licTenantName.trim() || 'Pharmacie Cliente',
        moduleIds: selectedModules,
        cycle: licCycle,
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
      });
      await createErpDoc(siteId, 'auditlogs', {
        userId: currentUser?.displayName || 'Éditeur SaaS',
        action: `Génération clé de licence ${licenseKey} (${selectedModules.length} modules, ${licCycle})`,
        timestamp: new Date().toISOString(),
      });
      showToast(`Clé de licence générée : ${licenseKey}`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyKey = async (key: string) => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(key);
      }
      showToast(`Clé ${key} copiée (utilisable dans Souscription → Clé de Licence).`, 'success');
    } catch {
      showToast(key, 'info');
    }
  };

  const handleDeleteTenant = async (t: SaasTenantRecord) => {
    const ok = await confirmAction({
      title: `Supprimer le client ${t.pharmacyName} ?`,
      message: 'Cette officine sera retirée de votre registre distributeur.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    await deleteErpDoc(siteId, 'saas_tenants', t.id);
    showToast('Officine supprimée.', 'info');
  };

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck size={14} className="text-blue-400 shrink-0" />
            <span>Portail Distributeur &amp; Éditeur Logiciel</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Back-Office Éditeur &amp; Licences Multi-Pharmacies
          </h1>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Pharmacies Clientes</span>
          <div className="text-2xl font-mono font-extrabold text-white">{tenants.length}</div>
          <div className="text-[11px] text-slate-400">
            {tenants.filter((t) => t.status === 'ACTIF').length} active(s)
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400">Revenu Mensuel Récurrent (MRR)</span>
          <div className="text-2xl font-mono font-extrabold text-emerald-400">$ {mrrUSD.toFixed(2)}</div>
          <div className="text-[11px] text-slate-400">Abonnements pharmacies actives</div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('tenants')}
            className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'tenants' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Officines ({tenants.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('licenses')}
            className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'licenses' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Clés de Licence ({licenses.length})
          </button>
        </div>
      </div>

      {tab === 'tenants' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleAddTenant}
            className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs items-end"
          >
            <div className="lg:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Nom de l’Officine Cliente</label>
              <input
                type="text"
                required
                value={pharmacyName}
                onChange={(e) => setPharmacyName(e.target.value)}
                placeholder="Ex: Pharmacie La Grâce"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Ville</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Titulaire / Gérant</label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Dr. Kambale"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Forfait (USD/mois)</label>
              <input
                type="number"
                step="1"
                value={monthlyFeeUSD}
                onChange={(e) => setMonthlyFeeUSD(e.target.value)}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} /> Ajouter Client
            </button>
          </form>

          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Officine &amp; Ville</th>
                    <th className="py-3 px-4">Titulaire</th>
                    <th className="py-3 px-4 text-right">Mensualité</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {tenants.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Aucune pharmacie partenaire enregistrée.
                      </td>
                    </tr>
                  ) : (
                    tenants.map((t) => (
                      <tr key={t.id}>
                        <td className="py-3 px-4 font-mono font-bold text-blue-400">{t.tenantCode}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white flex items-center gap-1.5">
                            <Building2 size={13} className="text-slate-400" />
                            {t.pharmacyName}
                          </div>
                          <div className="text-[10px] text-slate-400">{t.city}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-300">{t.ownerName}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">
                          $ {Number(t.monthlyFeeUSD).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 font-bold">
                          <span
                            className={
                              t.status === 'ACTIF'
                                ? 'text-emerald-400'
                                : t.status === 'ESSAI'
                                ? 'text-blue-400'
                                : 'text-rose-400'
                            }
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateErpDoc(siteId, 'saas_tenants', t.id, {
                                  status: t.status === 'ACTIF' ? 'SUSPENDU' : 'ACTIF',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
                            >
                              {t.status === 'ACTIF' ? 'Suspendre' : 'Activer'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTenant(t)}
                              className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                              aria-label="Supprimer officine"
                            >
                              <Trash2 size={14} />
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
        </div>
      ) : (
        <div className="space-y-4">
          <form
            onSubmit={handleGenerateLicense}
            className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Officine Bénéficiaire</label>
                <input
                  type="text"
                  required
                  value={licTenantName}
                  onChange={(e) => setLicTenantName(e.target.value)}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Durée de validité</label>
                <select
                  value={licCycle}
                  onChange={(e) => setLicCycle(e.target.value as BillingCycle)}
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
                >
                  <option value="monthly">Mensuel (30 jours)</option>
                  <option value="annual">Annuel (365 jours)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound size={15} /> Générer Clé ({selectedModules.length} modules)
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {MODULES_CATALOG.map((mod) => {
                const checked = selectedModules.includes(mod.id);
                return (
                  <label
                    key={mod.id}
                    className={`p-2 rounded-xl border text-[11px] flex items-center gap-2 cursor-pointer ${
                      checked
                        ? 'bg-blue-600/15 border-blue-500/40 text-white'
                        : 'bg-[#080d1a] border-slate-800 text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleModuleSelection(mod.id)}
                      className="rounded text-blue-500"
                    />
                    <span className="truncate">{mod.shortName}</span>
                  </label>
                );
              })}
            </div>
          </form>

          <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#11192b] border-b border-slate-800 text-[11px] font-bold text-slate-300 uppercase">
                    <th className="py-3 px-4">Clé de Licence</th>
                    <th className="py-3 px-4">Bénéficiaire</th>
                    <th className="py-3 px-4">Modules Inclus</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {licenses.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Aucune clé de licence générée.
                      </td>
                    </tr>
                  ) : (
                    licenses.map((lic) => (
                      <tr key={lic.id}>
                        <td className="py-3 px-4 font-mono font-bold text-blue-400 whitespace-nowrap">
                          {lic.licenseKey}
                        </td>
                        <td className="py-3 px-4 text-white font-semibold">{lic.tenantName}</td>
                        <td className="py-3 px-4 text-slate-300">
                          {lic.moduleIds.length} module(s) · {lic.cycle === 'annual' ? '1 an' : '30j'}
                        </td>
                        <td className="py-3 px-4 font-bold">
                          {lic.status === 'ACTIVE' ? (
                            <span className="text-emerald-400 inline-flex items-center gap-1">
                              <CheckCircle2 size={12} /> DISPONIBLE
                            </span>
                          ) : lic.status === 'UTILISEE' ? (
                            <span className="text-blue-400">ACTIVÉE</span>
                          ) : (
                            <span className="text-rose-400">RÉVOQUÉE</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyKey(lic.licenseKey)}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy size={12} /> Copier
                            </button>
                            {lic.status === 'ACTIVE' && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateErpDoc(siteId, 'saas_licenses', lic.id, { status: 'REVOQUEE' })
                                }
                                className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                                title="Révoquer la clé"
                              >
                                <XCircle size={14} />
                              </button>
                            )}
                          </div>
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
