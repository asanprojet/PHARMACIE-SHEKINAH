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

export type BillingCycle = 'monthly' | 'annual';
export type ModuleStatus = 'active' | 'trial' | 'expired' | 'inactive';

export type PaymentMethodSub =
  | 'MPESA'
  | 'AIRTEL_MONEY'
  | 'ORANGE_MONEY'
  | 'CARTE_BANCAIRE'
  | 'VIREMENT'
  | 'CLE_LICENCE';

export interface ModuleCatalogEntry {
  id: ErpModuleId;
  tabId: string;
  shortcut: string;
  name: string;
  shortName: string;
  category: ModuleCategory;
  tagline: string;
  description: string;
  monthlyPriceUSD: number;
  annualPriceUSD: number;
  features: string[];
  recommended?: boolean;
}

export interface ModuleSubscriptionRecord {
  moduleId: ErpModuleId;
  status: ModuleStatus;
  billingCycle: BillingCycle;
  startedAt: string;
  expiresAt: string;
  autoRenew: boolean;
  seatsIncluded: number;
  lastPaymentRef?: string;
  pricePaidUSD?: number;
  trialUsed?: boolean;
}

export interface SubscriptionInvoiceRecord {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  moduleIds: ErpModuleId[];
  moduleNames: string[];
  billingCycle: BillingCycle;
  paymentMethod: PaymentMethodSub;
  paymentAccount?: string;
  subtotalUSD: number;
  discountUSD: number;
  totalUSD: number;
  totalCDF: number;
  periodStart: string;
  periodEnd: string;
  paidBy: string;
  status: 'PAYE';
}

export interface ErpSubscriptionsState {
  schemaVersion: number;
  planLabel: string;
  modules: Record<ErpModuleId, ModuleSubscriptionRecord>;
  invoices: SubscriptionInvoiceRecord[];
  updatedAt: string;
}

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
    monthlyPriceUSD: 25,
    annualPriceUSD: 240,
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
    monthlyPriceUSD: 18,
    annualPriceUSD: 173,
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
    monthlyPriceUSD: 20,
    annualPriceUSD: 192,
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
    monthlyPriceUSD: 16,
    annualPriceUSD: 154,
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
    monthlyPriceUSD: 22,
    annualPriceUSD: 211,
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
    monthlyPriceUSD: 18,
    annualPriceUSD: 173,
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
    monthlyPriceUSD: 12,
    annualPriceUSD: 115,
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
    monthlyPriceUSD: 15,
    annualPriceUSD: 144,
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
    monthlyPriceUSD: 17,
    annualPriceUSD: 163,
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
    monthlyPriceUSD: 22,
    annualPriceUSD: 211,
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
    monthlyPriceUSD: 19,
    annualPriceUSD: 182,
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
    monthlyPriceUSD: 16,
    annualPriceUSD: 154,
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
      'Enregistrement horodaté de toutes les opérations sensibles (ventes, ajustements de prix, mouvements de stock, imports, abonnements).',
    monthlyPriceUSD: 14,
    annualPriceUSD: 134,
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
    monthlyPriceUSD: 15,
    annualPriceUSD: 144,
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
    monthlyPriceUSD: 19,
    annualPriceUSD: 182,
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
    monthlyPriceUSD: 20,
    annualPriceUSD: 192,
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
    monthlyPriceUSD: 16,
    annualPriceUSD: 154,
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
    name: 'Back-Office Éditeur & Licences Multi-Pharmacies',
    shortName: 'Back-Office SaaS',
    category: 'Administration & Réseau',
    tagline: 'Gestion des pharmacies clientes & générateur de licences',
    description:
      'Portail distributeur permettant d’enregistrer d’autres pharmacies clientes, générer des clés de licence modulaires et piloter leurs abonnements.',
    monthlyPriceUSD: 29,
    annualPriceUSD: 278,
    features: [
      'Registre des officines clientes (tenants) & statuts',
      'Générateur de clés de licence liées aux modules souscrits',
      'Activation automatique via Clé de Licence dans l’app',
      'Révocation à distance & suivi des revenus d’abonnements',
    ],
  },
];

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

export const FULL_PACK_BUNDLE_DISCOUNT = 0.25; // 25% remise sur le pack intégral (18 modules)

export function addDaysIso(fromDate: Date, days: number): string {
  const d = new Date(fromDate.getTime());
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export function createDefaultSubscriptionsState(): ErpSubscriptionsState {
  const now = new Date();
  const plus30 = addDaysIso(now, 30);
  const plus14 = addDaysIso(now, 14);
  const pastIso = addDaysIso(now, -1);

  const makeRec = (
    moduleId: ErpModuleId,
    status: ModuleStatus,
    expiresAt: string,
    trialUsed = false
  ): ModuleSubscriptionRecord => ({
    moduleId,
    status,
    billingCycle: 'monthly',
    startedAt: now.toISOString(),
    expiresAt,
    autoRenew: status === 'active',
    seatsIncluded: 3,
    trialUsed,
    pricePaidUSD: status === 'active' ? MODULE_BY_ID[moduleId].monthlyPriceUSD : 0,
  });

  return {
    schemaVersion: 2,
    planLabel: 'Officine Modulaire À La Carte',
    modules: {
      pos_sales: makeRec('pos_sales', 'active', plus30, true),
      inventory_stock: makeRec('inventory_stock', 'active', plus30, true),
      invoices_billing: makeRec('invoices_billing', 'trial', plus14, true),
      procurement_pump: makeRec('procurement_pump', 'trial', plus14, true),
      reports_excel: makeRec('reports_excel', 'trial', plus14, true),
      cash_register: makeRec('cash_register', 'trial', plus14, true),
      inter_site_transfers: makeRec('inter_site_transfers', 'inactive', pastIso, false),
      physical_inventory: makeRec('physical_inventory', 'inactive', pastIso, false),
      supplier_payables: makeRec('supplier_payables', 'inactive', pastIso, false),
      narcotics_safety: makeRec('narcotics_safety', 'inactive', pastIso, false),
      alerts_notifications: makeRec('alerts_notifications', 'inactive', pastIso, false),
      dashboard_bi: makeRec('dashboard_bi', 'inactive', pastIso, false),
      credits_insurance: makeRec('credits_insurance', 'inactive', pastIso, false),
      patients_rx: makeRec('patients_rx', 'inactive', pastIso, false),
      expiry_fefo: makeRec('expiry_fefo', 'inactive', pastIso, false),
      audit_bpf: makeRec('audit_bpf', 'inactive', pastIso, false),
      hr_schedules: makeRec('hr_schedules', 'inactive', pastIso, false),
      saas_admin: makeRec('saas_admin', 'inactive', pastIso, false),
    },
    invoices: [],
    updatedAt: now.toISOString(),
  };
}

export function normalizeSubscriptionsState(raw: any): ErpSubscriptionsState {
  const defaults = createDefaultSubscriptionsState();
  if (!raw || typeof raw !== 'object') return defaults;

  const mergedModules = { ...defaults.modules };
  if (raw.modules && typeof raw.modules === 'object') {
    for (const mod of MODULES_CATALOG) {
      const incoming = raw.modules[mod.id];
      if (incoming && typeof incoming === 'object') {
        mergedModules[mod.id] = {
          ...defaults.modules[mod.id],
          ...incoming,
          moduleId: mod.id,
        };
      }
    }
  }

  return {
    schemaVersion: 1,
    planLabel: typeof raw.planLabel === 'string' && raw.planLabel ? raw.planLabel : defaults.planLabel,
    modules: mergedModules,
    invoices: Array.isArray(raw.invoices) ? raw.invoices : [],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : defaults.updatedAt,
  };
}

export function computeEffectiveStatus(rec: ModuleSubscriptionRecord): ModuleStatus {
  if (rec.status === 'inactive') return 'inactive';
  if (rec.status === 'expired') return 'expired';
  const expMs = new Date(rec.expiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= Date.now()) {
    return 'expired';
  }
  return rec.status;
}

export function isModuleEntitled(rec: ModuleSubscriptionRecord): boolean {
  const eff = computeEffectiveStatus(rec);
  return eff === 'active' || eff === 'trial';
}

export function getDaysRemaining(rec: ModuleSubscriptionRecord): number {
  const expMs = new Date(rec.expiresAt).getTime();
  if (Number.isNaN(expMs)) return 0;
  const diff = expMs - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getPaymentMethodLabel(method: PaymentMethodSub): string {
  switch (method) {
    case 'MPESA':
      return 'M-Pesa Vodacom';
    case 'AIRTEL_MONEY':
      return 'Airtel Money';
    case 'ORANGE_MONEY':
      return 'Orange Money';
    case 'CARTE_BANCAIRE':
      return 'Carte Bancaire (Visa / Mastercard)';
    case 'VIREMENT':
      return 'Virement Bancaire';
    case 'CLE_LICENCE':
      return 'Clé de Licence Officine';
    default:
      return method;
  }
}

export function buildSubscriptionInvoiceReportPayload(
  invoice: SubscriptionInvoiceRecord,
  ctx: { siteName?: string; operator?: string; exchangeRate?: number }
): ReportPayload {
  return {
    fileNamePrefix: `Facture_Abonnement_${invoice.invoiceNumber}`,
    title: `Facture d'Abonnement Modulaire — ${invoice.invoiceNumber}`,
    subtitle: `Licence logicielle SHEKINAH PHARMA · Cycle ${
      invoice.billingCycle === 'annual' ? 'Annuel (-20%)' : 'Mensuel'
    }`,
    siteName: ctx.siteName || 'Pharmacie Centrale',
    operator: invoice.paidBy || ctx.operator || 'Administrateur',
    periodLabel: `${new Date(invoice.periodStart).toLocaleDateString('fr-FR')} → ${new Date(
      invoice.periodEnd
    ).toLocaleDateString('fr-FR')}`,
    orientation: 'portrait',
    summary: [
      { label: 'N° Facture', value: invoice.invoiceNumber },
      { label: 'Statut Paiement', value: 'RÉGLÉE / ACTIVE' },
      { label: 'Total Payé USD', value: `$ ${invoice.totalUSD.toFixed(2)}` },
      { label: 'Équivalent CDF', value: `${invoice.totalCDF.toLocaleString()} FC` },
    ],
    sections: [
      {
        title: 'Détails de l’Abonnement & Période de Validité',
        columns: [
          { key: 'field', header: 'Rubrique' },
          { key: 'value', header: 'Détail' },
        ],
        rows: [
          { field: 'Mode de Règlement', value: getPaymentMethodLabel(invoice.paymentMethod) },
          { field: 'Compte / Référence', value: invoice.paymentAccount || 'Validation Officine' },
          {
            field: 'Période Couverte',
            value: `${new Date(invoice.periodStart).toLocaleDateString('fr-FR')} → ${new Date(
              invoice.periodEnd
            ).toLocaleDateString('fr-FR')}`,
          },
          { field: 'Sous-total Tarif Standard', value: `$ ${invoice.subtotalUSD.toFixed(2)}` },
          { field: 'Remise Pack / Annuelle', value: `- $ ${invoice.discountUSD.toFixed(2)}` },
          { field: 'Net Payé', value: `$ ${invoice.totalUSD.toFixed(2)} (${invoice.totalCDF.toLocaleString()} FC)` },
        ],
      },
      {
        title: `Modules Activés (${invoice.moduleIds.length})`,
        columns: [
          { key: 'index', header: '#', align: 'center' },
          { key: 'moduleName', header: 'Module ERP Souscrit' },
          { key: 'cycle', header: 'Formule' },
          { key: 'unitPrice', header: 'Tarif Catalogue', align: 'right' },
        ],
        rows: invoice.moduleIds.map((mId, i) => {
          const spec = MODULE_BY_ID[mId];
          const price =
            invoice.billingCycle === 'annual' ? spec?.annualPriceUSD || 0 : spec?.monthlyPriceUSD || 0;
          return {
            index: i + 1,
            moduleName: spec?.name || invoice.moduleNames[i] || mId,
            cycle: invoice.billingCycle === 'annual' ? 'Annuel (12 mois)' : 'Mensuel (30 jours)',
            unitPrice: `$ ${price.toFixed(2)}`,
          };
        }),
      },
    ],
  };
}
