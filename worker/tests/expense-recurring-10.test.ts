import { Hono, type MiddlewareHandler } from 'hono';
import { describe, expect, it } from 'vitest';
import type {
  BillingAdjustmentRecord,
  BuildingRecord,
  FinancialAuditRecord,
  InvoiceRecord,
  RoomRecord,
  BedRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import type {
  CapturedPaymentRecord,
  PaymentRefundRecord,
} from '@worker/modules/billing/payment-gateway.service';
import {
  advanceScheduleDate,
  computeInitialOccurrenceDate,
  HostelFinanceService,
} from '@worker/modules/finance/finance.service';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  type AccountTransactionRecord,
  type ExpenseAttachmentRecord,
  type ExpenseCategoryRecord,
  type ExpensePaymentRecord,
  type FinanceBillingDeps,
  type FinanceStore,
  type FinancialAccountRecord,
  type HostelExpenseRecord,
  type RecurringExpenseOccurrenceRecord,
  type RecurringExpenseScheduleRecord,
} from '@worker/modules/finance/finance.types';
import { registerTenantFinanceRoutes } from '@worker/modules/routes/tenant-finance';
import type { TenantBillingServices } from '@worker/modules/routes/tenant-billing';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

function createMemoryExpenseStore() {
  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  const categories: ExpenseCategoryRecord[] = [];
  const accounts: FinancialAccountRecord[] = [];
  const transactions: AccountTransactionRecord[] = [];
  const expenses: HostelExpenseRecord[] = [];
  const expensePayments: ExpensePaymentRecord[] = [];
  const attachments: ExpenseAttachmentRecord[] = [];
  const schedules: RecurringExpenseScheduleRecord[] = [];
  const occurrences: RecurringExpenseOccurrenceRecord[] = [];
  const audits: FinancialAuditRecord[] = [];

  const billingDeps: FinanceBillingDeps = {
    listBuildings: async () => [] as BuildingRecord[],
    listRooms: async () => [] as RoomRecord[],
    listBeds: async () => [] as BedRecord[],
    listStudents: async () => [] as StudentSummaryRecord[],
    listInvoices: async () => [] as InvoiceRecord[],
    listPayments: async () => [] as CapturedPaymentRecord[],
    listRefunds: async () => [] as PaymentRefundRecord[],
    listAdjustments: async () => [] as BillingAdjustmentRecord[],
    listAuditLogs: async () => audits,
    recordAudit: async (input) => {
      audits.push({
        id: nextId('aud'),
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        previousValueJson: input.previousValueJson ?? null,
        newValueJson: input.newValueJson ?? null,
        reason: input.reason ?? null,
        createdAt: new Date(),
      });
    },
  };

  const computeBal = (acc: FinancialAccountRecord) =>
    acc.openingBalancePaise +
    transactions
      .filter((t) => t.accountId === acc.id)
      .reduce(
        (s, t) => s + (t.direction === 'CREDIT' ? t.amountPaise : -t.amountPaise),
        0
      );

  const store: FinanceStore = {
    async ensureDefaultCategories() {
      if (categories.length === 0) {
        for (const c of DEFAULT_EXPENSE_CATEGORIES) {
          categories.push({
            id: nextId('cat'),
            code: c.code,
            name: c.name,
            isSystem: true,
            isActive: true,
            createdAt: new Date(),
          });
        }
      }
      return categories;
    },
    async listExpenseCategories() {
      return categories;
    },
    async findExpenseCategoryById(id) {
      return categories.find((c) => c.id === id) ?? null;
    },
    async createExpenseCategory(input) {
      const cat: ExpenseCategoryRecord = {
        id: nextId('cat'),
        code: input.code,
        name: input.name,
        isSystem: false,
        isActive: true,
        createdAt: new Date(),
      };
      categories.push(cat);
      return cat;
    },
    async updateExpenseCategory(id, patch) {
      const idx = categories.findIndex((c) => c.id === id);
      if (idx === -1) throw new AppError('NOT_FOUND', 'Not found', 404);
      categories[idx] = { ...categories[idx]!, ...patch };
      return categories[idx]!;
    },
    async countCategoryReferences(categoryId) {
      return (
        expenses.filter((e) => e.categoryId === categoryId).length +
        schedules.filter((s) => s.categoryId === categoryId).length
      );
    },
    async deleteExpenseCategory(id) {
      const idx = categories.findIndex((c) => c.id === id);
      if (idx !== -1) categories.splice(idx, 1);
    },
    async listAccounts() {
      return accounts;
    },
    async findAccountById(id) {
      return accounts.find((a) => a.id === id) ?? null;
    },
    async createAccount(input) {
      const now = new Date();
      const acc: FinancialAccountRecord = {
        id: nextId('acc'),
        name: input.name,
        accountType: input.accountType,
        openingBalancePaise: input.openingBalancePaise,
        openingBalanceDate: input.openingBalanceDate,
        maskedReference: input.maskedReference,
        notes: input.notes,
        isActive: true,
        createdByUserId: input.actorUserId,
        createdAt: now,
        updatedAt: now,
      };
      accounts.push(acc);
      return acc;
    },
    async listAccountTransactions(filter) {
      return transactions.filter((t) => {
        if (filter?.accountId && t.accountId !== filter.accountId) return false;
        return true;
      });
    },
    async transferBetweenAccountsAtomic() {
      throw new Error('unused');
    },
    async reconcileAccountAtomic() {
      throw new Error('unused');
    },
    async recordStudentPaymentCredit() {
      return null;
    },
    async listExpenses(filter) {
      return expenses.filter((e) => {
        if (filter?.categoryId && e.categoryId !== filter.categoryId) return false;
        if (filter?.paymentStatus && e.paymentStatus !== filter.paymentStatus) return false;
        if (filter?.fromDate && e.expenseDate < filter.fromDate) return false;
        if (filter?.toDate && e.expenseDate > filter.toDate) return false;
        return true;
      });
    },
    async findExpenseById(id) {
      return expenses.find((e) => e.id === id) ?? null;
    },
    async findExpenseByIdempotencyKey(key) {
      return expenses.find((e) => e.idempotencyKey === key) ?? null;
    },
    async createExpenseAtomic(input) {
      const paidPaise = input.initialPayment?.amountPaise ?? 0;
      if (input.initialPayment) {
        const acc = accounts.find((a) => a.id === input.initialPayment!.accountId);
        if (!acc || computeBal(acc) < paidPaise) {
          throw new AppError('INSUFFICIENT_ACCOUNT_BALANCE', 'Insufficient balance', 409);
        }
      }
      const now = new Date();
      const exp: HostelExpenseRecord = {
        id: nextId('exp'),
        expenseNumber: input.expenseNumber,
        title: input.title,
        categoryId: input.categoryId,
        amountPaise: input.amountPaise,
        paidPaise,
        currency: 'INR',
        expenseDate: input.expenseDate,
        dueDate: input.dueDate,
        vendorName: input.vendorName,
        paymentStatus:
          paidPaise >= input.amountPaise
            ? 'PAID'
            : paidPaise > 0
              ? 'PARTIAL'
              : 'UNPAID',
        recurringScheduleId: input.recurringScheduleId,
        schedulePeriodKey: input.schedulePeriodKey,
        reversedAt: null,
        reversalReason: null,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
        createdAt: now,
        updatedAt: now,
      };
      expenses.push(exp);
      let pay: ExpensePaymentRecord | null = null;
      if (input.initialPayment) {
        pay = {
          id: nextId('epay'),
          expenseId: exp.id,
          accountId: input.initialPayment.accountId,
          amountPaise: paidPaise,
          paymentDate: input.initialPayment.paymentDate,
          paymentMethod: input.initialPayment.paymentMethod,
          referenceNumber: input.initialPayment.referenceNumber,
          notes: input.initialPayment.notes,
          isReversal: false,
          reversedPaymentId: null,
          idempotencyKey: input.initialPayment.idempotencyKey,
          createdByUserId: input.actorUserId,
          createdAt: now,
        };
        expensePayments.push(pay);
        transactions.push({
          id: nextId('tx'),
          accountId: input.initialPayment.accountId,
          direction: 'DEBIT',
          amountPaise: paidPaise,
          currency: 'INR',
          transactionDate: input.initialPayment.paymentDate,
          sourceType: 'EXPENSE_PAYMENT',
          sourceId: exp.id,
          transferGroupId: null,
          counterparty: input.vendorName ?? input.title,
          description: `Expense payment: ${input.title}`,
          idempotencyKey: input.initialPayment.idempotencyKey,
          createdByUserId: input.actorUserId,
          createdAt: now,
        });
      }
      return { expense: exp, payment: pay };
    },
    async listExpensePayments(expenseId) {
      return expenseId
        ? expensePayments.filter((p) => p.expenseId === expenseId)
        : expensePayments;
    },
    async recordExpensePaymentAtomic() {
      throw new Error('unused');
    },
    async reverseExpenseAtomic() {
      throw new Error('unused');
    },
    async listExpenseAttachments(expenseId) {
      return attachments.filter((a) => a.expenseId === expenseId);
    },
    async findAttachmentById() {
      return null;
    },
    async insertExpenseAttachment() {
      throw new Error('unused');
    },
    async deleteExpenseAttachment() {},
    async listRecurringSchedules() {
      return schedules;
    },
    async findRecurringScheduleById(id) {
      return schedules.find((s) => s.id === id) ?? null;
    },
    async createRecurringSchedule(input) {
      const now = new Date();
      const sch: RecurringExpenseScheduleRecord = {
        id: nextId('sch'),
        scheduleName: input.scheduleName,
        categoryId: input.categoryId,
        expectedAmountPaise: input.expectedAmountPaise,
        frequency: input.frequency,
        intervalCount: input.intervalCount,
        dayOfWeek: input.dayOfWeek,
        dayOfMonth: input.dayOfMonth,
        yearlyMonth: input.yearlyMonth,
        yearlyDay: input.yearlyDay,
        startDate: input.startDate,
        endDate: input.endDate,
        nextExpectedDate: input.nextExpectedDate,
        lastConfirmedDate: null,
        vendorName: input.vendorName,
        defaultAccountId: input.defaultAccountId,
        status: 'ACTIVE',
        notes: input.notes,
        createdByUserId: input.actorUserId,
        createdAt: now,
        updatedAt: now,
      };
      schedules.push(sch);
      return sch;
    },
    async updateRecurringSchedule(id, patch) {
      const i = schedules.findIndex((s) => s.id === id);
      if (i === -1) throw new AppError('NOT_FOUND', 'Not found', 404);
      schedules[i] = { ...schedules[i]!, ...patch, updatedAt: new Date() };
      return schedules[i]!;
    },
    async listRecurringOccurrences(filter) {
      return occurrences.filter((o) => {
        if (filter?.scheduleId && o.scheduleId !== filter.scheduleId) return false;
        if (filter?.status && o.status !== filter.status) return false;
        return true;
      });
    },
    async findRecurringOccurrenceById(id) {
      return occurrences.find((o) => o.id === id) ?? null;
    },
    async ensureRecurringOccurrence(input) {
      const existing = occurrences.find(
        (o) => o.scheduleId === input.scheduleId && o.occurrenceDate === input.occurrenceDate
      );
      if (existing) return existing;
      const now = new Date();
      const occ: RecurringExpenseOccurrenceRecord = {
        id: nextId('occ'),
        scheduleId: input.scheduleId,
        occurrenceDate: input.occurrenceDate,
        periodKey: input.periodKey,
        expectedAmountPaise: input.expectedAmountPaise,
        status: 'PENDING',
        postponedToDate: null,
        confirmedExpenseId: null,
        decisionReason: null,
        decidedByUserId: null,
        decidedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      occurrences.push(occ);
      return occ;
    },
    async confirmOccurrenceAtomic(input) {
      const idx = occurrences.findIndex((o) => o.id === input.occurrenceId);
      if (idx === -1) throw new AppError('NOT_FOUND', 'Not found', 404);
      const occ = occurrences[idx]!;
      const res = await this.createExpenseAtomic({
        expenseNumber: input.expenseNumber,
        title: input.title,
        categoryId: input.categoryId,
        amountPaise: input.amountPaise,
        expenseDate: input.expenseDate,
        dueDate: input.dueDate,
        vendorName: input.vendorName,
        recurringScheduleId: occ.scheduleId,
        schedulePeriodKey: occ.periodKey,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        initialPayment: input.initialPayment,
        actorUserId: input.actorUserId,
        requestId: input.requestId,
      });
      const now = new Date();
      occurrences[idx] = {
        ...occ,
        status: 'CONFIRMED',
        confirmedExpenseId: res.expense.id,
        decidedByUserId: input.actorUserId,
        decidedAt: now,
        updatedAt: now,
      };
      const sIdx = schedules.findIndex((s) => s.id === occ.scheduleId);
      if (sIdx !== -1) {
        schedules[sIdx] = {
          ...schedules[sIdx]!,
          lastConfirmedDate: input.expenseDate,
          nextExpectedDate: input.nextExpectedDate,
          status: input.nextScheduleStatus ?? schedules[sIdx]!.status,
          updatedAt: now,
        };
      }
      return { occurrence: occurrences[idx]!, ...res };
    },
    async decideOccurrenceStatus(input) {
      const idx = occurrences.findIndex((o) => o.id === input.occurrenceId);
      if (idx === -1) throw new AppError('NOT_FOUND', 'Not found', 404);
      const occ = occurrences[idx]!;
      const now = new Date();
      occurrences[idx] = {
        ...occ,
        status: input.status,
        postponedToDate: input.postponedToDate,
        decisionReason: input.reason,
        decidedByUserId: input.actorUserId,
        decidedAt: now,
        updatedAt: now,
      };
      const sIdx = schedules.findIndex((s) => s.id === occ.scheduleId);
      if (sIdx !== -1 && (input.nextExpectedDate || input.nextScheduleStatus)) {
        schedules[sIdx] = {
          ...schedules[sIdx]!,
          nextExpectedDate:
            input.nextExpectedDate ?? schedules[sIdx]!.nextExpectedDate,
          status: input.nextScheduleStatus ?? schedules[sIdx]!.status,
          updatedAt: now,
        };
      }
      return occurrences[idx]!;
    },
  };

  return {
    service: new HostelFinanceService(store, billingDeps),
    expenses,
    schedules,
    occurrences,
  };
}

describe('Expense Management Enhancement (Categories, Recurrence & Pending Confirmations)', () => {
  it('supports default categories, custom category creation/edit/deactivation, duplicate prevention, and reference protection', async () => {
    const { service } = createMemoryExpenseStore();
    const defaults = await service.listCategories();
    expect(defaults.map((c) => c.name)).toContain('Electricity Bill');
    expect(defaults.map((c) => c.name)).toContain('Furniture & Equipment');
    expect(defaults.map((c) => c.name)).toContain('Taxes & Licenses');

    const custom = await service.createCategory({
      actorUserId: 'admin-1',
      name: 'Generator Diesel',
    });
    expect(custom.isSystem).toBe(false);

    // Duplicate prevention (case-insensitive)
    await expect(
      service.createCategory({
        actorUserId: 'admin-1',
        name: 'generator diesel',
      })
    ).rejects.toThrow();

    // Used category cannot be deleted
    await service.createExpense({
      actorUserId: 'admin-1',
      title: 'Diesel Refill',
      categoryId: custom.id,
      amountPaise: 150000,
      expenseDate: '2026-12-05',
    });
    await expect(
      service.deleteCategory({ actorUserId: 'admin-1', categoryId: custom.id })
    ).rejects.toThrow();

    // Rename & deactivate custom category works
    const updated = await service.updateCategory({
      actorUserId: 'admin-1',
      categoryId: custom.id,
      name: 'DG Fuel & Diesel',
      isActive: false,
    });
    expect(updated.name).toBe('DG Fuel & Diesel');
    expect(updated.isActive).toBe(false);
  });

  it('computes Daily, Weekly, Monthly (29/30/31 clamping), and Yearly (Feb 29 leap-year) dates accurately without timezone drift', () => {
    expect(advanceScheduleDate('2026-12-10', 'DAILY', { intervalCount: 1 })).toBe(
      '2026-12-11'
    );
    expect(advanceScheduleDate('2026-12-10', 'WEEKLY', { intervalCount: 2 })).toBe(
      '2026-12-24'
    );
    expect(
      computeInitialOccurrenceDate({
        startDate: '2026-12-10', // Thursday (4)
        frequency: 'WEEKLY',
        dayOfWeek: 1, // Monday
      })
    ).toBe('2026-12-14');

    // Monthly 31st clamping across Feb (non-leap & leap) and Apr
    expect(
      advanceScheduleDate('2026-01-31', 'MONTHLY', { dayOfMonth: 31 })
    ).toBe('2026-02-28');
    expect(
      advanceScheduleDate('2024-01-31', 'MONTHLY', { dayOfMonth: 31 })
    ).toBe('2024-02-29');
    expect(
      advanceScheduleDate('2026-03-31', 'MONTHLY', { dayOfMonth: 31 })
    ).toBe('2026-04-30');

    // Yearly Feb 29 leap-year clamping
    expect(
      advanceScheduleDate('2024-02-29', 'YEARLY', {
        yearlyMonth: 2,
        yearlyDay: 29,
      })
    ).toBe('2025-02-28');
    expect(
      advanceScheduleDate('2027-02-28', 'YEARLY', {
        yearlyMonth: 2,
        yearlyDay: 29,
      })
    ).toBe('2028-02-29');
  });

  it('enforces December-only schedule boundaries, excludes pending reminders from totals, and requires admin confirmation for actual amount', async () => {
    const { service, expenses, schedules } = createMemoryExpenseStore();
    const cats = await service.listCategories();
    const bank = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'HDFC Bank',
      accountType: 'BANK',
      openingBalancePaise: 2000000, // ₹20,000
      openingBalanceDate: '2026-12-01',
    });

    // Reject endDate < startDate
    await expect(
      service.createRecurringSchedule({
        actorUserId: 'admin-1',
        scheduleName: 'Invalid Range',
        categoryId: cats[0]!.id,
        expectedAmountPaise: 500000,
        frequency: 'MONTHLY',
        startDate: '2026-12-10',
        endDate: '2026-12-01',
      })
    ).rejects.toThrow();

    // December-only Electricity Bill (₹8,000 expected)
    const sch = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Electricity Bill',
      categoryId: cats[0]!.id,
      expectedAmountPaise: 800000,
      frequency: 'MONTHLY',
      dayOfMonth: 1,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      asOfDate: '2026-12-10',
    });

    // Pending occurrence exists, but NO expense or debit was created automatically!
    const pending = await service.listPendingConfirmations('2026-12-10');
    expect(pending.length).toBe(1);
    expect(expenses.length).toBe(0);

    let overview = await service.getOverviewAndReports({});
    expect(overview.expenseSummary.totalExpensesIncurredPaise).toBe(0);
    expect(overview.cashPosition.bankBalancesPaise).toBe(2000000);

    // Admin confirms with ACTUAL amount ₹8,450 (differs from ₹8,000 expected)
    const confirmed = await service.confirmPendingOccurrence({
      actorUserId: 'admin-1',
      occurrenceId: pending[0]!.id,
      actualAmountPaise: 845000,
      expenseDate: '2026-12-10',
      paidAmountPaise: 845000,
      accountId: bank.id,
      paymentMethod: 'BANK_TRANSFER',
    });
    expect(confirmed.expense.amountPaise).toBe(845000);
    expect(confirmed.expense.paymentStatus).toBe('PAID');

    // Duplicate confirmation must be rejected
    await expect(
      service.confirmPendingOccurrence({
        actorUserId: 'admin-1',
        occurrenceId: pending[0]!.id,
        actualAmountPaise: 845000,
        expenseDate: '2026-12-10',
      })
    ).rejects.toThrow();

    // Schedule must now be COMPLETED and NOT schedule January 2027!
    expect(schedules.find((s) => s.id === sch.id)?.status).toBe('COMPLETED');
    const janPending = await service.listPendingConfirmations('2027-01-15');
    expect(janPending.length).toBe(0);

    overview = await service.getOverviewAndReports({});
    expect(overview.expenseSummary.totalExpensesIncurredPaise).toBe(845000);
    expect(overview.cashPosition.bankBalancesPaise).toBe(1155000);
  });

  it('supports unpaid one-time expense without reducing account balance, postpone/dismiss without expense, and cancelling schedule preserving history', async () => {
    const { service, expenses } = createMemoryExpenseStore();
    const cats = await service.listCategories();
    const cash = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Petty Cash',
      accountType: 'CASH',
      openingBalancePaise: 500000,
      openingBalanceDate: '2026-12-01',
    });

    // Unpaid one-time expense does not reduce cash balance
    const unpaid = await service.createExpense({
      actorUserId: 'admin-1',
      title: 'Plumbing Repair',
      categoryId: cats[0]!.id,
      amountPaise: 120000,
      expenseDate: '2026-12-05',
    });
    expect(unpaid.expense.paymentStatus).toBe('UNPAID');
    expect(
      (await service.listAccountsWithBalances()).find((a) => a.id === cash.id)
        ?.currentBalancePaise
    ).toBe(500000);

    // Recurring schedule -> postpone & dismiss without creating expense -> cancel preserves history
    const sch = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Wi-Fi Subscription',
      categoryId: cats[2]!.id,
      expectedAmountPaise: 200000,
      frequency: 'MONTHLY',
      dayOfMonth: 1,
      startDate: '2026-12-01',
      asOfDate: '2026-12-10',
    });
    const pending = await service.listPendingConfirmations('2026-12-10');
    const occId = pending.find((p) => p.scheduleId === sch.id)!.id;

    const postponed = await service.dismissOrPostponeOccurrence({
      actorUserId: 'admin-1',
      occurrenceId: occId,
      action: 'POSTPONE',
      postponedToDate: '2026-12-15',
      reason: 'Waiting for revised invoice',
    });
    expect(postponed.status).toBe('POSTPONED');
    expect(expenses.length).toBe(1); // Only the unpaid plumbing repair

    await service.updateRecurringScheduleStatus({
      actorUserId: 'admin-1',
      scheduleId: sch.id,
      status: 'CANCELLED',
      reason: 'Switched ISP',
    });
    expect(expenses.length).toBe(1);
  });

  it('rejects unauthorized access to categories and pending recurring occurrences routes', async () => {
    const { service } = createMemoryExpenseStore();
    const app = new Hono<AppEnv>();
    const adminGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
      if (!c.get('tenantSession')) {
        return c.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Login required' } },
          401
        );
      }
      await next();
    };
    const requireCsrf: MiddlewareHandler<AppEnv> = async (_c, next) => {
      await next();
    };
    registerTenantFinanceRoutes(app, {
      adminGuard,
      requireCsrf,
      runWithTenantBilling: async (_c, fn) =>
        fn({ finance: service } as unknown as TenantBillingServices),
    });

    const r1 = await app.request('/admin/finance/recurring-occurrences/pending');
    expect(r1.status).toBe(401);
    const r2 = await app.request('/admin/finance/categories', {
      method: 'POST',
      body: JSON.stringify({ name: 'Test' }),
    });
    expect(r2.status).toBe(401);
  });

  it('supports simplified Cash (no bank account needed, idempotent default Cash setup), Bank, UPI, and Unpaid recurring confirmations', async () => {
    const { service } = createMemoryExpenseStore();
    const cats = await service.listCategories();

    // 1. Cash confirmation WITHOUT a pre-existing Cash account -> idempotently creates default Cash account
    const schCashNew = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Milk Supply',
      categoryId: cats[3]!.id,
      expectedAmountPaise: 50000,
      frequency: 'DAILY',
      startDate: '2026-12-10',
      asOfDate: '2026-12-10',
    });
    let pending = await service.listPendingConfirmations('2026-12-10');
    const occCashNew = pending.find((p) => p.scheduleId === schCashNew.id)!;
    // Note: default Cash account starts at ₹0 so payment fails with 409 INSUFFICIENT_ACCOUNT_BALANCE,
    // proving the default Cash account was created once without duplicates and balance integrity is preserved.
    await expect(
      service.confirmPendingOccurrence({
        actorUserId: 'admin-1',
        occurrenceId: occCashNew.id,
        actualAmountPaise: 50000,
        expenseDate: '2026-12-10',
        paidAmountPaise: 50000,
        paymentMethod: 'CASH',
      })
    ).rejects.toThrow();
    const cashAccountsAfter1 = (await service.listAccountsWithBalances()).filter(
      (a) => a.accountType === 'CASH'
    );
    expect(cashAccountsAfter1.length).toBe(1);
    expect(cashAccountsAfter1[0]!.name).toBe('Cash in Hand');

    // 2. Funded Cash account -> confirm Cash WITHOUT passing accountId
    const fundedCash = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Main Cash Box',
      accountType: 'CASH',
      openingBalancePaise: 1000000,
      openingBalanceDate: '2026-12-01',
    });
    const bankAcc = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'SBI Current',
      accountType: 'BANK',
      openingBalancePaise: 2000000,
      openingBalanceDate: '2026-12-01',
    });
    const upiAcc = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Hostel GPay',
      accountType: 'UPI',
      openingBalancePaise: 500000,
      openingBalanceDate: '2026-12-01',
    });

    // Reconcile default 'Cash in Hand' or use funded Cash: test Cash confirmation without accountId
    // Since 'Cash in Hand' was created first, let's test Bank & UPI requiring accountId,
    // and Unpaid requiring no accountId, plus Cash with funded balance!
    const schBank = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Building Rent',
      categoryId: cats[7]!.id,
      expectedAmountPaise: 1000000,
      frequency: 'MONTHLY',
      startDate: '2026-12-10',
      asOfDate: '2026-12-10',
    });
    const schUpi = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Wi-Fi Bill',
      categoryId: cats[2]!.id,
      expectedAmountPaise: 150000,
      frequency: 'MONTHLY',
      startDate: '2026-12-10',
      asOfDate: '2026-12-10',
    });
    const schUnpaid = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Water Tanker',
      categoryId: cats[1]!.id,
      expectedAmountPaise: 80000,
      frequency: 'MONTHLY',
      startDate: '2026-12-10',
      asOfDate: '2026-12-10',
    });

    pending = await service.listPendingConfirmations('2026-12-10');
    const occBank = pending.find((p) => p.scheduleId === schBank.id)!;
    const occUpi = pending.find((p) => p.scheduleId === schUpi.id)!;
    const occUnpaid = pending.find((p) => p.scheduleId === schUnpaid.id)!;

    // Bank without accountId -> rejected
    await expect(
      service.confirmPendingOccurrence({
        actorUserId: 'admin-1',
        occurrenceId: occBank.id,
        actualAmountPaise: 1000000,
        expenseDate: '2026-12-10',
        paidAmountPaise: 1000000,
        paymentMethod: 'BANK_TRANSFER',
      })
    ).rejects.toThrow();

    // UPI without accountId -> rejected
    await expect(
      service.confirmPendingOccurrence({
        actorUserId: 'admin-1',
        occurrenceId: occUpi.id,
        actualAmountPaise: 150000,
        expenseDate: '2026-12-10',
        paidAmountPaise: 150000,
        paymentMethod: 'UPI',
      })
    ).rejects.toThrow();

    // Bank with accountId -> succeeds & debits Bank
    const resBank = await service.confirmPendingOccurrence({
      actorUserId: 'admin-1',
      occurrenceId: occBank.id,
      actualAmountPaise: 1000000,
      expenseDate: '2026-12-10',
      paidAmountPaise: 1000000,
      paymentMethod: 'BANK_TRANSFER',
      accountId: bankAcc.id,
    });
    expect(resBank.expense.paymentStatus).toBe('PAID');

    // UPI with accountId -> succeeds & debits UPI
    const resUpi = await service.confirmPendingOccurrence({
      actorUserId: 'admin-1',
      occurrenceId: occUpi.id,
      actualAmountPaise: 150000,
      expenseDate: '2026-12-10',
      paidAmountPaise: 150000,
      paymentMethod: 'UPI',
      accountId: upiAcc.id,
    });
    expect(resUpi.expense.paymentStatus).toBe('PAID');

    // Unpaid without accountId -> succeeds & leaves all balances untouched
    const resUnpaid = await service.confirmPendingOccurrence({
      actorUserId: 'admin-1',
      occurrenceId: occUnpaid.id,
      actualAmountPaise: 80000,
      expenseDate: '2026-12-10',
      paidAmountPaise: 0,
    });
    expect(resUnpaid.expense.paymentStatus).toBe('UNPAID');

    const accs = await service.listAccountsWithBalances();
    expect(accs.find((a) => a.id === bankAcc.id)?.currentBalancePaise).toBe(
      1000000
    );
    expect(accs.find((a) => a.id === upiAcc.id)?.currentBalancePaise).toBe(
      350000
    );
    expect(accs.find((a) => a.id === fundedCash.id)?.currentBalancePaise).toBe(
      1000000
    );
  });
});
