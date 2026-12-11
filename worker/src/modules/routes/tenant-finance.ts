import type { Hono, MiddlewareHandler } from 'hono';
import {
  assertTenantObjectKeyOwnership,
  buildTenantObjectKey,
} from '@worker/modules/storage/storage-keys';
import { STORAGE_CATEGORY_POLICIES } from '@worker/modules/storage/storage.service';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';
import type {
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  FinancialAccountType,
  RecurringFrequency,
  RecurringScheduleStatus,
} from '@worker/modules/finance/finance.types';
import type { TenantBillingServiceRunner } from './tenant-billing';

const ACCOUNT_TYPES = new Set<FinancialAccountType>(['CASH', 'BANK', 'UPI']);
const EXPENSE_PAYMENT_METHODS = new Set<ExpensePaymentMethod>([
  'CASH',
  'BANK_TRANSFER',
  'UPI',
  'CARD',
  'OTHER',
]);
const EXPENSE_STATUSES = new Set<ExpensePaymentStatus>([
  'UNPAID',
  'PARTIAL',
  'PAID',
  'REVERSED',
]);
const RECURRING_FREQUENCIES = new Set<RecurringFrequency>([
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'ANNUAL',
]);
const RECURRING_STATUSES = new Set<RecurringScheduleStatus>([
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
  'ENDED',
]);

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = new Uint8Array(bytes).buffer;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function registerTenantFinanceRoutes(
  routes: Hono<AppEnv>,
  deps: {
    adminGuard: MiddlewareHandler<AppEnv>;
    requireCsrf: MiddlewareHandler<AppEnv>;
    runWithTenantBilling: TenantBillingServiceRunner;
  }
): void {
  const { adminGuard, requireCsrf, runWithTenantBilling } = deps;

  const requireFinance = async <T>(
    c: Parameters<TenantBillingServiceRunner>[0],
    fn: (
      finance: NonNullable<
        Parameters<Parameters<TenantBillingServiceRunner>[1]>[0]['finance']
      >,
      services: Parameters<Parameters<TenantBillingServiceRunner>[1]>[0]
    ) => Promise<T>
  ): Promise<T> =>
    runWithTenantBilling(c, async (services) => {
      if (!services.finance) {
        throw new AppError(
          'FINANCE_UNAVAILABLE',
          'Hostel finance service is not configured for this environment.',
          503
        );
      }
      return fn(services.finance, services);
    });

  // --- Financial Overview, Student Income & Reports ---
  routes.get('/admin/finance/overview', adminGuard, async (c) => {
    const fromDate = c.req.query('fromDate');
    const toDate = c.req.query('toDate');
    const data = await requireFinance(c, (finance) =>
      finance.getOverviewAndReports({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      })
    );
    c.header('Cache-Control', 'no-store');
    return c.json(data);
  });

  // --- Expense Categories ---
  routes.get('/admin/finance/categories', adminGuard, async (c) => {
    const categories = await requireFinance(c, (finance) =>
      finance.listCategories()
    );
    return c.json({ categories });
  });

  // --- Categories ---
  routes.post(
    '/admin/finance/categories',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJson(c.req.raw);
      const category = await requireFinance(c, (finance) =>
        finance.createCategory({
          actorUserId: session.userId,
          name: typeof body.name === 'string' ? body.name : '',
          requestId: c.get('requestId'),
        })
      );
      return c.json({ category }, 201);
    }
  );

  routes.patch(
    '/admin/finance/categories/:categoryId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const categoryId = c.req.param('categoryId');
      const body = await readJson(c.req.raw);
      const category = await requireFinance(c, (finance) =>
        finance.updateCategory({
          actorUserId: session.userId,
          categoryId,
          name: typeof body.name === 'string' ? body.name : undefined,
          isActive:
            typeof body.isActive === 'boolean' ? body.isActive : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ category });
    }
  );

  routes.delete(
    '/admin/finance/categories/:categoryId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const categoryId = c.req.param('categoryId');
      await requireFinance(c, (finance) =>
        finance.deleteCategory({
          actorUserId: session.userId,
          categoryId,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ deletedCategoryId: categoryId });
    }
  );

  // --- Cash, Bank & UPI Accounts ---
  routes.get('/admin/finance/accounts', adminGuard, async (c) => {
    const accounts = await requireFinance(c, (finance) =>
      finance.listAccountsWithBalances()
    );
    c.header('Cache-Control', 'no-store');
    return c.json({ accounts });
  });

  routes.post('/admin/finance/accounts', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJson(c.req.raw);
    const accountType =
      typeof body.accountType === 'string' &&
      ACCOUNT_TYPES.has(body.accountType.trim().toUpperCase() as FinancialAccountType)
        ? (body.accountType.trim().toUpperCase() as FinancialAccountType)
        : null;
    if (!accountType) {
      throw new AppError('INVALID_INPUT', 'Invalid accountType (CASH, BANK, UPI).', 400);
    }
    const account = await requireFinance(c, (finance) =>
      finance.createAccount({
        actorUserId: session.userId,
        name: typeof body.name === 'string' ? body.name : '',
        accountType,
        openingBalancePaise:
          typeof body.openingBalancePaise === 'number'
            ? Math.round(body.openingBalancePaise)
            : 0,
        openingBalanceDate:
          typeof body.openingBalanceDate === 'string'
            ? body.openingBalanceDate
            : new Date().toISOString().slice(0, 10),
        maskedReference:
          typeof body.maskedReference === 'string' ? body.maskedReference : null,
        notes: typeof body.notes === 'string' ? body.notes : null,
        requestId: c.get('requestId'),
      })
    );
    return c.json({ account }, 201);
  });

  routes.get('/admin/finance/accounts/transactions', adminGuard, async (c) => {
    const accountId = c.req.query('accountId');
    const fromDate = c.req.query('fromDate');
    const toDate = c.req.query('toDate');
    const transactions = await requireFinance(c, (finance) =>
      finance.listAccountTransactions({
        accountId: accountId || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      })
    );
    c.header('Cache-Control', 'no-store');
    return c.json({ transactions });
  });

  routes.post(
    '/admin/finance/accounts/transfer',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJson(c.req.raw);
      const result = await requireFinance(c, (finance) =>
        finance.transferBetweenAccounts({
          actorUserId: session.userId,
          fromAccountId:
            typeof body.fromAccountId === 'string' ? body.fromAccountId : '',
          toAccountId:
            typeof body.toAccountId === 'string' ? body.toAccountId : '',
          amountPaise:
            typeof body.amountPaise === 'number'
              ? Math.round(body.amountPaise)
              : -1,
          transactionDate:
            typeof body.transactionDate === 'string'
              ? body.transactionDate
              : new Date().toISOString().slice(0, 10),
          description:
            typeof body.description === 'string' ? body.description : '',
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post(
    '/admin/finance/accounts/:accountId/reconcile',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const accountId = c.req.param('accountId');
      const body = await readJson(c.req.raw);
      const adjustment = await requireFinance(c, (finance) =>
        finance.reconcileAccountBalance({
          actorUserId: session.userId,
          accountId,
          statementBalancePaise:
            typeof body.statementBalancePaise === 'number'
              ? Math.round(body.statementBalancePaise)
              : -1,
          transactionDate:
            typeof body.transactionDate === 'string'
              ? body.transactionDate
              : new Date().toISOString().slice(0, 10),
          reason: typeof body.reason === 'string' ? body.reason : '',
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ adjustment }, 201);
    }
  );

  // --- Expense Management ---
  routes.get('/admin/finance/expenses', adminGuard, async (c) => {
    const categoryId = c.req.query('categoryId');
    const rawStatus = c.req.query('paymentStatus')?.toUpperCase();
    const paymentStatus =
      rawStatus && EXPENSE_STATUSES.has(rawStatus as ExpensePaymentStatus)
        ? (rawStatus as ExpensePaymentStatus)
        : undefined;
    const fromDate = c.req.query('fromDate');
    const toDate = c.req.query('toDate');
    const expenses = await requireFinance(c, (finance) =>
      finance.listExpenses({
        categoryId: categoryId || undefined,
        paymentStatus,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      })
    );
    c.header('Cache-Control', 'no-store');
    return c.json({ expenses });
  });

  routes.post(
    '/admin/finance/expenses',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJson(c.req.raw);
      let initialPayment: {
        accountId: string;
        amountPaise: number;
        paymentMethod: ExpensePaymentMethod;
        referenceNumber?: string | null;
        notes?: string | null;
      } | null = null;
      if (body.initialPayment && typeof body.initialPayment === 'object') {
        const ip = body.initialPayment as Record<string, unknown>;
        const method =
          typeof ip.paymentMethod === 'string' &&
          EXPENSE_PAYMENT_METHODS.has(
            ip.paymentMethod.trim().toUpperCase() as ExpensePaymentMethod
          )
            ? (ip.paymentMethod.trim().toUpperCase() as ExpensePaymentMethod)
            : 'CASH';
        initialPayment = {
          accountId: typeof ip.accountId === 'string' ? ip.accountId : '',
          amountPaise:
            typeof ip.amountPaise === 'number' ? Math.round(ip.amountPaise) : 0,
          paymentMethod: method,
          referenceNumber:
            typeof ip.referenceNumber === 'string' ? ip.referenceNumber : null,
          notes: typeof ip.notes === 'string' ? ip.notes : null,
        };
      }
      const result = await requireFinance(c, (finance) =>
        finance.createExpense({
          actorUserId: session.userId,
          title: typeof body.title === 'string' ? body.title : '',
          categoryId:
            typeof body.categoryId === 'string' ? body.categoryId : '',
          amountPaise:
            typeof body.amountPaise === 'number'
              ? Math.round(body.amountPaise)
              : -1,
          expenseDate:
            typeof body.expenseDate === 'string'
              ? body.expenseDate
              : new Date().toISOString().slice(0, 10),
          dueDate: typeof body.dueDate === 'string' ? body.dueDate : null,
          vendorName:
            typeof body.vendorName === 'string' ? body.vendorName : null,
          notes: typeof body.notes === 'string' ? body.notes : null,
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
          initialPayment,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.get('/admin/finance/expenses/:expenseId', adminGuard, async (c) => {
    const expenseId = c.req.param('expenseId');
    const detail = await requireFinance(c, (finance) =>
      finance.getExpenseDetail(expenseId)
    );
    c.header('Cache-Control', 'no-store');
    return c.json(detail);
  });

  routes.post(
    '/admin/finance/expenses/:expenseId/payments',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const expenseId = c.req.param('expenseId');
      const body = await readJson(c.req.raw);
      const method =
        typeof body.paymentMethod === 'string' &&
        EXPENSE_PAYMENT_METHODS.has(
          body.paymentMethod.trim().toUpperCase() as ExpensePaymentMethod
        )
          ? (body.paymentMethod.trim().toUpperCase() as ExpensePaymentMethod)
          : 'CASH';
      const result = await requireFinance(c, (finance) =>
        finance.recordExpensePayment({
          actorUserId: session.userId,
          expenseId,
          accountId: typeof body.accountId === 'string' ? body.accountId : '',
          amountPaise:
            typeof body.amountPaise === 'number'
              ? Math.round(body.amountPaise)
              : -1,
          paymentDate:
            typeof body.paymentDate === 'string'
              ? body.paymentDate
              : new Date().toISOString().slice(0, 10),
          paymentMethod: method,
          referenceNumber:
            typeof body.referenceNumber === 'string' ? body.referenceNumber : null,
          notes: typeof body.notes === 'string' ? body.notes : null,
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post(
    '/admin/finance/expenses/:expenseId/reverse',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const expenseId = c.req.param('expenseId');
      const body = await readJson(c.req.raw);
      const expense = await requireFinance(c, (finance) =>
        finance.reverseExpense({
          actorUserId: session.userId,
          expenseId,
          reason: typeof body.reason === 'string' ? body.reason : '',
          reversalDate:
            typeof body.reversalDate === 'string'
              ? body.reversalDate
              : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ expense });
    }
  );

  // --- Expense Attachments (R2 Private Receipts) ---
  routes.post(
    '/admin/finance/expenses/:expenseId/attachments',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const tenantContext = c.get('tenantContext')!;
      const expenseId = c.req.param('expenseId');
      const form = await c.req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) {
        throw new AppError('INVALID_INPUT', 'Attachment file is required.', 400);
      }

      const policy = STORAGE_CATEGORY_POLICIES.receipts;
      if (!policy.allowedMimeTypes.includes(file.type)) {
        throw new AppError(
          'INVALID_FILE_TYPE',
          'Receipt attachment must be JPEG, PNG, WebP, or PDF.',
          400
        );
      }
      if (file.size <= 0 || file.size > policy.maxBytes) {
        throw new AppError(
          'INVALID_FILE_SIZE',
          `Receipt attachment must be between 1 byte and ${policy.maxBytes} bytes.`,
          400
        );
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const hash = await sha256Hex(bytes);
      const objectKey = buildTenantObjectKey(
        tenantContext,
        'receipts',
        file.name,
        expenseId
      );

      const bucket = c.env.HOSTEL_STORAGE;
      if (!bucket) {
        throw new AppError(
          'STORAGE_UNAVAILABLE',
          'Cloudflare R2 receipt storage is not configured in this environment.',
          503
        );
      }

      await bucket.put(objectKey, bytes, {
        httpMetadata: { contentType: file.type },
        customMetadata: {
          tenantId: tenantContext.tenantId,
          expenseId,
        },
      });

      const attachment = await requireFinance(c, async (finance) =>
        finance.attachReceiptToExpense({
          expenseId,
          fileName: file.name,
          mimeType: file.type,
          fileSizeBytes: file.size,
          sha256Hex: hash,
          storageBackend: 'R2',
          objectKey,
          uploadedByUserId: session.userId,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ attachment }, 201);
    }
  );

  routes.delete(
    '/admin/finance/attachments/:attachmentId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const tenantContext = c.get('tenantContext')!;
      const attachmentId = c.req.param('attachmentId');
      const deleted = await requireFinance(c, (finance) =>
        finance.deleteAttachment({
          attachmentId,
          actorUserId: session.userId,
          requestId: c.get('requestId'),
        })
      );
      const safeKey = assertTenantObjectKeyOwnership(
        tenantContext,
        deleted.objectKey
      );
      const bucket = c.env.HOSTEL_STORAGE;
      if (bucket) {
        await bucket.delete(safeKey).catch(() => undefined);
      }
      return c.json({ deletedId: deleted.id });
    }
  );

  routes.get(
    '/admin/finance/attachments/:attachmentId/download',
    adminGuard,
    async (c) => {
      const tenantContext = c.get('tenantContext')!;
      const attachmentId = c.req.param('attachmentId');
      const att = await requireFinance(c, async (finance) => {
        return finance.getAttachmentForDownload(attachmentId);
      });
      const safeKey = assertTenantObjectKeyOwnership(
        tenantContext,
        att.objectKey
      );
      const bucket = c.env.HOSTEL_STORAGE;
      if (!bucket) {
        throw new AppError(
          'STORAGE_UNAVAILABLE',
          'Cloudflare R2 receipt storage is not configured.',
          503
        );
      }
      const obj = await bucket.get(safeKey);
      if (!obj) {
        throw new AppError('NOT_FOUND', 'Receipt file not found in storage.', 404);
      }
      return new Response(obj.body, {
        status: 200,
        headers: {
          'Content-Type': att.mimeType,
          'Content-Disposition': `inline; filename="${att.fileName}"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }
  );

  // --- Recurring Expense Schedules ---
  routes.get('/admin/finance/recurring-schedules', adminGuard, async (c) => {
    const schedules = await requireFinance(c, (finance) =>
      finance.listRecurringSchedules()
    );
    c.header('Cache-Control', 'no-store');
    return c.json({ schedules });
  });

  routes.post(
    '/admin/finance/recurring-schedules',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJson(c.req.raw);
      const frequency =
        typeof body.frequency === 'string' &&
        RECURRING_FREQUENCIES.has(
          body.frequency.trim().toUpperCase() as RecurringFrequency
        )
          ? (body.frequency.trim().toUpperCase() as RecurringFrequency)
          : null;
      if (!frequency) {
        throw new AppError('INVALID_INPUT', 'Invalid recurring frequency.', 400);
      }
      const schedule = await requireFinance(c, (finance) =>
        finance.createRecurringSchedule({
          actorUserId: session.userId,
          scheduleName:
            typeof body.scheduleName === 'string' ? body.scheduleName : '',
          categoryId:
            typeof body.categoryId === 'string' ? body.categoryId : '',
          expectedAmountPaise:
            typeof body.expectedAmountPaise === 'number'
              ? Math.round(body.expectedAmountPaise)
              : -1,
          frequency,
          intervalCount:
            typeof body.intervalCount === 'number'
              ? Math.round(body.intervalCount)
              : 1,
          dayOfWeek:
            typeof body.dayOfWeek === 'number'
              ? Math.round(body.dayOfWeek)
              : null,
          dayOfMonth:
            typeof body.dayOfMonth === 'number'
              ? Math.round(body.dayOfMonth)
              : null,
          yearlyMonth:
            typeof body.yearlyMonth === 'number'
              ? Math.round(body.yearlyMonth)
              : null,
          yearlyDay:
            typeof body.yearlyDay === 'number'
              ? Math.round(body.yearlyDay)
              : null,
          startDate:
            typeof body.startDate === 'string'
              ? body.startDate
              : new Date().toISOString().slice(0, 10),
          endDate: typeof body.endDate === 'string' ? body.endDate : null,
          vendorName:
            typeof body.vendorName === 'string' ? body.vendorName : null,
          defaultAccountId:
            typeof body.defaultAccountId === 'string'
              ? body.defaultAccountId
              : null,
          notes: typeof body.notes === 'string' ? body.notes : null,
          asOfDate:
            typeof body.asOfDate === 'string' ? body.asOfDate : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ schedule }, 201);
    }
  );

  routes.patch(
    '/admin/finance/recurring-schedules/:scheduleId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const scheduleId = c.req.param('scheduleId');
      const body = await readJson(c.req.raw);
      const frequency =
        typeof body.frequency === 'string' &&
        RECURRING_FREQUENCIES.has(
          body.frequency.trim().toUpperCase() as RecurringFrequency
        )
          ? (body.frequency.trim().toUpperCase() as RecurringFrequency)
          : undefined;
      const schedule = await requireFinance(c, (finance) =>
        finance.updateRecurringSchedule({
          actorUserId: session.userId,
          scheduleId,
          scheduleName:
            typeof body.scheduleName === 'string'
              ? body.scheduleName
              : undefined,
          categoryId:
            typeof body.categoryId === 'string' ? body.categoryId : undefined,
          expectedAmountPaise:
            typeof body.expectedAmountPaise === 'number'
              ? Math.round(body.expectedAmountPaise)
              : undefined,
          frequency,
          intervalCount:
            typeof body.intervalCount === 'number'
              ? Math.round(body.intervalCount)
              : undefined,
          dayOfWeek:
            body.dayOfWeek === null || typeof body.dayOfWeek === 'number'
              ? body.dayOfWeek
              : undefined,
          dayOfMonth:
            body.dayOfMonth === null || typeof body.dayOfMonth === 'number'
              ? body.dayOfMonth
              : undefined,
          yearlyMonth:
            body.yearlyMonth === null || typeof body.yearlyMonth === 'number'
              ? body.yearlyMonth
              : undefined,
          yearlyDay:
            body.yearlyDay === null || typeof body.yearlyDay === 'number'
              ? body.yearlyDay
              : undefined,
          endDate:
            body.endDate === null || typeof body.endDate === 'string'
              ? body.endDate
              : undefined,
          vendorName:
            body.vendorName === null || typeof body.vendorName === 'string'
              ? body.vendorName
              : undefined,
          defaultAccountId:
            body.defaultAccountId === null ||
            typeof body.defaultAccountId === 'string'
              ? body.defaultAccountId
              : undefined,
          notes:
            body.notes === null || typeof body.notes === 'string'
              ? body.notes
              : undefined,
          reason: typeof body.reason === 'string' ? body.reason : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ schedule });
    }
  );

  routes.get(
    '/admin/finance/recurring-occurrences/pending',
    adminGuard,
    async (c) => {
      const asOfDate = c.req.query('asOfDate') || undefined;
      const occurrences = await requireFinance(c, (finance) =>
        finance.listPendingConfirmations(asOfDate)
      );
      c.header('Cache-Control', 'no-store');
      return c.json({ occurrences });
    }
  );

  routes.post(
    '/admin/finance/recurring-occurrences/:occurrenceId/confirm',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const occurrenceId = c.req.param('occurrenceId');
      const body = await readJson(c.req.raw);
      const paymentMethod =
        typeof body.paymentMethod === 'string' &&
        EXPENSE_PAYMENT_METHODS.has(
          body.paymentMethod.trim().toUpperCase() as ExpensePaymentMethod
        )
          ? (body.paymentMethod.trim().toUpperCase() as ExpensePaymentMethod)
          : undefined;
      const result = await requireFinance(c, (finance) =>
        finance.confirmPendingOccurrence({
          actorUserId: session.userId,
          occurrenceId,
          actualAmountPaise:
            typeof body.actualAmountPaise === 'number'
              ? Math.round(body.actualAmountPaise)
              : -1,
          expenseDate:
            typeof body.expenseDate === 'string'
              ? body.expenseDate
              : new Date().toISOString().slice(0, 10),
          paidAmountPaise:
            typeof body.paidAmountPaise === 'number'
              ? Math.round(body.paidAmountPaise)
              : 0,
          accountId:
            typeof body.accountId === 'string' ? body.accountId : null,
          paymentMethod,
          referenceNumber:
            typeof body.referenceNumber === 'string'
              ? body.referenceNumber
              : null,
          vendorName:
            typeof body.vendorName === 'string' ? body.vendorName : null,
          notes: typeof body.notes === 'string' ? body.notes : null,
          idempotencyKey:
            typeof body.idempotencyKey === 'string'
              ? body.idempotencyKey
              : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post(
    '/admin/finance/recurring-occurrences/:occurrenceId/decide',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const occurrenceId = c.req.param('occurrenceId');
      const body = await readJson(c.req.raw);
      const rawAction =
        typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
      if (rawAction !== 'DISMISS' && rawAction !== 'POSTPONE') {
        throw new AppError(
          'INVALID_INPUT',
          'Action must be DISMISS or POSTPONE.',
          400
        );
      }
      const occurrence = await requireFinance(c, (finance) =>
        finance.dismissOrPostponeOccurrence({
          actorUserId: session.userId,
          occurrenceId,
          action: rawAction,
          postponedToDate:
            typeof body.postponedToDate === 'string'
              ? body.postponedToDate
              : null,
          reason: typeof body.reason === 'string' ? body.reason : '',
          requestId: c.get('requestId'),
        })
      );
      return c.json({ occurrence });
    }
  );

  routes.post(
    '/admin/finance/recurring-schedules/:scheduleId/status',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const scheduleId = c.req.param('scheduleId');
      const body = await readJson(c.req.raw);
      const status =
        typeof body.status === 'string' &&
        RECURRING_STATUSES.has(
          body.status.trim().toUpperCase() as RecurringScheduleStatus
        )
          ? (body.status.trim().toUpperCase() as RecurringScheduleStatus)
          : null;
      if (!status) {
        throw new AppError('INVALID_INPUT', 'Invalid schedule status.', 400);
      }
      const schedule = await requireFinance(c, (finance) =>
        finance.updateRecurringScheduleStatus({
          actorUserId: session.userId,
          scheduleId,
          status,
          reason: typeof body.reason === 'string' ? body.reason : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ schedule });
    }
  );

  routes.post(
    '/admin/finance/recurring-schedules/:scheduleId/generate',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const scheduleId = c.req.param('scheduleId');
      const rawBody = await readJson(c.req.raw).catch(() => ({}));
      const body =
        rawBody && typeof rawBody === 'object'
          ? (rawBody as Record<string, unknown>)
          : {};
      const expense = await requireFinance(c, (finance) =>
        finance.generateExpenseFromSchedule({
          actorUserId: session.userId,
          scheduleId,
          overrideAmountPaise:
            typeof body.overrideAmountPaise === 'number'
              ? Math.round(body.overrideAmountPaise)
              : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ expense }, 201);
    }
  );
}
