import type {
  FinancialAuditRecord,
  HostelBillingStore,
} from '@worker/modules/billing/billing.repository';

export type FinancialAccountType = 'CASH' | 'BANK' | 'UPI';
export type LedgerDirection = 'CREDIT' | 'DEBIT';
export type AccountTxSourceType =
  | 'OPENING_BALANCE'
  | 'STUDENT_PAYMENT'
  | 'EXPENSE_PAYMENT'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'RECONCILIATION_ADJUSTMENT'
  | 'REVERSAL';
export type ExpensePaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'REVERSED';
export type ExpensePaymentMethod =
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'UPI'
  | 'CARD'
  | 'OTHER';
export type RecurringFrequency =
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'QUARTERLY'
  | 'HALF_YEARLY'
  | 'YEARLY'
  | 'ANNUAL';
export type RecurringScheduleStatus =
  | 'ACTIVE'
  | 'PAUSED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'ENDED';
export type RecurringOccurrenceStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'DISMISSED'
  | 'POSTPONED';

export const DEFAULT_EXPENSE_CATEGORIES: ReadonlyArray<{
  code: string;
  name: string;
}> = [
  { code: 'ELECTRICITY', name: 'Electricity Bill' },
  { code: 'WATER', name: 'Water Bill' },
  { code: 'INTERNET_WIFI', name: 'Wi-Fi / Internet' },
  { code: 'FOOD_GROCERY', name: 'Food & Groceries' },
  { code: 'CLEANING_HOUSEKEEPING', name: 'Cleaning & Housekeeping' },
  { code: 'MAINTENANCE_REPAIRS', name: 'Repairs & Maintenance' },
  { code: 'STAFF_SALARIES', name: 'Staff Salaries' },
  { code: 'BUILDING_RENT', name: 'Rent / Property' },
  { code: 'GAS_FUEL', name: 'Gas / Fuel' },
  { code: 'FURNITURE_EQUIPMENT', name: 'Furniture & Equipment' },
  { code: 'TAXES_LICENSES', name: 'Taxes & Licenses' },
  { code: 'OTHER_EXPENSES', name: 'Other Expenses' },
];

export interface FinancialAccountRecord {
  readonly id: string;
  readonly name: string;
  readonly accountType: FinancialAccountType;
  readonly openingBalancePaise: number;
  readonly openingBalanceDate: string;
  readonly maskedReference: string | null;
  readonly isActive: boolean;
  readonly notes: string | null;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AccountTransactionRecord {
  readonly id: string;
  readonly accountId: string;
  readonly direction: LedgerDirection;
  readonly amountPaise: number;
  readonly currency: string;
  readonly transactionDate: string;
  readonly sourceType: AccountTxSourceType;
  readonly sourceId: string | null;
  readonly transferGroupId: string | null;
  readonly counterparty: string | null;
  readonly description: string;
  readonly idempotencyKey: string | null;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
}

export interface ExpenseCategoryRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isSystem: boolean;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

export interface RecurringExpenseScheduleRecord {
  readonly id: string;
  readonly scheduleName: string;
  readonly categoryId: string;
  readonly expectedAmountPaise: number;
  readonly frequency: RecurringFrequency;
  readonly intervalCount: number;
  readonly dayOfWeek: number | null;
  readonly dayOfMonth: number | null;
  readonly yearlyMonth: number | null;
  readonly yearlyDay: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly nextExpectedDate: string;
  readonly lastConfirmedDate: string | null;
  readonly vendorName: string | null;
  readonly defaultAccountId: string | null;
  readonly status: RecurringScheduleStatus;
  readonly notes: string | null;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface RecurringExpenseOccurrenceRecord {
  readonly id: string;
  readonly scheduleId: string;
  readonly occurrenceDate: string;
  readonly periodKey: string;
  readonly expectedAmountPaise: number;
  readonly status: RecurringOccurrenceStatus;
  readonly postponedToDate: string | null;
  readonly confirmedExpenseId: string | null;
  readonly decisionReason: string | null;
  readonly decidedByUserId: string | null;
  readonly decidedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface HostelExpenseRecord {
  readonly id: string;
  readonly expenseNumber: string;
  readonly title: string;
  readonly categoryId: string;
  readonly amountPaise: number;
  readonly paidPaise: number;
  readonly currency: string;
  readonly expenseDate: string;
  readonly dueDate: string | null;
  readonly vendorName: string | null;
  readonly paymentStatus: ExpensePaymentStatus;
  readonly recurringScheduleId: string | null;
  readonly schedulePeriodKey: string | null;
  readonly reversedAt: Date | null;
  readonly reversalReason: string | null;
  readonly notes: string | null;
  readonly idempotencyKey: string | null;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ExpensePaymentRecord {
  readonly id: string;
  readonly expenseId: string;
  readonly accountId: string;
  readonly amountPaise: number;
  readonly paymentDate: string;
  readonly paymentMethod: ExpensePaymentMethod;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
  readonly isReversal: boolean;
  readonly reversedPaymentId: string | null;
  readonly idempotencyKey: string | null;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
}

export interface ExpenseAttachmentRecord {
  readonly id: string;
  readonly expenseId: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
  readonly storageBackend: string;
  readonly objectKey: string;
  readonly uploadedByUserId: string | null;
  readonly createdAt: Date;
}

export interface FinanceStore {
  // Categories
  ensureDefaultCategories(): Promise<ExpenseCategoryRecord[]>;
  listExpenseCategories(): Promise<ExpenseCategoryRecord[]>;
  findExpenseCategoryById(id: string): Promise<ExpenseCategoryRecord | null>;
  createExpenseCategory(input: {
    code: string;
    name: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<ExpenseCategoryRecord>;
  updateExpenseCategory(
    id: string,
    patch: Partial<{ name: string; isActive: boolean }>,
    audit: { actorUserId: string; requestId?: string | null }
  ): Promise<ExpenseCategoryRecord>;
  countCategoryReferences(categoryId: string): Promise<number>;
  deleteExpenseCategory(
    id: string,
    actorUserId: string,
    requestId?: string | null
  ): Promise<void>;

  // Accounts & Ledger
  listAccounts(): Promise<FinancialAccountRecord[]>;
  findAccountById(id: string): Promise<FinancialAccountRecord | null>;
  createAccount(input: {
    name: string;
    accountType: FinancialAccountType;
    openingBalancePaise: number;
    openingBalanceDate: string;
    maskedReference: string | null;
    notes: string | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<FinancialAccountRecord>;
  listAccountTransactions(filter?: {
    accountId?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<AccountTransactionRecord[]>;
  transferBetweenAccountsAtomic(input: {
    fromAccountId: string;
    toAccountId: string;
    amountPaise: number;
    transactionDate: string;
    description: string;
    idempotencyKey: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<{
    transferGroupId: string;
    debitTx: AccountTransactionRecord;
    creditTx: AccountTransactionRecord;
  }>;
  reconcileAccountAtomic(input: {
    accountId: string;
    direction: LedgerDirection;
    adjustmentPaise: number;
    transactionDate: string;
    reason: string;
    statementBalancePaise: number;
    calculatedBalancePaise: number;
    idempotencyKey: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<AccountTransactionRecord>;
  recordStudentPaymentCredit(input: {
    accountId: string;
    paymentId: string;
    amountPaise: number;
    transactionDate: string;
    counterparty: string | null;
    description: string;
    idempotencyKey: string;
    actorUserId: string;
  }): Promise<AccountTransactionRecord | null>;

  // Expenses & Payments
  listExpenses(filter?: {
    categoryId?: string;
    paymentStatus?: ExpensePaymentStatus;
    fromDate?: string;
    toDate?: string;
  }): Promise<HostelExpenseRecord[]>;
  findExpenseById(id: string): Promise<HostelExpenseRecord | null>;
  findExpenseByIdempotencyKey(key: string): Promise<HostelExpenseRecord | null>;
  createExpenseAtomic(input: {
    expenseNumber: string;
    title: string;
    categoryId: string;
    amountPaise: number;
    expenseDate: string;
    dueDate: string | null;
    vendorName: string | null;
    recurringScheduleId: string | null;
    schedulePeriodKey: string | null;
    notes: string | null;
    idempotencyKey: string | null;
    initialPayment: {
      accountId: string;
      amountPaise: number;
      paymentDate: string;
      paymentMethod: ExpensePaymentMethod;
      referenceNumber: string | null;
      notes: string | null;
      idempotencyKey: string;
    } | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<{
    expense: HostelExpenseRecord;
    payment: ExpensePaymentRecord | null;
  }>;
  listExpensePayments(expenseId?: string): Promise<ExpensePaymentRecord[]>;
  recordExpensePaymentAtomic(input: {
    expenseId: string;
    accountId: string;
    amountPaise: number;
    paymentDate: string;
    paymentMethod: ExpensePaymentMethod;
    referenceNumber: string | null;
    notes: string | null;
    idempotencyKey: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<{
    expense: HostelExpenseRecord;
    payment: ExpensePaymentRecord;
  }>;
  reverseExpenseAtomic(input: {
    expenseId: string;
    reason: string;
    reversalDate: string;
    idempotencyKey: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<HostelExpenseRecord>;

  // Attachments
  listExpenseAttachments(expenseId: string): Promise<ExpenseAttachmentRecord[]>;
  findAttachmentById(id: string): Promise<ExpenseAttachmentRecord | null>;
  insertExpenseAttachment(input: {
    expenseId: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hex: string;
    storageBackend: string;
    objectKey: string;
    uploadedByUserId: string;
    requestId?: string | null;
  }): Promise<ExpenseAttachmentRecord>;
  deleteExpenseAttachment(
    attachmentId: string,
    actorUserId: string,
    requestId?: string | null
  ): Promise<void>;

  // Recurring Schedules
  listRecurringSchedules(): Promise<RecurringExpenseScheduleRecord[]>;
  findRecurringScheduleById(
    id: string
  ): Promise<RecurringExpenseScheduleRecord | null>;
  createRecurringSchedule(input: {
    scheduleName: string;
    categoryId: string;
    expectedAmountPaise: number;
    frequency: RecurringFrequency;
    intervalCount: number;
    dayOfWeek: number | null;
    dayOfMonth: number | null;
    yearlyMonth: number | null;
    yearlyDay: number | null;
    startDate: string;
    endDate: string | null;
    nextExpectedDate: string;
    vendorName: string | null;
    defaultAccountId: string | null;
    notes: string | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<RecurringExpenseScheduleRecord>;
  updateRecurringSchedule(
    id: string,
    patch: Partial<{
      scheduleName: string;
      categoryId: string;
      status: RecurringScheduleStatus;
      frequency: RecurringFrequency;
      intervalCount: number;
      dayOfWeek: number | null;
      dayOfMonth: number | null;
      yearlyMonth: number | null;
      yearlyDay: number | null;
      nextExpectedDate: string;
      lastConfirmedDate: string | null;
      endDate: string | null;
      expectedAmountPaise: number;
      vendorName: string | null;
      defaultAccountId: string | null;
      notes: string | null;
    }>,
    audit: {
      action: string;
      actorUserId: string;
      reason: string | null;
      requestId?: string | null;
    }
  ): Promise<RecurringExpenseScheduleRecord>;

  // Recurring Occurrences (Pending Confirmations)
  listRecurringOccurrences(filter?: {
    scheduleId?: string;
    status?: RecurringOccurrenceStatus;
  }): Promise<RecurringExpenseOccurrenceRecord[]>;
  findRecurringOccurrenceById(
    id: string
  ): Promise<RecurringExpenseOccurrenceRecord | null>;
  ensureRecurringOccurrence(input: {
    scheduleId: string;
    occurrenceDate: string;
    periodKey: string;
    expectedAmountPaise: number;
  }): Promise<RecurringExpenseOccurrenceRecord>;
  confirmOccurrenceAtomic(input: {
    occurrenceId: string;
    expenseNumber: string;
    title: string;
    categoryId: string;
    amountPaise: number;
    expenseDate: string;
    dueDate: string | null;
    vendorName: string | null;
    notes: string | null;
    idempotencyKey: string;
    initialPayment: {
      accountId: string;
      amountPaise: number;
      paymentDate: string;
      paymentMethod: ExpensePaymentMethod;
      referenceNumber: string | null;
      notes: string | null;
      idempotencyKey: string;
    } | null;
    nextExpectedDate: string;
    nextScheduleStatus: RecurringScheduleStatus | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<{
    occurrence: RecurringExpenseOccurrenceRecord;
    expense: HostelExpenseRecord;
    payment: ExpensePaymentRecord | null;
  }>;
  decideOccurrenceStatus(input: {
    occurrenceId: string;
    status: 'DISMISSED' | 'POSTPONED';
    postponedToDate: string | null;
    reason: string;
    nextExpectedDate: string | null;
    nextScheduleStatus: RecurringScheduleStatus | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<RecurringExpenseOccurrenceRecord>;
}

export type FinanceBillingDeps = Pick<
  HostelBillingStore,
  | 'listBuildings'
  | 'listRooms'
  | 'listBeds'
  | 'listStudents'
  | 'listInvoices'
  | 'listPayments'
  | 'listRefunds'
  | 'listAdjustments'
  | 'listAuditLogs'
  | 'recordAudit'
>;

export type { FinancialAuditRecord };
