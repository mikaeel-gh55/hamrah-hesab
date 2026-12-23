import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ── 1. Users (ADMIN, ACCOUNTANT, and strictly-isolated INVESTOR portal accounts) ──
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(), // Firebase Auth UID when linked via Google Sign-In
  username: text('username').unique(), // Mobile or username for password login
  phone: text('phone'),
  email: text('email'),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('ACCOUNTANT'), // 'ADMIN' | 'ACCOUNTANT' | 'INVESTOR'
  investorId: integer('investor_id').references((): AnyPgColumn => investors.id), // Non-null only when role === 'INVESTOR'
  passwordHash: text('password_hash'), // scrypt salt:hash (never plaintext)
  isActive: boolean('is_active').notNull().default(true),
  tokenVersion: integer('token_version').notNull().default(1),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 2. Business Settings (single organization) ──────────────────────────────
export const businessSettings = pgTable('business_settings', {
  id: serial('id').primaryKey(),
  businessName: text('business_name').notNull().default('همراه حساب'),
  currency: text('currency').notNull().default('تومان'),
  defaultDueSoonDays: integer('default_due_soon_days').notNull().default(7),
  notes: text('notes'),
  updatedBy: integer('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 3. Business Cash / Bank Accounts ────────────────────────────────────────
export const cashAccounts = pgTable('cash_accounts', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  bankName: text('bank_name'),
  accountNumber: text('account_number'),
  openingBalance: bigint('opening_balance', { mode: 'bigint' }).notNull().default(sql`0`),
  reconciledBalance: bigint('reconciled_balance', { mode: 'bigint' }),
  reconciledAt: text('reconciled_at'), // ISO YYYY-MM-DD
  isActive: boolean('is_active').notNull().default(true),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 4. Customers (Financial entities only — NO login) ───────────────────────
export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  nationalId: text('national_id'),
  address: text('address'),
  notes: text('notes'),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 5. Colleagues / Business Partners (NO login) ────────────────────────────
export const colleagues = pgTable('colleagues', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  companyName: text('company_name'),
  phone: text('phone').notNull(),
  defaultCommissionRateBps: integer('default_commission_rate_bps').notNull().default(0), // 100 = 1.00%
  notes: text('notes'),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 6. Investors (Optional strictly-isolated login via users.investorId) ────
export const investors = pgTable('investors', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  defaultProfitRateBps: integer('default_profit_rate_bps').notNull().default(0), // Suggested default only (e.g., 350 = 3.5%)
  initialCapital: bigint('initial_capital', { mode: 'bigint' }).notNull().default(sql`0`),
  bankInfo: text('bank_info'),
  notes: text('notes'),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 7. Installment Sales Contracts ──────────────────────────────────────────
export const installmentContracts = pgTable('installment_contracts', {
  id: serial('id').primaryKey(),
  contractNumber: text('contract_number').notNull().unique(),
  customerId: integer('customer_id')
    .references(() => customers.id)
    .notNull(),
  productDescription: text('product_description').notNull(),
  saleAmount: bigint('sale_amount', { mode: 'bigint' }).notNull(),
  downPayment: bigint('down_payment', { mode: 'bigint' }).notNull().default(sql`0`),
  principalAmount: bigint('principal_amount', { mode: 'bigint' }).notNull(),
  interestOrFee: bigint('interest_or_fee', { mode: 'bigint' }).notNull().default(sql`0`),
  installmentCount: integer('installment_count').notNull(),
  paymentFrequency: text('payment_frequency').notNull().default('MONTHLY'), // MONTHLY | BIWEEKLY | WEEKLY | QUARTERLY | CUSTOM
  installmentAmount: bigint('installment_amount', { mode: 'bigint' }).notNull(),
  firstDueDate: text('first_due_date').notNull(), // ISO YYYY-MM-DD
  guarantees: text('guarantees'),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | COMPLETED | DEFAULTED | CANCELLED
  notes: text('notes'),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 8. Checks ───────────────────────────────────────────────────────────────
export const checks = pgTable(
  'checks',
  {
    id: serial('id').primaryKey(),
    checkNumber: text('check_number').notNull(),
    sayadId: text('sayad_id'), // Unique 16-digit Sayad ID when present
    issuerName: text('issuer_name').notNull(),
    issuerPhone: text('issuer_phone'),
    bankName: text('bank_name').notNull(),
    bankBranch: text('bank_branch'),
    accountNumber: text('account_number'),
    amount: bigint('amount', { mode: 'bigint' }).notNull(),
    issueDate: text('issue_date').notNull(), // ISO YYYY-MM-DD
    maturityDate: text('maturity_date').notNull(), // ISO YYYY-MM-DD
    receivedDate: text('received_date').notNull(), // ISO YYYY-MM-DD
    purpose: text('purpose'),
    relatedEntityType: text('related_entity_type'), // 'CUSTOMER' | 'COLLEAGUE' | null
    customerId: integer('customer_id').references(() => customers.id),
    colleagueId: integer('colleague_id').references(() => colleagues.id),
    contractId: integer('contract_id').references(() => installmentContracts.id),
    status: text('status').notNull().default('RECEIVED'), // RECEIVED | ASSIGNED | DUE_SOON | OVERDUE | COLLECTED | BOUNCED | RETURNED | SETTLED
    notes: text('notes'),
    frontImageRef: text('front_image_ref'), // Device-local IndexedDB ref label only
    backImageRef: text('back_image_ref'),
    collectedAt: text('collected_at'),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    sayadUniqueIdx: uniqueIndex('checks_sayad_id_unique').on(table.sayadId),
    numberBankIdx: index('checks_number_bank_idx').on(table.checkNumber, table.bankName),
    maturityIdx: index('checks_maturity_date_idx').on(table.maturityDate),
    statusIdx: index('checks_status_idx').on(table.status),
  }),
);

// ── 9. Installment Schedule Items ───────────────────────────────────────────
export const installmentSchedules = pgTable('installment_schedules', {
  id: serial('id').primaryKey(),
  contractId: integer('contract_id')
    .references(() => installmentContracts.id)
    .notNull(),
  installmentNo: integer('installment_no').notNull(),
  dueDate: text('due_date').notNull(), // ISO YYYY-MM-DD
  amount: bigint('amount', { mode: 'bigint' }).notNull(),
  paidAmount: bigint('paid_amount', { mode: 'bigint' }).notNull().default(sql`0`),
  status: text('status').notNull().default('PENDING'), // PENDING | PARTIAL | PAID | OVERDUE
  checkId: integer('check_id').references(() => checks.id),
  notes: text('notes'),
});

// ── 10. Check Status History ────────────────────────────────────────────────
export const checkStatusHistory = pgTable('check_status_history', {
  id: serial('id').primaryKey(),
  checkId: integer('check_id')
    .references(() => checks.id)
    .notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  reason: text('reason'),
  changedBy: integer('changed_by').references(() => users.id),
  changedByName: text('changed_by_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 11. Check Assignments to Investors ──────────────────────────────────────
export const checkAssignments = pgTable(
  'check_assignments',
  {
    id: serial('id').primaryKey(),
    checkId: integer('check_id')
      .references(() => checks.id)
      .notNull(),
    investorId: integer('investor_id')
      .references(() => investors.id)
      .notNull(),
    assignmentDate: text('assignment_date').notNull(), // ISO YYYY-MM-DD
    faceAmount: bigint('face_amount', { mode: 'bigint' }).notNull(),
    cashAdvance: bigint('cash_advance', { mode: 'bigint' }).notNull(),
    investorProfit: bigint('investor_profit', { mode: 'bigint' }).notNull(),
    settlementTerms: text('settlement_terms'),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | COLLECTED | BOUNCED | SETTLED | CANCELLED
    physicalHandedOver: boolean('physical_handed_over').notNull().default(false),
    physicalHandedOverAt: text('physical_handed_over_at'), // ISO YYYY-MM-DD
    investorConfirmationStatus: text('investor_confirmation_status').notNull().default('PENDING'), // PENDING | CONFIRMED | DISPUTED
    investorConfirmedAt: timestamp('investor_confirmed_at'),
    investorConfirmationNote: text('investor_confirmation_note'),
    cashAccountId: integer('cash_account_id').references(() => cashAccounts.id),
    notes: text('notes'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    checkUniqueIdx: uniqueIndex('check_assignments_check_id_active_unique')
      .on(table.checkId)
      .where(sql`${table.status} <> 'CANCELLED'`),
  }),
);

// ── 12. Bounced Checks ──────────────────────────────────────────────────────
export const bouncedChecks = pgTable(
  'bounced_checks',
  {
    id: serial('id').primaryKey(),
    checkId: integer('check_id')
      .references(() => checks.id)
      .notNull(),
    investorId: integer('investor_id').references(() => investors.id),
    bounceDate: text('bounce_date').notNull(), // ISO YYYY-MM-DD
    bounceReason: text('bounce_reason').notNull(),
    recoursePolicy: text('recourse_policy').notNull(), // 'OWNER_RECOURSE' | 'INVESTOR_COLLECTS'
    expectedReimbursement: bigint('expected_reimbursement', { mode: 'bigint' }).notNull().default(sql`0`),
    physicalCheckStatus: text('physical_check_status').notNull().default('WITH_OWNER'), // AT_BANK | WITH_INVESTOR | WITH_OWNER | RETURNED_TO_ISSUER
    settlementStatus: text('settlement_status').notNull().default('OPEN'), // OPEN | PARTIAL | SETTLED | NOT_APPLICABLE
    notes: text('notes'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    checkUniqueIdx: uniqueIndex('bounced_checks_check_id_unique').on(table.checkId),
  }),
);

// ── 13. Financial Transaction Ledger (Append-Only / Reversal Model) ─────────
export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    txCode: text('tx_code').notNull().unique(),
    txType: text('tx_type').notNull(),
    amount: bigint('amount', { mode: 'bigint' }).notNull(),
    direction: text('direction').notNull(), // 'IN' | 'OUT' | 'INTERNAL'
    txDate: text('tx_date').notNull(), // ISO YYYY-MM-DD
    cashAccountId: integer('cash_account_id').references(() => cashAccounts.id),
    counterCashAccountId: integer('counter_cash_account_id').references(() => cashAccounts.id),
    entityType: text('entity_type'), // 'CUSTOMER' | 'COLLEAGUE' | 'INVESTOR' | 'BUSINESS'
    entityId: integer('entity_id'),
    checkId: integer('check_id').references(() => checks.id),
    contractId: integer('contract_id').references(() => installmentContracts.id),
    assignmentId: integer('assignment_id').references(() => checkAssignments.id),
    bouncedCheckId: integer('bounced_check_id').references(() => bouncedChecks.id),
    description: text('description').notNull(),
    idempotencyKey: text('idempotency_key').unique(),
    reversalOfId: integer('reversal_of_id'),
    isReversed: boolean('is_reversed').notNull().default(false),
    approvalStatus: text('approval_status').notNull().default('AUTO_APPROVED'),
    createdBy: integer('created_by').references(() => users.id),
    createdByName: text('created_by_name'),
    auditRef: text('audit_ref'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    txDateIdx: index('transactions_date_idx').on(table.txDate),
    entityIdx: index('transactions_entity_idx').on(table.entityType, table.entityId),
    txTypeIdx: index('transactions_type_idx').on(table.txType),
  }),
);

// ── 14. Bounced Check Repayments (Partial & Full) ───────────────────────────
export const bouncedRepayments = pgTable('bounced_repayments', {
  id: serial('id').primaryKey(),
  bouncedCheckId: integer('bounced_check_id')
    .references(() => bouncedChecks.id)
    .notNull(),
  amount: bigint('amount', { mode: 'bigint' }).notNull(),
  repaymentDate: text('repayment_date').notNull(), // ISO YYYY-MM-DD
  cashAccountId: integer('cash_account_id').references(() => cashAccounts.id),
  description: text('description'),
  transactionId: integer('transaction_id').references(() => transactions.id),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 15. Approval Requests Workflow ──────────────────────────────────────────
export const approvalRequests = pgTable('approval_requests', {
  id: serial('id').primaryKey(),
  requestedBy: integer('requested_by')
    .references(() => users.id)
    .notNull(),
  requestedByName: text('requested_by_name').notNull(),
  operationType: text('operation_type').notNull(),
  targetTable: text('target_table').notNull(),
  targetId: integer('target_id'),
  summary: text('summary').notNull(),
  originalData: jsonb('original_data'),
  proposedData: jsonb('proposed_data'),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
  decidedBy: integer('decided_by').references(() => users.id),
  decidedByName: text('decided_by_name'),
  decisionNote: text('decision_note'),
  decidedAt: timestamp('decided_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 16. Immutable Audit Log ─────────────────────────────────────────────────
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorId: integer('actor_id').references(() => users.id),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  summary: text('summary').notNull(),
  beforeData: jsonb('before_data'),
  afterData: jsonb('after_data'),
  approvalRequestId: integer('approval_request_id').references(() => approvalRequests.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
