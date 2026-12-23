import type { ReportPayload } from './reportExport';

export type ErpModuleId =
  | 'pos_sales'
  | 'inventory_stock'
  | 'procurement_pump'
  | 'invoices_billing'
  | 'credits_insurance'
  | 'patients_rx'
  | 'dashboard_bi'
  | 'expiry_fefo'
  | 'audit_bpf'
  | 'reports_excel'
  | 'cash_register'
  | 'inter_site_transfers'
  | 'physical_inventory'
  | 'supplier_payables'
  | 'narcotics_safety'
  | 'alerts_notifications'
  | 'hr_schedules'
  | 'saas_admin';

export type ModuleCategory =
  | 'Ventes & Finance'
  | 'Stock & Logistique'
  | 'Clinique & Conformité'
  | 'Pilotage & Données'
  | 'Administration & Réseau';

export type LicenseStatus = 'active' | 'trial' | 'expired' | 'suspended';
export type IssuedLicenseStatus = 'ACTIVE' | 'UTILISEE' | 'REVOQUEE' | 'EXPIREE';

export interface ModuleCatalogEntry {
  id: ErpModuleId;
  tabId: string;
  shortcut: string;
  name: string;
  shortName: string;
  category: ModuleCategory;
  tagline: string;
  description: string;
  features: string[];
  recommended?: boolean;
}

export interface LicenseHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  details: string;
}

export const LIFETIME_VALID_UNTIL = '2099-12-31T23:59:59.000Z';

export interface OrganizationLicenseRecord {
  licenseKey: string;
  organizationName: string;
  planName: string;
  status: LicenseStatus;
  validFrom: string;
  validUntil: string;
  isLifetime?: boolean;
  maxUsers: number;
  maxSites: number;
  allowedModules: ErpModuleId[];
  priceUSD: number;
  billingRef?: string;
  contactEmail?: string;
  contactPhone?: string;
  notes?: string;
  issuedAt: string;
  issuedBy: string;
  updatedAt: string;
  updatedBy: string;
  history: LicenseHistoryEntry[];
}

export interface IssuedLicenseRecord {
  id: string;
  licenseKey: string;
  organizationName: string;
  city: string;
  contactName: string;
  contactPhone: string;
  planName: string;
  allowedModules: ErpModuleId[];
  maxUsers: number;
  maxSites: number;
  validFrom: string;
  validUntil: string;
  isLifetime?: boolean;
  priceUSD: number;
  status: IssuedLicenseStatus;
  notes?: string;
  createdAt: string;
  createdBy: string;
  activatedAt?: string;
  activatedBy?: string;
}

export interface ErpLicenseState {
  schemaVersion: number;
  currentLicense: OrganizationLicenseRecord;
  issuedLicenses: IssuedLicenseRecord[];
  updatedAt: string;
}

export interface LicensePreset {
  id: string;
  name: string;
  description: string;
  maxUsers: number;
  maxSites: number;
  defaultDurationDays: number;
  isLifetime?: boolean;
  suggestedPriceUSD: number;
  modules: ErpModuleId[];
}

export const MODULE_CATEGORIES: ModuleCategory[] = [
  'Ventes & Finance',
  'Stock & Logistique',
  'Clinique & Conformité',
  'Pilotage & Données',
  'Administration & Réseau',
];

export const MODULES_CATALOG: ModuleCatalogEntry[] = [
  {
    id: 'pos_sales',
    tabId: 'sales',
    shortcut: 'F2',
    name: 'Caisse & Point de Vente (POS)',
    shortName: 'Caisse POS',
    category: 'Ventes & Finance',
    tagline: 'Encaissement rapide multi-devises & Mobile Money',
    description:
      'Comptoir de vente haute vitesse avec lecture code-barres, double affichage USD/CDF, contrôle allergies patient, paiements Mobile Money et tickets 80mm.',
    features: [
      'Encaissement multi-devises USD & Franc Congolais',
      'Paiements M-Pesa, Airtel Money, Orange Money & Espèces',
      'Alerte allergies patient & sélection dossier client en direct',
      'Impression automatique de tickets thermiques & QR code',
    ],
    recommended: true,
  },
  {
    id: 'cash_register',
    tabId: 'cash_register',
    shortcut: 'C1',
    name: 'Clôture de Caisse & Trésorerie (Rapport Z)',
    shortName: 'Clôture & Trésorerie',
    category: 'Ventes & Finance',
    tagline: 'Sessions de caisse, écarts de comptage & petite caisse',
    description:
      'Ouverture et clôture de caisse par caissier avec fond initial USD/CDF, rapprochement Mobile Money, calcul des écarts et suivi des dépenses courantes.',
    features: [
      'Ouverture / Clôture de session avec fond de caisse USD & CDF',
      'Calcul automatique des écarts (théorique vs compté)',
      'Journal de petite caisse & dépenses opérationnelles',
      'Rapport Z officiel imprimable & exportable PDF/Word/Excel',
    ],
    recommended: true,
  },
  {
    id: 'inventory_stock',
    tabId: 'inventory',
    shortcut: 'F3',
    name: 'Stock & Catalogue Médicaments',
    shortName: 'Stock & Articles',
    category: 'Stock & Logistique',
    tagline: 'Référentiel pharmaceutique complet & seuils d’alerte',
    description:
      'Gestion centralisée des spécialités DCI, codes CIP-13, prix d’achat/vente, seuils de rupture et fiches articles en temps réel.',
    features: [
      'Catalogue illimité de médicaments & parapharmacie',
      'Alertes automatiques de rupture & stock minimum',
      'Ajustements rapides de tarifs & fiches produits',
      'Synchronisation directe avec les lots et la caisse',
    ],
    recommended: true,
  },
  {
    id: 'physical_inventory',
    tabId: 'physical_inventory',
    shortcut: 'I1',
    name: 'Inventaire Physique & Régularisation',
    shortName: 'Inventaire Physique',
    category: 'Stock & Logistique',
    tagline: 'Comptage tournant au scanner, écarts, casse & avaries',
    description:
      'Campagnes d’inventaire physique par catégorie avec comptage au scanner, calcul des écarts valorisés au PUMP et régularisation validée.',
    features: [
      'Campagnes d’inventaire par rayon ou catégorie',
      'Comparatif instantané Stock Théorique vs Compté',
      'Qualification des écarts (Casse, Avarie, Vol, Surplus)',
      'Procès-verbal d’inventaire & mise à jour globale du stock',
    ],
  },
  {
    id: 'inter_site_transfers',
    tabId: 'transfers',
    shortcut: 'T1',
    name: 'Transferts Inter-Dépôts & Multi-Sites',
    shortName: 'Transferts Sites',
    category: 'Stock & Logistique',
    tagline: 'Réapprovisionnement inter-succursales & traçabilité lots',
    description:
      'Pilotage des bons de transfert entre Dépôt Central et succursales avec suivi du transit, traçabilité des lots FEFO et ajustement stock.',
    features: [
      'Demandes et bons de transfert entre officines / dépôts',
      'Traçabilité complète par N° de lot & date de péremption',
      'Workflow Expédition → Transit → Réception confirmée',
      'Rééquilibrage rapide des surstocks entre succursales',
    ],
  },
  {
    id: 'procurement_pump',
    tabId: 'purchases',
    shortcut: 'F4',
    name: 'Achats, Fournisseurs & PUMP',
    shortName: 'Achats PUMP',
    category: 'Stock & Logistique',
    tagline: 'Bons de commande grossistes & coût moyen pondéré',
    description:
      'Pilotage complet des réapprovisionnements, annuaire des grossistes agréés, réceptions de livraisons et recalcul automatique du PUMP.',
    features: [
      'Génération de bons de commande (PO) grossistes',
      'Recalcul automatique du PUMP à chaque réception',
      'Création automatique des lots à l’entrée en entrepôt',
      'Évaluation des délais & fiabilité fournisseurs',
    ],
  },
  {
    id: 'invoices_billing',
    tabId: 'invoices',
    shortcut: 'F5',
    name: 'Facturation & Journal des Ventes',
    shortName: 'Factures',
    category: 'Ventes & Finance',
    tagline: 'Historique comptable des tickets & duplicatas officiels',
    description:
      'Archivage détaillé de toutes les factures comptoir, recherche multicritères par ticket ou client et réimpression certifiée.',
    features: [
      'Journal chronologique des encaissements',
      'Réimpression de factures individuelles & duplicatas',
      'Ventilation par mode de paiement et caissier',
      'Export comptable journalier & mensuel',
    ],
  },
  {
    id: 'credits_insurance',
    tabId: 'credits',
    shortcut: 'F6',
    name: 'Crédits Clients & Tiers-Payant',
    shortName: 'Crédits Clients',
    category: 'Ventes & Finance',
    tagline: 'Suivi des créances entreprises, mutuelles & échéanciers',
    description:
      'Gestion des comptes clients à terme, facturation différée des conventions assurances/entreprises et suivi des recouvrements.',
    features: [
      'Dossiers créances particuliers, cliniques & assureurs',
      'Suivi des échéances de paiement & relances',
      'Règlement total avec écriture comptable immédiate',
      'Balance âgée des comptes à recouvrer',
    ],
  },
  {
    id: 'supplier_payables',
    tabId: 'payables',
    shortcut: 'P1',
    name: 'Dettes Fournisseurs & Bordereaux Assurances',
    shortName: 'Dettes & Assureurs',
    category: 'Ventes & Finance',
    tagline: 'Factures grossistes à payer & relevés mensuels tiers-payant',
    description:
      'Suivi des échéances et paiements partiels envers les grossistes, et génération des bordereaux groupés de facturation aux assureurs.',
    features: [
      'Échéancier des factures grossistes & paiements partiels',
      'Calcul automatique du solde restant dû par fournisseur',
      'Génération de bordereaux consolidés pour assureurs',
      'Suivi des règlements tiers-payant (Brouillon → Réglé)',
    ],
  },
  {
    id: 'patients_rx',
    tabId: 'patients',
    shortcut: 'F7',
    name: 'Patients, Assurances & Ordonnances',
    shortName: 'Patients & Rx',
    category: 'Clinique & Conformité',
    tagline: 'Dossiers médicaux, allergies, fidélité & ordonnancier',
    description:
      'Suivi pharmacothérapeutique des patients, détection des allergies, gestion des taux tiers-payant et traçabilité des ordonnances.',
    features: [
      'Dossiers patients complets (allergies, pathologies)',
      'Gestion des couvertures assurances & taux (%)',
      'Ordonnancier numérique & suivi des délivrances',
      'Programme de fidélité Bronze / Silver / Gold / Platinum',
    ],
  },
  {
    id: 'narcotics_safety',
    tabId: 'narcotics',
    shortcut: 'N1',
    name: 'Registre Stupéfiants & Sécurité Clinique',
    shortName: 'Stupéfiants & Sécurité',
    category: 'Clinique & Conformité',
    tagline: 'Contrôle substances réglementées & règles d’interactions',
    description:
      'Registre officiel des entrées/sorties de stupéfiants et psychotropes, combiné au moteur d’alertes allergies et interactions médicamenteuses.',
    features: [
      'Registre réglementaire stupéfiants (patient & prescripteur)',
      'Balance stricte des quantités entrées / délivrées',
      'Règles actives d’interactions médicamenteuses & allergies',
      'Export officiel prêt pour inspection sanitaire',
    ],
  },
  {
    id: 'expiry_fefo',
    tabId: 'expiry',
    shortcut: 'F9',
    name: 'Contrôle Péremptions & Lots FEFO',
    shortName: 'Lots & FEFO',
    category: 'Clinique & Conformité',
    tagline: 'Surveillance DLUO/DLP, quarantaine & retraits BPF',
    description:
      'Traçabilité réglementaire des lots par date d’expiration avec alertes 30/60/90 jours, mise en quarantaine et destruction certifiée.',
    features: [
      'Alertes graduées ≤ 30j, 60j, 90j et lots expirés',
      'Workflow de mise en quarantaine & retrait officiel',
      'Localisation précise par rayon ou chambre froide',
      'Registre conforme aux Bonnes Pratiques (BPF)',
    ],
  },
  {
    id: 'audit_bpf',
    tabId: 'audit',
    shortcut: 'F10',
    name: 'Traçabilité & Journal d’Audit BPF',
    shortName: 'Audit BPF',
    category: 'Clinique & Conformité',
    tagline: 'Piste d’audit inaltérable des actions opérateurs',
    description:
      'Enregistrement horodaté de toutes les opérations sensibles (ventes, ajustements de prix, mouvements de stock, imports, licences).',
    features: [
      'Journal horodaté par opérateur & module',
      'Filtrage rapide des opérations critiques',
      'Conformité inspections sanitaires & financières',
      'Export officiel du registre d’audit (PDF/Word/Excel)',
    ],
  },
  {
    id: 'alerts_notifications',
    tabId: 'notifications',
    shortcut: 'W1',
    name: 'Alertes & Relances (WhatsApp / SMS)',
    shortName: 'Alertes & Relances',
    category: 'Clinique & Conformité',
    tagline: 'Rappels patients chroniques & alertes direction temps réel',
    description:
      'File d’alertes intelligentes (renouvellements chroniques, ruptures critiques, péremptions ≤ 30j) avec envoi WhatsApp/SMS et journal.',
    features: [
      'Détection automatique des patients à relancer',
      'Alertes ruptures critiques & lots proches de péremption',
      'Modèles de messages WhatsApp / SMS prêts à expédier',
      'Historique complet des notifications envoyées',
    ],
  },
  {
    id: 'dashboard_bi',
    tabId: 'dashboard',
    shortcut: 'F8',
    name: 'Tableau de Bord & Rentabilité BI',
    shortName: 'Tableau de Bord',
    category: 'Pilotage & Données',
    tagline: 'Analytics direction, marges nettes & graphiques 7 jours',
    description:
      'Cockpit décisionnel pour le pharmacien titulaire : chiffre d’affaires, marge brute réelle vs PUMP, rotation des stocks et top ventes.',
    features: [
      'KPIs temps réel : CA, Marge brute & Panier moyen',
      'Graphiques comparatifs revenus vs coûts d’achat',
      'Répartition des ventes par classe thérapeutique',
      'Rapport exécutif Direction exportable en 1 clic',
    ],
  },
  {
    id: 'reports_excel',
    tabId: 'reports',
    shortcut: 'F12',
    name: 'Rapports Pro (Word/Excel/PDF) & Imports',
    shortName: 'Rapports & Imports',
    category: 'Pilotage & Données',
    tagline: 'Centre d’impression, 12 rapports & import Excel complet',
    description:
      'Édition multi-formats (Word .docx, Excel .xlsx, PDF, Impression) de tous les bilans et importation en masse depuis modèles Excel.',
    features: [
      '12 rapports officiels imprimables & exportables',
      'Exportation vers Word (.docx), Excel (.xlsx) et PDF',
      'Téléchargement des 8 modèles Excel + classeur global',
      'Importation validée avec aperçu & mise à jour sans doublons',
    ],
  },
  {
    id: 'hr_schedules',
    tabId: 'hr',
    shortcut: 'R1',
    name: 'Ressources Humaines, Gardes & Commissions',
    shortName: 'RH & Gardes',
    category: 'Administration & Réseau',
    tagline: 'Planning des permanences & calcul des primes vendeurs',
    description:
      'Organisation des équipes de garde (jour, nuit, week-end) et calcul automatique du chiffre d’affaires et des commissions par opérateur.',
    features: [
      'Planning hebdomadaire des gardes & permanences officine',
      'Assignation des pharmaciens & caissiers par tranche',
      'Calcul automatique des ventes & commissions (%) par vendeur',
      'Export du relevé des primes et du planning équipe',
    ],
  },
  {
    id: 'saas_admin',
    tabId: 'saas_admin',
    shortcut: 'S1',
    name: 'Émetteur de Licences & Multi-Organisations',
    shortName: 'Licences Clients',
    category: 'Administration & Réseau',
    tagline: 'Émission, durée de validité & quotas utilisateurs clients',
    description:
      'Portail distributeur permettant d’émettre des clés de licence complètes pour d’autres pharmacies avec choix des accès, durée et nombre d’utilisateurs.',
    features: [
      'Générateur de clés de licence globales (accès + durée + utilisateurs)',
      'Suivi du statut des clés (Active / Utilisée / Révoquée / Expirée)',
      'Prolongation et révocation à distance depuis le portail',
      'Exportation du certificat de licence officiel (PDF/Word/Excel)',
    ],
  },
];

export const ALL_MODULE_IDS: ErpModuleId[] = MODULES_CATALOG.map((m) => m.id);

export const MODULE_BY_ID: Record<ErpModuleId, ModuleCatalogEntry> = MODULES_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ErpModuleId, ModuleCatalogEntry>
);

export const TAB_TO_MODULE_ID: Record<string, ErpModuleId | undefined> = MODULES_CATALOG.reduce(
  (acc, item) => {
    acc[item.tabId] = item.id;
    return acc;
  },
  {} as Record<string, ErpModuleId | undefined>
);

export const LICENSE_PRESETS: LicensePreset[] = [
  {
    id: 'essentielle',
    name: 'Licence Essentielle',
    description: 'Officine indépendante : vente comptoir, stock, achats et rapports.',
    maxUsers: 5,
    maxSites: 1,
    defaultDurationDays: 365,
    suggestedPriceUSD: 450,
    modules: [
      'pos_sales',
      'cash_register',
      'inventory_stock',
      'procurement_pump',
      'invoices_billing',
      'expiry_fefo',
      'reports_excel',
    ],
  },
  {
    id: 'pro',
    name: 'Licence Officine Pro',
    description: 'Gestion clinique, comptable, tiers-payant et pilotage complet.',
    maxUsers: 12,
    maxSites: 3,
    defaultDurationDays: 365,
    suggestedPriceUSD: 900,
    modules: [
      'pos_sales',
      'cash_register',
      'inventory_stock',
      'physical_inventory',
      'procurement_pump',
      'invoices_billing',
      'credits_insurance',
      'supplier_payables',
      'patients_rx',
      'narcotics_safety',
      'expiry_fefo',
      'audit_bpf',
      'alerts_notifications',
      'dashboard_bi',
      'reports_excel',
      'hr_schedules',
    ],
  },
  {
    id: 'enterprise',
    name: 'Licence Entreprise Intégrale',
    description: 'Tous les 18 modules inclus, multi-sites & émetteur de licences.',
    maxUsers: 50,
    maxSites: 10,
    defaultDurationDays: 365,
    suggestedPriceUSD: 1500,
    modules: [...ALL_MODULE_IDS],
  },
];

export function addDaysIso(fromDate: Date, days: number): string {
  const d = new Date(fromDate.getTime());
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export function isLifetimeLicense(
  license?: { isLifetime?: boolean; validUntil?: string | null } | null
): boolean {
  if (!license) return false;
  if (license.isLifetime === true) return true;
  if (typeof license.validUntil === 'string') {
    const d = new Date(license.validUntil);
    if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 2090) return true;
  }
  return false;
}

export function formatLicenseValidityLabel(
  license: { isLifetime?: boolean; validFrom?: string; validUntil?: string }
): string {
  if (isLifetimeLicense(license)) {
    const fromLabel = license.validFrom
      ? new Date(license.validFrom).toLocaleDateString('fr-FR')
      : '—';
    return `Depuis le ${fromLabel} · À vie (illimitée)`;
  }
  const fromLabel = license.validFrom ? new Date(license.validFrom).toLocaleDateString('fr-FR') : '—';
  const toLabel = license.validUntil ? new Date(license.validUntil).toLocaleDateString('fr-FR') : '—';
  return `Du ${fromLabel} au ${toLabel}`;
}

export function sanitizeAllowedModules(raw: unknown): ErpModuleId[] {
  if (!Array.isArray(raw)) return [...ALL_MODULE_IDS];
  const validSet = new Set<string>(ALL_MODULE_IDS);
  return Array.from(new Set(raw.filter((x): x is ErpModuleId => typeof x === 'string' && validSet.has(x))));
}

export function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function createDefaultLicenseState(): ErpLicenseState {
  const now = new Date();
  const validUntil = addDaysIso(now, 365);
  return {
    schemaVersion: 3,
    currentLicense: {
      licenseKey: 'SHK-ORG-2026-INIT',
      organizationName: 'Pharmacie Centrale (Kinshasa)',
      planName: 'Licence Entreprise Intégrale',
      status: 'active',
      validFrom: now.toISOString(),
      validUntil,
      maxUsers: 15,
      maxSites: 5,
      allowedModules: [...ALL_MODULE_IDS],
      priceUSD: 0,
      billingRef: 'Licence Initiale Organisation',
      contactEmail: 'admin@shekinah-pharma.cd',
      contactPhone: '+243',
      notes: 'Licence globale incluant l’accès aux modules autorisés et le quota utilisateurs.',
      issuedAt: now.toISOString(),
      issuedBy: 'Système',
      updatedAt: now.toISOString(),
      updatedBy: 'Système',
      history: [
        {
          id: 'lic-init',
          timestamp: now.toISOString(),
          actor: 'Système',
          action: 'Initialisation de la licence organisation',
          details: '18/18 modules inclus · 15 utilisateurs max · Valable 365 jours.',
        },
      ],
    },
    issuedLicenses: [],
    updatedAt: now.toISOString(),
  };
}

export function normalizeLicenseRecord(
  raw: any,
  fallback: OrganizationLicenseRecord
): OrganizationLicenseRecord {
  if (!raw || typeof raw !== 'object') return fallback;
  const statusRaw = String(raw.status || fallback.status);
  const status: LicenseStatus =
    statusRaw === 'active' || statusRaw === 'trial' || statusRaw === 'expired' || statusRaw === 'suspended'
      ? statusRaw
      : fallback.status;

  const maxUsersNum = Math.floor(Number(raw.maxUsers));
  const maxSitesNum = Math.floor(Number(raw.maxSites));
  const priceNum = Number(raw.priceUSD);

  const validFrom =
    typeof raw.validFrom === 'string' && !Number.isNaN(new Date(raw.validFrom).getTime())
      ? raw.validFrom
      : fallback.validFrom;
  const isLifetime =
    typeof raw.isLifetime === 'boolean'
      ? raw.isLifetime
      : isLifetimeLicense({ validUntil: raw.validUntil });
  const validUntil = isLifetime
    ? LIFETIME_VALID_UNTIL
    : typeof raw.validUntil === 'string' && !Number.isNaN(new Date(raw.validUntil).getTime())
    ? raw.validUntil
    : fallback.validUntil;

  return {
    licenseKey: typeof raw.licenseKey === 'string' && raw.licenseKey.trim()
      ? raw.licenseKey.trim().toUpperCase()
      : fallback.licenseKey,
    organizationName:
      typeof raw.organizationName === 'string' && raw.organizationName.trim()
        ? raw.organizationName.trim()
        : fallback.organizationName,
    planName:
      typeof raw.planName === 'string' && raw.planName.trim()
        ? raw.planName.trim()
        : fallback.planName,
    status: isLifetime && status === 'expired' ? 'active' : status,
    validFrom,
    validUntil,
    isLifetime,
    maxUsers: Number.isFinite(maxUsersNum) && maxUsersNum >= 1 ? Math.min(maxUsersNum, 10000) : fallback.maxUsers,
    maxSites: Number.isFinite(maxSitesNum) && maxSitesNum >= 1 ? Math.min(maxSitesNum, 1000) : fallback.maxSites,
    allowedModules: Array.isArray(raw.allowedModules)
      ? sanitizeAllowedModules(raw.allowedModules)
      : fallback.allowedModules,
    priceUSD: Number.isFinite(priceNum) && priceNum >= 0 ? Number(priceNum.toFixed(2)) : fallback.priceUSD,
    billingRef: typeof raw.billingRef === 'string' ? raw.billingRef.trim() : fallback.billingRef,
    contactEmail: typeof raw.contactEmail === 'string' ? raw.contactEmail.trim() : fallback.contactEmail,
    contactPhone: typeof raw.contactPhone === 'string' ? raw.contactPhone.trim() : fallback.contactPhone,
    notes: typeof raw.notes === 'string' ? raw.notes : fallback.notes,
    issuedAt: typeof raw.issuedAt === 'string' ? raw.issuedAt : fallback.issuedAt,
    issuedBy: typeof raw.issuedBy === 'string' ? raw.issuedBy : fallback.issuedBy,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : fallback.updatedBy,
    history: Array.isArray(raw.history) ? raw.history.slice(0, 100) : fallback.history,
  };
}

export function normalizeIssuedLicense(raw: any): IssuedLicenseRecord | null {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.licenseKey) return null;
  const st = String(raw.status || 'ACTIVE');
  const status: IssuedLicenseStatus =
    st === 'ACTIVE' || st === 'UTILISEE' || st === 'REVOQUEE' || st === 'EXPIREE' ? st : 'ACTIVE';
  const maxUsersNum = Math.floor(Number(raw.maxUsers));
  const maxSitesNum = Math.floor(Number(raw.maxSites));
  const priceNum = Number(raw.priceUSD);
  const isLifetime =
    typeof raw.isLifetime === 'boolean'
      ? raw.isLifetime
      : isLifetimeLicense({ validUntil: raw.validUntil });
  return {
    id: String(raw.id),
    licenseKey: String(raw.licenseKey).trim().toUpperCase(),
    organizationName: String(raw.organizationName || 'Organisation Cliente').trim(),
    city: String(raw.city || 'Kinshasa').trim(),
    contactName: String(raw.contactName || '').trim(),
    contactPhone: String(raw.contactPhone || '').trim(),
    planName: String(raw.planName || 'Licence Personnalisée').trim(),
    allowedModules: sanitizeAllowedModules(raw.allowedModules),
    maxUsers: Number.isFinite(maxUsersNum) && maxUsersNum >= 1 ? Math.min(maxUsersNum, 10000) : 5,
    maxSites: Number.isFinite(maxSitesNum) && maxSitesNum >= 1 ? Math.min(maxSitesNum, 1000) : 1,
    validFrom:
      typeof raw.validFrom === 'string' && !Number.isNaN(new Date(raw.validFrom).getTime())
        ? raw.validFrom
        : new Date().toISOString(),
    validUntil: isLifetime
      ? LIFETIME_VALID_UNTIL
      : typeof raw.validUntil === 'string' && !Number.isNaN(new Date(raw.validUntil).getTime())
      ? raw.validUntil
      : addDaysIso(new Date(), 365),
    isLifetime,
    priceUSD: Number.isFinite(priceNum) && priceNum >= 0 ? Number(priceNum.toFixed(2)) : 0,
    status: isLifetime && status === 'EXPIREE' ? 'ACTIVE' : status,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : 'Administrateur',
    activatedAt: typeof raw.activatedAt === 'string' ? raw.activatedAt : undefined,
    activatedBy: typeof raw.activatedBy === 'string' ? raw.activatedBy : undefined,
  };
}

export function normalizeLicenseState(raw: any): ErpLicenseState {
  const defaults = createDefaultLicenseState();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    schemaVersion: 3,
    currentLicense: normalizeLicenseRecord(raw.currentLicense, defaults.currentLicense),
    issuedLicenses: Array.isArray(raw.issuedLicenses)
      ? (raw.issuedLicenses.map(normalizeIssuedLicense).filter(Boolean) as IssuedLicenseRecord[])
      : [],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : defaults.updatedAt,
  };
}

export function computeLicenseEffectiveStatus(
  license: Pick<OrganizationLicenseRecord, 'status' | 'validFrom' | 'validUntil' | 'isLifetime'>
): LicenseStatus {
  if (license.status === 'suspended') return 'suspended';
  if (isLifetimeLicense(license)) return license.status === 'trial' ? 'trial' : 'active';
  if (license.status === 'expired') return 'expired';
  const endMs = new Date(license.validUntil).getTime();
  if (Number.isNaN(endMs) || endMs <= Date.now()) {
    return 'expired';
  }
  return license.status;
}

export function isLicenseUsable(
  license: Pick<OrganizationLicenseRecord, 'status' | 'validFrom' | 'validUntil' | 'isLifetime'>
): boolean {
  const st = computeLicenseEffectiveStatus(license);
  return st === 'active' || st === 'trial';
}

export function getLicenseDaysRemaining(validUntil: string, isLifetime?: boolean): number {
  if (isLifetimeLicense({ isLifetime, validUntil })) return 99999;
  const endMs = new Date(validUntil).getTime();
  if (Number.isNaN(endMs)) return 0;
  const diff = endMs - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getLicenseProgressPercent(validFrom: string, validUntil: string, isLifetime?: boolean): number {
  if (isLifetimeLicense({ isLifetime, validUntil })) return 100;
  const startMs = new Date(validFrom).getTime();
  const endMs = new Date(validUntil).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return 0;
  const now = Date.now();
  if (now <= startMs) return 100;
  if (now >= endMs) return 0;
  return Math.max(0, Math.min(100, Math.round(((endMs - now) / (endMs - startMs)) * 100)));
}

export function getLicenseStatusLabel(status: LicenseStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'trial':
      return 'Période d’essai';
    case 'expired':
      return 'Expirée';
    case 'suspended':
      return 'Suspendue';
  }
}

export function getIssuedLicenseEffectiveStatus(lic: IssuedLicenseRecord): IssuedLicenseStatus {
  if (lic.status === 'REVOQUEE') return 'REVOQUEE';
  if (lic.status === 'UTILISEE') return 'UTILISEE';
  if (isLifetimeLicense(lic)) return 'ACTIVE';
  const endMs = new Date(lic.validUntil).getTime();
  if (Number.isNaN(endMs) || endMs <= Date.now()) return 'EXPIREE';
  return lic.status;
}

export function generateLicenseKeyString(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () => {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  };
  return `SHK-${seg()}-${seg()}-${seg()}`;
}

export function buildLicenseCertificateReportPayload(
  license: Pick<
    OrganizationLicenseRecord,
    | 'licenseKey'
    | 'organizationName'
    | 'planName'
    | 'validFrom'
    | 'validUntil'
    | 'isLifetime'
    | 'maxUsers'
    | 'maxSites'
    | 'allowedModules'
    | 'priceUSD'
    | 'billingRef'
    | 'notes'
  > & { status: string; activeUsersCount?: number },
  ctx: { operator?: string; exchangeRate?: number } = {}
): ReportPayload {
  const rate = ctx.exchangeRate || 2230;
  const priceCDF = Math.round((license.priceUSD || 0) * rate);
  const validityLabel = formatLicenseValidityLabel(license);
  return {
    fileNamePrefix: `Certificat_Licence_${license.licenseKey}`,
    title: `Certificat de Licence Organisation — ${license.organizationName}`,
    subtitle: `${license.planName} · Clé : ${license.licenseKey}`,
    siteName: license.organizationName,
    operator: ctx.operator || 'Administrateur',
    periodLabel: validityLabel,
    orientation: 'portrait',
    summary: [
      { label: 'Statut Licence', value: isLifetimeLicense(license) ? `${license.status.toUpperCase()} · À VIE` : license.status.toUpperCase() },
      {
        label: 'Utilisateurs Autorisés',
        value:
          license.activeUsersCount !== undefined
            ? `${license.activeUsersCount} / ${license.maxUsers}`
            : `${license.maxUsers} max`,
      },
      { label: 'Modules Inclus', value: `${license.allowedModules.length} / ${MODULES_CATALOG.length}` },
      { label: 'Montant Licence', value: `$ ${(license.priceUSD || 0).toFixed(2)}` },
    ],
    sections: [
      {
        title: 'Informations de la Licence',
        columns: [
          { key: 'field', header: 'Rubrique' },
          { key: 'value', header: 'Détail' },
        ],
        rows: [
          { field: 'Organisation titulaire', value: license.organizationName },
          { field: 'Formule / Plan', value: license.planName },
          { field: 'Clé de licence', value: license.licenseKey },
          {
            field: 'Période de validité',
            value: validityLabel,
          },
          { field: 'Quota utilisateurs actifs', value: `${license.maxUsers} utilisateur(s)` },
          { field: 'Sites / Succursales autorisés', value: `${license.maxSites} site(s)` },
          {
            field: 'Montant payé',
            value: `$ ${(license.priceUSD || 0).toFixed(2)} (≈ ${priceCDF.toLocaleString()} CDF)`,
          },
          { field: 'Référence paiement', value: license.billingRef || '—' },
          { field: 'Notes', value: license.notes || '—' },
        ],
      },
      {
        title: `Accès & Modules Inclus (${license.allowedModules.length}/${MODULES_CATALOG.length})`,
        columns: [
          { key: 'index', header: '#', align: 'center' },
          { key: 'category', header: 'Catégorie' },
          { key: 'name', header: 'Module ERP' },
          { key: 'access', header: 'Statut', align: 'center' },
        ],
        rows: MODULES_CATALOG.map((m, i) => ({
          index: i + 1,
          category: m.category,
          name: m.name,
          access: license.allowedModules.includes(m.id) ? 'AUTORISÉ' : 'VERROUILLÉ',
        })),
      },
    ],
  };
}
