import { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Shield,
  KeyRound,
  History,
  Plus,
  Search,
  Edit3,
  Trash2,
  Copy,
  Check,
  X,
  Lock,
  Eye,
  EyeOff,
  Save,
  RotateCcw,
  RefreshCw,
  UserCheck,
  UserX,
  ShieldCheck,
  Sparkles,
  CheckSquare,
  Square,
  AlertTriangle,
  LayoutGrid,
  Table as TableIcon,
} from 'lucide-react';
import { useRbac } from './RbacContext';
import { useAuth } from './AuthContext';
import { useLicense } from './ModuleContext';
import { useToast } from './ToastContext';
import ReportExportMenu from './components/ReportExportMenu';
import DataDelegationTab from './components/DataDelegationTab';
import {
  RBAC_ACTIONS,
  RBAC_RESOURCES,
  ROLE_COLORS,
  buildRbacReportPayload,
  countGrantedPermissions,
  createEmptyPermissions,
  createFullPermissions,
  createReadOnlyPermissions,
  normalizePermissionsMap,
  type RbacActionId,
  type RbacResourceId,
  type RbacRole,
  type RbacUserAccount,
  type RoleColorKey,
} from './lib/rbacCatalog';

type RbacTab = 'users' | 'roles' | 'matrix' | 'delegations' | 'audit';

interface SiteOption {
  id: string;
  name: string;
}

const DEFAULT_SITES: SiteOption[] = [
  { id: 'site1', name: 'Pharmacie Centrale (Kinshasa)' },
  { id: 'site2', name: 'Dépôt Central Lubumbashi' },
  { id: 'site3', name: 'Succursale Matadi' },
];

const CATEGORIES = [
  'Ventes & Finance',
  'Stock & Logistique',
  'Clinique & Conformité',
  'Pilotage & Données',
  'Administration & Réseau',
] as const;

function generateRandomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#';
  const arr = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * 10000);
  }
  return Array.from(arr, (v) => chars[v % chars.length]).join('');
}

export default function AccessControlCenter() {
  const { currentUser } = useAuth();
  const {
    config,
    roles,
    users,
    dataGrants,
    loading,
    saving,
    canManageAccess,
    canSwitchRoles,
    simulatedRoleId,
    setSimulatedRole,
    createRole,
    updateRole,
    duplicateRole,
    deleteRole,
    saveRolePermissions,
    createOrUpdateUser,
    toggleUserActive,
    assignUserRole,
    resetUserPassword,
    deleteUser,
    resetDefaults,
    refreshRbac,
  } = useRbac();
  const { showToast, confirmAction } = useToast();
  const { license, isSeatsFull } = useLicense();

  const [tab, setTab] = useState<RbacTab>('users');
  const [sites, setSites] = useState<SiteOption[]>(DEFAULT_SITES);

  // Filters (Users tab)
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userStatusFilter, setUserStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');

  // Audit filter
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCategoryFilter, setAuditCategoryFilter] = useState('ALL');

  // Matrix state
  const [matrixMode, setMatrixMode] = useState<'detail' | 'compare'>('detail');
  const [selectedRoleId, setSelectedRoleId] = useState<string>('pharmacist');
  const [draftPermissions, setDraftPermissions] = useState<Record<RbacResourceId, RbacActionId[]>>(
    createEmptyPermissions()
  );
  const [matrixDirty, setMatrixDirty] = useState(false);

  // User modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [showUserPassword, setShowUserPassword] = useState(false);
  const [userForm, setUserForm] = useState({
    username: '',
    fullName: '',
    email: '',
    phone: '',
    roleId: 'cashier',
    siteId: 'site1',
    siteName: 'Pharmacie Centrale (Kinshasa)',
    active: true,
    maxDiscountPercent: 5,
    notes: '',
    password: '',
  });

  // Reset Password modal
  const [pwdModalUser, setPwdModalUser] = useState<RbacUserAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);

  // Role modal
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleForm, setRoleForm] = useState({
    name: '',
    description: '',
    color: 'blue' as RoleColorKey,
    maxDiscountPercent: 10,
    baseRoleId: '',
  });

  // Load ERP sites from settings cache
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pharmaflow_erp_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.sites) && parsed.sites.length > 0) {
          setSites(
            parsed.sites.map((s: any, idx: number) => ({
              id: String(s.id || `site${idx + 1}`),
              name: String(s.name || `Site ${idx + 1}`),
            }))
          );
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Keep selected role synced with roles list
  useEffect(() => {
    const found = roles.find((r) => r.id === selectedRoleId);
    const target = found || roles.find((r) => !r.isProtected) || roles[0];
    if (target) {
      if (target.id !== selectedRoleId) setSelectedRoleId(target.id);
      setDraftPermissions(normalizePermissionsMap(target.permissions, Boolean(target.isProtected)));
      setMatrixDirty(false);
    }
  }, [selectedRoleId, roles]);

  const roleById = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);

  const selectedRole = roleById.get(selectedRoleId) || roles[0];

  const userCountsByRole = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of users) {
      map.set(u.roleId, (map.get(u.roleId) || 0) + 1);
    }
    return map;
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'ALL' && u.roleId !== userRoleFilter) return false;
      if (userStatusFilter === 'ACTIVE' && !u.active) return false;
      if (userStatusFilter === 'SUSPENDED' && u.active) return false;
      if (!q) return true;
      const roleName = (roleById.get(u.roleId)?.name || '').toLowerCase();
      return (
        u.username.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.siteName.toLowerCase().includes(q) ||
        roleName.includes(q)
      );
    });
  }, [users, userSearch, userRoleFilter, userStatusFilter, roleById]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return (config.audit || []).filter((ev) => {
      if (auditCategoryFilter !== 'ALL' && ev.category !== auditCategoryFilter) return false;
      if (!q) return true;
      return (
        ev.actor.toLowerCase().includes(q) ||
        ev.action.toLowerCase().includes(q) ||
        ev.target.toLowerCase().includes(q) ||
        (ev.details || '').toLowerCase().includes(q)
      );
    });
  }, [config.audit, auditSearch, auditCategoryFilter]);

  // Handlers: Users
  const openCreateUser = () => {
    const defaultSite = sites[0] || DEFAULT_SITES[0];
    setEditingUserId(null);
    setShowUserPassword(false);
    setUserForm({
      username: '',
      fullName: '',
      email: '',
      phone: '',
      roleId: roles.find((r) => r.id === 'cashier')?.id || roles[0]?.id || 'cashier',
      siteId: defaultSite.id,
      siteName: defaultSite.name,
      active: true,
      maxDiscountPercent: 5,
      notes: '',
      password: '',
    });
    setUserModalOpen(true);
  };

  const openEditUser = (u: RbacUserAccount) => {
    setEditingUserId(u.id);
    setShowUserPassword(false);
    setUserForm({
      username: u.username,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      roleId: u.roleId,
      siteId: u.siteId,
      siteName: u.siteName,
      active: u.active,
      maxDiscountPercent:
        u.maxDiscountPercent ?? roleById.get(u.roleId)?.maxDiscountPercent ?? 0,
      notes: u.notes || '',
      password: '',
    });
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createOrUpdateUser({
        id: editingUserId || undefined,
        username: userForm.username,
        fullName: userForm.fullName,
        email: userForm.email,
        phone: userForm.phone,
        roleId: userForm.roleId,
        siteId: userForm.siteId,
        siteName: userForm.siteName,
        active: userForm.active,
        maxDiscountPercent: Number(userForm.maxDiscountPercent || 0),
        notes: userForm.notes,
        password: userForm.password.trim() || undefined,
      });
      showToast(
        editingUserId
          ? `Utilisateur @${userForm.username.trim().toLowerCase()} mis à jour.`
          : `Utilisateur @${userForm.username.trim().toLowerCase()} créé avec succès.`,
        'success'
      );
      setUserModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la sauvegarde.', 'error');
    }
  };

  const handleDeleteUser = async (u: RbacUserAccount) => {
    const ok = await confirmAction({
      title: `Supprimer @${u.username} ?`,
      message: `Le compte de ${u.fullName} et ses identifiants de connexion seront définitivement révoqués.`,
      confirmLabel: 'Supprimer le compte',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteUser(u.id);
      showToast(`Compte @${u.username} supprimé.`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'Suppression impossible.', 'error');
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdModalUser) return;
    try {
      await resetUserPassword(pwdModalUser.username, newPassword);
      showToast(`Nouveau mot de passe chiffré enregistré pour @${pwdModalUser.username}.`, 'success');
      setPwdModalUser(null);
      setNewPassword('');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la réinitialisation.', 'error');
    }
  };

  // Handlers: Roles
  const openCreateRole = () => {
    setEditingRoleId(null);
    setRoleForm({
      name: '',
      description: '',
      color: 'cyan',
      maxDiscountPercent: 5,
      baseRoleId: 'cashier',
    });
    setRoleModalOpen(true);
  };

  const openEditRole = (r: RbacRole) => {
    setEditingRoleId(r.id);
    setRoleForm({
      name: r.name,
      description: r.description,
      color: r.color,
      maxDiscountPercent: r.maxDiscountPercent,
      baseRoleId: '',
    });
    setRoleModalOpen(true);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingRoleId) {
        await updateRole(editingRoleId, {
          name: roleForm.name,
          description: roleForm.description,
          color: roleForm.color,
          maxDiscountPercent: Number(roleForm.maxDiscountPercent || 0),
        });
        showToast(`Rôle « ${roleForm.name} » mis à jour.`, 'success');
      } else {
        const created = await createRole({
          name: roleForm.name,
          description: roleForm.description,
          color: roleForm.color,
          maxDiscountPercent: Number(roleForm.maxDiscountPercent || 0),
          baseRoleId: roleForm.baseRoleId || undefined,
        });
        setSelectedRoleId(created.id);
        showToast(`Rôle « ${created.name} » créé. Vous pouvez ajuster ses accès.`, 'success');
      }
      setRoleModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’enregistrement du rôle.', 'error');
    }
  };

  const handleDeleteRole = async (r: RbacRole) => {
    const ok = await confirmAction({
      title: `Supprimer le rôle « ${r.name} » ?`,
      message: 'Cette action retirera définitivement ce profil métier et sa matrice de droits.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteRole(r.id);
      showToast(`Rôle « ${r.name} » supprimé.`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'Suppression refusée.', 'error');
    }
  };

  // Handlers: Matrix Permissions
  const toggleAction = (resourceId: RbacResourceId, actionId: RbacActionId) => {
    if (!selectedRole || selectedRole.isProtected || !canManageAccess) return;
    setDraftPermissions((prev) => {
      const currentList = prev[resourceId] || [];
      let nextList: RbacActionId[];
      if (currentList.includes(actionId)) {
        // Removing 'view' removes all other actions on that resource for logical consistency
        nextList =
          actionId === 'view' ? [] : currentList.filter((a) => a !== actionId);
      } else {
        // Granting any mutating action automatically grants 'view'
        nextList =
          actionId === 'view'
            ? ['view']
            : Array.from(new Set([...currentList, 'view', actionId]));
      }
      return { ...prev, [resourceId]: nextList };
    });
    setMatrixDirty(true);
  };

  const setResourcePreset = (resourceId: RbacResourceId, mode: 'all' | 'view' | 'none') => {
    if (!selectedRole || selectedRole.isProtected || !canManageAccess) return;
    const meta = RBAC_RESOURCES.find((r) => r.id === resourceId);
    if (!meta) return;
    setDraftPermissions((prev) => ({
      ...prev,
      [resourceId]:
        mode === 'all' ? [...meta.actions] : mode === 'view' ? ['view'] : [],
    }));
    setMatrixDirty(true);
  };

  const handleSaveMatrix = async () => {
    if (!selectedRole || selectedRole.isProtected) return;
    try {
      await saveRolePermissions(selectedRole.id, draftPermissions);
      setMatrixDirty(false);
      showToast(`Droits d’accès enregistrés pour « ${selectedRole.name} ».`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la sauvegarde des droits.', 'error');
    }
  };

  const handleResetDefaults = async () => {
    const ok = await confirmAction({
      title: 'Restaurer les permissions par défaut ?',
      message:
        'Les droits des 6 rôles standards seront réinitialisés aux valeurs recommandées BPD (vos rôles personnalisés et vos utilisateurs seront conservés).',
      confirmLabel: 'Restaurer',
      danger: false,
    });
    if (!ok) return;
    try {
      await resetDefaults();
      showToast('Permissions standards BPD restaurées.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la restauration.', 'error');
    }
  };

  const activeUsersCount = users.filter((u) => u.active).length;
  const suspendedUsersCount = users.filter((u) => !u.active).length;
  const withPasswordCount = users.filter((u) => u.hasPassword).length;

  const draftGrantedStats = useMemo(() => {
    let granted = 0;
    let total = 0;
    for (const res of RBAC_RESOURCES) {
      total += res.actions.length;
      const list = selectedRole?.isProtected ? res.actions : draftPermissions[res.id] || [];
      granted += list.filter((a) => res.actions.includes(a)).length;
    }
    return { granted, total };
  }, [draftPermissions, selectedRole]);

  return (
    <div className="p-3 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#0c1222] border border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
            <ShieldCheck size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                Utilisateurs, Rôles &amp; Contrôle des Accès
              </h1>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                RBAC Granulaire
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Administrez les comptes collaborateurs, créez vos rôles métiers et accordez précisément les permissions sur chaque module de l&apos;ERP.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => refreshRbac()}
            disabled={loading}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Actualiser</span>
          </button>

          <ReportExportMenu
            label="Exporter RBAC"
            buildReport={() =>
              buildRbacReportPayload(config, {
                siteName: currentUser?.siteName,
                operator: currentUser?.displayName,
              })
            }
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Utilisateurs ERP (Licence)</span>
            <Users size={15} className={isSeatsFull ? 'text-amber-400' : 'text-blue-400'} />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1.5 tabular-nums">
            {activeUsersCount}
            <span className="text-sm font-semibold text-slate-400"> / {license.maxUsers}</span>
          </div>
          <div className={`text-[11px] mt-0.5 ${isSeatsFull ? 'text-amber-400' : 'text-emerald-400'}`}>
            {isSeatsFull
              ? 'Quota atteint · '
              : `${Math.max(0, license.maxUsers - activeUsersCount)} place(s) libre(s) · `}
            {suspendedUsersCount} suspendu(s)
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Rôles Configurés</span>
            <Shield size={15} className="text-amber-400" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1.5 tabular-nums">{roles.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {roles.filter((r) => !r.isSystem).length} personnalisé(s)
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Accès Protégés</span>
            <KeyRound size={15} className="text-purple-400" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1.5 tabular-nums">
            {RBAC_RESOURCES.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {RBAC_RESOURCES.reduce((a, r) => a + r.actions.length, 0)} droits granulaires
          </div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Mots de Passe Actifs</span>
            <Lock size={15} className="text-emerald-400" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1.5 tabular-nums">
            {withPasswordCount}/{users.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Hachés scrypt côté serveur</div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-[#0c1222] border border-slate-800 rounded-2xl p-1.5">
        {[
          { id: 'users' as RbacTab, label: `Utilisateurs (${users.length})`, icon: Users },
          { id: 'roles' as RbacTab, label: `Rôles & Profils (${roles.length})`, icon: Shield },
          { id: 'matrix' as RbacTab, label: 'Matrice des Accès', icon: KeyRound },
          { id: 'delegations' as RbacTab, label: `Cloisonnement & Délégations (${dataGrants.length})`, icon: Lock },
          { id: 'audit' as RbacTab, label: `Journal RBAC (${config.audit.length})`, icon: History },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              <Icon size={15} />
              <span>{item.label}</span>
              {item.id === 'matrix' && matrixDirty && (
                <span className="w-2 h-2 rounded-full bg-amber-400" title="Modifications non enregistrées" />
              )}
            </button>
          );
        })}
      </div>

      {/* ============================ TAB 1: USERS ============================ */}
      {tab === 'users' && (
        <div className="space-y-4">
          {isSeatsFull && (
            <div className="bg-amber-500/10 border border-amber-500/35 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-400 shrink-0" />
                <span>
                  Quota de la licence <strong>{license.planName}</strong> atteint ({activeUsersCount}/{license.maxUsers} utilisateurs actifs). Pour ajouter ou réactiver un compte, augmentez le quota dans <strong>Licence &amp; Accès</strong> ou suspendez un compte inactif.
                </span>
              </div>
            </div>
          )}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#0c1222] border border-slate-800 rounded-2xl p-3.5">
            <div className="flex flex-col sm:flex-row flex-1 items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1 max-w-md">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Rechercher par nom, @identifiant, email ou site..."
                  className="w-full min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <select
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value)}
                aria-label="Filtrer par rôle"
                className="min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none cursor-pointer"
              >
                <option value="ALL">Tous les rôles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>

              <select
                value={userStatusFilter}
                onChange={(e) => setUserStatusFilter(e.target.value as any)}
                aria-label="Filtrer par statut"
                className="min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none cursor-pointer"
              >
                <option value="ALL">Tous les statuts</option>
                <option value="ACTIVE">Actifs uniquement</option>
                <option value="SUSPENDED">Suspendus uniquement</option>
              </select>
            </div>

            {canManageAccess && (
              <button
                type="button"
                onClick={openCreateUser}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-md shadow-blue-600/20"
              >
                <Plus size={15} />
                <span>Nouvel Utilisateur</span>
              </button>
            )}
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-2.5">
            {filteredUsers.map((u) => {
              const role = roleById.get(u.roleId);
              const colorMeta = ROLE_COLORS[role?.color || 'slate'];
              return (
                <div
                  key={u.id}
                  className="bg-[#0c1222] border border-slate-800 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-white truncate">{u.fullName}</div>
                      <div className="font-mono text-[11px] text-blue-400">@{u.username}</div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">{u.email}</div>
                    </div>
                    <button
                      type="button"
                      disabled={u.username === 'admin' || !canManageAccess}
                      onClick={async () => {
                        try {
                          await toggleUserActive(u.id);
                          showToast(
                            u.active ? `Compte @${u.username} suspendu.` : `Compte @${u.username} réactivé.`,
                            'info'
                          );
                        } catch (err: any) {
                          showToast(err?.message || 'Action impossible.', 'error');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer disabled:opacity-60 ${
                        u.active
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {u.active ? 'Actif' : 'Suspendu'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${colorMeta.badgeClass}`}>
                      {role?.name || u.roleId}
                    </span>
                    <span className="text-[11px] text-slate-400 truncate">{u.siteName}</span>
                  </div>

                  {canManageAccess && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditUser(u)}
                        className="flex-1 min-h-[36px] bg-blue-600/15 text-blue-300 border border-blue-500/30 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 size={13} /> Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPwdModalUser(u);
                          setNewPassword('');
                          setShowResetPwd(false);
                        }}
                        className="min-w-[40px] min-h-[36px] bg-amber-600/15 text-amber-300 border border-amber-500/30 rounded-xl flex items-center justify-center cursor-pointer"
                        title="Réinitialiser mot de passe"
                      >
                        <KeyRound size={14} />
                      </button>
                      {u.username !== 'admin' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="min-w-[40px] min-h-[36px] bg-rose-600/15 text-rose-300 border border-rose-500/30 rounded-xl flex items-center justify-center cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block bg-[#0c1222] border border-slate-800 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#080d1a] text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                    <th className="py-3 px-4">Utilisateur</th>
                    <th className="py-3 px-4">Contact &amp; Site</th>
                    <th className="py-3 px-4">Rôle Attribué</th>
                    <th className="py-3 px-4 text-center">Mot de Passe</th>
                    <th className="py-3 px-4 text-center">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredUsers.map((u) => {
                    const role = roleById.get(u.roleId);
                    const colorMeta = ROLE_COLORS[role?.color || 'slate'];
                    return (
                      <tr key={u.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 font-bold text-xs flex items-center justify-center uppercase shrink-0">
                              {u.username.slice(0, 2)}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate">{u.fullName}</div>
                              <div className="font-mono text-[11px] text-blue-400">@{u.username}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-200 truncate">{u.siteName}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {u.email}
                            {u.phone ? ` · ${u.phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {canManageAccess && u.username !== 'admin' ? (
                            <select
                              value={u.roleId}
                              onChange={async (e) => {
                                try {
                                  await assignUserRole(u.id, e.target.value);
                                  showToast(
                                    `Rôle mis à jour pour @${u.username}.`,
                                    'success'
                                  );
                                } catch (err: any) {
                                  showToast(err?.message || 'Erreur.', 'error');
                                }
                              }}
                              aria-label={`Rôle de ${u.username}`}
                              className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border bg-[#080d1a] focus:outline-none cursor-pointer ${colorMeta.borderClass} text-white`}
                            >
                              {roles.map((r) => (
                                <option key={r.id} value={r.id} className="bg-slate-900 text-white">
                                  {r.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full border ${colorMeta.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${colorMeta.dotClass}`} />
                              {role?.name || u.roleId}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              u.hasPassword
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {u.hasPassword ? 'Configuré' : 'À définir'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            disabled={u.username === 'admin' || !canManageAccess}
                            onClick={async () => {
                              try {
                                await toggleUserActive(u.id);
                                showToast(
                                  u.active
                                    ? `Compte @${u.username} suspendu.`
                                    : `Compte @${u.username} réactivé.`,
                                  'info'
                                );
                              } catch (err: any) {
                                showToast(err?.message || 'Action impossible.', 'error');
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer disabled:opacity-70 ${
                              u.active
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {u.active ? <UserCheck size={11} /> : <UserX size={11} />}
                            {u.active ? 'Actif' : 'Suspendu'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canManageAccess && (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setPwdModalUser(u);
                                  setNewPassword('');
                                  setShowResetPwd(false);
                                }}
                                title="Définir / Réinitialiser mot de passe"
                                className="p-1.5 rounded-lg bg-amber-600/15 text-amber-300 border border-amber-500/30 hover:bg-amber-600 hover:text-white transition-colors cursor-pointer"
                              >
                                <KeyRound size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                title="Modifier utilisateur"
                                className="p-1.5 rounded-lg bg-blue-600/15 text-blue-300 border border-blue-500/30 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                              >
                                <Edit3 size={13} />
                              </button>
                              {u.username !== 'admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  title="Supprimer utilisateur"
                                  className="p-1.5 rounded-lg bg-rose-600/15 text-rose-300 border border-rose-500/30 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 text-xs">
                        Aucun utilisateur ne correspond à votre recherche.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================ TAB 2: ROLES ============================ */}
      {tab === 'roles' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0c1222] border border-slate-800 rounded-2xl p-4">
            <div>
              <h2 className="text-sm font-bold text-white">Rôles &amp; Profils Métiers ERP</h2>
              <p className="text-xs text-slate-400">
                Créez des rôles sur mesure (ex: Caissier Nuit, Auditeur Externe, Responsable Dépôt) puis configurez leurs droits dans la matrice.
              </p>
            </div>
            {canManageAccess && (
              <button
                type="button"
                onClick={openCreateRole}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-md shadow-blue-600/20"
              >
                <Plus size={15} />
                <span>Nouveau Rôle</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {roles.map((r) => {
              const colorMeta = ROLE_COLORS[r.color || 'blue'];
              const { granted, total } = countGrantedPermissions(r);
              const pct = total > 0 ? Math.round((granted / total) * 100) : 0;
              const memberCount = userCountsByRole.get(r.id) || 0;
              const isSimulated = simulatedRoleId === r.id;

              return (
                <div
                  key={r.id}
                  className={`bg-[#0c1222] border rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all ${
                    isSimulated ? 'border-amber-500/70 ring-1 ring-amber-500/30' : 'border-slate-800'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${colorMeta.dotClass}`} />
                          <h3 className="font-extrabold text-sm text-white truncate">{r.name}</h3>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${colorMeta.badgeClass}`}>
                            {r.isProtected
                              ? 'Système · Verrouillé'
                              : r.isSystem
                              ? 'Rôle Standard'
                              : 'Personnalisé'}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            Remise max : {r.maxDiscountPercent}%
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-lg font-extrabold text-white tabular-nums">{memberCount}</div>
                        <div className="text-[10px] text-slate-400">utilisateur(s)</div>
                      </div>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed min-h-[34px]">
                      {r.description || 'Aucune description définie.'}
                    </p>

                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Niveau d&apos;accès accordé</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {granted}/{total} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${colorMeta.dotClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRoleId(r.id);
                        setMatrixMode('detail');
                        setTab('matrix');
                      }}
                      className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <KeyRound size={13} />
                      <span>Configurer les accès</span>
                    </button>

                    {canSwitchRoles && !r.isProtected && (
                      <button
                        type="button"
                        onClick={() => {
                          setSimulatedRole(isSimulated ? null : r.id);
                          showToast(
                            isSimulated
                              ? 'Retour à votre session Super Admin.'
                              : `Aperçu activé : vous visualisez l’ERP en tant que « ${r.name} ».`,
                            'info'
                          );
                        }}
                        title="Prévisualiser l'ERP avec ce rôle"
                        className={`min-w-[36px] min-h-[36px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center cursor-pointer transition-colors ${
                          isSimulated
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                        }`}
                      >
                        <Eye size={14} />
                      </button>
                    )}

                    {canManageAccess && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditRole(r)}
                          title="Modifier les informations du rôle"
                          className="min-w-[36px] min-h-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center cursor-pointer"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const dup = await duplicateRole(r.id);
                              showToast(`Rôle dupliqué : « ${dup.name} ».`, 'success');
                            } catch (err: any) {
                              showToast(err?.message || 'Erreur.', 'error');
                            }
                          }}
                          title="Dupliquer ce rôle"
                          className="min-w-[36px] min-h-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center cursor-pointer"
                        >
                          <Copy size={13} />
                        </button>
                        {!r.isProtected && (
                          <button
                            type="button"
                            onClick={() => handleDeleteRole(r)}
                            title="Supprimer ce rôle"
                            className="min-w-[36px] min-h-[36px] rounded-xl bg-rose-500/10 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ============================ TAB 3: MATRIX ============================ */}
      {tab === 'matrix' && (
        <div className="space-y-4">
          {/* Top toolbar */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-[#0c1222] border border-slate-800 rounded-2xl p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex bg-[#080d1a] border border-slate-800 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setMatrixMode('detail')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                    matrixMode === 'detail' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid size={13} /> Par rôle (détaillé)
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixMode('compare')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                    matrixMode === 'compare' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <TableIcon size={13} /> Comparatif global
                </button>
              </div>

              {matrixMode === 'detail' && (
                <select
                  value={selectedRoleId}
                  onChange={async (e) => {
                    const nextId = e.target.value;
                    if (matrixDirty) {
                      const ok = await confirmAction({
                        title: 'Changements non enregistrés',
                        message: 'Changer de rôle sans enregistrer annulera vos modifications en cours.',
                        confirmLabel: 'Ignorer et changer',
                        danger: false,
                      });
                      if (!ok) return;
                    }
                    setSelectedRoleId(nextId);
                  }}
                  aria-label="Sélectionner le rôle à configurer"
                  className="min-h-[38px] bg-[#080d1a] border border-blue-500/40 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none cursor-pointer"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id} className="bg-slate-900">
                      {r.name} ({userCountsByRole.get(r.id) || 0} util.)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {matrixMode === 'detail' && selectedRole && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono text-slate-300 px-2.5 py-1.5 rounded-lg bg-[#080d1a] border border-slate-800">
                  Accordés :{' '}
                  <strong className="text-emerald-400">
                    {draftGrantedStats.granted}/{draftGrantedStats.total}
                  </strong>
                </span>

                {canManageAccess && !selectedRole.isProtected && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPermissions(createFullPermissions());
                        setMatrixDirty(true);
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold cursor-pointer"
                    >
                      Tout accorder
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPermissions(createReadOnlyPermissions());
                        setMatrixDirty(true);
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[11px] font-bold cursor-pointer"
                    >
                      Lecture seule
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPermissions(createEmptyPermissions());
                        setMatrixDirty(true);
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[11px] font-bold cursor-pointer"
                    >
                      Tout révoquer
                    </button>
                    <button
                      type="button"
                      disabled={!matrixDirty || saving}
                      onClick={handleSaveMatrix}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shadow-md shadow-blue-600/20"
                    >
                      <Save size={14} />
                      <span>{saving ? 'Enregistrement...' : 'Enregistrer les accès'}</span>
                    </button>
                  </>
                )}

                {canManageAccess && (
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    title="Restaurer les droits BPD par défaut"
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span className="hidden sm:inline">Défauts</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {matrixMode === 'detail' && selectedRole && (
            <>
              {selectedRole.isProtected && (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2.5">
                  <Lock size={16} className="text-amber-400 shrink-0" />
                  <span>
                    Le rôle <strong>{selectedRole.name}</strong> est protégé par le système : il conserve tous les droits afin d&apos;éviter tout verrouillage accidentel de l&apos;administration.
                  </span>
                </div>
              )}

              {matrixDirty && (
                <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/30 text-blue-200 text-xs flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-amber-400 shrink-0" />
                    Vous avez des modifications non enregistrées pour <strong>{selectedRole.name}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveMatrix}
                    disabled={saving}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Enregistrer maintenant
                  </button>
                </div>
              )}

              <div className="space-y-4">
                {CATEGORIES.map((cat) => {
                  const items = RBAC_RESOURCES.filter((r) => r.category === cat);
                  if (items.length === 0) return null;

                  return (
                    <div
                      key={cat}
                      className="bg-[#0c1222] border border-slate-800 rounded-2xl overflow-hidden"
                    >
                      <div className="px-4 py-3 bg-[#080d1a] border-b border-slate-800 flex items-center justify-between">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                          {cat}
                        </h3>
                        <span className="text-[11px] text-slate-500">{items.length} module(s)</span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-800/70 text-[10px] uppercase text-slate-400">
                              <th className="py-2.5 px-4 min-w-[230px]">Module / Ressource</th>
                              {RBAC_ACTIONS.map((a) => (
                                <th key={a.id} className="py-2.5 px-2 text-center w-[78px]" title={a.description}>
                                  {a.shortLabel}
                                </th>
                              ))}
                              <th className="py-2.5 px-3 text-right w-[135px]">Raccourcis</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {items.map((res) => {
                              const currentList = selectedRole.isProtected
                                ? res.actions
                                : draftPermissions[res.id] || [];
                              const lockedRow = Boolean(selectedRole.isProtected) || !canManageAccess;

                              return (
                                <tr key={res.id} className="hover:bg-slate-800/25 transition-colors">
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-white">{res.label}</span>
                                      {res.sensitive && (
                                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                                          Sensible
                                        </span>
                                      )}
                                      {res.shortcut && (
                                        <span className="text-[9px] font-mono px-1 rounded bg-slate-800 text-slate-400">
                                          {res.shortcut}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-0.5">
                                      {res.description}
                                    </div>
                                  </td>

                                  {RBAC_ACTIONS.map((act) => {
                                    const supported = res.actions.includes(act.id);
                                    const checked = supported && currentList.includes(act.id);
                                    return (
                                      <td key={act.id} className="py-3 px-2 text-center">
                                        {supported ? (
                                          <button
                                            type="button"
                                            disabled={lockedRow}
                                            onClick={() => toggleAction(res.id, act.id)}
                                            aria-label={`${act.label} sur ${res.label}`}
                                            className={`mx-auto w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer disabled:cursor-not-allowed ${
                                              checked
                                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                                                : 'bg-[#080d1a] text-slate-600 border border-slate-800 hover:border-slate-600'
                                            }`}
                                          >
                                            {checked ? (
                                              <CheckSquare size={16} />
                                            ) : (
                                              <Square size={16} />
                                            )}
                                          </button>
                                        ) : (
                                          <span className="text-slate-700 text-xs">—</span>
                                        )}
                                      </td>
                                    );
                                  })}

                                  <td className="py-3 px-3 text-right whitespace-nowrap">
                                    {!lockedRow ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => setResourcePreset(res.id, 'all')}
                                          className="text-[10px] font-bold px-1.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/20 cursor-pointer"
                                        >
                                          Tout
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setResourcePreset(res.id, 'view')}
                                          className="text-[10px] font-bold px-1.5 py-1 rounded bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/20 cursor-pointer"
                                        >
                                          Voir
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setResourcePreset(res.id, 'none')}
                                          className="text-[10px] font-bold px-1.5 py-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-700 cursor-pointer"
                                        >
                                          Aucun
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[10px] text-slate-500">Verrouillé</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Compare All Roles Matrix */}
          {matrixMode === 'compare' && (
            <div className="bg-[#0c1222] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-[#080d1a] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white">Vue Comparée de Tous les Rôles</span>
                <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded bg-emerald-500/40 border border-emerald-500" /> Complet
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded bg-blue-500/40 border border-blue-500" /> Partiel
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded bg-amber-500/30 border border-amber-500" /> Lecture
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded bg-slate-800 border border-slate-700" /> Bloqué
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-[#080d1a] text-[10px] uppercase text-slate-400">
                      <th className="py-3 px-4 min-w-[200px] sticky left-0 bg-[#080d1a] z-10">
                        Module ERP
                      </th>
                      {roles.map((r) => (
                        <th key={r.id} className="py-3 px-2.5 text-center min-w-[115px]">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRoleId(r.id);
                              setMatrixMode('detail');
                            }}
                            className="font-bold text-white hover:text-blue-400 cursor-pointer"
                            title="Cliquer pour éditer les droits de ce rôle"
                          >
                            {r.name}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {RBAC_RESOURCES.map((res) => (
                      <tr key={res.id} className="hover:bg-slate-800/20">
                        <td className="py-2.5 px-4 font-semibold text-white sticky left-0 bg-[#0c1222] z-10">
                          {res.label}
                        </td>
                        {roles.map((r) => {
                          const list = r.isProtected
                            ? res.actions
                            : (r.permissions?.[res.id] || []).filter((a) =>
                                res.actions.includes(a)
                              );
                          const isFull = list.length === res.actions.length;
                          const isReadOnly = list.length === 1 && list[0] === 'view';
                          const isNone = list.length === 0;

                          return (
                            <td key={r.id} className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRoleId(r.id);
                                  setMatrixMode('detail');
                                }}
                                className={`w-full px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-all hover:opacity-90 ${
                                  isFull
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                    : isNone
                                    ? 'bg-slate-900 text-slate-600 border-slate-800'
                                    : isReadOnly
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                    : 'bg-blue-500/15 text-blue-300 border-blue-500/35'
                                }`}
                              >
                                {isFull
                                  ? 'Complet'
                                  : isNone
                                  ? 'Bloqué'
                                  : isReadOnly
                                  ? 'Lecture'
                                  : `${list.length}/${res.actions.length}`}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============================ TAB: DATA DELEGATIONS ============================ */}
      {tab === 'delegations' && <DataDelegationTab />}

      {/* ============================ TAB 4: AUDIT ============================ */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 bg-[#0c1222] border border-slate-800 rounded-2xl p-3.5">
            <div className="relative flex-1 max-w-md">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Rechercher une action, un rôle ou un utilisateur..."
                className="w-full min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <select
              value={auditCategoryFilter}
              onChange={(e) => setAuditCategoryFilter(e.target.value)}
              className="min-h-[38px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
            >
              <option value="ALL">Toutes les catégories</option>
              <option value="USER">Utilisateurs</option>
              <option value="ROLE">Rôles</option>
              <option value="PERMISSION">Permissions / Accès</option>
              <option value="SECURITY">Sécurité / Mots de passe</option>
            </select>
          </div>

          <div className="bg-[#0c1222] border border-slate-800 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#080d1a] text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                    <th className="py-3 px-4">Date &amp; Heure</th>
                    <th className="py-3 px-4">Auteur</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Cible</th>
                    <th className="py-3 px-4">Détails</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredAudit.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-800/25">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3 px-4 font-semibold text-white whitespace-nowrap">{ev.actor}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            ev.category === 'SECURITY'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : ev.category === 'PERMISSION'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : ev.category === 'ROLE'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                          }`}
                        >
                          {ev.category}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-200">{ev.action}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-blue-300">{ev.target}</td>
                      <td className="py-3 px-4 text-slate-400">{ev.details || '—'}</td>
                    </tr>
                  ))}
                  {filteredAudit.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 text-xs">
                        Aucune opération enregistrée pour ce filtre.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CREATE / EDIT USER ==================== */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4">
          <form
            onSubmit={handleSaveUser}
            className="bg-[#0c1222] border border-slate-800 rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <Users size={19} className="text-blue-400" />
                <h3 className="font-bold text-sm text-white">
                  {editingUserId ? 'Modifier le Compte Utilisateur' : 'Créer un Compte Utilisateur'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Identifiant de connexion *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={editingUserId !== null && userForm.username === 'admin'}
                    value={userForm.username}
                    onChange={(e) => setUserForm({ ...userForm, username: e.target.value.toLowerCase() })}
                    placeholder="ex: marie.caisse"
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 font-mono text-white disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Nom complet *
                  </label>
                  <input
                    type="text"
                    required
                    value={userForm.fullName}
                    onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
                    placeholder="Marie Kabwe"
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Email</label>
                  <input
                    type="email"
                    value={userForm.email}
                    onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                    placeholder="marie@shekinah-pharma.cd"
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Téléphone</label>
                  <input
                    type="text"
                    value={userForm.phone}
                    onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
                    placeholder="+243 81..."
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Rôle attribué *</label>
                  <select
                    disabled={userForm.username === 'admin'}
                    value={userForm.roleId}
                    onChange={(e) => {
                      const nextRole = roleById.get(e.target.value);
                      setUserForm({
                        ...userForm,
                        roleId: e.target.value,
                        maxDiscountPercent: nextRole?.maxDiscountPercent ?? userForm.maxDiscountPercent,
                      });
                    }}
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white disabled:opacity-60"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Site d&apos;affectation</label>
                  <select
                    value={userForm.siteId}
                    onChange={(e) => {
                      const s = sites.find((item) => item.id === e.target.value);
                      setUserForm({
                        ...userForm,
                        siteId: e.target.value,
                        siteName: s?.name || userForm.siteName,
                      });
                    }}
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Plafond remise POS (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={userForm.maxDiscountPercent}
                    onChange={(e) =>
                      setUserForm({
                        ...userForm,
                        maxDiscountPercent: Math.max(0, Math.min(100, Number(e.target.value || 0))),
                      })
                    }
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 font-mono text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Statut du compte</label>
                  <select
                    disabled={userForm.username === 'admin'}
                    value={userForm.active ? 'active' : 'suspended'}
                    onChange={(e) => setUserForm({ ...userForm, active: e.target.value === 'active' })}
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white disabled:opacity-60"
                  >
                    <option value="active">Actif (connexion autorisée)</option>
                    <option value="suspended">Suspendu (connexion bloquée)</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-300">
                    Mot de passe {editingUserId ? '(laisser vide pour conserver)' : '(min. 4 car.)'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateRandomPassword(10);
                      setUserForm({ ...userForm, password: generated });
                      setShowUserPassword(true);
                    }}
                    className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles size={12} /> Générer un mot de passe fort
                  </button>
                </div>
                <div className="relative flex items-center">
                  <input
                    type={showUserPassword ? 'text' : 'password'}
                    value={userForm.password}
                    onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                    placeholder="Chiffré côté serveur (scrypt)"
                    autoComplete="new-password"
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl pl-3 pr-10 py-2 font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowUserPassword((p) => !p)}
                    aria-label="Afficher ou masquer le mot de passe"
                    className="absolute right-2.5 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showUserPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Notes internes</label>
                <input
                  type="text"
                  value={userForm.notes}
                  onChange={(e) => setUserForm({ ...userForm, notes: e.target.value })}
                  placeholder="ex: Équipe du soir, Caisse N°2..."
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 px-5 py-3.5 border-t border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check size={15} />
                <span>{saving ? 'Enregistrement...' : editingUserId ? 'Mettre à jour' : 'Créer le compte'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: RESET PASSWORD ==================== */}
      {pwdModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmPasswordReset}
            className="bg-[#0c1222] border border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound size={18} className="text-amber-400" />
                <h3 className="font-bold text-sm text-white">
                  Mot de passe pour @{pwdModalUser.username}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPwdModalUser(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-300">Nouveau mot de passe</label>
                <button
                  type="button"
                  onClick={() => {
                    setNewPassword(generateRandomPassword(10));
                    setShowResetPwd(true);
                  }}
                  className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles size={12} /> Générer
                </button>
              </div>
              <div className="relative flex items-center">
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  required
                  minLength={4}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 4 caractères"
                  autoComplete="new-password"
                  className="w-full min-h-[42px] bg-[#080d1a] border border-slate-700 rounded-xl pl-3 pr-10 py-2 font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPwd((p) => !p)}
                  className="absolute right-3 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showResetPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Le mot de passe est chiffré côté serveur (<span className="font-mono">scrypt</span>). Notez-le avant d&apos;enregistrer.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPwdModalUser(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: CREATE / EDIT ROLE ==================== */}
      {roleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveRole}
            className="bg-[#0c1222] border border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield size={18} className="text-blue-400" />
                <h3 className="font-bold text-sm text-white">
                  {editingRoleId ? 'Modifier le Rôle' : 'Créer un Nouveau Rôle'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Nom du rôle *</label>
                <input
                  type="text"
                  required
                  value={roleForm.name}
                  onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                  placeholder="ex: Responsable Caisse Nuit"
                  className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  placeholder="Précisez les responsabilités et le périmètre de ce rôle..."
                  className="w-full bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Couleur du badge</label>
                  <select
                    value={roleForm.color}
                    onChange={(e) =>
                      setRoleForm({ ...roleForm, color: e.target.value as RoleColorKey })
                    }
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                  >
                    {Object.entries(ROLE_COLORS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Remise max (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={roleForm.maxDiscountPercent}
                    onChange={(e) =>
                      setRoleForm({
                        ...roleForm,
                        maxDiscountPercent: Math.max(0, Math.min(100, Number(e.target.value || 0))),
                      })
                    }
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              {!editingRoleId && (
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Copier les accès initiaux depuis
                  </label>
                  <select
                    value={roleForm.baseRoleId}
                    onChange={(e) => setRoleForm({ ...roleForm, baseRoleId: e.target.value })}
                    className="w-full min-h-[40px] bg-[#080d1a] border border-slate-700 rounded-xl px-3 py-2 text-white"
                  >
                    <option value="">— Aucun accès (rôle vierge) —</option>
                    {roles
                      .filter((r) => !r.isProtected)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          Modèle : {r.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {editingRoleId ? 'Mettre à jour' : 'Créer le rôle'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
