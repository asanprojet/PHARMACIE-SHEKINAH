import { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Plus,
  Trash2,
  Lock,
  Users,
  UserCheck,
  ArrowRight,
  Clock,
  CheckSquare,
  Square,
  Eye,
} from 'lucide-react';
import { useRbac } from '../RbacContext';
import { useAuth } from '../AuthContext';
import { useToast } from '../ToastContext';
import {
  DATA_SCOPE_COLLECTIONS,
  isGrantCurrentlyActive,
  type DataAccessGrant,
} from '../lib/rbacCatalog';

const GROUPS = ['Ventes & Finance', 'Clinique & Audit', 'Logistique & RH'] as const;

export default function DataDelegationTab() {
  const { currentUser } = useAuth();
  const {
    roles,
    users,
    dataGrants,
    saving,
    actualRole,
    createDataGrant,
    deleteDataGrant,
  } = useRbac();
  const { showToast } = useToast();

  const canGrant =
    actualRole?.id === 'super_admin' ||
    actualRole?.id === 'owner' ||
    currentUser?.role === 'super_admin' ||
    currentUser?.authMode === 'google';

  const [granteeType, setGranteeType] = useState<'user' | 'role'>('user');
  const [granteeId, setGranteeId] = useState<string>(
    () => users.find((u) => u.roleId !== 'super_admin')?.username || users[0]?.username || ''
  );
  const [targetType, setTargetType] = useState<'user' | 'role' | 'all'>('user');
  const [targetId, setTargetId] = useState<string>(
    () => users.find((u) => u.roleId !== 'super_admin')?.username || users[0]?.username || ''
  );
  const [allCollections, setAllCollections] = useState<boolean>(false);
  const [selectedCols, setSelectedCols] = useState<string[]>(['sales', 'invoices']);
  const [expiresAt, setExpiresAt] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const userByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) {
      map.set(u.username.toLowerCase(), `${u.fullName} (@${u.username})`);
      map.set(u.id.toLowerCase(), `${u.fullName} (@${u.username})`);
    }
    return map;
  }, [users]);

  const roleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of roles) {
      map.set(r.id.toLowerCase(), r.name);
    }
    return map;
  }, [roles]);

  const colLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of DATA_SCOPE_COLLECTIONS) {
      map.set(c.id, c.shortLabel);
    }
    return map;
  }, []);

  const formatGranteeLabel = (g: DataAccessGrant) => {
    if (g.granteeType === 'role') {
      return `Rôle « ${roleById.get(g.granteeId) || g.granteeId} »`;
    }
    return userByKey.get(g.granteeId) || `@${g.granteeId}`;
  };

  const formatTargetLabel = (g: DataAccessGrant) => {
    if (g.targetType === 'all') return 'Tous les comptes du site';
    if (g.targetType === 'role') {
      return `Tous les utilisateurs du rôle « ${roleById.get(g.targetId) || g.targetId} »`;
    }
    return userByKey.get(g.targetId) || `@${g.targetId}`;
  };

  const toggleCollection = (colId: string) => {
    setAllCollections(false);
    setSelectedCols((prev) =>
      prev.includes(colId) ? prev.filter((c) => c !== colId) : [...prev, colId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!granteeId) {
      showToast('Veuillez sélectionner le bénéficiaire de l’accès.', 'error');
      return;
    }
    if (targetType !== 'all' && !targetId) {
      showToast('Veuillez sélectionner le compte Y ou le rôle Z cible.', 'error');
      return;
    }
    if (!allCollections && selectedCols.length === 0) {
      showToast('Sélectionnez au moins une donnée / un rapport ou cochez « Toutes ».', 'error');
      return;
    }
    try {
      await createDataGrant({
        granteeType,
        granteeId,
        targetType,
        targetId: targetType === 'all' ? '*' : targetId,
        collections: allCollections ? ['*'] : selectedCols,
        note: note.trim(),
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
      });
      setNote('');
      setExpiresAt('');
      showToast('Permission d’accès aux données enregistrée et appliquée côté serveur.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible de créer cette délégation.', 'error');
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await deleteDataGrant(id);
      setConfirmRevokeId(null);
      showToast('Délégation révoquée immédiatement.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Révocation impossible.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Explanation Banner */}
      <div className="flex items-start gap-3 p-4 rounded-2xl bg-blue-500/10 border border-blue-500/25 text-xs leading-relaxed text-slate-200">
        <Lock size={18} className="text-blue-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-bold text-white text-sm">
            Cloisonnement strict par compte (appliqué côté serveur)
          </div>
          <p className="text-slate-300">
            Par défaut, chaque utilisateur ne voit que <strong className="text-white">les données et rapports liés à son propre compte</strong>.
            Seuls l’<strong className="text-amber-300">Architecte</strong> et l’<strong className="text-amber-300">Administrateur</strong> peuvent accorder l’accès aux données d’un compte <strong className="text-white">Y</strong> ou de tous les utilisateurs d’un rôle <strong className="text-white">Z</strong>. Les catalogues partagés (liste des articles/produits, dépôts) restent accessibles pour assurer le service au comptoir.
          </p>
        </div>
      </div>

      {/* Create Delegation Form (Architecte / Admin only) */}
      {canGrant ? (
        <form
          onSubmit={handleSubmit}
          className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center gap-2 pb-2.5 border-b border-slate-800">
            <ShieldCheck size={18} className="text-emerald-400" />
            <h3 className="font-bold text-white text-sm">
              Accorder une permission d’accès croisé (Donnée X → Compte Y / Rôle Z)
            </h3>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* WHO receives the access */}
            <div className="p-3.5 rounded-xl bg-[#070b14]/80 border border-slate-800 space-y-2.5">
              <div className="text-xs font-bold text-blue-300 uppercase tracking-wider">
                1. Qui reçoit l’accès ? (Bénéficiaire)
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setGranteeType('user');
                    setGranteeId(users[0]?.username || '');
                  }}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                    granteeType === 'user'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  Un utilisateur précis
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGranteeType('role');
                    setGranteeId(roles.find((r) => r.id !== 'super_admin')?.id || roles[0]?.id || '');
                  }}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                    granteeType === 'role'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  Tout un rôle
                </button>
              </div>
              <select
                value={granteeId}
                onChange={(e) => setGranteeId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
              >
                {granteeType === 'user'
                  ? users.map((u) => (
                      <option key={u.id} value={u.username}>
                        {u.fullName} (@{u.username}) — {roleById.get(u.roleId) || u.roleId}
                      </option>
                    ))
                  : roles
                      .filter((r) => r.id !== 'super_admin')
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          Rôle : {r.name}
                        </option>
                      ))}
              </select>
            </div>

            {/* WHOSE data they can read */}
            <div className="p-3.5 rounded-xl bg-[#070b14]/80 border border-slate-800 space-y-2.5">
              <div className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                2. Données de qui ? (Compte Y ou Rôle Z)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['user', 'Compte Y'],
                    ['role', 'Rôle Z'],
                    ['all', 'Tous'],
                  ] as const
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setTargetType(type);
                      if (type === 'all') setTargetId('*');
                      else if (type === 'role') setTargetId(roles.find((r) => r.id !== 'super_admin')?.id || '');
                      else setTargetId(users[0]?.username || '');
                    }}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold border cursor-pointer ${
                      targetType === type
                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {targetType === 'all' ? (
                <div className="px-3 py-2 rounded-lg bg-slate-950 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
                  Tous les comptes et utilisateurs du site (ex. contrôleur / comptable)
                </div>
              ) : (
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-emerald-500"
                >
                  {targetType === 'user'
                    ? users.map((u) => (
                        <option key={u.id} value={u.username}>
                          {u.fullName} (@{u.username})
                        </option>
                      ))
                    : roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          Toutes les données du rôle « {r.name} »
                        </option>
                      ))}
                </select>
              )}
            </div>
          </div>

          {/* WHICH data X */}
          <div className="p-3.5 rounded-xl bg-[#070b14]/80 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                3. Quelles données / rapports X autoriser ?
              </div>
              <button
                type="button"
                onClick={() => setAllCollections((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  allCollections
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {allCollections ? <CheckSquare size={13} /> : <Square size={13} />}
                Toutes les données &amp; rapports (*)
              </button>
            </div>

            {!allCollections && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {GROUPS.map((group) => (
                  <div key={group} className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400">{group}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {DATA_SCOPE_COLLECTIONS.filter((c) => c.group === group).map((c) => {
                        const checked = selectedCols.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleCollection(c.id)}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                              checked
                                ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {c.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Expiration optionnelle (laisser vide = permanent)
              </label>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Motif / note interne
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ex. Contrôle des clôtures de caisse mensuelles"
                className="w-full px-3 py-2 rounded-lg bg-[#070b14] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 disabled:opacity-50 cursor-pointer"
            >
              <Plus size={14} />
              {saving ? 'Enregistrement…' : 'Accorder la permission'}
            </button>
          </div>
        </form>
      ) : (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
          Seuls l’Architecte et l’Administrateur peuvent créer ou révoquer des délégations d’accès aux données.
        </div>
      )}

      {/* Active Grants List */}
      <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Users size={17} className="text-blue-400" />
            <h3 className="font-bold text-white text-sm">
              Délégations actives ({dataGrants.length})
            </h3>
          </div>
        </div>

        {dataGrants.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
            Aucune délégation active : chaque utilisateur voit strictement les données et rapports liés à son propre compte.
          </div>
        ) : (
          <div className="space-y-2.5">
            {dataGrants.map((g) => {
              const active = isGrantCurrentlyActive(g);
              return (
                <div
                  key={g.id}
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#070b14]/80 border border-slate-800"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 font-bold">
                        <UserCheck size={12} />
                        {formatGranteeLabel(g)}
                      </span>
                      <ArrowRight size={13} className="text-slate-500" />
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
                        <Eye size={12} />
                        {formatTargetLabel(g)}
                      </span>
                      {!active && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] font-bold">
                          Expirée
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {g.collections.includes('*') ? (
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 text-[11px] font-semibold">
                          Toutes les données &amp; rapports
                        </span>
                      ) : (
                        g.collections.map((col) => (
                          <span
                            key={col}
                            className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[11px]"
                          >
                            {colLabelById.get(col) || col}
                          </span>
                        ))
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                      <span>Accordé par : {g.grantedBy}</span>
                      <span>Le : {new Date(g.grantedAt).toLocaleDateString('fr-FR')}</span>
                      {g.expiresAt && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Clock size={11} />
                          Expire le {new Date(g.expiresAt).toLocaleDateString('fr-FR')}
                        </span>
                      )}
                      {g.note && <span className="italic text-slate-300">« {g.note} »</span>}
                    </div>
                  </div>

                  {canGrant && (
                    <div className="flex items-center gap-2 shrink-0">
                      {confirmRevokeId === g.id ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                          <span className="text-[11px] text-rose-300 font-semibold">Révoquer ?</span>
                          <button
                            type="button"
                            onClick={() => handleRevoke(g.id)}
                            disabled={saving}
                            className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(null)}
                            className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(g.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-600/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 size={13} />
                          Révoquer
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
