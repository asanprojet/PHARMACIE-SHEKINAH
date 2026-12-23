import type { ReportPayload } from './reportExport';

export type RbacActionId = 'view' | 'create' | 'edit' | 'delete' | 'export' | 'approve';

export type RbacResourceId =
  | 'sales'
  | 'cash_register'
  | 'inventory'
  | 'physical_inventory'
  | 'transfers'
  | 'purchases'
  | 'invoices'
  | 'credits'
  | 'payables'
  | 'patients'
  | 'narcotics'
  | 'notifications'
  | 'dashboard'
  | 'expiry'
  | 'audit'
  | 'reports'
  | 'hr'
  | 'saas_admin'
  | 'modules'
  | 'access_control'
  | 'settings';

export type RoleColorKey = 'amber' | 'blue' | 'emerald' | 'purple' | 'cyan' | 'rose' | 'slate';

export interface RbacActionMeta {
  id: RbacActionId;
  label: string;
  shortLabel: string;
  description: string;
}

export interface RbacResourceMeta {
  id: RbacResourceId;
  label: string;
  shortLabel: string;
  category:
    | 'Ventes & Finance'
    | 'Stock & Logistique'
    | 'Clinique & Conformité'
    | 'Pilotage & Données'
    | 'Administration & Réseau';
  shortcut?: string;
  description: string;
  actions: RbacActionId[];
  sensitive?: boolean;
}

export interface RbacRole {
  id: string;
  name: string;
  description: string;
  color: RoleColorKey;
  isSystem: boolean;
  isProtected?: boolean;
  maxDiscountPercent: number;
  permissions: Record<RbacResourceId, RbacActionId[]>;
  createdAt: string;
  updatedAt: string;
}

export interface RbacUserAccount {
  id: string;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  roleId: string;
  siteId: string;
  siteName: string;
  active: boolean;
  maxDiscountPercent?: number;
  notes?: string;
  hasPassword?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RbacAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: string;
  category: 'USER' | 'ROLE' | 'PERMISSION' | 'SECURITY';
  action: string;
  target: string;
  details?: string;
}

export interface DataAccessGrant {
  id: string;
  granteeType: 'user' | 'role';
  granteeId: string;
  targetType: 'user' | 'role' | 'all';
  targetId: string;
  collections: string[];
  note?: string;
  expiresAt?: string | null;
  grantedBy: string;
  grantedAt: string;
}

export interface CallerScopeIdentity {
  uid: string;
  username: string;
  displayName: string;
  email: string;
  roleId: string;
  isAdmin: boolean;
}

export interface DataScopeCollectionMeta {
  id: string;
  label: string;
  shortLabel: string;
  group: 'Ventes & Finance' | 'Clinique & Audit' | 'Logistique & RH';
}

export const DATA_SCOPE_COLLECTIONS: DataScopeCollectionMeta[] = [
  { id: 'sales', label: 'Ventes & Tickets POS', shortLabel: 'Ventes', group: 'Ventes & Finance' },
  { id: 'invoices', label: 'Factures de ventes', shortLabel: 'Factures', group: 'Ventes & Finance' },
  { id: 'credits', label: 'Crédits clients', shortLabel: 'Crédits', group: 'Ventes & Finance' },
  { id: 'cash_register', label: 'Clôtures & Rapports Z', shortLabel: 'Rapport Z', group: 'Ventes & Finance' },
  { id: 'cash_sessions', label: 'Sessions de caisse', shortLabel: 'Sessions', group: 'Ventes & Finance' },
  { id: 'cash_expenses', label: 'Dépenses de caisse', shortLabel: 'Dépenses', group: 'Ventes & Finance' },
  { id: 'patients', label: 'Dossiers patients', shortLabel: 'Patients', group: 'Clinique & Audit' },
  { id: 'prescriptions', label: 'Ordonnances', shortLabel: 'Ordonnances', group: 'Clinique & Audit' },
  { id: 'narcotics', label: 'Stupéfiants & substances', shortLabel: 'Stupéfiants', group: 'Clinique & Audit' },
  { id: 'audit', label: 'Journal d’audit & traçabilité', shortLabel: 'Audit', group: 'Clinique & Audit' },
  { id: 'audit_logs', label: 'Logs d’activité', shortLabel: 'Logs', group: 'Clinique & Audit' },
  { id: 'reports', label: 'Rapports personnalisés', shortLabel: 'Rapports', group: 'Clinique & Audit' },
  { id: 'purchases', label: 'Achats & Bons de commande', shortLabel: 'Achats', group: 'Logistique & RH' },
  { id: 'purchase_orders', label: 'Commandes fournisseurs', shortLabel: 'Commandes', group: 'Logistique & RH' },
  { id: 'payables', label: 'Dettes & Assureurs', shortLabel: 'Dettes', group: 'Logistique & RH' },
  { id: 'physical_inventory', label: 'Inventaires physiques', shortLabel: 'Inventaires', group: 'Logistique & RH' },
  { id: 'transfers', label: 'Transferts multi-sites', shortLabel: 'Transferts', group: 'Logistique & RH' },
  { id: 'notifications', label: 'Alertes & relances', shortLabel: 'Relances', group: 'Logistique & RH' },
  { id: 'hr', label: 'RH, gardes & primes', shortLabel: 'RH', group: 'Logistique & RH' },
];

const SCOPED_COLLECTION_SET = new Set<string>(DATA_SCOPE_COLLECTIONS.map((c) => c.id));

export interface RbacConfigState {
  schemaVersion: number;
  roles: RbacRole[];
  users: RbacUserAccount[];
  dataGrants: DataAccessGrant[];
  audit: RbacAuditEntry[];
  updatedAt: string;
  updatedBy: string;
}

export const RBAC_ACTIONS: RbacActionMeta[] = [
  { id: 'view', label: 'Consulter', shortLabel: 'Voir', description: 'Accéder au module et lire les données' },
  { id: 'create', label: 'Créer / Ajouter', shortLabel: 'Créer', description: 'Enregistrer de nouveaux éléments' },
  { id: 'edit', label: 'Modifier', shortLabel: 'Modif.', description: 'Éditer les fiches existantes' },
  { id: 'delete', label: 'Supprimer', shortLabel: 'Suppr.', description: 'Supprimer ou annuler des enregistrements' },
  { id: 'export', label: 'Exporter / Imprimer', shortLabel: 'Export', description: 'Imprimer ou exporter en PDF, Word, Excel' },
  { id: 'approve', label: 'Valider / Approuver', shortLabel: 'Valider', description: 'Approuver, clôturer ou autoriser une opération' },
];

export const ALL_ACTIONS: RbacActionId[] = ['view', 'create', 'edit', 'delete', 'export', 'approve'];

export const RBAC_RESOURCES: RbacResourceMeta[] = [
  {
    id: 'sales',
    label: 'Caisse Rapide (POS)',
    shortLabel: 'Caisse POS',
    category: 'Ventes & Finance',
    shortcut: 'F2',
    description: 'Encaissements comptoir, remises et annulations de tickets',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'cash_register',
    label: 'Clôture de Caisse & Trésorerie',
    shortLabel: 'Rapport Z',
    category: 'Ventes & Finance',
    shortcut: 'C1',
    description: 'Ouverture/clôture de caisse, dépenses et validation Rapport Z',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'invoices',
    label: 'Factures Ventes',
    shortLabel: 'Factures',
    category: 'Ventes & Finance',
    shortcut: 'F5',
    description: 'Consultation des tickets, duplicatas et annulations',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'credits',
    label: 'Crédits Clients',
    shortLabel: 'Crédits',
    category: 'Ventes & Finance',
    shortcut: 'F6',
    description: 'Dossiers de créances clients, assurances et règlements',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'payables',
    label: 'Dettes & Assureurs',
    shortLabel: 'Dettes',
    category: 'Ventes & Finance',
    shortcut: 'P1',
    description: 'Factures grossistes à payer et bordereaux assureurs',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'inventory',
    label: 'Stock & Articles',
    shortLabel: 'Stock',
    category: 'Stock & Logistique',
    shortcut: 'F3',
    description: 'Catalogue médicaments, prix de vente et seuils d’alerte',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'physical_inventory',
    label: 'Inventaire Physique',
    shortLabel: 'Inventaire',
    category: 'Stock & Logistique',
    shortcut: 'I1',
    description: 'Campagnes de comptage, écarts et régularisations de stock',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'transfers',
    label: 'Transferts Multi-Sites',
    shortLabel: 'Transferts',
    category: 'Stock & Logistique',
    shortcut: 'T1',
    description: 'Demandes, expéditions et réceptions entre dépôts',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'purchases',
    label: 'Achats & Fournisseurs (PUMP)',
    shortLabel: 'Achats',
    category: 'Stock & Logistique',
    shortcut: 'F4',
    description: 'Bons de commande grossistes, réceptions et recalcul PUMP',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'patients',
    label: 'Patients & Ordonnances',
    shortLabel: 'Patients',
    category: 'Clinique & Conformité',
    shortcut: 'F7',
    description: 'Dossiers médicaux, allergies, assurances et ordonnancier',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'narcotics',
    label: 'Stupéfiants & Sécurité Clinique',
    shortLabel: 'Stupéfiants',
    category: 'Clinique & Conformité',
    shortcut: 'N1',
    description: 'Registre substances contrôlées et règles d’interactions',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
    sensitive: true,
  },
  {
    id: 'expiry',
    label: 'Péremptions & Lots FEFO',
    shortLabel: 'Lots FEFO',
    category: 'Clinique & Conformité',
    shortcut: 'F9',
    description: 'Surveillance des expirations, quarantaine et retraits BPF',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'notifications',
    label: 'Alertes & Relances',
    shortLabel: 'Relances',
    category: 'Clinique & Conformité',
    shortcut: 'W1',
    description: 'Rappels WhatsApp/SMS patients et alertes direction',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'audit',
    label: 'Traçabilité (Audit BPF)',
    shortLabel: 'Audit BPF',
    category: 'Clinique & Conformité',
    shortcut: 'F10',
    description: 'Journal horodaté inaltérable des actions opérateurs',
    actions: ['view', 'export'],
    sensitive: true,
  },
  {
    id: 'dashboard',
    label: 'Tableau de Bord BI',
    shortLabel: 'Stats BI',
    category: 'Pilotage & Données',
    shortcut: 'F8',
    description: 'Indicateurs exécutifs, chiffre d’affaires et marges brutes',
    actions: ['view', 'export'],
  },
  {
    id: 'reports',
    label: 'Rapports & Imports Excel',
    shortLabel: 'Rapports',
    category: 'Pilotage & Données',
    shortcut: 'F12',
    description: 'Édition Word/Excel/PDF et importations en masse',
    actions: ['view', 'create', 'export', 'approve'],
  },
  {
    id: 'hr',
    label: 'RH, Gardes & Primes',
    shortLabel: 'RH & Gardes',
    category: 'Administration & Réseau',
    shortcut: 'R1',
    description: 'Planning des permanences et commissions vendeurs',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
  },
  {
    id: 'saas_admin',
    label: 'Back-Office SaaS & Licences',
    shortLabel: 'Licences SaaS',
    category: 'Administration & Réseau',
    shortcut: 'S1',
    description: 'Gestion des pharmacies clientes et clés d’activation',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
    sensitive: true,
  },
  {
    id: 'modules',
    label: 'Licence & Accès Organisation',
    shortLabel: 'Licence',
    category: 'Administration & Réseau',
    shortcut: 'F1',
    description: 'Gestion de la licence globale, période de validité, quota utilisateurs et accès',
    actions: ['view', 'create', 'edit', 'export', 'approve'],
    sensitive: true,
  },
  {
    id: 'access_control',
    label: 'Utilisateurs, Rôles & Accès',
    shortLabel: 'Accès RBAC',
    category: 'Administration & Réseau',
    shortcut: 'U1',
    description: 'Comptes collaborateurs, rôles et matrice des permissions',
    actions: ['view', 'create', 'edit', 'delete', 'export', 'approve'],
    sensitive: true,
  },
  {
    id: 'settings',
    label: 'Paramètres Système ERP',
    shortLabel: 'Réglages',
    category: 'Administration & Réseau',
    shortcut: 'F11',
    description: 'Taux de change, sites, imprimante et base de données',
    actions: ['view', 'edit', 'export', 'approve'],
    sensitive: true,
  },
];

export const RBAC_RESOURCE_BY_ID: Record<RbacResourceId, RbacResourceMeta> = RBAC_RESOURCES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<RbacResourceId, RbacResourceMeta>
);

export const ROLE_COLORS: Record<
  RoleColorKey,
  { label: string; badgeClass: string; dotClass: string; borderClass: string }
> = {
  amber: {
    label: 'Ambre (Direction)',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    dotClass: 'bg-amber-400',
    borderClass: 'border-amber-500/40',
  },
  blue: {
    label: 'Bleu (Clinique)',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/35',
    dotClass: 'bg-blue-400',
    borderClass: 'border-blue-500/40',
  },
  emerald: {
    label: 'Émeraude (Comptoir)',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    dotClass: 'bg-emerald-400',
    borderClass: 'border-emerald-500/40',
  },
  purple: {
    label: 'Violet (Logistique)',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/35',
    dotClass: 'bg-purple-400',
    borderClass: 'border-purple-500/40',
  },
  cyan: {
    label: 'Cyan (Finance)',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    dotClass: 'bg-cyan-400',
    borderClass: 'border-cyan-500/40',
  },
  rose: {
    label: 'Rose (Audit / Sécurité)',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    dotClass: 'bg-rose-400',
    borderClass: 'border-rose-500/40',
  },
  slate: {
    label: 'Ardoise (Standard)',
    badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-500/35',
    dotClass: 'bg-slate-400',
    borderClass: 'border-slate-500/40',
  },
};

export function createEmptyPermissions(): Record<RbacResourceId, RbacActionId[]> {
  return RBAC_RESOURCES.reduce((acc, res) => {
    acc[res.id] = [];
    return acc;
  }, {} as Record<RbacResourceId, RbacActionId[]>);
}

export function createFullPermissions(): Record<RbacResourceId, RbacActionId[]> {
  return RBAC_RESOURCES.reduce((acc, res) => {
    acc[res.id] = [...res.actions];
    return acc;
  }, {} as Record<RbacResourceId, RbacActionId[]>);
}

export function createReadOnlyPermissions(): Record<RbacResourceId, RbacActionId[]> {
  return RBAC_RESOURCES.reduce((acc, res) => {
    acc[res.id] = res.actions.includes('view') ? ['view'] : [];
    return acc;
  }, {} as Record<RbacResourceId, RbacActionId[]>);
}

export function normalizePermissionsMap(
  raw?: Partial<Record<string, RbacActionId[]>>,
  isProtected = false
): Record<RbacResourceId, RbacActionId[]> {
  if (isProtected) {
    return createFullPermissions();
  }
  const map = createEmptyPermissions();
  if (!raw || typeof raw !== 'object') return map;
  for (const res of RBAC_RESOURCES) {
    const incoming = raw[res.id];
    if (Array.isArray(incoming)) {
      const valid = incoming.filter((a): a is RbacActionId => res.actions.includes(a));
      map[res.id] = Array.from(new Set(valid));
    }
  }
  return map;
}

export function countGrantedPermissions(role: RbacRole): { granted: number; total: number } {
  let granted = 0;
  let total = 0;
  for (const res of RBAC_RESOURCES) {
    total += res.actions.length;
    const list = role.permissions?.[res.id] || [];
    granted += list.filter((a) => res.actions.includes(a)).length;
  }
  return { granted, total };
}

export function createDefaultRoles(): RbacRole[] {
  const now = new Date().toISOString();

  const pharmacistPerms = createEmptyPermissions();
  pharmacistPerms.sales = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.cash_register = ['view', 'export'];
  pharmacistPerms.invoices = ['view', 'create', 'export'];
  pharmacistPerms.credits = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.inventory = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.physical_inventory = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.transfers = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.purchases = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.patients = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.narcotics = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.expiry = ['view', 'create', 'edit', 'export', 'approve'];
  pharmacistPerms.notifications = ['view', 'create', 'edit', 'export'];
  pharmacistPerms.audit = ['view', 'export'];
  pharmacistPerms.dashboard = ['view', 'export'];
  pharmacistPerms.reports = ['view', 'create', 'export'];
  pharmacistPerms.hr = ['view'];
  pharmacistPerms.modules = ['view'];

  const cashierPerms = createEmptyPermissions();
  cashierPerms.sales = ['view', 'create', 'export'];
  cashierPerms.cash_register = ['view', 'create', 'export'];
  cashierPerms.invoices = ['view', 'create', 'export'];
  cashierPerms.credits = ['view', 'create'];
  cashierPerms.inventory = ['view'];
  cashierPerms.patients = ['view', 'create'];
  cashierPerms.notifications = ['view'];

  const stockPerms = createEmptyPermissions();
  stockPerms.inventory = ['view', 'create', 'edit', 'export'];
  stockPerms.physical_inventory = ['view', 'create', 'edit', 'export'];
  stockPerms.transfers = ['view', 'create', 'edit', 'export'];
  stockPerms.purchases = ['view', 'create', 'edit', 'export'];
  stockPerms.expiry = ['view', 'create', 'edit', 'export'];
  stockPerms.notifications = ['view', 'create'];
  stockPerms.reports = ['view', 'create', 'export'];
  stockPerms.dashboard = ['view'];

  const accountantPerms = createEmptyPermissions();
  accountantPerms.sales = ['view', 'export'];
  accountantPerms.cash_register = ['view', 'edit', 'export', 'approve'];
  accountantPerms.invoices = ['view', 'export', 'approve'];
  accountantPerms.credits = ['view', 'edit', 'export', 'approve'];
  accountantPerms.payables = ['view', 'create', 'edit', 'export', 'approve'];
  accountantPerms.purchases = ['view', 'export'];
  accountantPerms.inventory = ['view', 'export'];
  accountantPerms.dashboard = ['view', 'export'];
  accountantPerms.audit = ['view', 'export'];
  accountantPerms.reports = ['view', 'create', 'export', 'approve'];
  accountantPerms.hr = ['view', 'export', 'approve'];
  accountantPerms.modules = ['view', 'export'];

  const assistantPerms = createEmptyPermissions();
  assistantPerms.sales = ['view', 'create'];
  assistantPerms.invoices = ['view'];
  assistantPerms.inventory = ['view'];
  assistantPerms.patients = ['view', 'create', 'edit'];
  assistantPerms.expiry = ['view'];
  assistantPerms.notifications = ['view', 'create'];

  return [
    {
      id: 'super_admin',
      name: 'Super Admin / Architecte',
      description: 'Accès total non révocable à l’ensemble des modules, paramètres, licences et sécurité RBAC.',
      color: 'amber',
      isSystem: true,
      isProtected: true,
      maxDiscountPercent: 100,
      permissions: createFullPermissions(),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pharmacist',
      name: 'Pharmacien Titulaire',
      description: 'Supervision clinique, validation des ordonnances, stupéfiants, lots FEFO et stocks.',
      color: 'blue',
      isSystem: true,
      maxDiscountPercent: 20,
      permissions: pharmacistPerms,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cashier',
      name: 'Caissier Comptoir',
      description: 'Encaissement au point de vente POS, ouverture de caisse et émission des tickets.',
      color: 'emerald',
      isSystem: true,
      maxDiscountPercent: 5,
      permissions: cashierPerms,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'stock_manager',
      name: 'Gestionnaire Stock',
      description: 'Catalogue articles, approvisionnements PUMP, inventaires physiques et transferts inter-sites.',
      color: 'purple',
      isSystem: true,
      maxDiscountPercent: 0,
      permissions: stockPerms,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'accountant',
      name: 'Comptable / Auditeur',
      description: 'Clôtures Z, facturation, créances, dettes fournisseurs, bilans BI et piste d’audit.',
      color: 'cyan',
      isSystem: true,
      maxDiscountPercent: 10,
      permissions: accountantPerms,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'assistant_pharmacist',
      name: 'Préparateur / Assistant',
      description: 'Appui au comptoir, saisie des ordonnances, consultation du stock et des lots.',
      color: 'slate',
      isSystem: true,
      maxDiscountPercent: 0,
      permissions: assistantPerms,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createDefaultUsers(): RbacUserAccount[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin',
      username: 'admin',
      fullName: 'Architecte Système & Superviseur',
      email: 'admin@shekinah-pharma.cd',
      phone: '+243 81 000 0001',
      roleId: 'super_admin',
      siteId: 'site1',
      siteName: 'Pharmacie Centrale (Kinshasa)',
      active: true,
      maxDiscountPercent: 100,
      notes: 'Compte administrateur principal protégé',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'usr-pharm',
      username: 'dr.mwamba',
      fullName: 'Dr. Ilunga Mwamba',
      email: 'pharmacien.titulaire@shekinah-pharma.cd',
      phone: '+243 82 110 2233',
      roleId: 'pharmacist',
      siteId: 'site1',
      siteName: 'Pharmacie Centrale (Kinshasa)',
      active: true,
      maxDiscountPercent: 20,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'usr-cash1',
      username: 'caisse1',
      fullName: 'Aline Kabila',
      email: 'caisse.jour@shekinah-pharma.cd',
      phone: '+243 99 440 5566',
      roleId: 'cashier',
      siteId: 'site1',
      siteName: 'Pharmacie Centrale (Kinshasa)',
      active: true,
      maxDiscountPercent: 5,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'usr-stock',
      username: 'gestionnaire.stock',
      fullName: 'Marc Tshisekedi',
      email: 'logistique@shekinah-pharma.cd',
      phone: '+243 84 770 8899',
      roleId: 'stock_manager',
      siteId: 'site1',
      siteName: 'Dépôt Central Kinshasa',
      active: true,
      maxDiscountPercent: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'usr-acct',
      username: 'comptable',
      fullName: 'Claire Mutombo',
      email: 'finance@shekinah-pharma.cd',
      phone: '+243 89 330 4411',
      roleId: 'accountant',
      siteId: 'site1',
      siteName: 'Direction Financière',
      active: true,
      maxDiscountPercent: 10,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createDefaultRbacConfig(): RbacConfigState {
  const now = new Date().toISOString();
  return {
    schemaVersion: 2,
    roles: createDefaultRoles(),
    users: createDefaultUsers(),
    dataGrants: [],
    audit: [
      {
        id: `rbac-init-${Date.now()}`,
        timestamp: now,
        actor: 'Système SHEKINAH PHARMA',
        actorRole: 'super_admin',
        category: 'SECURITY',
        action: 'Initialisation RBAC',
        target: '6 rôles standards',
        details: 'Matrice de droits d’accès pharmaceutique et cloisonnement des données par compte initialisés.',
      },
    ],
    updatedAt: now,
    updatedBy: 'Système',
  };
}

export function normalizeLegacyRoleToId(roleLabelOrId?: string): string {
  const clean = String(roleLabelOrId || '').trim();
  const lower = clean.toLowerCase();
  const directMap: Record<string, string> = {
    super_admin: 'super_admin',
    owner: 'super_admin',
    admin: 'super_admin',
    'super admin': 'super_admin',
    'super admin / architecte': 'super_admin',
    pharmacist: 'pharmacist',
    senior_pharmacist: 'pharmacist',
    'pharmacien titulaire': 'pharmacist',
    cashier: 'cashier',
    'caissier comptoir': 'cashier',
    stock_manager: 'stock_manager',
    'gestionnaire stock': 'stock_manager',
    accountant: 'accountant',
    auditor: 'accountant',
    comptable: 'accountant',
    'comptable / auditeur': 'accountant',
    assistant_pharmacist: 'assistant_pharmacist',
    'préparateur / assistant': 'assistant_pharmacist',
  };
  return directMap[lower] || (clean ? clean : 'cashier');
}

export function normalizeRbacConfig(raw: any): RbacConfigState {
  const defaults = createDefaultRbacConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const incomingRoles: RbacRole[] = Array.isArray(raw.roles) ? raw.roles : [];
  const rolesMap = new Map<string, RbacRole>();

  // Ensure super_admin always exists and stays protected
  const defaultSuper = defaults.roles[0];
  rolesMap.set(defaultSuper.id, defaultSuper);

  for (const r of incomingRoles) {
    if (!r || typeof r !== 'object' || !r.id) continue;
    const id = String(r.id).trim();
    if (!id) continue;
    const isProtected = id === 'super_admin' || Boolean(r.isProtected);
    rolesMap.set(id, {
      id,
      name: String(r.name || id).trim(),
      description: String(r.description || '').trim(),
      color: (ROLE_COLORS[r.color as RoleColorKey] ? r.color : 'blue') as RoleColorKey,
      isSystem: id === 'super_admin' ? true : Boolean(r.isSystem),
      isProtected,
      maxDiscountPercent: Math.max(0, Math.min(100, Number(r.maxDiscountPercent ?? (isProtected ? 100 : 0)))),
      permissions: normalizePermissionsMap(r.permissions, isProtected),
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : defaults.updatedAt,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : defaults.updatedAt,
    });
  }

  // If no custom roles existed besides super_admin, merge defaults
  if (incomingRoles.length === 0) {
    for (const dr of defaults.roles) {
      rolesMap.set(dr.id, dr);
    }
  }

  const incomingUsers: any[] = Array.isArray(raw.users) ? raw.users : defaults.users;
  const normalizedUsers: RbacUserAccount[] = incomingUsers
    .filter((u) => u && u.username)
    .map((u, idx) => {
      const username = String(u.username).trim().toLowerCase();
      const rawRoleId = u.roleId || normalizeLegacyRoleToId(u.role);
      const resolvedRoleId = rolesMap.has(rawRoleId) ? rawRoleId : 'cashier';
      return {
        id: String(u.id || `usr-${username}-${idx}`),
        username,
        fullName: String(u.fullName || u.displayName || username).trim(),
        email: String(u.email || `${username}@shekinah-pharma.cd`).trim(),
        phone: String(u.phone || '').trim(),
        roleId: username === 'admin' ? 'super_admin' : resolvedRoleId,
        siteId: String(u.siteId || 'site1').trim(),
        siteName: String(u.siteName || u.site || 'Pharmacie Centrale (Kinshasa)').trim(),
        active: username === 'admin' ? true : u.active !== false,
        maxDiscountPercent:
          typeof u.maxDiscountPercent === 'number'
            ? Math.max(0, Math.min(100, u.maxDiscountPercent))
            : undefined,
        notes: u.notes ? String(u.notes) : '',
        hasPassword: Boolean(u.hasPassword),
        lastLoginAt: typeof u.lastLoginAt === 'string' ? u.lastLoginAt : undefined,
        createdAt: typeof u.createdAt === 'string' ? u.createdAt : defaults.updatedAt,
        updatedAt: typeof u.updatedAt === 'string' ? u.updatedAt : defaults.updatedAt,
      };
    });

  // Always guarantee an active admin entry
  if (!normalizedUsers.some((u) => u.username === 'admin')) {
    normalizedUsers.unshift(defaults.users[0]);
  }

  const incomingAudit: RbacAuditEntry[] = Array.isArray(raw.audit)
    ? raw.audit.slice(0, 120)
    : defaults.audit;

  return {
    schemaVersion: 2,
    roles: Array.from(rolesMap.values()),
    users: normalizedUsers,
    dataGrants: normalizeDataGrants(raw.dataGrants),
    audit: incomingAudit,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : defaults.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'Administrateur',
  };
}

export function isScopedCollection(collectionName: string): boolean {
  const clean = String(collectionName || '').trim().toLowerCase();
  if (!clean) return false;
  if (SCOPED_COLLECTION_SET.has(clean)) return true;
  if (clean.startsWith('report') || clean.startsWith('cash_') || clean.startsWith('audit')) return true;
  return false;
}

export function normalizeDataGrants(raw: unknown): DataAccessGrant[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: DataAccessGrant[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const g = item as Record<string, any>;
    const granteeType: 'user' | 'role' = g.granteeType === 'role' ? 'role' : 'user';
    const granteeId = String(g.granteeId || '').trim().toLowerCase();
    const targetType: 'user' | 'role' | 'all' =
      g.targetType === 'all' ? 'all' : g.targetType === 'role' ? 'role' : 'user';
    const targetId =
      targetType === 'all' ? '*' : String(g.targetId || '').trim().toLowerCase();
    if (!granteeId || !targetId) continue;

    const rawCols = Array.isArray(g.collections)
      ? g.collections.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
      : ['*'];
    const collections = rawCols.length === 0 || rawCols.includes('*')
      ? ['*']
      : Array.from(new Set(rawCols));

    const id = String(g.id || `grant-${Date.now()}-${result.length}`).trim();
    if (seen.has(id)) continue;
    seen.add(id);

    result.push({
      id,
      granteeType,
      granteeId,
      targetType,
      targetId,
      collections,
      note: typeof g.note === 'string' ? g.note.trim().slice(0, 240) : '',
      expiresAt: typeof g.expiresAt === 'string' && g.expiresAt.trim() ? g.expiresAt.trim() : null,
      grantedBy: String(g.grantedBy || 'Architecte').trim(),
      grantedAt: typeof g.grantedAt === 'string' ? g.grantedAt : new Date().toISOString(),
    });
  }
  return result.slice(0, 200);
}

function getRecordIdentityValues(record: Record<string, any>): string[] {
  const fields = [
    'createdByUid',
    'ownerUid',
    'cashierUid',
    'authorUid',
    'createdByUsername',
    'cashierUsername',
    'authorUsername',
    'userId',
    'createdBy',
    'createdByName',
    'cashier',
    'cashierName',
    'operator',
    'seller',
    'requestedBy',
    'recordedBy',
    'owner',
    'author',
  ];
  const out: string[] = [];
  for (const field of fields) {
    const val = record?.[field];
    if (typeof val === 'string' && val.trim()) {
      out.push(val.trim().toLowerCase());
    }
  }
  return out;
}

export function isRecordOwnedByCaller(
  record: Record<string, any>,
  caller: CallerScopeIdentity
): boolean {
  if (!record || typeof record !== 'object') return false;
  const callerIds = [
    caller.uid,
    caller.username,
    caller.displayName,
    caller.email,
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  if (callerIds.length === 0) return false;
  const recordIds = getRecordIdentityValues(record);
  return recordIds.some((rv) => callerIds.includes(rv));
}

function resolveRecordOwnerRoleIds(
  record: Record<string, any>,
  users: RbacUserAccount[]
): string[] {
  const roleIds = new Set<string>();
  if (typeof record?.createdByRole === 'string' && record.createdByRole.trim()) {
    roleIds.add(record.createdByRole.trim().toLowerCase());
  }
  if (typeof record?.ownerRole === 'string' && record.ownerRole.trim()) {
    roleIds.add(record.ownerRole.trim().toLowerCase());
  }
  const recordIds = getRecordIdentityValues(record);
  if (recordIds.length > 0) {
    for (const u of users) {
      const userKeys = [u.id, u.username, u.fullName, u.email]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);
      if (recordIds.some((rv) => userKeys.includes(rv))) {
        roleIds.add(u.roleId.toLowerCase());
      }
    }
  }
  return Array.from(roleIds);
}

function isRecordOwnedByUserTarget(
  record: Record<string, any>,
  targetUserIdOrName: string,
  users: RbacUserAccount[]
): boolean {
  const target = targetUserIdOrName.trim().toLowerCase();
  if (!target) return false;
  const targetKeys = new Set<string>([target]);
  for (const u of users) {
    const matches =
      u.id.toLowerCase() === target ||
      u.username.toLowerCase() === target ||
      u.email.toLowerCase() === target;
    if (matches) {
      targetKeys.add(u.id.toLowerCase());
      targetKeys.add(u.username.toLowerCase());
      targetKeys.add(u.fullName.toLowerCase());
      targetKeys.add(u.email.toLowerCase());
    }
  }
  const recordIds = getRecordIdentityValues(record);
  return recordIds.some((rv) => targetKeys.has(rv));
}

export function isGrantCurrentlyActive(grant: DataAccessGrant, nowMs = Date.now()): boolean {
  if (!grant.expiresAt) return true;
  const exp = new Date(grant.expiresAt).getTime();
  if (Number.isNaN(exp)) return true;
  return exp > nowMs;
}

export function callerHasDataAccessToRecord(
  record: Record<string, any>,
  collectionName: string,
  caller: CallerScopeIdentity,
  rbac: Pick<RbacConfigState, 'users' | 'dataGrants'>
): boolean {
  if (caller.isAdmin || caller.roleId === 'super_admin' || caller.roleId === 'owner') {
    return true;
  }
  const col = String(collectionName || '').trim().toLowerCase();
  if (!isScopedCollection(col)) return true;
  if (isRecordOwnedByCaller(record, caller)) return true;

  const grants = Array.isArray(rbac.dataGrants) ? rbac.dataGrants : [];
  if (grants.length === 0) return false;

  const nowMs = Date.now();
  const callerUsername = caller.username.trim().toLowerCase();
  const callerUid = caller.uid.trim().toLowerCase();
  const callerRole = caller.roleId.trim().toLowerCase();

  for (const grant of grants) {
    if (!isGrantCurrentlyActive(grant, nowMs)) continue;

    // 1. Does grant apply to this caller?
    const granteeMatches =
      (grant.granteeType === 'user' &&
        (grant.granteeId === callerUsername || grant.granteeId === callerUid)) ||
      (grant.granteeType === 'role' && grant.granteeId === callerRole);
    if (!granteeMatches) continue;

    // 2. Does grant cover this collection / data X?
    const colMatches =
      grant.collections.includes('*') || grant.collections.includes(col);
    if (!colMatches) continue;

    // 3. Does grant cover the record owner (all / account Y / role Z)?
    if (grant.targetType === 'all') return true;
    if (
      grant.targetType === 'user' &&
      isRecordOwnedByUserTarget(record, grant.targetId, rbac.users)
    ) {
      return true;
    }
    if (grant.targetType === 'role') {
      const ownerRoles = resolveRecordOwnerRoleIds(record, rbac.users);
      if (ownerRoles.includes(grant.targetId)) return true;
    }
  }
  return false;
}

export function roleHasPermission(
  role: RbacRole | null | undefined,
  resource: RbacResourceId,
  action: RbacActionId = 'view'
): boolean {
  if (!role) return false;
  if (role.isProtected || role.id === 'super_admin') return true;
  const list = role.permissions?.[resource];
  return Array.isArray(list) && list.includes(action);
}

export function buildRbacReportPayload(
  config: RbacConfigState,
  ctx: { siteName?: string; operator?: string }
): ReportPayload {
  const roleById = new Map(config.roles.map((r) => [r.id, r]));
  return {
    fileNamePrefix: 'Matrice_RBAC_Utilisateurs_Roles',
    title: 'Rapport Sécurité — Utilisateurs, Rôles & Matrice des Accès (RBAC)',
    subtitle: 'SHEKINAH PHARMA ERP · Conformité BPD & Contrôle des Accès',
    siteName: ctx.siteName || 'Pharmacie Centrale',
    operator: ctx.operator || 'Super Admin',
    periodLabel: `Généré le ${new Date().toLocaleDateString('fr-FR')}`,
    orientation: 'landscape',
    summary: [
      { label: 'Total Utilisateurs', value: String(config.users.length) },
      { label: 'Comptes Actifs', value: String(config.users.filter((u) => u.active).length) },
      { label: 'Rôles Configurés', value: String(config.roles.length) },
      { label: 'Modules Protégés', value: String(RBAC_RESOURCES.length) },
    ],
    sections: [
      {
        title: 'Annuaire des Utilisateurs & Affectations',
        columns: [
          { key: 'username', header: 'Identifiant' },
          { key: 'fullName', header: 'Nom Complet' },
          { key: 'roleName', header: 'Rôle Assigné' },
          { key: 'siteName', header: 'Site' },
          { key: 'email', header: 'Email' },
          { key: 'status', header: 'Statut', align: 'center' },
          { key: 'password', header: 'Mot de Passe', align: 'center' },
        ],
        rows: config.users.map((u) => ({
          username: `@${u.username}`,
          fullName: u.fullName,
          roleName: roleById.get(u.roleId)?.name || u.roleId,
          siteName: u.siteName,
          email: u.email,
          status: u.active ? 'Actif' : 'Suspendu',
          password: u.hasPassword ? 'Configuré' : 'À définir',
        })),
      },
      {
        title: 'Matrice des Permissions par Rôle',
        columns: [
          { key: 'roleName', header: 'Rôle' },
          { key: 'category', header: 'Catégorie' },
          { key: 'resource', header: 'Module / Ressource' },
          { key: 'actions', header: 'Droits Accordés' },
        ],
        rows: config.roles.flatMap((role) =>
          RBAC_RESOURCES.map((res) => {
            const granted = role.isProtected
              ? res.actions
              : (role.permissions?.[res.id] || []).filter((a) => res.actions.includes(a));
            return {
              roleName: role.name,
              category: res.category,
              resource: res.label,
              actions:
                granted.length === 0
                  ? 'Aucun accès'
                  : granted
                      .map((a) => RBAC_ACTIONS.find((m) => m.id === a)?.shortLabel || a)
                      .join(', '),
            };
          })
        ),
      },
      {
        title: 'Journal des Modifications RBAC (Dernières opérations)',
        columns: [
          { key: 'date', header: 'Date & Heure' },
          { key: 'actor', header: 'Opérateur' },
          { key: 'category', header: 'Type' },
          { key: 'action', header: 'Action' },
          { key: 'target', header: 'Cible' },
          { key: 'details', header: 'Détails' },
        ],
        rows: config.audit.slice(0, 50).map((ev) => ({
          date: new Date(ev.timestamp).toLocaleString('fr-FR'),
          actor: ev.actor,
          category: ev.category,
          action: ev.action,
          target: ev.target,
          details: ev.details || '—',
        })),
      },
    ],
  };
}
