import { AppError } from '@worker/types/errors';
import type {
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  FinanceBillingDeps,
  FinanceStore,
  FinancialAccountType,
  LedgerDirection,
  RecurringFrequency,
} from './finance.types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertIsoDate(val: string, label: string): string {
  const t = val.trim();
  if (!ISO_DATE_RE.test(t)) {
    throw new AppError('INVALID_DATE', `${label} must be YYYY-MM-DD.`, 400);
  }
  return t;
}

function assertPositivePaise(val: number, label: string): number {
  if (!Number.isInteger(val) || val <= 0 || val > 10_000_000_000) {
    throw new AppError(
      'INVALID_AMOUNT',
      `${label} must be a positive integer paise amount.`,
      400
    );
  }
  return val;
}

function daysInMonthUtc(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function computeInitialOccurrenceDate(input: {
  startDate: string;
  frequency: RecurringFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  yearlyMonth?: number | null;
  yearlyDay?: number | null;
}): string {
  const [yStr, mStr, dStr] = input.startDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);

  if (
    input.frequency === 'WEEKLY' &&
    typeof input.dayOfWeek === 'number' &&
    input.dayOfWeek >= 0 &&
    input.dayOfWeek <= 6
  ) {
    const startDt = new Date(Date.UTC(y, m, d));
    const currentDow = startDt.getUTCDay();
    const diff = (input.dayOfWeek - currentDow + 7) % 7;
    startDt.setUTCDate(startDt.getUTCDate() + diff);
    return startDt.toISOString().slice(0, 10);
  }

  if (
    input.frequency === 'MONTHLY' &&
    typeof input.dayOfMonth === 'number' &&
    input.dayOfMonth >= 1 &&
    input.dayOfMonth <= 31
  ) {
    const clamped = Math.min(input.dayOfMonth, daysInMonthUtc(y, m));
    const candidate = new Date(Date.UTC(y, m, clamped))
      .toISOString()
      .slice(0, 10);
    if (candidate >= input.startDate) return candidate;
    const nextM = m + 1;
    const nextY = y + Math.floor(nextM / 12);
    const normM = nextM % 12;
    const nextClamped = Math.min(input.dayOfMonth, daysInMonthUtc(nextY, normM));
    return new Date(Date.UTC(nextY, normM, nextClamped))
      .toISOString()
      .slice(0, 10);
  }

  if (
    (input.frequency === 'YEARLY' || input.frequency === 'ANNUAL') &&
    typeof input.yearlyMonth === 'number' &&
    input.yearlyMonth >= 1 &&
    input.yearlyMonth <= 12
  ) {
    const targetM = input.yearlyMonth - 1;
    const targetD = input.yearlyDay ?? d;
    const clamped = Math.min(targetD, daysInMonthUtc(y, targetM));
    const candidate = new Date(Date.UTC(y, targetM, clamped))
      .toISOString()
      .slice(0, 10);
    if (candidate >= input.startDate) return candidate;
    const nextClamped = Math.min(targetD, daysInMonthUtc(y + 1, targetM));
    return new Date(Date.UTC(y + 1, targetM, nextClamped))
      .toISOString()
      .slice(0, 10);
  }

  return input.startDate;
}

export function advanceScheduleDate(
  isoDate: string,
  freq: RecurringFrequency,
  opts?: {
    intervalCount?: number;
    dayOfMonth?: number | null;
    yearlyMonth?: number | null;
    yearlyDay?: number | null;
  }
): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  const interval = Math.max(1, opts?.intervalCount ?? 1);

  if (freq === 'DAILY') {
    const dt = new Date(Date.UTC(y, m, d + interval));
    return dt.toISOString().slice(0, 10);
  }

  if (freq === 'WEEKLY') {
    const dt = new Date(Date.UTC(y, m, d + 7 * interval));
    return dt.toISOString().slice(0, 10);
  }

  if (freq === 'YEARLY' || freq === 'ANNUAL') {
    const targetY = y + interval;
    const targetM =
      typeof opts?.yearlyMonth === 'number' &&
      opts.yearlyMonth >= 1 &&
      opts.yearlyMonth <= 12
        ? opts.yearlyMonth - 1
        : m;
    const desiredD = opts?.yearlyDay ?? d;
    const clamped = Math.min(desiredD, daysInMonthUtc(targetY, targetM));
    return new Date(Date.UTC(targetY, targetM, clamped))
      .toISOString()
      .slice(0, 10);
  }

  const monthsPerStep =
    freq === 'MONTHLY' ? 1 : freq === 'QUARTERLY' ? 3 : 6;
  const totalMonths = monthsPerStep * interval;
  const target = new Date(Date.UTC(y, m + totalMonths, 1));
  const desiredDay = opts?.dayOfMonth ?? d;
  const clampedDay = Math.min(
    desiredDay,
    daysInMonthUtc(target.getUTCFullYear(), target.getUTCMonth())
  );
  return new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), clampedDay)
  )
    .toISOString()
    .slice(0, 10);
}

function isStudentEligibleForIncome(
  st: {
    studentId: string;
    residencyStatus: string;
    accountStatus: string;
  },
  beds: ReadonlyArray<{
    assignedStudentId: string | null;
    roomId: string;
    status: string;
  }>,
  roomById: Map<string, { id: string; buildingId: string | null; status: string }>,
  bldById: Map<string, { id: string; isActive: boolean }>
): boolean {
  if (st.residencyStatus !== 'ACTIVE' || st.accountStatus !== 'ACTIVE') {
    return false;
  }
  return beds.some((b) => {
    if (b.assignedStudentId !== st.studentId || b.status !== 'OCCUPIED') {
      return false;
    }
    const rm = roomById.get(b.roomId);
    if (!rm || rm.status === 'INACTIVE') return false;
    if (rm.buildingId) {
      const bld = bldById.get(rm.buildingId);
      if (!bld || !bld.isActive) return false;
    }
    return true;
  });
}

export class HostelFinanceService {
  constructor(
    private readonly store: FinanceStore,
    private readonly billingDeps: FinanceBillingDeps
  ) {}

  async listCategories() {
    return this.store.ensureDefaultCategories();
  }

  async createCategory(input: {
    actorUserId: string;
    name: string;
    requestId?: string | null;
  }) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 100) {
      throw new AppError(
        'INVALID_INPUT',
        'Category name must be between 2 and 100 characters.',
        400
      );
    }
    const existing = await this.store.ensureDefaultCategories();
    if (existing.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
      throw new AppError(
        'DUPLICATE_CATEGORY_NAME',
        `Expense category "${name}" already exists.`,
        409
      );
    }
    const slug = name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36);
    const code = `CUSTOM_${slug || 'CAT'}_${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    return this.store.createExpenseCategory({
      code,
      name,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async updateCategory(input: {
    actorUserId: string;
    categoryId: string;
    name?: string;
    isActive?: boolean;
    requestId?: string | null;
  }) {
    const existingCat = await this.store.findExpenseCategoryById(
      input.categoryId
    );
    if (!existingCat) {
      throw new AppError('NOT_FOUND', 'Expense category not found.', 404);
    }
    if (existingCat.isSystem) {
      throw new AppError(
        'SYSTEM_CATEGORY_PROTECTED',
        'Default system categories cannot be renamed or deactivated.',
        409
      );
    }
    const patch: Partial<{ name: string; isActive: boolean }> = {};
    if (typeof input.name === 'string') {
      const trimmed = input.name.trim();
      if (trimmed.length < 2 || trimmed.length > 100) {
        throw new AppError(
          'INVALID_INPUT',
          'Category name must be between 2 and 100 characters.',
          400
        );
      }
      const all = await this.store.listExpenseCategories();
      if (
        all.some(
          (c) =>
            c.id !== input.categoryId &&
            c.name.trim().toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        throw new AppError(
          'DUPLICATE_CATEGORY_NAME',
          `Expense category "${trimmed}" already exists.`,
          409
        );
      }
      patch.name = trimmed;
    }
    if (typeof input.isActive === 'boolean') {
      patch.isActive = input.isActive;
    }
    return this.store.updateExpenseCategory(input.categoryId, patch, {
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async deleteCategory(input: {
    actorUserId: string;
    categoryId: string;
    requestId?: string | null;
  }) {
    const existingCat = await this.store.findExpenseCategoryById(
      input.categoryId
    );
    if (!existingCat) {
      throw new AppError('NOT_FOUND', 'Expense category not found.', 404);
    }
    if (existingCat.isSystem) {
      throw new AppError(
        'SYSTEM_CATEGORY_PROTECTED',
        'Default system categories cannot be deleted.',
        409
      );
    }
    const refCount = await this.store.countCategoryReferences(input.categoryId);
    if (refCount > 0) {
      throw new AppError(
        'CATEGORY_IN_USE',
        'This category is referenced by existing expenses or schedules. Deactivate it instead.',
        409
      );
    }
    await this.store.deleteExpenseCategory(
      input.categoryId,
      input.actorUserId,
      input.requestId
    );
  }

  async listAccountsWithBalances() {
    const [accounts, txs] = await Promise.all([
      this.store.listAccounts(),
      this.store.listAccountTransactions(),
    ]);
    return accounts.map((acc) => {
      const accTxs = txs.filter((t) => t.accountId === acc.id);
      const totalCreditsPaise = accTxs
        .filter((t) => t.direction === 'CREDIT')
        .reduce((s, t) => s + t.amountPaise, 0);
      const totalDebitsPaise = accTxs
        .filter((t) => t.direction === 'DEBIT')
        .reduce((s, t) => s + t.amountPaise, 0);
      const currentBalancePaise =
        acc.openingBalancePaise + totalCreditsPaise - totalDebitsPaise;
      return {
        ...acc,
        totalCreditsPaise,
        totalDebitsPaise,
        currentBalancePaise,
        transactionCount: accTxs.length,
      };
    });
  }

  async createAccount(input: {
    actorUserId: string;
    name: string;
    accountType: FinancialAccountType;
    openingBalancePaise: number;
    openingBalanceDate: string;
    maskedReference?: string | null;
    notes?: string | null;
    requestId?: string | null;
  }) {
    const name = input.name.trim();
    if (name.length < 2) {
      throw new AppError('INVALID_INPUT', 'Account name is required.', 400);
    }
    if (
      !Number.isInteger(input.openingBalancePaise) ||
      input.openingBalancePaise < 0
    ) {
      throw new AppError(
        'INVALID_AMOUNT',
        'Opening balance must be a non-negative integer paise amount.',
        400
      );
    }
    const openingBalanceDate = assertIsoDate(
      input.openingBalanceDate,
      'Opening balance date'
    );
    return this.store.createAccount({
      name,
      accountType: input.accountType,
      openingBalancePaise: input.openingBalancePaise,
      openingBalanceDate,
      maskedReference: input.maskedReference?.trim() || null,
      notes: input.notes?.trim() || null,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async listAccountTransactions(filter?: {
    accountId?: string;
    fromDate?: string;
    toDate?: string;
  }) {
    return this.store.listAccountTransactions(filter);
  }

  async transferBetweenAccounts(input: {
    actorUserId: string;
    fromAccountId: string;
    toAccountId: string;
    amountPaise: number;
    transactionDate: string;
    description: string;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }) {
    if (input.fromAccountId === input.toAccountId) {
      throw new AppError(
        'SAME_ACCOUNT_TRANSFER',
        'Source and destination accounts must be different.',
        400
      );
    }
    const amountPaise = assertPositivePaise(input.amountPaise, 'Transfer amount');
    const transactionDate = assertIsoDate(
      input.transactionDate,
      'Transfer date'
    );
    const description =
      input.description.trim() || 'Internal account transfer';
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `xfer:${input.fromAccountId}:${input.toAccountId}:${transactionDate}:${amountPaise}:${crypto.randomUUID()}`;
    return this.store.transferBetweenAccountsAtomic({
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amountPaise,
      transactionDate,
      description,
      idempotencyKey,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async reconcileAccountBalance(input: {
    actorUserId: string;
    accountId: string;
    statementBalancePaise: number;
    transactionDate: string;
    reason: string;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'A clear reason is required for balance reconciliation.',
        400
      );
    }
    if (
      !Number.isInteger(input.statementBalancePaise) ||
      input.statementBalancePaise < 0
    ) {
      throw new AppError(
        'INVALID_AMOUNT',
        'Statement balance must be a non-negative integer paise amount.',
        400
      );
    }
    const transactionDate = assertIsoDate(
      input.transactionDate,
      'Reconciliation date'
    );
    const accounts = await this.listAccountsWithBalances();
    const target = accounts.find((a) => a.id === input.accountId);
    if (!target) {
      throw new AppError('NOT_FOUND', 'Financial account not found.', 404);
    }
    const diff = input.statementBalancePaise - target.currentBalancePaise;
    if (diff === 0) {
      throw new AppError(
        'NO_DIFFERENCE',
        'Statement balance already matches calculated balance.',
        400
      );
    }
    const direction: LedgerDirection = diff > 0 ? 'CREDIT' : 'DEBIT';
    const adjustmentPaise = Math.abs(diff);
    return this.store.reconcileAccountAtomic({
      accountId: input.accountId,
      direction,
      adjustmentPaise,
      transactionDate,
      reason,
      statementBalancePaise: input.statementBalancePaise,
      calculatedBalancePaise: target.currentBalancePaise,
      idempotencyKey:
        input.idempotencyKey?.trim() ||
        `recon:${input.accountId}:${transactionDate}:${crypto.randomUUID()}`,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async listExpenses(filter?: {
    categoryId?: string;
    paymentStatus?: ExpensePaymentStatus;
    fromDate?: string;
    toDate?: string;
  }) {
    const [categories, expenses] = await Promise.all([
      this.store.ensureDefaultCategories(),
      this.store.listExpenses(filter),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    return expenses.map((e) => ({
      ...e,
      categoryName: catMap.get(e.categoryId)?.name ?? 'Other Expenses',
      remainingPaise:
        e.paymentStatus === 'REVERSED'
          ? 0
          : Math.max(0, e.amountPaise - e.paidPaise),
    }));
  }

  async getExpenseDetail(expenseId: string) {
    const expense = await this.store.findExpenseById(expenseId);
    if (!expense) {
      throw new AppError('NOT_FOUND', 'Expense not found.', 404);
    }
    const [categories, payments, attachments, accounts] = await Promise.all([
      this.store.ensureDefaultCategories(),
      this.store.listExpensePayments(expenseId),
      this.store.listExpenseAttachments(expenseId),
      this.store.listAccounts(),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    return {
      expense: {
        ...expense,
        categoryName: catMap.get(expense.categoryId)?.name ?? 'Other Expenses',
        remainingPaise:
          expense.paymentStatus === 'REVERSED'
            ? 0
            : Math.max(0, expense.amountPaise - expense.paidPaise),
      },
      payments: payments.map((p) => ({
        ...p,
        accountName: accMap.get(p.accountId)?.name ?? p.accountId,
      })),
      attachments,
    };
  }

  async createExpense(input: {
    actorUserId: string;
    title: string;
    categoryId: string;
    amountPaise: number;
    expenseDate: string;
    dueDate?: string | null;
    vendorName?: string | null;
    notes?: string | null;
    idempotencyKey?: string | null;
    initialPayment?: {
      accountId: string;
      amountPaise: number;
      paymentMethod: ExpensePaymentMethod;
      referenceNumber?: string | null;
      notes?: string | null;
    } | null;
    requestId?: string | null;
  }) {
    const title = input.title.trim();
    if (title.length < 2) {
      throw new AppError('INVALID_INPUT', 'Expense title is required.', 400);
    }
    const amountPaise = assertPositivePaise(input.amountPaise, 'Expense amount');
    const expenseDate = assertIsoDate(input.expenseDate, 'Expense date');
    const dueDate = input.dueDate?.trim()
      ? assertIsoDate(input.dueDate, 'Due date')
      : null;

    if (input.idempotencyKey?.trim()) {
      const existing = await this.store.findExpenseByIdempotencyKey(
        input.idempotencyKey.trim()
      );
      if (existing) {
        return { expense: existing, payment: null, idempotentReplay: true };
      }
    }

    const categories = await this.store.ensureDefaultCategories();
    if (!categories.some((c) => c.id === input.categoryId)) {
      throw new AppError('NOT_FOUND', 'Expense category not found.', 404);
    }

    let initialPay: {
      accountId: string;
      amountPaise: number;
      paymentDate: string;
      paymentMethod: ExpensePaymentMethod;
      referenceNumber: string | null;
      notes: string | null;
      idempotencyKey: string;
    } | null = null;

    if (input.initialPayment) {
      const payAmt = assertPositivePaise(
        input.initialPayment.amountPaise,
        'Initial payment amount'
      );
      if (payAmt > amountPaise) {
        throw new AppError(
          'EXCEEDS_EXPENSE_AMOUNT',
          'Initial payment cannot exceed expense total.',
          400
        );
      }
      const acc = await this.store.findAccountById(
        input.initialPayment.accountId
      );
      if (!acc || !acc.isActive) {
        throw new AppError(
          'NOT_FOUND',
          'Selected payment account not found or inactive.',
          404
        );
      }
      initialPay = {
        accountId: acc.id,
        amountPaise: payAmt,
        paymentDate: expenseDate,
        paymentMethod: input.initialPayment.paymentMethod,
        referenceNumber: input.initialPayment.referenceNumber?.trim() || null,
        notes: input.initialPayment.notes?.trim() || null,
        idempotencyKey: input.idempotencyKey?.trim()
          ? `${input.idempotencyKey.trim()}:initpay`
          : `exp-init:${crypto.randomUUID()}`,
      };
    }

    const expenseNumber = `EXP-${expenseDate.replace(/-/g, '').slice(0, 6)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const created = await this.store.createExpenseAtomic({
      expenseNumber,
      title,
      categoryId: input.categoryId,
      amountPaise,
      expenseDate,
      dueDate,
      vendorName: input.vendorName?.trim() || null,
      recurringScheduleId: null,
      schedulePeriodKey: null,
      notes: input.notes?.trim() || null,
      idempotencyKey: input.idempotencyKey?.trim() || null,
      initialPayment: initialPay,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
    return { ...created, idempotentReplay: false };
  }

  async recordExpensePayment(input: {
    actorUserId: string;
    expenseId: string;
    accountId: string;
    amountPaise: number;
    paymentDate: string;
    paymentMethod: ExpensePaymentMethod;
    referenceNumber?: string | null;
    notes?: string | null;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }) {
    const amountPaise = assertPositivePaise(input.amountPaise, 'Payment amount');
    const paymentDate = assertIsoDate(input.paymentDate, 'Payment date');
    return this.store.recordExpensePaymentAtomic({
      expenseId: input.expenseId,
      accountId: input.accountId,
      amountPaise,
      paymentDate,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber?.trim() || null,
      notes: input.notes?.trim() || null,
      idempotencyKey:
        input.idempotencyKey?.trim() ||
        `exppay:${input.expenseId}:${paymentDate}:${amountPaise}:${crypto.randomUUID()}`,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async reverseExpense(input: {
    actorUserId: string;
    expenseId: string;
    reason: string;
    reversalDate?: string;
    requestId?: string | null;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'A clear reason is required to reverse an expense.',
        400
      );
    }
    const reversalDate = input.reversalDate
      ? assertIsoDate(input.reversalDate, 'Reversal date')
      : new Date().toISOString().slice(0, 10);
    return this.store.reverseExpenseAtomic({
      expenseId: input.expenseId,
      reason,
      reversalDate,
      idempotencyKey: `exprev:${input.expenseId}`,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async listRecurringSchedules() {
    const [categories, schedules, accounts] = await Promise.all([
      this.store.ensureDefaultCategories(),
      this.store.listRecurringSchedules(),
      this.store.listAccounts(),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    return schedules.map((s) => ({
      ...s,
      categoryName: catMap.get(s.categoryId)?.name ?? 'Other Expenses',
      defaultAccountName: s.defaultAccountId
        ? (accMap.get(s.defaultAccountId)?.name ?? null)
        : null,
    }));
  }

  async createRecurringSchedule(input: {
    actorUserId: string;
    scheduleName: string;
    categoryId: string;
    expectedAmountPaise: number;
    frequency: RecurringFrequency;
    intervalCount?: number;
    dayOfWeek?: number | null;
    dayOfMonth?: number | null;
    yearlyMonth?: number | null;
    yearlyDay?: number | null;
    startDate: string;
    endDate?: string | null;
    vendorName?: string | null;
    defaultAccountId?: string | null;
    notes?: string | null;
    asOfDate?: string;
    requestId?: string | null;
  }) {
    const scheduleName = input.scheduleName.trim();
    if (scheduleName.length < 2) {
      throw new AppError('INVALID_INPUT', 'Schedule name is required.', 400);
    }
    const expectedAmountPaise = assertPositivePaise(
      input.expectedAmountPaise,
      'Expected amount'
    );
    const startDate = assertIsoDate(input.startDate, 'Start date');
    const endDate = input.endDate?.trim()
      ? assertIsoDate(input.endDate, 'End date')
      : null;
    if (endDate && endDate < startDate) {
      throw new AppError(
        'INVALID_DATE_RANGE',
        'End date cannot be earlier than start date.',
        400
      );
    }
    const intervalCount = Math.max(1, Math.round(input.intervalCount ?? 1));
    const dayOfWeek =
      typeof input.dayOfWeek === 'number' &&
      input.dayOfWeek >= 0 &&
      input.dayOfWeek <= 6
        ? Math.round(input.dayOfWeek)
        : null;
    const dayOfMonth =
      typeof input.dayOfMonth === 'number' &&
      input.dayOfMonth >= 1 &&
      input.dayOfMonth <= 31
        ? Math.round(input.dayOfMonth)
        : input.frequency === 'MONTHLY'
          ? Number(startDate.slice(8, 10))
          : null;
    const yearlyMonth =
      typeof input.yearlyMonth === 'number' &&
      input.yearlyMonth >= 1 &&
      input.yearlyMonth <= 12
        ? Math.round(input.yearlyMonth)
        : input.frequency === 'YEARLY' || input.frequency === 'ANNUAL'
          ? Number(startDate.slice(5, 7))
          : null;
    const yearlyDay =
      typeof input.yearlyDay === 'number' &&
      input.yearlyDay >= 1 &&
      input.yearlyDay <= 31
        ? Math.round(input.yearlyDay)
        : input.frequency === 'YEARLY' || input.frequency === 'ANNUAL'
          ? Number(startDate.slice(8, 10))
          : null;

    const categories = await this.store.ensureDefaultCategories();
    const cat = categories.find((c) => c.id === input.categoryId);
    if (!cat || !cat.isActive) {
      throw new AppError(
        'NOT_FOUND',
        'Active expense category not found.',
        404
      );
    }

    const firstOccurrence = computeInitialOccurrenceDate({
      startDate,
      frequency: input.frequency,
      dayOfWeek,
      dayOfMonth,
      yearlyMonth,
      yearlyDay,
    });

    const created = await this.store.createRecurringSchedule({
      scheduleName,
      categoryId: input.categoryId,
      expectedAmountPaise,
      frequency: input.frequency,
      intervalCount,
      dayOfWeek,
      dayOfMonth,
      yearlyMonth,
      yearlyDay,
      startDate,
      endDate,
      nextExpectedDate: firstOccurrence,
      vendorName: input.vendorName?.trim() || null,
      defaultAccountId: input.defaultAccountId?.trim() || null,
      notes: input.notes?.trim() || null,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });

    const asOf = input.asOfDate ?? new Date().toISOString().slice(0, 10);
    if (firstOccurrence <= asOf && (!endDate || firstOccurrence <= endDate)) {
      await this.store.ensureRecurringOccurrence({
        scheduleId: created.id,
        occurrenceDate: firstOccurrence,
        periodKey: firstOccurrence,
        expectedAmountPaise: created.expectedAmountPaise,
      });
    }

    return created;
  }

  async updateRecurringSchedule(input: {
    actorUserId: string;
    scheduleId: string;
    scheduleName?: string;
    categoryId?: string;
    expectedAmountPaise?: number;
    frequency?: RecurringFrequency;
    intervalCount?: number;
    dayOfWeek?: number | null;
    dayOfMonth?: number | null;
    yearlyMonth?: number | null;
    yearlyDay?: number | null;
    endDate?: string | null;
    vendorName?: string | null;
    defaultAccountId?: string | null;
    notes?: string | null;
    reason?: string | null;
    requestId?: string | null;
  }) {
    const existing = await this.store.findRecurringScheduleById(
      input.scheduleId
    );
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Recurring schedule not found.', 404);
    }
    if (
      existing.status === 'ENDED' ||
      existing.status === 'CANCELLED' ||
      existing.status === 'COMPLETED'
    ) {
      throw new AppError(
        'SCHEDULE_CLOSED',
        `Cannot edit a ${existing.status.toLowerCase()} recurring schedule.`,
        409
      );
    }
    const patch: Parameters<FinanceStore['updateRecurringSchedule']>[1] = {};
    if (typeof input.scheduleName === 'string') {
      const n = input.scheduleName.trim();
      if (n.length < 2)
        throw new AppError('INVALID_INPUT', 'Schedule name is required.', 400);
      patch.scheduleName = n;
    }
    if (typeof input.categoryId === 'string') {
      patch.categoryId = input.categoryId;
    }
    if (typeof input.expectedAmountPaise === 'number') {
      patch.expectedAmountPaise = assertPositivePaise(
        input.expectedAmountPaise,
        'Expected amount'
      );
    }
    if (input.frequency) patch.frequency = input.frequency;
    if (typeof input.intervalCount === 'number') {
      patch.intervalCount = Math.max(1, Math.round(input.intervalCount));
    }
    if (input.dayOfWeek !== undefined) patch.dayOfWeek = input.dayOfWeek;
    if (input.dayOfMonth !== undefined) patch.dayOfMonth = input.dayOfMonth;
    if (input.yearlyMonth !== undefined) patch.yearlyMonth = input.yearlyMonth;
    if (input.yearlyDay !== undefined) patch.yearlyDay = input.yearlyDay;
    if (input.endDate !== undefined) {
      const ed = input.endDate?.trim()
        ? assertIsoDate(input.endDate, 'End date')
        : null;
      if (ed && ed < existing.startDate) {
        throw new AppError(
          'INVALID_DATE_RANGE',
          'End date cannot be earlier than start date.',
          400
        );
      }
      patch.endDate = ed;
    }
    if (input.vendorName !== undefined) {
      patch.vendorName = input.vendorName?.trim() || null;
    }
    if (input.defaultAccountId !== undefined) {
      patch.defaultAccountId = input.defaultAccountId?.trim() || null;
    }
    if (input.notes !== undefined) {
      patch.notes = input.notes?.trim() || null;
    }
    return this.store.updateRecurringSchedule(input.scheduleId, patch, {
      action: 'RECURRING_SCHEDULE_UPDATED',
      actorUserId: input.actorUserId,
      reason: input.reason?.trim() || 'Updated future recurring schedule',
      requestId: input.requestId,
    });
  }

  async updateRecurringScheduleStatus(input: {
    actorUserId: string;
    scheduleId: string;
    status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'COMPLETED' | 'ENDED';
    reason?: string | null;
    requestId?: string | null;
  }) {
    const existing = await this.store.findRecurringScheduleById(
      input.scheduleId
    );
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Recurring schedule not found.', 404);
    }
    if (
      (existing.status === 'ENDED' ||
        existing.status === 'CANCELLED' ||
        existing.status === 'COMPLETED') &&
      input.status === 'ACTIVE'
    ) {
      throw new AppError(
        'SCHEDULE_CLOSED',
        `${existing.status} schedules cannot be resumed.`,
        409
      );
    }
    return this.store.updateRecurringSchedule(
      input.scheduleId,
      { status: input.status },
      {
        action: `RECURRING_SCHEDULE_${input.status}`,
        actorUserId: input.actorUserId,
        reason: input.reason?.trim() || `Schedule marked ${input.status}`,
        requestId: input.requestId,
      }
    );
  }

  async syncDueOccurrences(asOfDate?: string) {
    const asOf = asOfDate
      ? assertIsoDate(asOfDate, 'As-of date')
      : new Date().toISOString().slice(0, 10);
    const schedules = await this.store.listRecurringSchedules();
    const createdOrExisting = [];
    for (const sch of schedules) {
      if (sch.status !== 'ACTIVE') continue;
      if (sch.nextExpectedDate > asOf) continue;
      if (sch.endDate && sch.nextExpectedDate > sch.endDate) continue;
      const occ = await this.store.ensureRecurringOccurrence({
        scheduleId: sch.id,
        occurrenceDate: sch.nextExpectedDate,
        periodKey: sch.nextExpectedDate,
        expectedAmountPaise: sch.expectedAmountPaise,
      });
      createdOrExisting.push(occ);
    }
    return createdOrExisting;
  }

  async listPendingConfirmations(asOfDate?: string) {
    await this.syncDueOccurrences(asOfDate);
    const [occurrences, schedules, categories, accounts] = await Promise.all([
      this.store.listRecurringOccurrences(),
      this.store.listRecurringSchedules(),
      this.store.ensureDefaultCategories(),
      this.store.listAccounts(),
    ]);
    const schMap = new Map(schedules.map((s) => [s.id, s]));
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    return occurrences
      .filter((o) => o.status === 'PENDING' || o.status === 'POSTPONED')
      .map((o) => {
        const sch = schMap.get(o.scheduleId);
        return {
          ...o,
          scheduleName: sch?.scheduleName ?? 'Recurring Expense',
          frequency: sch?.frequency ?? 'MONTHLY',
          categoryId: sch?.categoryId ?? '',
          categoryName: sch
            ? (catMap.get(sch.categoryId)?.name ?? 'Other Expenses')
            : 'Other Expenses',
          vendorName: sch?.vendorName ?? null,
          defaultAccountId: sch?.defaultAccountId ?? null,
          defaultAccountName: sch?.defaultAccountId
            ? (accMap.get(sch.defaultAccountId)?.name ?? null)
            : null,
          scheduleStatus: sch?.status ?? 'ACTIVE',
        };
      });
  }

  async confirmPendingOccurrence(input: {
    actorUserId: string;
    occurrenceId: string;
    actualAmountPaise: number;
    expenseDate: string;
    paidAmountPaise?: number;
    accountId?: string | null;
    paymentMethod?: ExpensePaymentMethod;
    referenceNumber?: string | null;
    vendorName?: string | null;
    notes?: string | null;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }) {
    const occ = await this.store.findRecurringOccurrenceById(
      input.occurrenceId
    );
    if (!occ) {
      throw new AppError('NOT_FOUND', 'Pending occurrence not found.', 404);
    }
    if (occ.status === 'CONFIRMED') {
      throw new AppError(
        'ALREADY_CONFIRMED',
        'This occurrence has already been confirmed.',
        409
      );
    }
    if (occ.status === 'DISMISSED') {
      throw new AppError(
        'ALREADY_DISMISSED',
        'Dismissed occurrences cannot be confirmed.',
        409
      );
    }
    const schedule = await this.store.findRecurringScheduleById(occ.scheduleId);
    if (!schedule) {
      throw new AppError('NOT_FOUND', 'Recurring schedule not found.', 404);
    }

    const amountPaise = assertPositivePaise(
      input.actualAmountPaise,
      'Actual expense amount'
    );
    const expenseDate = assertIsoDate(input.expenseDate, 'Expense date');
    const paidPaise = Math.max(0, Math.round(input.paidAmountPaise ?? 0));
    if (paidPaise > amountPaise) {
      throw new AppError(
        'INVALID_PAYMENT_AMOUNT',
        'Paid amount cannot exceed total expense amount.',
        400
      );
    }

    let resolvedAccountId: string | null = input.accountId?.trim() || null;
    if (paidPaise > 0 && !resolvedAccountId) {
      if (input.paymentMethod === 'CASH') {
        const cashAcc = await this.resolveOrCreateDefaultCashAccount(
          input.actorUserId,
          input.requestId
        );
        resolvedAccountId = cashAcc.id;
      } else {
        throw new AppError(
          'ACCOUNT_REQUIRED',
          input.paymentMethod === 'UPI'
            ? 'Select a UPI account for UPI payment.'
            : 'Select a Bank account for Bank payment.',
          400
        );
      }
    }

    const idempotencyKey =
      input.idempotencyKey?.trim() || `occ:${occ.id}:${occ.occurrenceDate}`;
    const existingExp =
      await this.store.findExpenseByIdempotencyKey(idempotencyKey);
    if (existingExp) {
      throw new AppError(
        'DUPLICATE_OCCURRENCE_CONFIRMATION',
        'An expense has already been confirmed for this occurrence.',
        409
      );
    }

    const nextDate = advanceScheduleDate(
      occ.occurrenceDate,
      schedule.frequency,
      {
        intervalCount: schedule.intervalCount,
        dayOfMonth: schedule.dayOfMonth,
        yearlyMonth: schedule.yearlyMonth,
        yearlyDay: schedule.yearlyDay,
      }
    );
    const shouldComplete = Boolean(
      schedule.endDate && nextDate > schedule.endDate
    );

    const expenseNumber = `REC-${occ.occurrenceDate.replace(/-/g, '').slice(0, 6)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const result = await this.store.confirmOccurrenceAtomic({
      occurrenceId: occ.id,
      expenseNumber,
      title: `${schedule.scheduleName} (${occ.periodKey})`,
      categoryId: schedule.categoryId,
      amountPaise,
      expenseDate,
      dueDate: occ.occurrenceDate,
      vendorName: input.vendorName?.trim() ?? schedule.vendorName,
      notes:
        input.notes?.trim() ??
        schedule.notes ??
        `Confirmed from recurring schedule "${schedule.scheduleName}".`,
      idempotencyKey,
      initialPayment:
        paidPaise > 0 && resolvedAccountId
          ? {
              accountId: resolvedAccountId,
              amountPaise: paidPaise,
              paymentDate: expenseDate,
              paymentMethod: input.paymentMethod ?? 'CASH',
              referenceNumber: input.referenceNumber?.trim() || null,
              notes: input.notes?.trim() || null,
              idempotencyKey: `occ-pay:${occ.id}:${paidPaise}`,
            }
          : null,
      nextExpectedDate: nextDate,
      nextScheduleStatus: shouldComplete ? 'COMPLETED' : null,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });

    return result;
  }

  private async resolveOrCreateDefaultCashAccount(
    actorUserId: string,
    requestId?: string | null
  ) {
    const accounts = await this.store.listAccounts();
    const activeCash = accounts.find(
      (a) => a.accountType === 'CASH' && a.isActive
    );
    if (activeCash) return activeCash;
    const anyCash = accounts.find((a) => a.accountType === 'CASH');
    if (anyCash) return anyCash;
    try {
      return await this.store.createAccount({
        name: 'Cash in Hand',
        accountType: 'CASH',
        openingBalancePaise: 0,
        openingBalanceDate: new Date().toISOString().slice(0, 10),
        maskedReference: null,
        notes: 'Default hostel cash ledger account',
        actorUserId,
        requestId,
      });
    } catch {
      const retry = await this.store.listAccounts();
      const found = retry.find((a) => a.accountType === 'CASH');
      if (found) return found;
      throw new AppError(
        'CASH_ACCOUNT_UNAVAILABLE',
        'Could not resolve default Cash account.',
        500
      );
    }
  }

  async resolveAccountForStudentPayment(input: {
    actorUserId: string;
    paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI_MANUAL';
    accountId?: string | null;
    requestId?: string | null;
  }) {
    const trimmedAccountId = input.accountId?.trim() || null;
    if (input.paymentMethod === 'CASH') {
      if (trimmedAccountId) {
        const acc = await this.store.findAccountById(trimmedAccountId);
        if (!acc || !acc.isActive || acc.accountType !== 'CASH') {
          throw new AppError(
            'INVALID_ACCOUNT',
            'Selected Cash account is not available.',
            400
          );
        }
        return acc;
      }
      return this.resolveOrCreateDefaultCashAccount(
        input.actorUserId,
        input.requestId
      );
    }

    const expectedType =
      input.paymentMethod === 'BANK_TRANSFER' ? 'BANK' : 'UPI';
    if (!trimmedAccountId) {
      throw new AppError(
        'ACCOUNT_REQUIRED',
        expectedType === 'BANK'
          ? 'Please select a Bank account.'
          : 'Please select a UPI account.',
        400
      );
    }
    const acc = await this.store.findAccountById(trimmedAccountId);
    if (!acc || !acc.isActive) {
      throw new AppError('NOT_FOUND', 'Selected account not found or inactive.', 404);
    }
    if (acc.accountType !== expectedType) {
      throw new AppError(
        'ACCOUNT_TYPE_MISMATCH',
        `Selected account must be a ${expectedType} account.`,
        400
      );
    }
    return acc;
  }

  async assertStudentInvoiceEligible(feeRecordId: string) {
    const [invoices, students, beds, rooms, buildings] = await Promise.all([
      this.billingDeps.listInvoices(),
      this.billingDeps.listStudents(),
      this.billingDeps.listBeds(),
      this.billingDeps.listRooms(),
      this.billingDeps.listBuildings(),
    ]);
    const inv = invoices.find((i) => i.id === feeRecordId);
    if (!inv) {
      throw new AppError('NOT_FOUND', 'Invoice not found.', 404);
    }
    const st = students.find((s) => s.studentId === inv.studentId);
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const bldById = new Map(buildings.map((b) => [b.id, b]));
    if (!st || !isStudentEligibleForIncome(st, beds, roomById, bldById)) {
      throw new AppError(
        'STUDENT_INELIGIBLE',
        'Payments can only be recorded for active students with a valid room and bed assignment.',
        409
      );
    }
  }

  async creditStudentPaymentToAccount(input: {
    actorUserId: string;
    accountId: string;
    paymentId: string;
    amountPaise: number;
    transactionDate: string;
    studentName: string | null;
    invoiceLabel: string;
    referenceCode?: string | null;
  }) {
    const transactionDate = assertIsoDate(
      input.transactionDate,
      'Payment date'
    );
    const descParts = [`Student payment (${input.invoiceLabel})`];
    if (input.referenceCode?.trim()) {
      descParts.push(`Ref: ${input.referenceCode.trim()}`);
    }
    return this.store.recordStudentPaymentCredit({
      accountId: input.accountId,
      paymentId: input.paymentId,
      amountPaise: input.amountPaise,
      transactionDate,
      counterparty: input.studentName,
      description: descParts.join(' · '),
      idempotencyKey: `stu-pay:${input.paymentId}`,
      actorUserId: input.actorUserId,
    });
  }

  async dismissOrPostponeOccurrence(input: {
    actorUserId: string;
    occurrenceId: string;
    action: 'DISMISS' | 'POSTPONE';
    postponedToDate?: string | null;
    reason: string;
    requestId?: string | null;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'Provide a clear reason (at least 3 characters).',
        400
      );
    }
    const occ = await this.store.findRecurringOccurrenceById(
      input.occurrenceId
    );
    if (!occ) {
      throw new AppError('NOT_FOUND', 'Pending occurrence not found.', 404);
    }
    const schedule = await this.store.findRecurringScheduleById(occ.scheduleId);
    if (!schedule) {
      throw new AppError('NOT_FOUND', 'Recurring schedule not found.', 404);
    }

    if (input.action === 'POSTPONE') {
      if (!input.postponedToDate?.trim()) {
        throw new AppError(
          'INVALID_DATE',
          'Postponed date is required.',
          400
        );
      }
      const postponedToDate = assertIsoDate(
        input.postponedToDate,
        'Postponed date'
      );
      if (postponedToDate < occ.occurrenceDate) {
        throw new AppError(
          'INVALID_DATE',
          'Postponed date cannot be earlier than the occurrence date.',
          400
        );
      }
      return this.store.decideOccurrenceStatus({
        occurrenceId: occ.id,
        status: 'POSTPONED',
        postponedToDate,
        reason,
        nextExpectedDate: null,
        nextScheduleStatus: null,
        actorUserId: input.actorUserId,
        requestId: input.requestId,
      });
    }

    const nextDate = advanceScheduleDate(
      occ.occurrenceDate,
      schedule.frequency,
      {
        intervalCount: schedule.intervalCount,
        dayOfMonth: schedule.dayOfMonth,
        yearlyMonth: schedule.yearlyMonth,
        yearlyDay: schedule.yearlyDay,
      }
    );
    const shouldComplete = Boolean(
      schedule.endDate && nextDate > schedule.endDate
    );
    return this.store.decideOccurrenceStatus({
      occurrenceId: occ.id,
      status: 'DISMISSED',
      postponedToDate: null,
      reason,
      nextExpectedDate: nextDate,
      nextScheduleStatus: shouldComplete ? 'COMPLETED' : null,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
  }

  async generateExpenseFromSchedule(input: {
    actorUserId: string;
    scheduleId: string;
    overrideAmountPaise?: number;
    requestId?: string | null;
  }) {
    const schedule = await this.store.findRecurringScheduleById(
      input.scheduleId
    );
    if (!schedule) {
      throw new AppError('NOT_FOUND', 'Recurring schedule not found.', 404);
    }
    if (schedule.status !== 'ACTIVE') {
      throw new AppError(
        'SCHEDULE_NOT_ACTIVE',
        `Cannot generate expense for ${schedule.status} schedule.`,
        409
      );
    }
    const periodKey = schedule.nextExpectedDate.slice(0, 7);
    const idempotencyKey = `sched:${schedule.id}:${periodKey}`;
    const existing =
      await this.store.findExpenseByIdempotencyKey(idempotencyKey);
    if (existing) {
      throw new AppError(
        'DUPLICATE_SCHEDULE_PERIOD',
        `An expense for schedule period ${periodKey} has already been generated.`,
        409
      );
    }

    const amountPaise = input.overrideAmountPaise
      ? assertPositivePaise(input.overrideAmountPaise, 'Expense amount')
      : schedule.expectedAmountPaise;

    const expenseNumber = `REC-${schedule.nextExpectedDate.replace(/-/g, '').slice(0, 6)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const created = await this.store.createExpenseAtomic({
      expenseNumber,
      title: `${schedule.scheduleName} (${periodKey})`,
      categoryId: schedule.categoryId,
      amountPaise,
      expenseDate: schedule.nextExpectedDate,
      dueDate: schedule.nextExpectedDate,
      vendorName: schedule.vendorName,
      recurringScheduleId: schedule.id,
      schedulePeriodKey: periodKey,
      notes: `Generated from recurring schedule "${schedule.scheduleName}". Requires explicit payment confirmation.`,
      idempotencyKey,
      initialPayment: null, // Never auto-mark scheduled expenses as paid!
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });

    const nextDate = advanceScheduleDate(
      schedule.nextExpectedDate,
      schedule.frequency
    );
    const shouldEnd = Boolean(schedule.endDate && nextDate > schedule.endDate);
    await this.store.updateRecurringSchedule(
      schedule.id,
      {
        nextExpectedDate: nextDate,
        ...(shouldEnd ? { status: 'ENDED' as const } : {}),
      },
      {
        action: 'RECURRING_EXPENSE_GENERATED',
        actorUserId: input.actorUserId,
        reason: `Generated ${created.expense.expenseNumber} for ${periodKey}`,
        requestId: input.requestId,
      }
    );

    return created.expense;
  }

  async attachReceiptToExpense(input: {
    expenseId: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hex: string;
    storageBackend: string;
    objectKey: string;
    uploadedByUserId: string;
    requestId?: string | null;
  }) {
    const exp = await this.store.findExpenseById(input.expenseId);
    if (!exp) {
      throw new AppError('NOT_FOUND', 'Expense not found.', 404);
    }
    return this.store.insertExpenseAttachment(input);
  }

  async getAttachmentForDownload(attachmentId: string) {
    const att = await this.store.findAttachmentById(attachmentId);
    if (!att) {
      throw new AppError('NOT_FOUND', 'Expense attachment not found.', 404);
    }
    return att;
  }

  async deleteAttachment(input: {
    attachmentId: string;
    actorUserId: string;
    requestId?: string | null;
  }) {
    const att = await this.store.findAttachmentById(input.attachmentId);
    if (!att) {
      throw new AppError('NOT_FOUND', 'Expense attachment not found.', 404);
    }
    await this.store.deleteExpenseAttachment(
      input.attachmentId,
      input.actorUserId,
      input.requestId
    );
    return att;
  }

  async getOverviewAndReports(filter?: {
    fromDate?: string;
    toDate?: string;
  }) {
    const fromDate = filter?.fromDate?.trim() || undefined;
    const toDate = filter?.toDate?.trim() || undefined;
    const todayIso = new Date().toISOString().slice(0, 10);

    const [
      categories,
      accounts,
      expenses,
      allExpenses,
      invoices,
      payments,
      refunds,
      students,
      buildings,
      rooms,
      beds,
    ] = await Promise.all([
      this.store.ensureDefaultCategories(),
      this.listAccountsWithBalances(),
      this.store.listExpenses({ fromDate, toDate }),
      this.store.listExpenses(),
      this.billingDeps.listInvoices(),
      this.billingDeps.listPayments(),
      this.billingDeps.listRefunds(),
      this.billingDeps.listStudents(),
      this.billingDeps.listBuildings(),
      this.billingDeps.listRooms(),
      this.billingDeps.listBeds(),
    ]);

    const inRange = (isoDate: string) => {
      if (fromDate && isoDate < fromDate) return false;
      if (toDate && isoDate > toDate) return false;
      return true;
    };

    const nonWaivedInvoices = invoices.filter(
      (i) => i.status !== 'WAIVED' && inRange(i.periodStart ?? i.dueDate)
    );
    const totalStudentInvoicedPaise = nonWaivedInvoices.reduce(
      (s, i) => s + i.amountDuePaise,
      0
    );

    const capturedPayments = payments.filter((p) => p.status === 'CAPTURED');
    const capturedInRange = capturedPayments.filter((p) => {
      const d = (p.paidAt ?? p.createdAt).toISOString().slice(0, 10);
      return inRange(d);
    });
    const completedRefundsInRange = refunds.filter(
      (r) =>
        r.status === 'PROCESSED' &&
        inRange(r.createdAt.toISOString().slice(0, 10))
    );
    const totalRefundedPaise = completedRefundsInRange.reduce(
      (s, r) => s + r.amountPaise,
      0
    );
    const grossCapturedPaise = capturedInRange.reduce(
      (s, p) => s + p.amountPaise,
      0
    );
    const totalCapturedStudentPaymentsPaise = Math.max(
      0,
      grossCapturedPaise - totalRefundedPaise
    );

    // Outstanding & overdue student fees from all non-waived invoices
    const allNonWaivedInvoices = invoices.filter((i) => i.status !== 'WAIVED');
    const outstandingStudentFeesPaise = allNonWaivedInvoices.reduce(
      (s, i) => s + Math.max(0, i.amountDuePaise - i.amountPaidPaise),
      0
    );
    const overdueStudentFeesPaise = allNonWaivedInvoices
      .filter(
        (i) =>
          i.amountDuePaise > i.amountPaidPaise &&
          (i.status === 'OVERDUE' || i.dueDate < todayIso)
      )
      .reduce((s, i) => s + Math.max(0, i.amountDuePaise - i.amountPaidPaise), 0);

    // Expenses (excluding REVERSED)
    const activeExpenses = expenses.filter((e) => e.paymentStatus !== 'REVERSED');
    const totalExpensesIncurredPaise = activeExpenses.reduce(
      (s, e) => s + e.amountPaise,
      0
    );
    const totalExpensesPaidPaise = activeExpenses.reduce(
      (s, e) => s + e.paidPaise,
      0
    );
    const unpaidExpensesPaise = allExpenses
      .filter((e) => e.paymentStatus !== 'REVERSED')
      .reduce((s, e) => s + Math.max(0, e.amountPaise - e.paidPaise), 0);

    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const byCategoryMap = new Map<
      string,
      { categoryId: string; categoryName: string; incurredPaise: number; paidPaise: number; count: number }
    >();
    for (const exp of activeExpenses) {
      const prev = byCategoryMap.get(exp.categoryId) ?? {
        categoryId: exp.categoryId,
        categoryName: catMap.get(exp.categoryId) ?? 'Other Expenses',
        incurredPaise: 0,
        paidPaise: 0,
        count: 0,
      };
      prev.incurredPaise += exp.amountPaise;
      prev.paidPaise += exp.paidPaise;
      prev.count += 1;
      byCategoryMap.set(exp.categoryId, prev);
    }

    // Monthly trend (income captured vs expenses incurred & paid)
    const monthlyMap = new Map<
      string,
      { month: string; capturedIncomePaise: number; invoicedIncomePaise: number; expensesIncurredPaise: number; expensesPaidPaise: number }
    >();
    const ensureMonth = (m: string) => {
      let entry = monthlyMap.get(m);
      if (!entry) {
        entry = {
          month: m,
          capturedIncomePaise: 0,
          invoicedIncomePaise: 0,
          expensesIncurredPaise: 0,
          expensesPaidPaise: 0,
        };
        monthlyMap.set(m, entry);
      }
      return entry;
    };
    for (const inv of nonWaivedInvoices) {
      const m = (inv.periodStart ?? inv.dueDate).slice(0, 7);
      ensureMonth(m).invoicedIncomePaise += inv.amountDuePaise;
    }
    for (const pay of capturedInRange) {
      const m = (pay.paidAt ?? pay.createdAt).toISOString().slice(0, 7);
      ensureMonth(m).capturedIncomePaise += pay.amountPaise;
    }
    for (const exp of activeExpenses) {
      const m = exp.expenseDate.slice(0, 7);
      const entry = ensureMonth(m);
      entry.expensesIncurredPaise += exp.amountPaise;
      entry.expensesPaidPaise += exp.paidPaise;
    }

    // Cash position by account type
    const activeAccounts = accounts.filter((a) => a.isActive);
    const cashInHandPaise = activeAccounts
      .filter((a) => a.accountType === 'CASH')
      .reduce((s, a) => s + a.currentBalancePaise, 0);
    const bankBalancesPaise = activeAccounts
      .filter((a) => a.accountType === 'BANK')
      .reduce((s, a) => s + a.currentBalancePaise, 0);
    const upiBalancesPaise = activeAccounts
      .filter((a) => a.accountType === 'UPI')
      .reduce((s, a) => s + a.currentBalancePaise, 0);
    const totalAvailableBalancePaise =
      cashInHandPaise + bankBalancesPaise + upiBalancesPaise;

    // Student income rows — only ACTIVE students with a valid room and bed assignment
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const bldById = new Map(buildings.map((b) => [b.id, b]));
    const eligibleStudents = students.filter((st) =>
      isStudentEligibleForIncome(st, beds, roomById, bldById)
    );
    const studentIncome = eligibleStudents.map((st) => {
      const stBeds = beds.filter(
        (b) => b.assignedStudentId === st.studentId && b.status === 'OCCUPIED'
      );
      const rm = stBeds[0] ? roomById.get(stBeds[0].roomId) : null;
      const bld = rm?.buildingId ? bldById.get(rm.buildingId) : null;
      const stInvoices = nonWaivedInvoices.filter(
        (i) => i.studentId === st.studentId
      );
      const stAllInvoices = allNonWaivedInvoices.filter(
        (i) => i.studentId === st.studentId
      );
      const stPays = capturedPayments.filter(
        (p) => p.studentId === st.studentId
      );
      const stRefunds = refunds.filter(
        (r) => r.studentId === st.studentId && r.status === 'PROCESSED'
      );
      const invoicedPaise = stInvoices.reduce((s, i) => s + i.amountDuePaise, 0);
      const paidPaise = Math.max(
        0,
        stPays.reduce((s, p) => s + p.amountPaise, 0) -
          stRefunds.reduce((s, r) => s + r.amountPaise, 0)
      );
      const outstandingPaise = stAllInvoices.reduce(
        (s, i) => s + Math.max(0, i.amountDuePaise - i.amountPaidPaise),
        0
      );
      const overduePaise = stAllInvoices
        .filter(
          (i) =>
            i.amountDuePaise > i.amountPaidPaise &&
            (i.status === 'OVERDUE' || i.dueDate < todayIso)
        )
        .reduce((s, i) => s + Math.max(0, i.amountDuePaise - i.amountPaidPaise), 0);
      const latestPay = stPays
        .map((p) => (p.paidAt ?? p.createdAt).toISOString().slice(0, 10))
        .sort()
        .pop() ?? null;
      return {
        studentId: st.studentId,
        studentCode: st.studentCode,
        fullName: st.fullName,
        residencyStatus: st.residencyStatus,
        buildingName: bld?.name ?? st.currentAllocation?.buildingName ?? null,
        roomNumber: rm?.roomNumber ?? st.currentAllocation?.roomNumber ?? null,
        bedCodes: stBeds.map((b) => b.bedCode),
        invoiceCount: stAllInvoices.length,
        totalInvoicedPaise: invoicedPaise,
        amountPaidPaise: paidPaise,
        outstandingPaise,
        overduePaise,
        latestPaymentDate: latestPay,
        paymentStatus:
          overduePaise > 0
            ? 'OVERDUE'
            : outstandingPaise > 0 && paidPaise > 0
              ? 'PARTIAL'
              : outstandingPaise > 0
                ? 'PENDING'
                : 'PAID',
      };
    });

    const netCashFlowPaise =
      totalCapturedStudentPaymentsPaise - totalExpensesPaidPaise;
    const operationalSurplusPaise =
      totalCapturedStudentPaymentsPaise - totalExpensesIncurredPaise;

    return {
      filters: { fromDate: fromDate ?? null, toDate: toDate ?? null },
      incomeSummary: {
        totalStudentInvoicedPaise,
        totalCapturedStudentPaymentsPaise,
        totalRefundedPaise,
        outstandingStudentFeesPaise,
        overdueStudentFeesPaise,
      },
      expenseSummary: {
        totalExpensesIncurredPaise,
        totalExpensesPaidPaise,
        unpaidExpensesPaise,
        byCategory: Array.from(byCategoryMap.values()).sort(
          (a, b) => b.incurredPaise - a.incurredPaise
        ),
      },
      cashPosition: {
        cashInHandPaise,
        bankBalancesPaise,
        upiBalancesPaise,
        totalAvailableBalancePaise,
      },
      performance: {
        accountingBasisLabel:
          'Operational Income & Expense Summary (Cash Collected vs Incurred Operating Expenses; Internal Transfers Excluded)',
        capturedIncomePaise: totalCapturedStudentPaymentsPaise,
        incurredExpensesPaise: totalExpensesIncurredPaise,
        paidExpensesPaise: totalExpensesPaidPaise,
        netCashFlowPaise,
        operationalSurplusPaise,
        monthlyTrends: Array.from(monthlyMap.values()).sort((a, b) =>
          a.month.localeCompare(b.month)
        ),
      },
      studentIncome,
    };
  }
}
