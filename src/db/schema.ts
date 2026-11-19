import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').default('super_admin'),
  siteId: text('site_id').default('site1'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const sites = pgTable('sites', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull().unique(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  city: text('city'),
  address: text('address'),
  manager: text('manager'),
  posCount: integer('pos_count').default(1),
  isPrimary: boolean('is_primary').default(false),
  status: text('status').default('Actif'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const inventory = pgTable('inventory', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  category: text('category').default('Général'),
  unit: text('unit').default('Boîte'),
  priceUsd: doublePrecision('price_usd').notNull().default(0),
  pumpUsd: doublePrecision('pump_usd').notNull().default(0),
  stockLevel: integer('stock_level').notNull().default(0),
  minStock: integer('min_stock').notNull().default(5),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const lots = pgTable('lots', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  productId: text('product_id').notNull(),
  productName: text('product_name').notNull(),
  lotNumber: text('lot_number').notNull(),
  expiryDate: text('expiry_date').notNull(),
  quantity: integer('quantity').notNull().default(0),
  quarantineStatus: text('quarantine_status').notNull().default('DISPONIBLE'),
  storageLocation: text('storage_location').default('Magasin Central'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const sales = pgTable('sales', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  ticketId: text('ticket_id').notNull(),
  clientName: text('client_name').default('Client Comptoir'),
  paymentMethod: text('payment_method').notNull().default('ESPECES'),
  totalUsd: doublePrecision('total_usd').notNull().default(0),
  totalCdf: doublePrecision('total_cdf').notNull().default(0),
  itemsJson: jsonb('items_json'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const credits = pgTable('credits', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  code: text('code').notNull(),
  clientName: text('client_name').notNull(),
  amountUsd: doublePrecision('amount_usd').notNull().default(0),
  amountCdf: doublePrecision('amount_cdf').notNull().default(0),
  status: text('status').notNull().default('EN_ATTENTE'),
  dueDate: text('due_date'),
  reason: text('reason'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const patients = pgTable('patients', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  code: text('code').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  address: text('address'),
  age: integer('age'),
  gender: text('gender').default('M'),
  allergies: text('allergies'),
  chronicConditions: text('chronic_conditions'),
  insuranceName: text('insurance_name'),
  insuranceRate: integer('insurance_rate').default(0),
  fidelityPoints: integer('fidelity_points').default(50),
  fidelityTier: text('fidelity_tier').default('SILVER'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const prescriptions = pgTable('prescriptions', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  rxCode: text('rx_code').notNull(),
  patientName: text('patient_name').notNull(),
  doctorName: text('doctor_name').notNull(),
  medicinesJson: jsonb('medicines_json'),
  status: text('status').notNull().default('DELIVRE'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  email: text('email'),
  city: text('city'),
  paymentTerms: text('payment_terms'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  poNumber: text('po_number').notNull(),
  supplierName: text('supplier_name').notNull(),
  productName: text('product_name').notNull(),
  quantity: integer('quantity').notNull().default(1),
  unitCostUsd: doublePrecision('unit_cost_usd').notNull().default(0),
  totalUsd: doublePrecision('total_usd').notNull().default(0),
  status: text('status').notNull().default('EN_ATTENTE'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  userId: text('user_id').notNull(),
  action: text('action').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey(),
  payload: jsonb('payload').notNull(),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const syncEvents = pgTable('sync_events', {
  id: serial('id').primaryKey(),
  siteKey: text('site_key').notNull(),
  collectionName: text('collection_name').notNull(),
  recordId: text('record_id').notNull(),
  direction: text('direction').notNull().default('PG_TO_FIREBASE'),
  status: text('status').notNull().default('SYNCED'),
  userId: integer('user_id').references(() => users.id),
  syncedAt: timestamp('synced_at').defaultNow(),
});

export const erpRecords = pgTable(
  'erp_records',
  {
    id: serial('id').primaryKey(),
    siteKey: text('site_key').notNull(),
    collectionName: text('collection_name').notNull(),
    docId: text('doc_id').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('erp_records_site_col_doc_idx').on(
      table.siteKey,
      table.collectionName,
      table.docId
    ),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  syncEvents: many(syncEvents),
}));

export const syncEventsRelations = relations(syncEvents, ({ one }) => ({
  user: one(users, {
    fields: [syncEvents.userId],
    references: [users.id],
  }),
}));
