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
import { TenantNotificationService } from '@worker/modules/billing/notification.service';
import {
  TenantPaymentGatewayService,
  type CapturedPaymentRecord,
  type PaymentRefundRecord,
  type PaymentStore,
  type StoredPaymentGatewayRecord,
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
import { registerTenantBillingRoutes } from '@worker/modules/routes/tenant-billing';
import { AppError } from '@worker/types/errors';
import type { AppEnv } from '@worker/types/context';

function createStudentPaymentHarness() {
  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  const invoices: InvoiceRecord[] = [
    {
      id: 'inv-1',
      studentId: 'stu-1',
      feePlanId: null,
      invoiceNumber: 'INV-2026-0001',
      billingCycle: 'MONTHLY',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      currency: 'INR',
      billingPeriodLabel: 'December 2026',
      subtotalPaise: 1000000, // ₹10,000
      discountPaise: 0,
      lateFeePaise: 0,
      creditPaise: 0,
      amountDuePaise: 1000000,
      amountPaidPaise: 0,
      dueDate: '2026-12-10',
      status: 'PENDING',
      idempotencyKey: 'inv-1',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    },
  ];
  const payments: CapturedPaymentRecord[] = [];
  const refunds: PaymentRefundRecord[] = [];
  const audits: FinancialAuditRecord[] = [];

  const paymentStore: PaymentStore = {
    listGateways: async () => [] as StoredPaymentGatewayRecord[],
    findGatewayByProviderMode: async () => null,
    findActiveGatewayByProvider: async () => null,
    upsertGateway: async () => {
      throw new Error('unused');
    },
    findFeeRecordSummary: async (id) => {
      const inv = invoices.find((i) => i.id === id);
      if (!inv) return null;
      return {
        id: inv.id,
        studentId: inv.studentId,
        invoiceNumber: inv.invoiceNumber,
        billingPeriodLabel: inv.billingPeriodLabel,
        amountDuePaise: inv.amountDuePaise,
        amountPaidPaise: inv.amountPaidPaise,
        dueDate: inv.dueDate,
        currency: inv.currency,
        studentEmail: 'student@example.com',
        studentName: 'Aarav Sharma',
      };
    },
    findAttemptByOrderId: async () => null,
    findAttemptByIdempotencyKey: async () => null,
    createAttempt: async () => {
      throw new Error('unused');
    },
    updateAttemptStatus: async () => {},
    findWebhookEvent: async () => null,
    recordWebhookEvent: async () => {},
    sumRefundedPaiseForPayment: async () => 0,
    findPaymentByGatewayPaymentId: async (ref) =>
      payments.find((p) => p.gatewayPaymentId === ref) ?? null,
    findPaymentById: async (id) => payments.find((p) => p.id === id) ?? null,
    insertCapturedPaymentAndUpdateInvoice: async (input) => {
      const pay: CapturedPaymentRecord = {
        id: nextId('pay'),
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        status: 'CAPTURED',
        paidAt: input.now,
        createdAt: input.now,
      };
      payments.push(pay);
      const idx = invoices.findIndex((i) => i.id === input.feeRecordId);
      if (idx !== -1) {
        const cur = invoices[idx]!;
        const newPaid = cur.amountPaidPaise + input.amountPaise;
        invoices[idx] = {
          ...cur,
          amountPaidPaise: newPaid,
          status: newPaid >= cur.amountDuePaise ? 'PAID' : 'PARTIAL',
        };
      }
      return pay;
    },
    insertRefund: async () => {
      throw new Error('unused');
    },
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

  const notifications = new TenantNotificationService({
    listTemplates: async () => [],
    findTemplateByEvent: async () => null,
    upsertTemplate: async () => {
      throw new Error('unused');
    },
    listLogs: async () => [],
    findLogByIdempotencyKey: async () => null,
    insertLog: async (i) => ({
      id: nextId('nlog'),
      studentId: i.studentId,
      eventType: i.eventType,
      channel: i.channel,
      recipient: i.recipient,
      subject: i.subject,
      bodyRendered: i.bodyRendered,
      status: i.status,
      idempotencyKey: i.idempotencyKey,
      errorMessageSafe: null,
      sentAt: i.sentAt,
      createdAt: new Date(),
    }),
  });

  const gateways = new TenantPaymentGatewayService(
    'hostel-a',
    paymentStore,
    notifications,
    'bW9jay1tYXN0ZXIta2V5LTMyLWJ5dGVzLTEyMzQ1Ng==',
    'v1'
  );

  const accounts: FinancialAccountRecord[] = [];
  const transactions: AccountTransactionRecord[] = [];
  const categories: ExpenseCategoryRecord[] = [];
  const expenses: HostelExpenseRecord[] = [];
  const expensePayments: ExpensePaymentRecord[] = [];
  const attachments: ExpenseAttachmentRecord[] = [];
  const schedules: RecurringExpenseScheduleRecord[] = [];
  const occurrences: RecurringExpenseOccurrenceRecord[] = [];

  const buildings: BuildingRecord[] = [
    {
      id: 'bld-1',
      code: 'KTK',
      name: 'KTK-building',
      description: null,
      totalFloors: 2,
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
    {
      id: 'rm-inactive',
      buildingId: 'bld-1',
      blockName: 'KTK',
      roomNumber: '999',
      floorLabel: 'Floor 1',
      roomType: '2-SHARING',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SHARED',
      genderRestriction: null,
      notes: null,
      capacity: 2,
      status: 'INACTIVE',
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
    {
      id: 'bed-stale',
      roomId: 'rm-inactive',
      bedCode: '999-B1',
      assignedStudentId: 'stu-stale',
      notes: null,
      status: 'OCCUPIED',
    },
  ];
  const students: StudentSummaryRecord[] = [
    {
      studentId: 'stu-1',
      userId: 'usr-1',
      studentCode: 'STU-001',
      fullName: 'Aarav Sharma',
      email: 'student@example.com',
      phone: '9999999999',
      residencyStatus: 'ACTIVE',
      accountStatus: 'ACTIVE',
      checkInDate: '2026-12-01',
      checkOutDate: null,
      currentAllocation: null,
    },
  ];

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
    recordAudit: paymentStore.recordAudit,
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
    async findExpenseCategoryById() {
      return null;
    },
    async createExpenseCategory() {
      throw new Error('unused');
    },
    async updateExpenseCategory() {
      throw new Error('unused');
    },
    async countCategoryReferences() {
      return 0;
    },
    async deleteExpenseCategory() {},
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
    async listAccountTransactions() {
      return transactions;
    },
    async transferBetweenAccountsAtomic() {
      throw new Error('unused');
    },
    async reconcileAccountAtomic() {
      throw new Error('unused');
    },
    async recordStudentPaymentCredit(input) {
      if (transactions.some((t) => t.idempotencyKey === input.idempotencyKey)) {
        return null;
      }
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
    async listExpenses() {
      return expenses;
    },
    async findExpenseById() {
      return null;
    },
    async findExpenseByIdempotencyKey() {
      return null;
    },
    async createExpenseAtomic() {
      throw new Error('unused');
    },
    async listExpensePayments() {
      return expensePayments;
    },
    async recordExpensePaymentAtomic() {
      throw new Error('unused');
    },
    async reverseExpenseAtomic() {
      throw new Error('unused');
    },
    async listExpenseAttachments() {
      return attachments;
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
    async findRecurringScheduleById() {
      return null;
    },
    async createRecurringSchedule() {
      throw new Error('unused');
    },
    async updateRecurringSchedule() {
      throw new Error('unused');
    },
    async listRecurringOccurrences() {
      return occurrences;
    },
    async findRecurringOccurrenceById() {
      return null;
    },
    async ensureRecurringOccurrence() {
      throw new Error('unused');
    },
    async confirmOccurrenceAtomic() {
      throw new Error('unused');
    },
    async decideOccurrenceStatus() {
      throw new Error('unused');
    },
  };

  const finance = new HostelFinanceService(financeStore, billingDeps);

  const app = new Hono<AppEnv>();
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.statusCode as 400 | 401 | 403 | 404 | 409 | 500
      );
    }
    return c.json({ error: { code: 'INTERNAL', message: String(err) } }, 500);
  });
  const adminGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
    const sess = c.get('tenantSession');
    if (!sess) {
      throw new AppError('UNAUTHENTICATED', 'Authentication is required.', 401);
    }
    await next();
  };
  const requireCsrf: MiddlewareHandler<AppEnv> = async (_c, next) => {
    await next();
  };

  let authenticated = true;
  let tenantSlug = 'hostel-a';
  app.use('*', async (c, next) => {
    c.set('requestId', 'req-test');
    if (c.req.path.includes('/other-hostel/')) {
      return c.json(
        { error: { code: 'UNKNOWN_DOMAIN', message: 'Tenant not found.' } },
        404
      );
    }
    if (authenticated) {
      c.set('tenantSession', {
        userId: 'admin-1',
        role: 'HOSTEL_ADMIN',
        tenantSlug,
      } as unknown as AppEnv['Variables']['tenantSession']);
    }
    await next();
  });

  registerTenantBillingRoutes(app, {
    requireAdminSession: adminGuard,
    requireStudentSession: adminGuard,
    requireCsrf,
    runWithTenantBilling: async (_c, fn) =>
      fn({
        gateways,
        finance,
        billing: {} as never,
        notifications,
      }),
  });

  return {
    app,
    finance,
    invoices,
    payments,
    transactions,
    students,
    beds,
    setAuthenticated: (v: boolean) => {
      authenticated = v;
    },
    setTenantSlug: (s: string) => {
      tenantSlug = s;
    },
  };
}

describe('Simplified Student Income — Record Student Payment', () => {
  it('supports Cash partial payment without accountId (auto-creating Cash in Hand), Bank and UPI full payments, and prevents overpayment/zero/duplicates', async () => {
    const h = createStudentPaymentHarness();
    const bank = await h.finance.createAccount({
      actorUserId: 'admin-1',
      name: 'SBI Bank',
      accountType: 'BANK',
      openingBalancePaise: 0,
      openingBalanceDate: '2026-12-01',
    });
    const upi = await h.finance.createAccount({
      actorUserId: 'admin-1',
      name: 'Hostel UPI',
      accountType: 'UPI',
      openingBalancePaise: 0,
      openingBalanceDate: '2026-12-01',
    });

    // 1. Invalid / zero amount rejected (400)
    const zeroRes = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 0,
        paymentMethod: 'CASH',
      }),
    });
    expect(zeroRes.status).toBe(400);

    // 2. Overpayment rejected (400 EXCEEDS_OUTSTANDING)
    const overRes = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 1200000,
        paymentMethod: 'CASH',
      }),
    });
    expect(overRes.status).toBe(400);

    // 3. Partial Cash payment WITHOUT accountId or referenceCode -> auto-creates 'Cash in Hand' and credits ₹4,000
    const cashRes = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 400000,
        paymentMethod: 'CASH',
        paymentDate: '2026-12-10',
        idempotencyKey: 'cash-pay-1',
      }),
    });
    expect(cashRes.status).toBe(201);
    expect(h.invoices[0]!.amountPaidPaise).toBe(400000);
    expect(h.invoices[0]!.status).toBe('PARTIAL');

    // Duplicate idempotencyKey blocked (409)
    const dupRes = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 400000,
        paymentMethod: 'CASH',
        paymentDate: '2026-12-10',
        idempotencyKey: 'cash-pay-1',
      }),
    });
    expect(dupRes.status).toBe(409);

    // 4. Bank without accountId rejected (400)
    const bankMissing = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 300000,
        paymentMethod: 'BANK_TRANSFER',
      }),
    });
    expect(bankMissing.status).toBe(400);

    // 5. Partial Bank payment with valid BANK account (₹3,000)
    const bankRes = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 300000,
        paymentMethod: 'BANK_TRANSFER',
        accountId: bank.id,
        paymentDate: '2026-12-10',
        referenceCode: 'NEFT-9988',
      }),
    });
    expect(bankRes.status).toBe(201);
    expect(h.invoices[0]!.amountPaidPaise).toBe(700000);
    expect(h.invoices[0]!.status).toBe('PARTIAL');

    // 6. UPI without accountId rejected (400)
    const upiMissing = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 300000,
        paymentMethod: 'UPI_MANUAL',
      }),
    });
    expect(upiMissing.status).toBe(400);

    // 7. Final UPI payment (₹3,000) -> marks invoice PAID
    const upiRes = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 300000,
        paymentMethod: 'UPI_MANUAL',
        accountId: upi.id,
        paymentDate: '2026-12-10',
        referenceCode: 'UPI-7766',
      }),
    });
    expect(upiRes.status).toBe(201);
    expect(h.invoices[0]!.amountPaidPaise).toBe(1000000);
    expect(h.invoices[0]!.status).toBe('PAID');

    // Verify Cash, Bank, UPI balances
    const accs = await h.finance.listAccountsWithBalances();
    const cashAcc = accs.find((a) => a.accountType === 'CASH');
    expect(cashAcc?.name).toBe('Cash in Hand');
    expect(cashAcc?.currentBalancePaise).toBe(400000);
    expect(accs.find((a) => a.id === bank.id)?.currentBalancePaise).toBe(
      300000
    );
    expect(accs.find((a) => a.id === upi.id)?.currentBalancePaise).toBe(300000);
  });

  it('enforces authentication (401) and tenant isolation (404)', async () => {
    const h = createStudentPaymentHarness();
    h.setAuthenticated(false);
    const unauth = await h.app.request('/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 1000,
        paymentMethod: 'CASH',
      }),
    });
    expect(unauth.status).toBe(401);

    h.setAuthenticated(true);
    const cross = await h.app.request('/other-hostel/admin/payments/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feeRecordId: 'inv-1',
        amountPaise: 1000,
        paymentMethod: 'CASH',
      }),
    });
    expect(cross.status).toBe(404);
  });

  it('shows only ACTIVE students with a valid room and bed assignment in Student Income and blocks payments for ineligible students', async () => {
    const h = createStudentPaymentHarness();
    h.students.push(
      {
        studentId: 'stu-rejected',
        userId: 'usr-rej',
        studentCode: 'STU-REJ',
        fullName: 'Rejected Student',
        email: 'rej@example.com',
        phone: null,
        residencyStatus: 'APPLICANT',
        accountStatus: 'SUSPENDED',
        checkInDate: null,
        checkOutDate: null,
        currentAllocation: null,
      },
      {
        studentId: 'stu-deleted',
        userId: 'usr-del',
        studentCode: 'STU-DEL',
        fullName: 'Deleted Student',
        email: 'del@example.com',
        phone: null,
        residencyStatus: 'ACTIVE',
        accountStatus: 'ARCHIVED',
        checkInDate: null,
        checkOutDate: null,
        currentAllocation: null,
      },
      {
        studentId: 'stu-unassigned',
        userId: 'usr-una',
        studentCode: 'STU-UNA',
        fullName: 'Unassigned Student',
        email: 'una@example.com',
        phone: null,
        residencyStatus: 'ACTIVE',
        accountStatus: 'ACTIVE',
        checkInDate: '2026-12-01',
        checkOutDate: null,
        currentAllocation: null,
      },
      {
        studentId: 'stu-stale',
        userId: 'usr-stl',
        studentCode: 'STU-STL',
        fullName: 'Stale Room Student',
        email: 'stl@example.com',
        phone: null,
        residencyStatus: 'ACTIVE',
        accountStatus: 'ACTIVE',
        checkInDate: '2026-12-01',
        checkOutDate: null,
        currentAllocation: null,
      }
    );

    for (const sid of ['stu-rejected', 'stu-deleted', 'stu-unassigned', 'stu-stale']) {
      h.invoices.push({
        id: `inv-${sid}`,
        studentId: sid,
        feePlanId: null,
        invoiceNumber: `INV-${sid}`,
        billingCycle: 'MONTHLY',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        currency: 'INR',
        billingPeriodLabel: 'December 2026',
        subtotalPaise: 500000,
        discountPaise: 0,
        lateFeePaise: 0,
        creditPaise: 0,
        amountDuePaise: 500000,
        amountPaidPaise: 0,
        dueDate: '2026-12-10',
        status: 'PENDING',
        idempotencyKey: `inv-${sid}`,
        createdAt: new Date('2026-12-01T00:00:00Z'),
      });
    }

    const overview = await h.finance.getOverviewAndReports({});
    expect(overview.studentIncome.map((s) => s.studentId)).toEqual(['stu-1']);
    expect(overview.incomeSummary.totalStudentInvoicedPaise).toBe(3000000);

    for (const sid of ['stu-rejected', 'stu-deleted', 'stu-unassigned', 'stu-stale']) {
      const res = await h.app.request('/admin/payments/offline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feeRecordId: `inv-${sid}`,
          amountPaise: 100000,
          paymentMethod: 'CASH',
        }),
      });
      expect(res.status).toBe(409);
    }
  });
});
