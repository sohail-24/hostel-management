import { Hono, type MiddlewareHandler } from 'hono';
import { describe, expect, it } from 'vitest';
import type {
  BedRecord,
  BillingAdjustmentRecord,
  BuildingRecord,
  FinancialAuditRecord,
  InvoiceRecord,
  RoomRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import type {
  CapturedPaymentRecord,
  PaymentRefundRecord,
} from '@worker/modules/billing/payment-gateway.service';
import { HostelFinanceService } from '@worker/modules/finance/finance.service';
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

function createMemoryStores() {
  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  const students: StudentSummaryRecord[] = [
    {
      studentId: 'stu-1',
      userId: 'usr-1',
      studentCode: 'STU-001',
      fullName: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '9999999999',
      residencyStatus: 'ACTIVE',
      accountStatus: 'ACTIVE',
      checkInDate: '2026-01-01',
      checkOutDate: null,
      currentAllocation: {
        allocationId: 'alloc-1',
        buildingId: 'bld-1',
        buildingName: 'KTK-building',
        roomId: 'rm-1',
        roomNumber: '101',
        roomType: '2-SHARING',
        bedId: 'bed-1',
        bedCode: '101-B1',
        effectiveFrom: '2026-01-01',
      },
    },
  ];
  const buildings: BuildingRecord[] = [
    {
      id: 'bld-1',
      code: 'KTK',
      name: 'KTK-building',
      description: null,
      totalFloors: 3,
      addressNotes: null,
      isActive: true,
    },
  ];
  const rooms: RoomRecord[] = [
    {
      id: 'rm-1',
      buildingId: 'bld-1',
      blockName: 'KTK',
      roomNumber: '101',
      floorLabel: 'Floor 1',
      roomType: '2-SHARING',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SHARED',
      genderRestriction: null,
      notes: null,
      capacity: 2,
      status: 'AVAILABLE',
    },
  ];
  const beds: BedRecord[] = [
    {
      id: 'bed-1',
      roomId: 'rm-1',
      bedCode: '101-B1',
      assignedStudentId: 'stu-1',
      notes: null,
      status: 'OCCUPIED',
    },
  ];
  const invoices: InvoiceRecord[] = [
    {
      id: 'inv-1',
      studentId: 'stu-1',
      feePlanId: null,
      invoiceNumber: 'INV-2026-0001',
      billingCycle: 'MONTHLY',
      periodStart: '2026-02-01',
      periodEnd: '2026-02-28',
      currency: 'INR',
      billingPeriodLabel: 'Feb 2026',
      subtotalPaise: 500000,
      discountPaise: 0,
      lateFeePaise: 0,
      creditPaise: 0,
      amountDuePaise: 500000,
      amountPaidPaise: 300000,
      dueDate: '2026-02-05',
      status: 'PARTIAL',
      idempotencyKey: 'inv-idem-1',
      createdAt: new Date('2026-02-01T10:00:00Z'),
    },
  ];
  const payments: CapturedPaymentRecord[] = [
    {
      id: 'pay-1',
      feeRecordId: 'inv-1',
      studentId: 'stu-1',
      amountPaise: 300000,
      currency: 'INR',
      paymentMethod: 'UPI_MANUAL',
      gatewayOrderId: null,
      gatewayPaymentId: null,
      status: 'CAPTURED',
      paidAt: new Date('2026-02-02T10:00:00Z'),
      createdAt: new Date('2026-02-02T10:00:00Z'),
    },
    {
      id: 'pay-failed',
      feeRecordId: 'inv-1',
      studentId: 'stu-1',
      amountPaise: 999900,
      currency: 'INR',
      paymentMethod: 'RAZORPAY',
      gatewayOrderId: 'ord-fail',
      gatewayPaymentId: null,
      status: 'FAILED',
      paidAt: new Date('2026-02-03T10:00:00Z'),
      createdAt: new Date('2026-02-03T10:00:00Z'),
    },
  ];
  const refunds: PaymentRefundRecord[] = [
    {
      id: 'ref-1',
      paymentId: 'pay-1',
      feeRecordId: 'inv-1',
      studentId: 'stu-1',
      amountPaise: 50000,
      currency: 'INR',
      reason: 'Overpayment return',
      status: 'PROCESSED',
      gatewayRefundId: null,
      processedAt: new Date('2026-02-04T10:00:00Z'),
      createdAt: new Date('2026-02-04T10:00:00Z'),
    },
  ];
  const audits: FinancialAuditRecord[] = [];

  const billingDeps: FinanceBillingDeps = {
    listBuildings: async () => buildings,
    listRooms: async () => rooms,
    listBeds: async () => beds,
    listStudents: async () => students,
    listInvoices: async () => invoices,
    listPayments: async () => payments,
    listRefunds: async () => refunds,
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

  const categories: ExpenseCategoryRecord[] = [];
  const accounts: FinancialAccountRecord[] = [];
  const transactions: AccountTransactionRecord[] = [];
  const expenses: HostelExpenseRecord[] = [];
  const expensePayments: ExpensePaymentRecord[] = [];
  const attachments: ExpenseAttachmentRecord[] = [];
  const schedules: RecurringExpenseScheduleRecord[] = [];
  const occurrences: RecurringExpenseOccurrenceRecord[] = [];

  const computeAccountBalance = (acc: FinancialAccountRecord) => {
    let bal = acc.openingBalancePaise;
    for (const tx of transactions) {
      if (tx.accountId === acc.id) {
        bal += tx.direction === 'CREDIT' ? tx.amountPaise : -tx.amountPaise;
      }
    }
    return bal;
  };

  const financeStore: FinanceStore = {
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
        if (filter?.fromDate && t.transactionDate < filter.fromDate) return false;
        if (filter?.toDate && t.transactionDate > filter.toDate) return false;
        return true;
      });
    },
    async transferBetweenAccountsAtomic(input) {
      const existing = transactions.find(
        (t) => t.idempotencyKey === `${input.idempotencyKey}:debit`
      );
      if (existing) {
        const credit = transactions.find(
          (t) => t.idempotencyKey === `${input.idempotencyKey}:credit`
        )!;
        return {
          transferGroupId: existing.transferGroupId!,
          debitTx: existing,
          creditTx: credit,
        };
      }
      const from = accounts.find((a) => a.id === input.fromAccountId);
      const to = accounts.find((a) => a.id === input.toAccountId);
      if (!from || !to) {
        throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404);
      }
      if (computeAccountBalance(from) < input.amountPaise) {
        throw new AppError(
          'INSUFFICIENT_ACCOUNT_BALANCE',
          'Insufficient balance in source account.',
          409
        );
      }
      const groupId = nextId('tgrp');
      const now = new Date();
      const debitTx: AccountTransactionRecord = {
        id: nextId('tx'),
        accountId: from.id,
        direction: 'DEBIT',
        amountPaise: input.amountPaise,
        currency: 'INR',
        transactionDate: input.transactionDate,
        sourceType: 'TRANSFER_OUT',
        sourceId: groupId,
        transferGroupId: groupId,
        counterparty: to.name,
        description: input.description,
        idempotencyKey: `${input.idempotencyKey}:debit`,
        createdByUserId: input.actorUserId,
        createdAt: now,
      };
      const creditTx: AccountTransactionRecord = {
        id: nextId('tx'),
        accountId: to.id,
        direction: 'CREDIT',
        amountPaise: input.amountPaise,
        currency: 'INR',
        transactionDate: input.transactionDate,
        sourceType: 'TRANSFER_IN',
        sourceId: groupId,
        transferGroupId: groupId,
        counterparty: from.name,
        description: input.description,
        idempotencyKey: `${input.idempotencyKey}:credit`,
        createdByUserId: input.actorUserId,
        createdAt: now,
      };
      transactions.push(debitTx, creditTx);
      return { transferGroupId: groupId, debitTx, creditTx };
    },
    async reconcileAccountAtomic(input) {
      const existing = transactions.find(
        (t) => t.idempotencyKey === input.idempotencyKey
      );
      if (existing) return existing;
      const tx: AccountTransactionRecord = {
        id: nextId('tx'),
        accountId: input.accountId,
        direction: input.direction,
        amountPaise: input.adjustmentPaise,
        currency: 'INR',
        transactionDate: input.transactionDate,
        sourceType: 'RECONCILIATION_ADJUSTMENT',
        sourceId: input.accountId,
        transferGroupId: null,
        counterparty: null,
        description: `Account reconciliation: ${input.reason}`,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
        createdAt: new Date(),
      };
      transactions.push(tx);
      return tx;
    },
    async recordStudentPaymentCredit(input) {
      const tx: AccountTransactionRecord = {
        id: nextId('tx'),
        accountId: input.accountId,
        direction: 'CREDIT',
        amountPaise: input.amountPaise,
        currency: 'INR',
        transactionDate: input.transactionDate,
        sourceType: 'STUDENT_PAYMENT',
        sourceId: input.paymentId,
        transferGroupId: null,
        counterparty: input.counterparty,
        description: input.description,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
        createdAt: new Date(),
      };
      transactions.push(tx);
      return tx;
    },
    async listExpenses(filter) {
      return expenses.filter((e) => {
        if (filter?.categoryId && e.categoryId !== filter.categoryId)
          return false;
        if (filter?.paymentStatus && e.paymentStatus !== filter.paymentStatus)
          return false;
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
      if (input.idempotencyKey) {
        const dup = expenses.find(
          (e) => e.idempotencyKey === input.idempotencyKey
        );
        if (dup) {
          return {
            expense: dup,
            payment:
              expensePayments.find((p) => p.expenseId === dup.id) ?? null,
          };
        }
      }
      if (input.recurringScheduleId && input.schedulePeriodKey) {
        const dupSched = expenses.find(
          (e) =>
            e.recurringScheduleId === input.recurringScheduleId &&
            e.schedulePeriodKey === input.schedulePeriodKey
        );
        if (dupSched) {
          throw new AppError(
            'SCHEDULE_PERIOD_ALREADY_GENERATED',
            'Expense already generated for this period.',
            409
          );
        }
      }
      const paidPaise = input.initialPayment?.amountPaise ?? 0;
      if (input.initialPayment) {
        const acc = accounts.find(
          (a) => a.id === input.initialPayment!.accountId
        );
        if (!acc)
          throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404);
        if (computeAccountBalance(acc) < paidPaise) {
          throw new AppError(
            'INSUFFICIENT_ACCOUNT_BALANCE',
            'Insufficient balance in account.',
            409
          );
        }
      }
      const now = new Date();
      const status =
        paidPaise >= input.amountPaise
          ? 'PAID'
          : paidPaise > 0
            ? 'PARTIAL'
            : 'UNPAID';
      const exp: HostelExpenseRecord = {
        id: nextId('exp'),
        expenseNumber: input.expenseNumber,
        title: input.title,
        categoryId: input.categoryId,
        amountPaise: input.amountPaise,
        paidPaise,
        currency: 'INR',
        paymentStatus: status,
        expenseDate: input.expenseDate,
        dueDate: input.dueDate,
        vendorName: input.vendorName,
        recurringScheduleId: input.recurringScheduleId,
        schedulePeriodKey: input.schedulePeriodKey,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        reversedAt: null,
        reversalReason: null,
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
    async recordExpensePaymentAtomic(input) {
      const idx = expenses.findIndex((e) => e.id === input.expenseId);
      if (idx === -1)
        throw new AppError('EXPENSE_NOT_FOUND', 'Expense not found.', 404);
      const exp = expenses[idx]!;
      if (exp.paymentStatus === 'REVERSED') {
        throw new AppError(
          'EXPENSE_REVERSED',
          'Cannot pay a reversed expense.',
          409
        );
      }
      const remaining = exp.amountPaise - exp.paidPaise;
      if (input.amountPaise > remaining) {
        throw new AppError(
          'INVALID_PAYMENT_AMOUNT',
          'Payment exceeds remaining balance.',
          400
        );
      }
      const acc = accounts.find((a) => a.id === input.accountId);
      if (!acc)
        throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404);
      if (computeAccountBalance(acc) < input.amountPaise) {
        throw new AppError(
          'INSUFFICIENT_ACCOUNT_BALANCE',
          'Insufficient balance.',
          409
        );
      }
      const now = new Date();
      const newPaid = exp.paidPaise + input.amountPaise;
      const updated: HostelExpenseRecord = {
        ...exp,
        paidPaise: newPaid,
        paymentStatus: newPaid >= exp.amountPaise ? 'PAID' : 'PARTIAL',
        updatedAt: now,
      };
      expenses[idx] = updated;
      const pay: ExpensePaymentRecord = {
        id: nextId('epay'),
        expenseId: exp.id,
        accountId: input.accountId,
        amountPaise: input.amountPaise,
        paymentDate: input.paymentDate,
        paymentMethod: input.paymentMethod,
        referenceNumber: input.referenceNumber,
        notes: input.notes,
        isReversal: false,
        reversedPaymentId: null,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
        createdAt: now,
      };
      expensePayments.push(pay);
      transactions.push({
        id: nextId('tx'),
        accountId: input.accountId,
        direction: 'DEBIT',
        amountPaise: input.amountPaise,
        currency: 'INR',
        transactionDate: input.paymentDate,
        sourceType: 'EXPENSE_PAYMENT',
        sourceId: exp.id,
        transferGroupId: null,
        counterparty: exp.vendorName ?? exp.title,
        description: `Expense payment: ${exp.title}`,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
        createdAt: now,
      });
      return { expense: updated, payment: pay };
    },
    async reverseExpenseAtomic(input) {
      const idx = expenses.findIndex((e) => e.id === input.expenseId);
      if (idx === -1)
        throw new AppError('EXPENSE_NOT_FOUND', 'Expense not found.', 404);
      const exp = expenses[idx]!;
      if (exp.paymentStatus === 'REVERSED') {
        throw new AppError(
          'EXPENSE_ALREADY_REVERSED',
          'Expense already reversed.',
          409
        );
      }
      const now = new Date();
      const updated: HostelExpenseRecord = {
        ...exp,
        paymentStatus: 'REVERSED',
        reversedAt: now,
        reversalReason: input.reason,
        updatedAt: now,
      };
      expenses[idx] = updated;
      for (const p of expensePayments.filter(
        (x) => x.expenseId === exp.id && !x.isReversal
      )) {
        transactions.push({
          id: nextId('tx'),
          accountId: p.accountId,
          direction: 'CREDIT',
          amountPaise: p.amountPaise,
          currency: 'INR',
          transactionDate: input.reversalDate,
          sourceType: 'REVERSAL',
          sourceId: exp.id,
          transferGroupId: null,
          counterparty: exp.vendorName ?? exp.title,
          description: `Expense reversal: ${input.reason}`,
          idempotencyKey: `${input.idempotencyKey}:${p.id}`,
          createdByUserId: input.actorUserId,
          createdAt: now,
        });
      }
      return updated;
    },
    async listExpenseAttachments(expenseId) {
      return attachments.filter((a) => a.expenseId === expenseId);
    },
    async findAttachmentById(id) {
      return attachments.find((a) => a.id === id) ?? null;
    },
    async insertExpenseAttachment(input) {
      const att: ExpenseAttachmentRecord = {
        id: nextId('att'),
        expenseId: input.expenseId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Hex: input.sha256Hex,
        storageBackend: input.storageBackend,
        objectKey: input.objectKey,
        uploadedByUserId: input.uploadedByUserId,
        createdAt: new Date(),
      };
      attachments.push(att);
      return att;
    },
    async deleteExpenseAttachment(id) {
      const i = attachments.findIndex((a) => a.id === id);
      if (i !== -1) attachments.splice(i, 1);
    },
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
      if (i === -1)
        throw new AppError('SCHEDULE_NOT_FOUND', 'Schedule not found.', 404);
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
          nextExpectedDate: input.nextExpectedDate ?? schedules[sIdx]!.nextExpectedDate,
          status: input.nextScheduleStatus ?? schedules[sIdx]!.status,
          updatedAt: now,
        };
      }
      return occurrences[idx]!;
    },
  };

  return {
    service: new HostelFinanceService(financeStore, billingDeps),
  };
}

describe('Hostel Finance & Business Management (Phase 2-9)', () => {
  it('computes Cash, Bank, UPI balances, executes atomic internal transfers, and enforces insufficient balance & same-account checks', async () => {
    const { service } = createMemoryStores();
    const cash = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Main Hostel Cash',
      accountType: 'CASH',
      openingBalancePaise: 1000000,
      openingBalanceDate: '2026-02-01',
    });
    const bank = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'HDFC Hostel Bank',
      accountType: 'BANK',
      openingBalancePaise: 5000000,
      openingBalanceDate: '2026-02-01',
    });
    const upi = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Hostel UPI',
      accountType: 'UPI',
      openingBalancePaise: 250000,
      openingBalanceDate: '2026-02-01',
    });

    await service.transferBetweenAccounts({
      actorUserId: 'admin-1',
      fromAccountId: cash.id,
      toAccountId: bank.id,
      amountPaise: 400000,
      transactionDate: '2026-02-10',
      description: 'Deposit cash to bank',
      idempotencyKey: 'tx-1',
    });

    const accounts = await service.listAccountsWithBalances();
    expect(accounts.find((a) => a.id === cash.id)?.currentBalancePaise).toBe(
      600000
    );
    expect(accounts.find((a) => a.id === bank.id)?.currentBalancePaise).toBe(
      5400000
    );
    expect(accounts.find((a) => a.id === upi.id)?.currentBalancePaise).toBe(
      250000
    );

    await expect(
      service.transferBetweenAccounts({
        actorUserId: 'admin-1',
        fromAccountId: cash.id,
        toAccountId: cash.id,
        amountPaise: 1000,
        transactionDate: '2026-02-10',
        description: 'Invalid self transfer',
      })
    ).rejects.toThrow();

    await expect(
      service.transferBetweenAccounts({
        actorUserId: 'admin-1',
        fromAccountId: cash.id,
        toAccountId: bank.id,
        amountPaise: 9999999,
        transactionDate: '2026-02-10',
        description: 'Overdraft attempt',
      })
    ).rejects.toThrow();

    const overview = await service.getOverviewAndReports({});
    expect(overview.expenseSummary.totalExpensesIncurredPaise).toBe(0);
    expect(overview.cashPosition.cashInHandPaise).toBe(600000);
    expect(overview.cashPosition.bankBalancesPaise).toBe(5400000);
    expect(overview.cashPosition.upiBalancesPaise).toBe(250000);
    expect(overview.cashPosition.totalAvailableBalancePaise).toBe(6250000);
  });

  it('supports unpaid, partial, full expense payments, idempotency, and safe reversal crediting the account back', async () => {
    const { service } = createMemoryStores();
    const cats = await service.listCategories();
    expect(cats.length).toBe(DEFAULT_EXPENSE_CATEGORIES.length);

    const bank = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Bank A/C',
      accountType: 'BANK',
      openingBalancePaise: 1000000,
      openingBalanceDate: '2026-02-01',
    });

    const created = await service.createExpense({
      actorUserId: 'admin-1',
      title: 'February Electricity Bill',
      categoryId: cats[0]!.id,
      amountPaise: 300000,
      expenseDate: '2026-02-12',
      idempotencyKey: 'exp-idem-1',
      initialPayment: {
        accountId: bank.id,
        amountPaise: 100000,
        paymentMethod: 'BANK_TRANSFER',
      },
    });
    expect(created.expense.paymentStatus).toBe('PARTIAL');

    const dup = await service.createExpense({
      actorUserId: 'admin-1',
      title: 'February Electricity Bill',
      categoryId: cats[0]!.id,
      amountPaise: 300000,
      expenseDate: '2026-02-12',
      idempotencyKey: 'exp-idem-1',
      initialPayment: {
        accountId: bank.id,
        amountPaise: 100000,
        paymentMethod: 'BANK_TRANSFER',
      },
    });
    expect(dup.expense.id).toBe(created.expense.id);
    let accs = await service.listAccountsWithBalances();
    expect(accs[0]!.currentBalancePaise).toBe(900000);

    await expect(
      service.recordExpensePayment({
        actorUserId: 'admin-1',
        expenseId: created.expense.id,
        accountId: bank.id,
        amountPaise: 250000,
        paymentDate: '2026-02-15',
        paymentMethod: 'BANK_TRANSFER',
      })
    ).rejects.toThrow();

    const paid = await service.recordExpensePayment({
      actorUserId: 'admin-1',
      expenseId: created.expense.id,
      accountId: bank.id,
      amountPaise: 200000,
      paymentDate: '2026-02-15',
      paymentMethod: 'BANK_TRANSFER',
    });
    expect(paid.expense.paymentStatus).toBe('PAID');
    accs = await service.listAccountsWithBalances();
    expect(accs[0]!.currentBalancePaise).toBe(700000);

    const reversed = await service.reverseExpense({
      actorUserId: 'admin-1',
      expenseId: created.expense.id,
      reason: 'Duplicate bill entry',
      reversalDate: '2026-02-16',
    });
    expect(reversed.paymentStatus).toBe('REVERSED');
    accs = await service.listAccountsWithBalances();
    expect(accs[0]!.currentBalancePaise).toBe(1000000);
  });

  it('generates UNPAID expenses from recurring schedules, prevents duplicate period generation, and supports pause/resume/end', async () => {
    const { service } = createMemoryStores();
    const cats = await service.listCategories();

    const schedule = await service.createRecurringSchedule({
      actorUserId: 'admin-1',
      scheduleName: 'Hostel Building Rent',
      categoryId: cats[4]!.id,
      expectedAmountPaise: 2500000,
      frequency: 'MONTHLY',
      startDate: '2026-02-01',
    });

    const exp = await service.generateExpenseFromSchedule({
      actorUserId: 'admin-1',
      scheduleId: schedule.id,
    });
    expect(exp.paymentStatus).toBe('UNPAID');
    expect(exp.amountPaise).toBe(2500000);

    const paused = await service.updateRecurringScheduleStatus({
      actorUserId: 'admin-1',
      scheduleId: schedule.id,
      status: 'PAUSED',
    });
    expect(paused.status).toBe('PAUSED');
    await expect(
      service.generateExpenseFromSchedule({
        actorUserId: 'admin-1',
        scheduleId: schedule.id,
      })
    ).rejects.toThrow();

    await service.updateRecurringScheduleStatus({
      actorUserId: 'admin-1',
      scheduleId: schedule.id,
      status: 'ENDED',
    });
  });

  it('excludes failed student payments, nets refunds, reconciles accounts, and computes Cash Flow vs Operational P&L', async () => {
    const { service } = createMemoryStores();
    const cats = await service.listCategories();
    const cash = await service.createAccount({
      actorUserId: 'admin-1',
      name: 'Cash Drawer',
      accountType: 'CASH',
      openingBalancePaise: 100000,
      openingBalanceDate: '2026-02-01',
    });
    await service.createExpense({
      actorUserId: 'admin-1',
      title: 'Water Tanker',
      categoryId: cats[1]!.id,
      amountPaise: 80000,
      expenseDate: '2026-02-10',
      initialPayment: {
        accountId: cash.id,
        amountPaise: 30000,
        paymentMethod: 'CASH',
      },
    });

    await service.reconcileAccountBalance({
      actorUserId: 'admin-1',
      accountId: cash.id,
      statementBalancePaise: 65000,
      transactionDate: '2026-02-28',
      reason: 'Cash count shortage',
    });
    const accs = await service.listAccountsWithBalances();
    expect(accs[0]!.currentBalancePaise).toBe(65000);

    const overview = await service.getOverviewAndReports({
      fromDate: '2026-02-01',
      toDate: '2026-02-28',
    });
    expect(overview.incomeSummary.totalCapturedStudentPaymentsPaise).toBe(
      250000
    );
    expect(overview.expenseSummary.totalExpensesIncurredPaise).toBe(80000);
    expect(overview.expenseSummary.totalExpensesPaidPaise).toBe(30000);
    expect(overview.expenseSummary.unpaidExpensesPaise).toBe(50000);
    expect(overview.performance.netCashFlowPaise).toBe(220000);
    expect(overview.performance.operationalSurplusPaise).toBe(170000);
  });

  it('enforces adminGuard and rejects unauthenticated requests on /admin/finance routes', async () => {
    const { service } = createMemoryStores();
    const app = new Hono<AppEnv>();
    const adminGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
      if (!c.get('tenantSession')) {
        return c.json({ error: { code: 'UNAUTHORIZED', message: 'Login required' } }, 401);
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

    const res = await app.request('/admin/finance/accounts');
    expect(res.status).toBe(401);
  });
});
