import * as XLSX from 'xlsx';
import { createErpDoc, fetchCollectionOnce, setErpDoc } from './erpDb';

export type ImportEntityType =
  | 'inventory'
  | 'lots'
  | 'suppliers'
  | 'patients'
  | 'prescriptions'
  | 'credits'
  | 'procurement'
  | 'sales';

export interface ImportColumnSpec {
  key: string;
  header: string;
  required?: boolean;
  type: 'string' | 'number' | 'date' | 'boolean' | 'enum';
  enumValues?: string[];
  description: string;
  example1: string | number;
  example2: string | number;
  aliases: string[];
  width?: number;
}

export interface ImportEntitySpec {
  id: ImportEntityType;
  label: string;
  shortLabel: string;
  collection: string;
  sheetName: string;
  filePrefix: string;
  description: string;
  upsertHint: string;
  columns: ImportColumnSpec[];
}

export interface RowValidationError {
  rowNumber: number;
  message: string;
}

export interface ParsedImportResult {
  entityType: ImportEntityType;
  sheetName: string;
  totalRawRows: number;
  validRows: Record<string, any>[];
  errors: RowValidationError[];
  previewColumns: { key: string; header: string }[];
}

export interface GlobalWorkbookSheetResult {
  entityType: ImportEntityType;
  spec: ImportEntitySpec;
  sheetName: string;
  totalRawRows: number;
  validRows: Record<string, any>[];
  errors: RowValidationError[];
  selected: boolean;
}

export interface CommitImportResult {
  importedCount: number;
  updatedCount: number;
  createdCount: number;
  linkedLotsCount: number;
}

export const IMPORT_ENTITY_SPECS: Record<ImportEntityType, ImportEntitySpec> = {
  inventory: {
    id: 'inventory',
    label: 'Médicaments & Stock (Catalogue)',
    shortLabel: 'Médicaments & Stock',
    collection: 'inventory',
    sheetName: 'Articles_Stock',
    filePrefix: 'Modele_Medicaments_Stock',
    description:
      'Catalogue complet des spécialités pharmaceutiques, tarifs USD, PUMP, seuils d’alerte et traçabilité initiale par lot.',
    upsertHint: 'Correspondance automatique par Code Produit (ou Code-Barres).',
    columns: [
      {
        key: 'code',
        header: 'Code*',
        required: true,
        type: 'string',
        description: 'Référence unique de l’article (ex: MED0013)',
        example1: 'MED0101',
        example2: 'MED0102',
        aliases: ['code', 'code produit', 'code article', 'sku', 'ref', 'reference'],
        width: 15,
      },
      {
        key: 'barcode',
        header: 'Code-Barres',
        required: false,
        type: 'string',
        description: 'Code EAN13 / CIP-13 du conditionnement',
        example1: '3400936012345',
        example2: '3400938199432',
        aliases: ['code barres', 'code-barres', 'barcode', 'ean', 'ean13', 'cip'],
        width: 18,
      },
      {
        key: 'name',
        header: 'Désignation*',
        required: true,
        type: 'string',
        description: 'Nom commercial / DCI du médicament',
        example1: 'Amoxicilline 500mg B/24',
        example2: 'Paracétamol 1000mg B/8',
        aliases: ['designation', 'nom', 'nom medicament', 'produit', 'libelle', 'name', 'medicament'],
        width: 30,
      },
      {
        key: 'formDosage',
        header: 'Forme / Dosage',
        required: false,
        type: 'string',
        description: 'Forme galénique et dosage',
        example1: 'Gélules 500 mg',
        example2: 'Comprimés effervescents 1 g',
        aliases: ['forme dosage', 'forme', 'dosage', 'presentation', 'formdosage'],
        width: 24,
      },
      {
        key: 'category',
        header: 'Catégorie',
        required: false,
        type: 'string',
        description: 'Classe thérapeutique (ex: Antibiotique, Antalgique)',
        example1: 'Antibiotique',
        example2: 'Antalgique',
        aliases: ['categorie', 'classe', 'famille', 'category'],
        width: 18,
      },
      {
        key: 'brand',
        header: 'Fabricant / Labo',
        required: false,
        type: 'string',
        description: 'Laboratoire fabricant ou marque',
        example1: 'Sanofi',
        example2: 'UPSA',
        aliases: ['fabricant', 'labo', 'laboratoire', 'marque', 'brand'],
        width: 18,
      },
      {
        key: 'stockLevel',
        header: 'Stock Actuel*',
        required: true,
        type: 'number',
        description: 'Quantité disponible en unités/boîtes (>= 0)',
        example1: 45,
        example2: 120,
        aliases: ['stock actuel', 'stock', 'qte', 'quantite', 'stocklevel', 'quantite en stock'],
        width: 14,
      },
      {
        key: 'minStock',
        header: 'Seuil Min',
        required: false,
        type: 'number',
        description: 'Seuil d’alerte réapprovisionnement',
        example1: 15,
        example2: 25,
        aliases: ['seuil min', 'seuil', 'stock min', 'minstock', 'alerte'],
        width: 12,
      },
      {
        key: 'purchasePriceUSD',
        header: 'Prix Achat USD',
        required: false,
        type: 'number',
        description: 'Coût d’achat PUMP en USD',
        example1: 3.2,
        example2: 1.4,
        aliases: ['prix achat usd', 'prix achat', 'pump', 'cout achat', 'purchasepriceusd'],
        width: 16,
      },
      {
        key: 'price',
        header: 'Prix Vente USD*',
        required: true,
        type: 'number',
        description: 'Prix de vente public en USD (>= 0)',
        example1: 5.5,
        example2: 2.5,
        aliases: ['prix vente usd', 'prix vente', 'prix', 'tarif', 'pv usd', 'price'],
        width: 16,
      },
      {
        key: 'unit',
        header: 'Unité',
        required: false,
        type: 'string',
        description: 'Conditionnement (Boîte, Flacon, Plaquette...)',
        example1: 'Boîte',
        example2: 'Boîte',
        aliases: ['unite', 'conditionnement', 'unit'],
        width: 12,
      },
      {
        key: 'prescriptionRequired',
        header: 'Ordonnance (OUI/NON)',
        required: false,
        type: 'boolean',
        description: 'OUI si délivrance sur ordonnance obligatoire, sinon NON',
        example1: 'OUI',
        example2: 'NON',
        aliases: ['ordonnance', 'ordonnance requise', 'prescriptionrequired', 'rx'],
        width: 20,
      },
      {
        key: 'expiryDate',
        header: 'Péremption (AAAA-MM-JJ)',
        required: false,
        type: 'date',
        description: 'Date d’expiration au format AAAA-MM-JJ (ex: 2028-06-30)',
        example1: '2028-06-30',
        example2: '2027-11-15',
        aliases: ['peremption', 'date peremption', 'expiration', 'dluo', 'expirydate'],
        width: 22,
      },
      {
        key: 'lotNumber',
        header: 'N° Lot',
        required: false,
        type: 'string',
        description: 'Numéro de lot fabricant (crée aussi le lot FEFO si renseigné)',
        example1: 'LT-AMX-2026',
        example2: 'LT-PAR-881',
        aliases: ['n lot', 'no lot', 'num lot', 'numero lot', 'lot', 'lotnumber'],
        width: 16,
      },
    ],
  },
  lots: {
    id: 'lots',
    label: 'Lots & Péremptions (FEFO)',
    shortLabel: 'Lots & Péremptions',
    collection: 'lots',
    sheetName: 'Lots_Peremptions',
    filePrefix: 'Modele_Lots_Peremptions',
    description:
      'Suivi des lots physiques par date limite d’utilisation (DLUO/DLP), emplacement rayon et statut quarantaine BPF.',
    upsertHint: 'Correspondance automatique par N° de Lot.',
    columns: [
      {
        key: 'lotNumber',
        header: 'N° Lot*',
        required: true,
        type: 'string',
        description: 'Identifiant unique du lot (ex: LT-2026-09)',
        example1: 'LT-2026-091',
        example2: 'LT-2026-092',
        aliases: ['n lot', 'no lot', 'numero lot', 'lot', 'lotnumber'],
        width: 18,
      },
      {
        key: 'productCode',
        header: 'Code Produit',
        required: false,
        type: 'string',
        description: 'Code article correspondant dans le catalogue',
        example1: 'MED0101',
        example2: 'MED0102',
        aliases: ['code produit', 'code article', 'code', 'productcode'],
        width: 15,
      },
      {
        key: 'productName',
        header: 'Médicament*',
        required: true,
        type: 'string',
        description: 'Désignation du médicament concerné',
        example1: 'Amoxicilline 500mg B/24',
        example2: 'Paracétamol 1000mg B/8',
        aliases: ['medicament', 'nom medicament', 'produit', 'designation', 'productname'],
        width: 30,
      },
      {
        key: 'expiryDate',
        header: 'Date Péremption (AAAA-MM-JJ)*',
        required: true,
        type: 'date',
        description: 'Date limite d’utilisation AAAA-MM-JJ',
        example1: '2028-04-30',
        example2: '2027-02-15',
        aliases: ['date peremption', 'peremption', 'expiration', 'expirydate', 'dluo'],
        width: 24,
      },
      {
        key: 'quantity',
        header: 'Quantité*',
        required: true,
        type: 'number',
        description: 'Nombre d’unités présentes dans ce lot',
        example1: 60,
        example2: 30,
        aliases: ['quantite', 'qte', 'stock', 'quantity'],
        width: 14,
      },
      {
        key: 'storageLocation',
        header: 'Emplacement',
        required: false,
        type: 'string',
        description: 'Rayon, armoire ou zone de stockage',
        example1: 'Rayon A · Étagère 2',
        example2: 'Chambre Froide B',
        aliases: ['emplacement', 'rayon', 'stockage', 'zone', 'storagelocation'],
        width: 24,
      },
      {
        key: 'quarantineStatus',
        header: 'Statut (DISPONIBLE/QUARANTAINE/DETRUIT)',
        required: false,
        type: 'enum',
        enumValues: ['DISPONIBLE', 'QUARANTAINE', 'DETRUIT'],
        description: 'DISPONIBLE, QUARANTAINE ou DETRUIT',
        example1: 'DISPONIBLE',
        example2: 'DISPONIBLE',
        aliases: ['statut', 'etat', 'quarantaine', 'quarantinestatus'],
        width: 26,
      },
    ],
  },
  suppliers: {
    id: 'suppliers',
    label: 'Fournisseurs & Grossistes',
    shortLabel: 'Fournisseurs',
    collection: 'suppliers',
    sheetName: 'Fournisseurs',
    filePrefix: 'Modele_Fournisseurs',
    description:
      'Répertoire des grossistes répartiteurs agréés, laboratoires partenaires, délais et indices de fiabilité.',
    upsertHint: 'Correspondance automatique par Raison Sociale.',
    columns: [
      {
        key: 'name',
        header: 'Raison Sociale*',
        required: true,
        type: 'string',
        description: 'Nom officiel du grossiste ou laboratoire',
        example1: 'UBIPHARM RDC SARL',
        example2: 'PHARMAGROS KINSHASA',
        aliases: ['raison sociale', 'nom', 'fournisseur', 'grossiste', 'name'],
        width: 30,
      },
      {
        key: 'country',
        header: 'Pays / Ville',
        required: false,
        type: 'string',
        description: 'Localisation du dépôt fournisseur',
        example1: 'RDC / Kinshasa',
        example2: 'RDC / Lubumbashi',
        aliases: ['pays ville', 'pays', 'ville', 'adresse', 'localisation', 'country'],
        width: 22,
      },
      {
        key: 'phone',
        header: 'Téléphone',
        required: false,
        type: 'string',
        description: 'Numéro de contact commandes',
        example1: '+243 81 400 2200',
        example2: '+243 99 710 8844',
        aliases: ['telephone', 'tel', 'contact', 'phone'],
        width: 20,
      },
      {
        key: 'delay',
        header: 'Délai Livraison',
        required: false,
        type: 'string',
        description: 'Délai moyen d’approvisionnement (ex: 24h, 48h)',
        example1: '24h',
        example2: '48h',
        aliases: ['delai livraison', 'delai', 'leadtime', 'delay'],
        width: 16,
      },
      {
        key: 'rating',
        header: 'Indice Fiabilité',
        required: false,
        type: 'string',
        description: 'Taux de conformité (ex: 98%)',
        example1: '99%',
        example2: '96%',
        aliases: ['indice fiabilite', 'fiabilite', 'score', 'rating'],
        width: 16,
      },
      {
        key: 'status',
        header: 'Statut Agrément',
        required: false,
        type: 'string',
        description: 'Ex: Agréé Ministère, Partenaire Or',
        example1: 'Agréé Ministère',
        example2: 'Partenaire Certifié',
        aliases: ['statut agrement', 'statut', 'agrement', 'status'],
        width: 22,
      },
    ],
  },
  patients: {
    id: 'patients',
    label: 'Dossiers Patients & Assurances',
    shortLabel: 'Patients',
    collection: 'patients',
    sheetName: 'Patients',
    filePrefix: 'Modele_Patients_Assurances',
    description:
      'Fiches patients, contacts, allergies connues, pathologies chroniques, assurances tiers-payant et fidélité.',
    upsertHint: 'Correspondance automatique par Code Patient (ou Nom Complet).',
    columns: [
      {
        key: 'code',
        header: 'Code Patient',
        required: false,
        type: 'string',
        description: 'Identifiant patient unique (généré si laissé vide)',
        example1: 'PAT-1001',
        example2: 'PAT-1002',
        aliases: ['code patient', 'code', 'id patient', 'dossier'],
        width: 16,
      },
      {
        key: 'fullName',
        header: 'Nom Complet*',
        required: true,
        type: 'string',
        description: 'Prénom et nom du patient',
        example1: 'MBUYI KABONGO Jean-Paul',
        example2: 'KASONGO MWADI Clarisse',
        aliases: ['nom complet', 'patient', 'nom', 'fullname', 'nom et prenom'],
        width: 30,
      },
      {
        key: 'phone',
        header: 'Téléphone',
        required: false,
        type: 'string',
        description: 'Téléphone du patient',
        example1: '+243 81 234 5678',
        example2: '+243 99 876 5432',
        aliases: ['telephone', 'tel', 'phone'],
        width: 18,
      },
      {
        key: 'address',
        header: 'Adresse',
        required: false,
        type: 'string',
        description: 'Quartier / Commune de résidence',
        example1: 'Gombe, Av. Lutèce 14',
        example2: 'Ngaliema, Ma Campagne',
        aliases: ['adresse', 'quartier', 'commune', 'address'],
        width: 26,
      },
      {
        key: 'age',
        header: 'Âge',
        required: false,
        type: 'number',
        description: 'Âge en années',
        example1: 42,
        example2: 31,
        aliases: ['age'],
        width: 10,
      },
      {
        key: 'gender',
        header: 'Sexe (M/F)',
        required: false,
        type: 'enum',
        enumValues: ['M', 'F'],
        description: 'M ou F',
        example1: 'M',
        example2: 'F',
        aliases: ['sexe', 'genre', 'gender'],
        width: 12,
      },
      {
        key: 'allergies',
        header: 'Allergies',
        required: false,
        type: 'string',
        description: 'Allergies connues (ou Aucune)',
        example1: 'Pénicillines',
        example2: 'Aucune connue',
        aliases: ['allergies', 'allergie'],
        width: 22,
      },
      {
        key: 'chronicConditions',
        header: 'Pathologies Chroniques',
        required: false,
        type: 'string',
        description: 'HTA, Diabète, Asthme...',
        example1: 'Hypertension artérielle',
        example2: 'Aucune',
        aliases: ['pathologies chroniques', 'pathologies', 'maladies', 'chronicconditions'],
        width: 24,
      },
      {
        key: 'insuranceName',
        header: 'Assurance / Mutuelle',
        required: false,
        type: 'string',
        description: 'Nom de l’assureur ou Aucune',
        example1: 'SONAS Santé',
        example2: 'RAWSUR Corporate',
        aliases: ['assurance', 'assurance mutuelle', 'mutuelle', 'insurancename'],
        width: 22,
      },
      {
        key: 'insuranceRate',
        header: 'Taux Couverture (%)',
        required: false,
        type: 'number',
        description: 'Pourcentage pris en charge (0 à 100)',
        example1: 80,
        example2: 70,
        aliases: ['taux couverture', 'couverture', 'taux assurance', 'insurancerate'],
        width: 18,
      },
      {
        key: 'fidelityPoints',
        header: 'Points Fidélité',
        required: false,
        type: 'number',
        description: 'Solde de points fidélité',
        example1: 150,
        example2: 40,
        aliases: ['points fidelite', 'points', 'fidelitypoints'],
        width: 14,
      },
      {
        key: 'fidelityTier',
        header: 'Niveau (BRONZE/SILVER/GOLD/PLATINUM)',
        required: false,
        type: 'enum',
        enumValues: ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'],
        description: 'BRONZE, SILVER, GOLD ou PLATINUM',
        example1: 'SILVER',
        example2: 'BRONZE',
        aliases: ['niveau', 'statut fidelite', 'tier', 'fidelitytier'],
        width: 22,
      },
    ],
  },
  prescriptions: {
    id: 'prescriptions',
    label: 'Ordonnances Médicales',
    shortLabel: 'Ordonnances',
    collection: 'prescriptions',
    sheetName: 'Ordonnances',
    filePrefix: 'Modele_Ordonnances',
    description:
      'Registre de reprise ou d’importation des ordonnances médicales avec prescripteurs et spécialités prescrites.',
    upsertHint: 'Correspondance automatique par N° Ordonnance.',
    columns: [
      {
        key: 'rxCode',
        header: 'N° Ordonnance',
        required: false,
        type: 'string',
        description: 'Numéro d’ordonnancier (généré automatiquement si vide)',
        example1: 'ORD-2026-01',
        example2: 'ORD-2026-02',
        aliases: ['n ordonnance', 'no ordonnance', 'numero ordonnance', 'rxcode', 'code'],
        width: 18,
      },
      {
        key: 'patientName',
        header: 'Patient*',
        required: true,
        type: 'string',
        description: 'Nom complet du patient',
        example1: 'MBUYI KABONGO Jean-Paul',
        example2: 'KASONGO MWADI Clarisse',
        aliases: ['patient', 'nom patient', 'patientname'],
        width: 28,
      },
      {
        key: 'doctorName',
        header: 'Médecin Prescripteur',
        required: false,
        type: 'string',
        description: 'Nom du médecin et/ou clinique',
        example1: 'Dr. Mukendi (Cliniques Univ.)',
        example2: 'Dr. Kalala (CMK)',
        aliases: ['medecin', 'medecin prescripteur', 'prescripteur', 'docteur', 'doctorname'],
        width: 28,
      },
      {
        key: 'prescribedMedicines',
        header: 'Médicaments (séparés par virgule)*',
        required: true,
        type: 'string',
        description: 'Liste des spécialités séparées par virgule (,)',
        example1: 'Amoxicilline 500mg, Paracétamol 1000mg',
        example2: 'Vitamine C 1000mg, Ibuprofène 400mg',
        aliases: ['medicaments', 'specialites', 'prescribedmedicines', 'produits'],
        width: 38,
      },
      {
        key: 'date',
        header: 'Date (AAAA-MM-JJ)',
        required: false,
        type: 'date',
        description: 'Date de prescription AAAA-MM-JJ',
        example1: '2026-11-18',
        example2: '2026-11-19',
        aliases: ['date', 'date ordonnance'],
        width: 18,
      },
      {
        key: 'status',
        header: 'Statut (DELIVRE/PARTIEL/EN_ATTENTE)',
        required: false,
        type: 'enum',
        enumValues: ['DELIVRE', 'PARTIEL', 'EN_ATTENTE'],
        description: 'DELIVRE, PARTIEL ou EN_ATTENTE',
        example1: 'DELIVRE',
        example2: 'EN_ATTENTE',
        aliases: ['statut', 'etat', 'status'],
        width: 24,
      },
      {
        key: 'notes',
        header: 'Posologie / Notes',
        required: false,
        type: 'string',
        description: 'Instructions posologiques',
        example1: '1 gelule 3x/jour pendant 7 jours',
        example2: 'Pendant les repas',
        aliases: ['posologie', 'notes', 'commentaire', 'observations'],
        width: 30,
      },
    ],
  },
  credits: {
    id: 'credits',
    label: 'Créances Clients & Assurances',
    shortLabel: 'Créances & Crédits',
    collection: 'credits',
    sheetName: 'Creances_Credits',
    filePrefix: 'Modele_Creances_Clients',
    description:
      'Soldes clients, factures tiers-payant assurances et créances entreprises à recouvrer.',
    upsertHint: 'Correspondance automatique par Référence Dossier.',
    columns: [
      {
        key: 'code',
        header: 'Référence',
        required: false,
        type: 'string',
        description: 'Référence du dossier crédit (générée si vide)',
        example1: 'CRD-2026-01',
        example2: 'CRD-2026-02',
        aliases: ['reference', 'ref', 'code', 'n dossier'],
        width: 16,
      },
      {
        key: 'clientName',
        header: 'Client / Assurance*',
        required: true,
        type: 'string',
        description: 'Nom du client, entreprise ou assureur débiteur',
        example1: 'SONAS Santé (Convention)',
        example2: 'Clinique Ngaliema',
        aliases: ['client', 'client assurance', 'assurance', 'debiteur', 'clientname'],
        width: 30,
      },
      {
        key: 'amountUSD',
        header: 'Montant USD*',
        required: true,
        type: 'number',
        description: 'Montant total dû en USD',
        example1: 245.5,
        example2: 88.0,
        aliases: ['montant usd', 'montant', 'somme', 'amountusd', 'dette'],
        width: 16,
      },
      {
        key: 'dueDate',
        header: 'Échéance (AAAA-MM-JJ)',
        required: false,
        type: 'date',
        description: 'Date d’échéance prévue (AAAA-MM-JJ)',
        example1: '2026-12-15',
        example2: '2026-12-30',
        aliases: ['echeance', 'date echeance', 'duedate'],
        width: 20,
      },
      {
        key: 'reason',
        header: 'Motif',
        required: false,
        type: 'string',
        description: 'Objet de la créance / facture associée',
        example1: 'Facture mensuelle tiers-payant Nov.',
        example2: 'Dotation urgence clinique',
        aliases: ['motif', 'objet', 'description', 'reason'],
        width: 30,
      },
      {
        key: 'status',
        header: 'Statut (EN_ATTENTE/REGLE)',
        required: false,
        type: 'enum',
        enumValues: ['EN_ATTENTE', 'REGLE'],
        description: 'EN_ATTENTE ou REGLE',
        example1: 'EN_ATTENTE',
        example2: 'EN_ATTENTE',
        aliases: ['statut', 'etat', 'status'],
        width: 22,
      },
    ],
  },
  procurement: {
    id: 'procurement',
    label: 'Bons de Commande (Achats)',
    shortLabel: 'Commandes Achats',
    collection: 'procurement',
    sheetName: 'Commandes_Achats',
    filePrefix: 'Modele_Commandes_Achats',
    description:
      'Importation de bons de commande grossistes et lignes d’approvisionnement avec calcul PUMP automatique.',
    upsertHint: 'Correspondance automatique par N° Bon (PO).',
    columns: [
      {
        key: 'poNumber',
        header: 'N° Bon (PO)',
        required: false,
        type: 'string',
        description: 'Numéro du bon de commande (généré si vide)',
        example1: 'PO-2026-101',
        example2: 'PO-2026-102',
        aliases: ['n bon', 'no bon', 'po', 'ponumber', 'numero commande'],
        width: 18,
      },
      {
        key: 'supplier',
        header: 'Fournisseur*',
        required: true,
        type: 'string',
        description: 'Nom du fournisseur grossiste',
        example1: 'UBIPHARM RDC SARL',
        example2: 'PHARMAGROS KINSHASA',
        aliases: ['fournisseur', 'grossiste', 'supplier'],
        width: 26,
      },
      {
        key: 'productCode',
        header: 'Code Produit',
        required: false,
        type: 'string',
        description: 'Code article dans l’inventaire',
        example1: 'MED0101',
        example2: 'MED0102',
        aliases: ['code produit', 'code', 'productcode'],
        width: 15,
      },
      {
        key: 'productName',
        header: 'Médicament*',
        required: true,
        type: 'string',
        description: 'Désignation du médicament commandé',
        example1: 'Amoxicilline 500mg B/24',
        example2: 'Paracétamol 1000mg B/8',
        aliases: ['medicament', 'produit', 'designation', 'productname'],
        width: 28,
      },
      {
        key: 'quantity',
        header: 'Quantité*',
        required: true,
        type: 'number',
        description: 'Quantité commandée',
        example1: 50,
        example2: 100,
        aliases: ['quantite', 'qte', 'quantity'],
        width: 14,
      },
      {
        key: 'unitCostUSD',
        header: 'Coût Unitaire USD*',
        required: true,
        type: 'number',
        description: 'Prix d’achat unitaire HT en USD',
        example1: 3.1,
        example2: 1.35,
        aliases: ['cout unitaire usd', 'cout unitaire', 'prix achat', 'unitcostusd'],
        width: 18,
      },
      {
        key: 'status',
        header: 'Statut (COMMANDE/RECEPTIONNE)',
        required: false,
        type: 'enum',
        enumValues: ['COMMANDE', 'RECEPTIONNE'],
        description: 'COMMANDE (en attente) ou RECEPTIONNE',
        example1: 'COMMANDE',
        example2: 'RECEPTIONNE',
        aliases: ['statut', 'etat', 'status'],
        width: 24,
      },
    ],
  },
  sales: {
    id: 'sales',
    label: 'Historique Factures & Ventes',
    shortLabel: 'Factures / Ventes',
    collection: 'sales',
    sheetName: 'Factures_Ventes',
    filePrefix: 'Modele_Factures_Ventes',
    description:
      'Reprise d’historique de facturation et encaissements comptoir depuis un autre logiciel ou fichier Excel.',
    upsertHint: 'Correspondance automatique par N° Ticket.',
    columns: [
      {
        key: 'ticketId',
        header: 'N° Ticket',
        required: false,
        type: 'string',
        description: 'Numéro de ticket ou facture (généré si vide)',
        example1: 'TCK-IMP-001',
        example2: 'TCK-IMP-002',
        aliases: ['n ticket', 'no ticket', 'ticket', 'facture', 'ticketid', 'numero'],
        width: 18,
      },
      {
        key: 'timestamp',
        header: 'Date (AAAA-MM-JJ)',
        required: false,
        type: 'date',
        description: 'Date de la vente (AAAA-MM-JJ)',
        example1: '2026-11-18',
        example2: '2026-11-19',
        aliases: ['date', 'date vente', 'timestamp'],
        width: 18,
      },
      {
        key: 'client',
        header: 'Client',
        required: false,
        type: 'string',
        description: 'Nom du client ou Client Comptoir',
        example1: 'Client Comptoir',
        example2: 'MBUYI Jean-Paul',
        aliases: ['client', 'patient', 'acheteur'],
        width: 24,
      },
      {
        key: 'name',
        header: 'Article(s) Délivré(s)*',
        required: true,
        type: 'string',
        description: 'Libellé du ou des articles vendus',
        example1: 'Amoxicilline 500mg B/24 (x2)',
        example2: 'Paracétamol 1000mg B/8 (x3)',
        aliases: ['article', 'articles', 'articles delivres', 'designation', 'medicament', 'name'],
        width: 32,
      },
      {
        key: 'quantity',
        header: 'Quantité*',
        required: true,
        type: 'number',
        description: 'Nombre total d’unités vendues',
        example1: 2,
        example2: 3,
        aliases: ['quantite', 'qte', 'quantity'],
        width: 12,
      },
      {
        key: 'totalUSD',
        header: 'Montant Total USD*',
        required: true,
        type: 'number',
        description: 'Montant encaissé en USD',
        example1: 11.0,
        example2: 7.5,
        aliases: ['montant total usd', 'montant usd', 'total usd', 'montant', 'totalusd'],
        width: 18,
      },
      {
        key: 'paymentMethod',
        header: 'Mode Paiement (ESPECES/AIRTEL/ORANGE/MPESA/CARTE)',
        required: false,
        type: 'enum',
        enumValues: ['ESPECES', 'AIRTEL', 'ORANGE', 'MPESA', 'CARTE'],
        description: 'ESPECES, AIRTEL, ORANGE, MPESA ou CARTE',
        example1: 'ESPECES',
        example2: 'MPESA',
        aliases: ['mode paiement', 'paiement', 'paymentmethod', 'reglement'],
        width: 28,
      },
      {
        key: 'cashier',
        header: 'Caissier',
        required: false,
        type: 'string',
        description: 'Nom de l’opérateur caisse',
        example1: 'Caissier Principal',
        example2: 'Pharm. Titulaire',
        aliases: ['caissier', 'operateur', 'vendeur', 'cashier'],
        width: 20,
      },
    ],
  },
};

export const IMPORT_ENTITY_ORDER: ImportEntityType[] = [
  'inventory',
  'lots',
  'suppliers',
  'patients',
  'prescriptions',
  'credits',
  'procurement',
  'sales',
];

/** Normalise une chaîne de titre de colonne pour une reconnaissance souple */
function normalizeHeader(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[*°/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Convertit un identifiant en clé Firestore/SQL sûre */
function slugifyDocId(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

/** Parse une valeur numérique même au format français ("12,50" ou "$ 12.50") */
function parseFlexibleNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw)
    .replace(/\s+/g, '')
    .replace(/[$€£]/g, '')
    .replace(/usd|cdf|fc/gi, '')
    .replace(/,/g, '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/** Parse un booléen depuis OUI/NON/TRUE/FALSE/1/0 */
function parseFlexibleBoolean(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const s = normalizeHeader(String(raw ?? ''));
  return ['oui', 'yes', 'true', 'vrai', '1', 'o', 'y'].includes(s);
}

/** Parse une date Excel (Date JS, numéro de série Excel, YYYY-MM-DD ou DD/MM/YYYY) -> YYYY-MM-DD */
function parseFlexibleDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(raw).trim();
  if (!str) return null;
  // ISO YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // Format français DD/MM/YYYY ou DD-MM-YYYY
  const frMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (frMatch) {
    const [, d, m, y] = frMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const parsedJs = new Date(str);
  if (!Number.isNaN(parsedJs.getTime())) {
    return parsedJs.toISOString().split('T')[0];
  }
  return null;
}

/** Construit une feuille modèle + ligne d'en-têtes + 2 exemples */
function buildEntityWorksheet(spec: ImportEntitySpec): XLSX.WorkSheet {
  const headers = spec.columns.map((c) => c.header);
  const row1 = spec.columns.map((c) => c.example1);
  const row2 = spec.columns.map((c) => c.example2);

  const ws = XLSX.utils.aoa_to_sheet([headers, row1, row2]);
  ws['!cols'] = spec.columns.map((c) => ({ wch: c.width || Math.max(c.header.length + 4, 16) }));
  return ws;
}

/** Construit une feuille Instructions explicative pour un ou plusieurs modèles */
function buildInstructionsWorksheet(specs: ImportEntitySpec[]): XLSX.WorkSheet {
  const rows: (string | number)[][] = [
    ['SHEKINAH PHARMA ERP — GUIDE D’IMPORTATION EXCEL (.xlsx)'],
    ['Instructions générales', '1. Remplissez vos données dans la feuille modèle sans supprimer la 1re ligne d’en-tête.'],
    ['Champs obligatoires (*)', '2. Les colonnes marquées d’un astérisque (*) sont obligatoires pour importer la ligne.'],
    ['Dates & Décimales', '3. Utilisez le format AAAA-MM-JJ pour les dates (ex: 2028-06-30). Virgules ou points sont acceptés pour les prix.'],
    ['Mise à jour / Doublons', '4. Si une ligne possède un Code/Référence déjà existant, vous pouvez choisir de la mettre à jour automatiquement.'],
    [],
    ['Module / Feuille', 'Colonne Excel', 'Statut', 'Format / Valeurs acceptées', 'Exemple'],
  ];

  for (const spec of specs) {
    for (const col of spec.columns) {
      rows.push([
        spec.sheetName,
        col.header,
        col.required ? 'Obligatoire (*)' : 'Optionnel',
        col.description,
        col.example1,
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 22 }, { wch: 30 }, { wch: 16 }, { wch: 52 }, { wch: 26 }];
  return ws;
}

/** Télécharge le modèle Excel (.xlsx) prêt à remplir pour un module précis */
export function downloadExcelTemplate(entityType: ImportEntityType): void {
  const spec = IMPORT_ENTITY_SPECS[entityType];
  const wb = XLSX.utils.book_new();

  const dataWs = buildEntityWorksheet(spec);
  XLSX.utils.book_append_sheet(wb, dataWs, spec.sheetName.slice(0, 31));

  const infoWs = buildInstructionsWorksheet([spec]);
  XLSX.utils.book_append_sheet(wb, infoWs, 'Instructions');

  const today = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `${spec.filePrefix}_${today}.xlsx`);
}

/** Télécharge le classeur Excel Global contenant les 8 feuilles modèles + Instructions */
export function downloadAllExcelTemplatesWorkbook(): void {
  const wb = XLSX.utils.book_new();

  for (const entityType of IMPORT_ENTITY_ORDER) {
    const spec = IMPORT_ENTITY_SPECS[entityType];
    const ws = buildEntityWorksheet(spec);
    XLSX.utils.book_append_sheet(wb, ws, spec.sheetName.slice(0, 31));
  }

  const infoWs = buildInstructionsWorksheet(IMPORT_ENTITY_ORDER.map((id) => IMPORT_ENTITY_SPECS[id]));
  XLSX.utils.book_append_sheet(wb, infoWs, 'Instructions');

  const today = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `Modele_Global_SHEKINAH_PHARMA_${today}.xlsx`);
}

/** Associe les colonnes d'une feuille à la définition d'une entité et calcule un score de correspondance */
function mapHeadersToColumns(
  rawHeaders: string[],
  spec: ImportEntitySpec
): { colByIndex: Map<number, ImportColumnSpec>; matchedCount: number; requiredMatched: number } {
  const colByIndex = new Map<number, ImportColumnSpec>();
  const usedKeys = new Set<string>();
  let requiredMatched = 0;

  rawHeaders.forEach((rawHeader, idx) => {
    const norm = normalizeHeader(rawHeader);
    if (!norm) return;

    const matched = spec.columns.find((col) => {
      if (usedKeys.has(col.key)) return false;
      const normColHeader = normalizeHeader(col.header);
      if (norm === normColHeader || norm === col.key.toLowerCase()) return true;
      return col.aliases.some((a) => normalizeHeader(a) === norm);
    });

    if (matched) {
      colByIndex.set(idx, matched);
      usedKeys.add(matched.key);
      if (matched.required) requiredMatched += 1;
    }
  });

  return {
    colByIndex,
    matchedCount: colByIndex.size,
    requiredMatched,
  };
}

/** Parse une feuille Excel précise selon une entité donnée */
function parseWorksheetForEntity(
  ws: XLSX.WorkSheet,
  sheetName: string,
  entityType: ImportEntityType
): ParsedImportResult {
  const spec = IMPORT_ENTITY_SPECS[entityType];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });

  // Trouver la ligne d'en-tête (la 1re ligne non vide dans les 5 premières)
  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(matrix.length, 6); i++) {
    const row = matrix[i];
    if (Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) {
    return {
      entityType,
      sheetName,
      totalRawRows: 0,
      validRows: [],
      errors: [{ rowNumber: 1, message: 'La feuille Excel est vide.' }],
      previewColumns: spec.columns.slice(0, 6).map((c) => ({ key: c.key, header: c.header.replace('*', '') })),
    };
  }

  const rawHeaders = (matrix[headerRowIndex] as unknown[]).map((h) => String(h ?? '').trim());
  const { colByIndex, matchedCount } = mapHeadersToColumns(rawHeaders, spec);

  if (matchedCount === 0) {
    return {
      entityType,
      sheetName,
      totalRawRows: 0,
      validRows: [],
      errors: [
        {
          rowNumber: headerRowIndex + 1,
          message: `Colonnes non reconnues pour « ${spec.label} ». Téléchargez le modèle officiel et réessayez.`,
        },
      ],
      previewColumns: spec.columns.slice(0, 6).map((c) => ({ key: c.key, header: c.header.replace('*', '') })),
    };
  }

  const validRows: Record<string, any>[] = [];
  const errors: RowValidationError[] = [];
  let totalRawRows = 0;

  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const rowArr = matrix[r];
    if (!Array.isArray(rowArr)) continue;
    const isEmpty = rowArr.every((cell) => String(cell ?? '').trim() === '');
    if (isEmpty) continue;

    totalRawRows += 1;
    const excelLineNumber = r + 1;
    const record: Record<string, any> = {};
    const rowErrors: string[] = [];

    colByIndex.forEach((colSpec, colIdx) => {
      const rawVal = rowArr[colIdx];
      const strVal = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();

      if (colSpec.type === 'number') {
        if (strVal === '') {
          if (colSpec.required) {
            rowErrors.push(`« ${colSpec.header.replace('*', '')} » manquant`);
          }
        } else {
          const parsedNum = parseFlexibleNumber(rawVal);
          if (parsedNum === null || parsedNum < 0) {
            rowErrors.push(`« ${colSpec.header.replace('*', '')} » invalide (${strVal})`);
          } else {
            record[colSpec.key] = parsedNum;
          }
        }
      } else if (colSpec.type === 'date') {
        if (strVal === '') {
          if (colSpec.required) {
            rowErrors.push(`« ${colSpec.header.replace('*', '')} » manquant`);
          }
        } else {
          const parsedDate = parseFlexibleDate(rawVal);
          if (!parsedDate) {
            rowErrors.push(`Date invalide pour « ${colSpec.header.replace('*', '')} » (${strVal})`);
          } else {
            record[colSpec.key] = parsedDate;
          }
        }
      } else if (colSpec.type === 'boolean') {
        record[colSpec.key] = parseFlexibleBoolean(rawVal);
      } else if (colSpec.type === 'enum') {
        if (strVal === '') {
          if (colSpec.required) {
            rowErrors.push(`« ${colSpec.header.replace('*', '')} » manquant`);
          }
        } else {
          const upper = strVal.toUpperCase().replace(/\s+/g, '_');
          const allowed = colSpec.enumValues || [];
          const exact = allowed.find((v) => v === upper);
          if (exact) {
            record[colSpec.key] = exact;
          } else {
            rowErrors.push(
              `Valeur non reconnue pour « ${colSpec.header.replace('*', '')} » : ${strVal} (attendu : ${allowed.join(' / ')})`
            );
          }
        }
      } else {
        if (strVal === '') {
          if (colSpec.required) {
            rowErrors.push(`« ${colSpec.header.replace('*', '')} » manquant`);
          }
        } else {
          record[colSpec.key] = strVal;
        }
      }
    });

    // Vérifier aussi les colonnes obligatoires qui n'étaient pas du tout présentes dans l'en-tête
    for (const colSpec of spec.columns) {
      if (colSpec.required && (record[colSpec.key] === undefined || record[colSpec.key] === '')) {
        const alreadyReported = rowErrors.some((e) => e.includes(colSpec.header.replace('*', '')));
        if (!alreadyReported) {
          rowErrors.push(`Colonne obligatoire « ${colSpec.header.replace('*', '')} » absente ou vide`);
        }
      }
    }

    if (rowErrors.length > 0) {
      errors.push({
        rowNumber: excelLineNumber,
        message: `Ligne ${excelLineNumber} : ${rowErrors.join(' ; ')}`,
      });
    } else {
      validRows.push(record);
    }
  }

  return {
    entityType,
    sheetName,
    totalRawRows,
    validRows,
    errors,
    previewColumns: spec.columns.slice(0, 6).map((c) => ({
      key: c.key,
      header: c.header.replace('*', ''),
    })),
  };
}

/** Parse un fichier Excel (.xlsx/.xls/.csv) pour une entité cible */
export async function parseExcelFileForEntity(
  file: File,
  entityType: ImportEntityType
): Promise<ParsedImportResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const spec = IMPORT_ENTITY_SPECS[entityType];

  const candidateNames = wb.SheetNames.filter(
    (n) => !normalizeHeader(n).startsWith('instruction')
  );
  const sheetsToCheck = candidateNames.length > 0 ? candidateNames : wb.SheetNames;

  // Priorité à une feuille dont le nom correspond ou ayant le plus de colonnes reconnues
  let bestSheetName = sheetsToCheck[0] || wb.SheetNames[0];
  let bestScore = -1;

  for (const name of sheetsToCheck) {
    const ws = wb.Sheets[name];
    const firstRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' }).slice(0, 3);
    const headerRow = firstRows.find((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')) || [];
    const { matchedCount } = mapHeadersToColumns(
      headerRow.map((h) => String(h ?? '')),
      spec
    );
    const nameBonus = normalizeHeader(name) === normalizeHeader(spec.sheetName) ? 10 : 0;
    const score = matchedCount + nameBonus;
    if (score > bestScore) {
      bestScore = score;
      bestSheetName = name;
    }
  }

  return parseWorksheetForEntity(wb.Sheets[bestSheetName], bestSheetName, entityType);
}

/** Détecte et parse toutes les feuilles d'un Classeur Excel Global multi-onglets */
export async function parseGlobalExcelWorkbook(file: File): Promise<GlobalWorkbookSheetResult[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const results: GlobalWorkbookSheetResult[] = [];
  const usedEntities = new Set<ImportEntityType>();

  for (const sheetName of wb.SheetNames) {
    if (normalizeHeader(sheetName).startsWith('instruction')) continue;
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' }).slice(0, 4);
    const headerRow = matrix.find((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')) || [];
    const rawHeaders = headerRow.map((h) => String(h ?? ''));

    // Trouver la meilleure entité correspondant à cette feuille
    let bestEntity: ImportEntityType | null = null;
    let bestScore = 0;

    for (const entityType of IMPORT_ENTITY_ORDER) {
      if (usedEntities.has(entityType)) continue;
      const spec = IMPORT_ENTITY_SPECS[entityType];
      const { matchedCount, requiredMatched } = mapHeadersToColumns(rawHeaders, spec);
      const nameExact = normalizeHeader(sheetName) === normalizeHeader(spec.sheetName) ? 20 : 0;
      const score = matchedCount * 2 + requiredMatched * 3 + nameExact;
      if (matchedCount >= 2 && score > bestScore) {
        bestScore = score;
        bestEntity = entityType;
      }
    }

    if (!bestEntity) continue;
    usedEntities.add(bestEntity);
    const parsed = parseWorksheetForEntity(ws, sheetName, bestEntity);
    results.push({
      entityType: bestEntity,
      spec: IMPORT_ENTITY_SPECS[bestEntity],
      sheetName,
      totalRawRows: parsed.totalRawRows,
      validRows: parsed.validRows,
      errors: parsed.errors,
      selected: parsed.validRows.length > 0,
    });
  }

  return results;
}

/** Enregistre les lignes validées dans la base active (PostgreSQL, SQLite, Cloud SQL ou Firestore) via erpDb */
export async function commitImportedRows(params: {
  siteId: string;
  entityType: ImportEntityType;
  rows: Record<string, any>[];
  exchangeRate: number;
  operator: string;
  upsertByCode: boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<CommitImportResult> {
  const { siteId, entityType, rows, exchangeRate, operator, upsertByCode, onProgress } = params;
  const spec = IMPORT_ENTITY_SPECS[entityType];
  const existing = upsertByCode ? await fetchCollectionOnce(siteId, spec.collection) : [];

  const existingByKey = new Map<string, any>();
  for (const item of existing) {
    const keys: string[] = [];
    if (entityType === 'inventory') {
      if (item.code) keys.push(String(item.code).trim().toLowerCase());
      if (item.barcode) keys.push(String(item.barcode).trim().toLowerCase());
    } else if (entityType === 'lots') {
      if (item.lotNumber) keys.push(String(item.lotNumber).trim().toLowerCase());
    } else if (entityType === 'suppliers') {
      if (item.name) keys.push(String(item.name).trim().toLowerCase());
    } else if (entityType === 'patients') {
      if (item.code) keys.push(String(item.code).trim().toLowerCase());
      if (item.fullName) keys.push(String(item.fullName).trim().toLowerCase());
    } else if (entityType === 'prescriptions') {
      if (item.rxCode) keys.push(String(item.rxCode).trim().toLowerCase());
    } else if (entityType === 'credits') {
      if (item.code) keys.push(String(item.code).trim().toLowerCase());
    } else if (entityType === 'procurement') {
      if (item.poNumber) keys.push(String(item.poNumber).trim().toLowerCase());
    } else if (entityType === 'sales') {
      if (item.ticketId) keys.push(String(item.ticketId).trim().toLowerCase());
    }
    for (const k of keys) {
      if (k && !existingByKey.has(k)) existingByKey.set(k, item);
    }
  }

  let existingProductsForLots: any[] = [];
  if (entityType === 'lots' || entityType === 'procurement') {
    existingProductsForLots = await fetchCollectionOnce(siteId, 'inventory');
  }

  const nowIso = new Date().toISOString();
  let updatedCount = 0;
  let createdCount = 0;
  let linkedLotsCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let matchedExisting: any = null;
    let docId = '';
    let payload: Record<string, any> = {};

    if (entityType === 'inventory') {
      const code = String(row.code).trim().toUpperCase();
      const barcode = String(row.barcode || `34009${Date.now().toString().slice(-6)}${String(i).padStart(2, '0')}`).trim();
      matchedExisting =
        (upsertByCode && (existingByKey.get(code.toLowerCase()) || existingByKey.get(barcode.toLowerCase()))) || null;
      docId = matchedExisting?.id || slugifyDocId(code) || `med_${Date.now()}_${i}`;

      const price = Math.max(0, Number(row.price) || 0);
      const purchase = row.purchasePriceUSD !== undefined ? Math.max(0, Number(row.purchasePriceUSD)) : Number((price * 0.65).toFixed(2));
      const stockLevel = Math.max(0, Math.round(Number(row.stockLevel) || 0));
      const minStock = row.minStock !== undefined ? Math.max(0, Math.round(Number(row.minStock))) : 10;
      const lotNo = row.lotNumber ? String(row.lotNumber).trim().toUpperCase() : matchedExisting?.lotNumber || '';
      const expiryDate = row.expiryDate || matchedExisting?.expiryDate || '2028-06-30';

      payload = {
        code,
        barcode,
        name: String(row.name).trim(),
        formDosage: String(row.formDosage || matchedExisting?.formDosage || 'Comprimés / Boîte').trim(),
        category: String(row.category || matchedExisting?.category || 'Général').trim(),
        brand: String(row.brand || matchedExisting?.brand || 'Laboratoire Agréé').trim(),
        stockLevel,
        minStock,
        purchasePriceUSD: purchase,
        price,
        equivCDF: Math.round(price * exchangeRate),
        unit: String(row.unit || matchedExisting?.unit || 'Boîte').trim(),
        prescriptionRequired: Boolean(row.prescriptionRequired),
        expiryDate,
        lotNumber: lotNo,
        updatedAt: nowIso,
      };

      await setErpDoc(siteId, 'inventory', docId, payload, true);

      // Si un numéro de lot et une date de péremption sont fournis, créer/mettre à jour le lot FEFO associé
      if (lotNo && expiryDate) {
        const lotId = slugifyDocId(lotNo) || `lot_${docId}`;
        await setErpDoc(
          siteId,
          'lots',
          lotId,
          {
            productId: docId,
            productCode: code,
            productName: payload.name,
            lotNumber: lotNo,
            expiryDate,
            quantity: stockLevel,
            initialQuantity: stockLevel,
            storageLocation: 'Rayon Principal',
            quarantineStatus: 'DISPONIBLE',
            updatedAt: nowIso,
            createdAt: nowIso,
          },
          true
        );
        linkedLotsCount += 1;
      }
    } else if (entityType === 'lots') {
      const lotNumber = String(row.lotNumber).trim().toUpperCase();
      matchedExisting = (upsertByCode && existingByKey.get(lotNumber.toLowerCase())) || null;
      docId = matchedExisting?.id || slugifyDocId(lotNumber) || `lot_${Date.now()}_${i}`;
      const productCode = String(row.productCode || '').trim().toUpperCase();
      const matchedProd = existingProductsForLots.find(
        (p) =>
          (productCode && String(p.code || '').toUpperCase() === productCode) ||
          String(p.name || '').toLowerCase() === String(row.productName).trim().toLowerCase()
      );
      const qty = Math.max(0, Math.round(Number(row.quantity) || 0));

      payload = {
        productId: matchedProd?.id || matchedExisting?.productId || productCode || docId,
        productCode: productCode || matchedProd?.code || matchedExisting?.productCode || '',
        productName: String(row.productName).trim(),
        lotNumber,
        expiryDate: row.expiryDate,
        quantity: qty,
        initialQuantity: matchedExisting?.initialQuantity || qty,
        storageLocation: String(row.storageLocation || matchedExisting?.storageLocation || 'Rayon Principal').trim(),
        quarantineStatus: row.quarantineStatus || matchedExisting?.quarantineStatus || 'DISPONIBLE',
        createdAt: matchedExisting?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await setErpDoc(siteId, 'lots', docId, payload, true);
    } else if (entityType === 'suppliers') {
      const supName = String(row.name).trim();
      matchedExisting = (upsertByCode && existingByKey.get(supName.toLowerCase())) || null;
      docId = matchedExisting?.id || slugifyDocId(supName) || `sup_${Date.now()}_${i}`;

      payload = {
        name: supName,
        country: String(row.country || matchedExisting?.country || 'RDC / Kinshasa').trim(),
        phone: String(row.phone || matchedExisting?.phone || '').trim(),
        delay: String(row.delay || matchedExisting?.delay || '48h').trim(),
        rating: String(row.rating || matchedExisting?.rating || '98%').trim(),
        status: String(row.status || matchedExisting?.status || 'Agréé Ministère').trim(),
        createdAt: matchedExisting?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await setErpDoc(siteId, 'suppliers', docId, payload, true);
    } else if (entityType === 'patients') {
      const fullName = String(row.fullName).trim();
      const code = String(row.code || `PAT-${Date.now().toString().slice(-4)}${i}`).trim().toUpperCase();
      matchedExisting =
        (upsertByCode && (existingByKey.get(code.toLowerCase()) || existingByKey.get(fullName.toLowerCase()))) || null;
      docId = matchedExisting?.id || slugifyDocId(code) || `pat_${Date.now()}_${i}`;

      payload = {
        code: matchedExisting?.code || code,
        fullName,
        phone: String(row.phone || matchedExisting?.phone || '').trim(),
        address: String(row.address || matchedExisting?.address || '').trim(),
        age: row.age !== undefined ? Math.max(0, Math.round(Number(row.age))) : matchedExisting?.age || 30,
        gender: row.gender || matchedExisting?.gender || 'M',
        allergies: String(row.allergies || matchedExisting?.allergies || 'Aucune connue').trim(),
        chronicConditions: String(row.chronicConditions || matchedExisting?.chronicConditions || 'Aucune').trim(),
        insuranceName: String(row.insuranceName || matchedExisting?.insuranceName || 'Aucune').trim(),
        insuranceRate: row.insuranceRate !== undefined ? Math.min(100, Math.max(0, Number(row.insuranceRate))) : matchedExisting?.insuranceRate || 0,
        fidelityPoints: row.fidelityPoints !== undefined ? Math.max(0, Math.round(Number(row.fidelityPoints))) : matchedExisting?.fidelityPoints || 0,
        fidelityTier: row.fidelityTier || matchedExisting?.fidelityTier || 'BRONZE',
        createdAt: matchedExisting?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await setErpDoc(siteId, 'patients', docId, payload, true);
    } else if (entityType === 'prescriptions') {
      const rxCode = String(row.rxCode || `ORD-${Date.now().toString().slice(-5)}${i}`).trim().toUpperCase();
      matchedExisting = (upsertByCode && existingByKey.get(rxCode.toLowerCase())) || null;
      docId = matchedExisting?.id || slugifyDocId(rxCode) || `rx_${Date.now()}_${i}`;
      const meds = String(row.prescribedMedicines || '')
        .split(/[,;]+/)
        .map((m) => m.trim())
        .filter(Boolean);

      payload = {
        rxCode,
        patientId: matchedExisting?.patientId || 'IMPORT',
        patientName: String(row.patientName).trim(),
        doctorName: String(row.doctorName || matchedExisting?.doctorName || 'Prescripteur Externe').trim(),
        prescribedMedicines: meds,
        date: row.date || new Date().toLocaleDateString(),
        status: row.status || 'DELIVRE',
        notes: String(row.notes || '').trim(),
        createdAt: matchedExisting?.createdAt || nowIso,
        dispensedBy: operator,
      };

      await setErpDoc(siteId, 'prescriptions', docId, payload, true);
    } else if (entityType === 'credits') {
      const code = String(row.code || `CRD-${Date.now().toString().slice(-4)}${i}`).trim().toUpperCase();
      matchedExisting = (upsertByCode && existingByKey.get(code.toLowerCase())) || null;
      docId = matchedExisting?.id || slugifyDocId(code) || `crd_${Date.now()}_${i}`;
      const amountUSD = Math.max(0, Number(row.amountUSD) || 0);

      payload = {
        code,
        clientName: String(row.clientName).trim(),
        amountUSD,
        amountCDF: Math.round(amountUSD * exchangeRate),
        dueDate: row.dueDate || new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0],
        reason: String(row.reason || 'Importation créance Excel').trim(),
        status: row.status || 'EN_ATTENTE',
        createdAt: matchedExisting?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await setErpDoc(siteId, 'credits', docId, payload, true);
    } else if (entityType === 'procurement') {
      const poNumber = String(row.poNumber || `PO-${Date.now().toString().slice(-5)}${i}`).trim().toUpperCase();
      matchedExisting = (upsertByCode && existingByKey.get(poNumber.toLowerCase())) || null;
      docId = matchedExisting?.id || slugifyDocId(poNumber) || `po_${Date.now()}_${i}`;
      const productCode = String(row.productCode || '').trim().toUpperCase();
      const matchedProd = existingProductsForLots.find(
        (p) =>
          (productCode && String(p.code || '').toUpperCase() === productCode) ||
          String(p.name || '').toLowerCase() === String(row.productName).trim().toLowerCase()
      );
      const quantity = Math.max(1, Math.round(Number(row.quantity) || 1));
      const unitCostUSD = Math.max(0, Number(row.unitCostUSD) || 0);
      const totalUSD = Number((quantity * unitCostUSD).toFixed(2));

      payload = {
        poNumber,
        productId: matchedProd?.id || productCode || docId,
        productCode: productCode || matchedProd?.code || '',
        productName: String(row.productName).trim(),
        supplier: String(row.supplier).trim(),
        quantity,
        unitCostUSD,
        totalUSD,
        totalCDF: Math.round(totalUSD * exchangeRate),
        status: row.status || 'COMMANDE',
        createdAt: matchedExisting?.createdAt || nowIso,
        orderedBy: operator,
      };

      await setErpDoc(siteId, 'procurement', docId, payload, true);
    } else if (entityType === 'sales') {
      const ticketId = String(row.ticketId || `TCK-IMP-${Date.now().toString().slice(-5)}${i}`).trim().toUpperCase();
      matchedExisting = (upsertByCode && existingByKey.get(ticketId.toLowerCase())) || null;
      docId = matchedExisting?.id || slugifyDocId(ticketId) || `sale_${Date.now()}_${i}`;
      const totalUSD = Math.max(0, Number(row.totalUSD) || 0);
      const quantity = Math.max(1, Math.round(Number(row.quantity) || 1));
      const ts = row.timestamp ? new Date(`${row.timestamp}T12:00:00`).toISOString() : nowIso;

      payload = {
        ticketId,
        client: String(row.client || 'Client Comptoir').trim(),
        name: String(row.name).trim(),
        quantity,
        totalUSD,
        amount: totalUSD,
        totalCDF: Math.round(totalUSD * exchangeRate),
        paymentMethod: row.paymentMethod || 'ESPECES',
        cashier: String(row.cashier || operator).trim(),
        timestamp: matchedExisting?.timestamp || ts,
        importedFromExcel: true,
      };

      await setErpDoc(siteId, 'sales', docId, payload, true);
    }

    if (matchedExisting) {
      updatedCount += 1;
    } else {
      createdCount += 1;
    }

    onProgress?.(i + 1, rows.length);
  }

  try {
    await createErpDoc(siteId, 'auditlogs', {
      userId: operator,
      action: `Importation Excel [${spec.shortLabel}] : ${rows.length} ligne(s) traitée(s) (${createdCount} créées, ${updatedCount} mises à jour${
        linkedLotsCount > 0 ? `, ${linkedLotsCount} lots FEFO associés` : ''
      })`,
      timestamp: nowIso,
    });
  } catch {
    // non-bloquant
  }

  return {
    importedCount: rows.length,
    updatedCount,
    createdCount,
    linkedLotsCount,
  };
}
