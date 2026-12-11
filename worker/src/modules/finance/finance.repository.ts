import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import type { HostelDatabase } from '@worker/database/hostel/client';
import {
  accountTransactions,
  expenseAttachments,
  expenseCategories,
  expensePayments,
  financialAccounts,
  financialAuditLogs,
  hostelExpenses,
  recurringExpenseOccurrences,
  recurringExpenseSchedules,
} from '@worker/database/hostel/schema';
import { AppError } from '@worker/types/errors';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  type AccountTransactionRecord,
  type ExpenseAttachmentRecord,
  type ExpenseCategoryRecord,
  type ExpensePaymentMethod,
  type ExpensePaymentRecord,
  type ExpensePaymentStatus,
  type FinanceStore,
  type FinancialAccountRecord,
  type FinancialAccountType,
  type HostelExpenseRecord,
  type LedgerDirection,
  type RecurringExpenseOccurrenceRecord,
  type RecurringExpenseScheduleRecord,
  type RecurringFrequency,
  type RecurringOccurrenceStatus,
  type RecurringScheduleStatus,
} from './finance.types';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeUuid(val: string | null | undefined): string | null {
  return val && UUID_RE.test(val) ? val : null;
}

export class DrizzleHostelFinanceRepository implements FinanceStore {
  constructor(private readonly db: HostelDatabase) {}

  async ensureDefaultCategories(): Promise<ExpenseCategoryRecord[]> {
    const existing = await this.listExpenseCategories();
    const existingCodes = new Set(existing.map((c) => c.code));
    const missing = DEFAULT_EXPENSE_CATEGORIES.filter(
      (c) => !existingCodes.has(c.code)
    );
    for (const cat of missing) {
      await this.db
        .insert(expenseCategories)
        .values({
          code: cat.code,
          name: cat.name,
          isSystem: true,
          isActive: true,
        })
        .onConflictDoNothing();
    }
    return missing.length > 0 ? this.listExpenseCategories() : existing;
  }

  async listExpenseCategories(): Promise<ExpenseCategoryRecord[]> {
    return this.db
      .select()
      .from(expenseCategories)
      .orderBy(expenseCategories.name);
  }

  async findExpenseCategoryById(
    id: string
  ): Promise<ExpenseCategoryRecord | null> {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async createExpenseCategory(input: {
    code: string;
    name: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<ExpenseCategoryRecord> {
    const actorId = safeUuid(input.actorUserId);
    const [created] = await this.db
      .insert(expenseCategories)
      .values({
        code: input.code,
        name: input.name,
        isSystem: false,
        isActive: true,
      })
      .returning();

    await this.db.insert(financialAuditLogs).values({
      actorUserId: actorId,
      action: 'EXPENSE_CATEGORY_CREATED',
      entityType: 'expense_categories',
      entityId: created!.id,
      newValueJson: { code: created!.code, name: created!.name },
      reason: 'Created custom expense category',
      requestId: input.requestId ?? null,
    });
    return created!;
  }

  async updateExpenseCategory(
    id: string,
    patch: Partial<{ name: string; isActive: boolean }>,
    audit: { actorUserId: string; requestId?: string | null }
  ): Promise<ExpenseCategoryRecord> {
    const [updated] = await this.db
      .update(expenseCategories)
      .set(patch)
      .where(eq(expenseCategories.id, id))
      .returning();
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Expense category not found.', 404);
    }
    await this.db.insert(financialAuditLogs).values({
      actorUserId: safeUuid(audit.actorUserId),
      action: 'EXPENSE_CATEGORY_UPDATED',
      entityType: 'expense_categories',
      entityId: updated.id,
      newValueJson: patch as Record<string, unknown>,
      reason: 'Updated custom expense category',
      requestId: audit.requestId ?? null,
    });
    return updated;
  }

  async countCategoryReferences(categoryId: string): Promise<number> {
    if (!UUID_RE.test(categoryId)) return 0;
    const res = await this.db.execute(sql`
      SELECT (
        (SELECT COUNT(*)::int FROM hostel_expenses WHERE category_id = ${categoryId}::uuid) +
        (SELECT COUNT(*)::int FROM recurring_expense_schedules WHERE category_id = ${categoryId}::uuid)
      ) AS total_refs
    `);
    const row = (res.rows[0] ?? {}) as Record<string, unknown>;
    return Number(row.total_refs ?? 0);
  }

  async deleteExpenseCategory(
    id: string,
    actorUserId: string,
    requestId?: string | null
  ): Promise<void> {
    if (!UUID_RE.test(id)) return;
    const [deleted] = await this.db
      .delete(expenseCategories)
      .where(eq(expenseCategories.id, id))
      .returning();
    if (deleted) {
      await this.db.insert(financialAuditLogs).values({
        actorUserId: safeUuid(actorUserId),
        action: 'EXPENSE_CATEGORY_DELETED',
        entityType: 'expense_categories',
        entityId: deleted.id,
        previousValueJson: { code: deleted.code, name: deleted.name },
        reason: 'Deleted unused custom expense category',
        requestId: requestId ?? null,
      });
    }
  }

  async listAccounts(): Promise<FinancialAccountRecord[]> {
    const rows = await this.db
      .select()
      .from(financialAccounts)
      .orderBy(financialAccounts.name);
    return rows.map((r) => ({
      ...r,
      accountType: r.accountType as FinancialAccountType,
    }));
  }

  async findAccountById(id: string): Promise<FinancialAccountRecord | null> {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.db
      .select()
      .from(financialAccounts)
      .where(eq(financialAccounts.id, id))
      .limit(1);
    const r = rows[0];
    return r ? { ...r, accountType: r.accountType as FinancialAccountType } : null;
  }

  async createAccount(input: {
    name: string;
    accountType: FinancialAccountType;
    openingBalancePaise: number;
    openingBalanceDate: string;
    maskedReference: string | null;
    notes: string | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<FinancialAccountRecord> {
    const actorId = safeUuid(input.actorUserId);
    const nowIso = new Date().toISOString();
    const auditPayload = JSON.stringify({
      name: input.name,
      accountType: input.accountType,
      openingBalancePaise: input.openingBalancePaise,
      openingBalanceDate: input.openingBalanceDate,
    });

    const res = await this.db.execute(sql`
      WITH inserted_acc AS (
        INSERT INTO financial_accounts (
          name, account_type, opening_balance_paise, opening_balance_date,
          masked_reference, is_active, notes, created_by_user_id, created_at, updated_at
        )
        VALUES (
          ${input.name}, ${input.accountType}, ${input.openingBalancePaise}::bigint,
          ${input.openingBalanceDate}::date, ${input.maskedReference}, true, ${input.notes},
          ${actorId}::uuid, ${nowIso}::timestamptz, ${nowIso}::timestamptz
        )
        RETURNING *
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'FINANCIAL_ACCOUNT_CREATED', 'financial_accounts',
          ia.id, ${auditPayload}::jsonb, 'Created financial account', ${input.requestId ?? null}, ${nowIso}::timestamptz
        FROM inserted_acc ia
      )
      SELECT row_to_json(ia.*) AS acc FROM inserted_acc ia
    `);

    const row = (res.rows?.[0] as { acc?: Record<string, unknown> } | undefined)?.acc;
    if (!row) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create financial account.', 500);
    }
    return {
      id: String(row.id),
      name: String(row.name),
      accountType: String(row.account_type) as FinancialAccountType,
      openingBalancePaise: Number(row.opening_balance_paise),
      openingBalanceDate: String(row.opening_balance_date),
      maskedReference: row.masked_reference ? String(row.masked_reference) : null,
      isActive: Boolean(row.is_active),
      notes: row.notes ? String(row.notes) : null,
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      createdAt: new Date(String(row.created_at)),
      updatedAt: new Date(String(row.updated_at)),
    };
  }

  async listAccountTransactions(filter?: {
    accountId?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<AccountTransactionRecord[]> {
    const conds = [];
    if (filter?.accountId && UUID_RE.test(filter.accountId)) {
      conds.push(eq(accountTransactions.accountId, filter.accountId));
    }
    if (filter?.fromDate) {
      conds.push(gte(accountTransactions.transactionDate, filter.fromDate));
    }
    if (filter?.toDate) {
      conds.push(lte(accountTransactions.transactionDate, filter.toDate));
    }
    const rows =
      conds.length > 0
        ? await this.db
            .select()
            .from(accountTransactions)
            .where(and(...conds))
            .orderBy(
              desc(accountTransactions.transactionDate),
              desc(accountTransactions.createdAt)
            )
        : await this.db
            .select()
            .from(accountTransactions)
            .orderBy(
              desc(accountTransactions.transactionDate),
              desc(accountTransactions.createdAt)
            );
    return rows.map((r) => ({
      ...r,
      direction: r.direction as LedgerDirection,
      sourceType: r.sourceType as AccountTransactionRecord['sourceType'],
    }));
  }

  async transferBetweenAccountsAtomic(input: {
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
  }> {
    if (!UUID_RE.test(input.fromAccountId) || !UUID_RE.test(input.toAccountId)) {
      throw new AppError('INVALID_INPUT', 'Invalid account identifier.', 400);
    }
    if (input.fromAccountId === input.toAccountId) {
      throw new AppError(
        'SAME_ACCOUNT_TRANSFER',
        'Source and destination accounts must be different.',
        400
      );
    }
    const actorId = safeUuid(input.actorUserId);
    const transferGroupId = crypto.randomUUID();
    const debitKey = `${input.idempotencyKey}:OUT`;
    const creditKey = `${input.idempotencyKey}:IN`;
    const nowIso = new Date().toISOString();

    const res = await this.db.execute(sql`
      WITH existing_tx AS (
        SELECT * FROM account_transactions WHERE idempotency_key = ${debitKey} LIMIT 1
      ),
      locked_accounts AS (
        SELECT id, name, account_type, opening_balance_paise, is_active
        FROM financial_accounts
        WHERE id IN (${input.fromAccountId}::uuid, ${input.toAccountId}::uuid)
        ORDER BY id ASC
        FOR UPDATE
      ),
      from_bal AS (
        SELECT
          la.id,
          la.name,
          la.is_active,
          (la.opening_balance_paise + COALESCE((
            SELECT SUM(CASE WHEN t.direction = 'CREDIT' THEN t.amount_paise ELSE -t.amount_paise END)
            FROM account_transactions t WHERE t.account_id = la.id
          ), 0))::bigint AS current_balance
        FROM locked_accounts la
        WHERE la.id = ${input.fromAccountId}::uuid
      ),
      to_acc AS (
        SELECT id, name, is_active FROM locked_accounts WHERE id = ${input.toAccountId}::uuid
      ),
      guard AS (
        SELECT
          EXISTS(SELECT 1 FROM existing_tx) AS is_replay,
          EXISTS(SELECT 1 FROM from_bal WHERE is_active = true) AS has_from,
          EXISTS(SELECT 1 FROM to_acc WHERE is_active = true) AS has_to,
          COALESCE((SELECT current_balance FROM from_bal), -1) AS from_balance
      ),
      ins_debit AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, source_id, transfer_group_id, counterparty, description,
          idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ${input.fromAccountId}::uuid, 'DEBIT', ${input.amountPaise}::bigint, 'INR',
          ${input.transactionDate}::date, 'TRANSFER_OUT', ${transferGroupId}::uuid,
          ${transferGroupId}::uuid, (SELECT name FROM to_acc), ${input.description},
          ${debitKey}, ${actorId}::uuid, ${nowIso}::timestamptz
        FROM guard g
        WHERE NOT g.is_replay AND g.has_from AND g.has_to AND g.from_balance >= ${input.amountPaise}::bigint
        RETURNING *
      ),
      ins_credit AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, source_id, transfer_group_id, counterparty, description,
          idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ${input.toAccountId}::uuid, 'CREDIT', ${input.amountPaise}::bigint, 'INR',
          ${input.transactionDate}::date, 'TRANSFER_IN', ${transferGroupId}::uuid,
          ${transferGroupId}::uuid, (SELECT name FROM from_bal), ${input.description},
          ${creditKey}, ${actorId}::uuid, ${nowIso}::timestamptz
        FROM ins_debit
        RETURNING *
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'ACCOUNT_TRANSFER', 'account_transactions', ${transferGroupId}::uuid,
          jsonb_build_object(
            'fromAccountId', ${input.fromAccountId},
            'toAccountId', ${input.toAccountId},
            'amountPaise', ${input.amountPaise},
            'transactionDate', ${input.transactionDate}
          ),
          ${input.description}, ${input.requestId ?? null}, ${nowIso}::timestamptz
        FROM ins_credit
      )
      SELECT
        (SELECT is_replay FROM guard) AS is_replay,
        (SELECT has_from FROM guard) AS has_from,
        (SELECT has_to FROM guard) AS has_to,
        (SELECT from_balance FROM guard) AS from_balance,
        (SELECT row_to_json(d.*) FROM ins_debit d) AS debit_json,
        (SELECT row_to_json(c.*) FROM ins_credit c) AS credit_json
    `);

    const row = (res.rows?.[0] ?? {}) as {
      is_replay?: boolean;
      has_from?: boolean;
      has_to?: boolean;
      from_balance?: number;
      debit_json?: Record<string, unknown> | null;
      credit_json?: Record<string, unknown> | null;
    };

    if (row.is_replay) {
      const existing = await this.listAccountTransactions();
      const d = existing.find((t) => t.idempotencyKey === debitKey)!;
      const c = existing.find((t) => t.idempotencyKey === creditKey)!;
      return {
        transferGroupId: d.transferGroupId ?? transferGroupId,
        debitTx: d,
        creditTx: c,
      };
    }
    if (!row.has_from || !row.has_to) {
      throw new AppError(
        'NOT_FOUND',
        'Source or destination financial account not found or inactive.',
        404
      );
    }
    if (Number(row.from_balance ?? 0) < input.amountPaise) {
      throw new AppError(
        'INSUFFICIENT_BALANCE',
        'Insufficient balance in source account for this transfer.',
        409
      );
    }
    if (!row.debit_json || !row.credit_json) {
      throw new AppError('TRANSFER_FAILED', 'Account transfer could not be posted.', 500);
    }

    return {
      transferGroupId,
      debitTx: this.mapAccountTxRow(row.debit_json),
      creditTx: this.mapAccountTxRow(row.credit_json),
    };
  }

  async reconcileAccountAtomic(input: {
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
  }): Promise<AccountTransactionRecord> {
    if (!UUID_RE.test(input.accountId)) {
      throw new AppError('NOT_FOUND', 'Financial account not found.', 404);
    }
    const actorId = safeUuid(input.actorUserId);
    const nowIso = new Date().toISOString();

    const res = await this.db.execute(sql`
      WITH acc AS (
        SELECT id, name FROM financial_accounts WHERE id = ${input.accountId}::uuid FOR UPDATE
      ),
      ins_tx AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, counterparty, description, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          acc.id, ${input.direction}, ${input.adjustmentPaise}::bigint, 'INR',
          ${input.transactionDate}::date, 'RECONCILIATION_ADJUSTMENT',
          'Reconciliation', ${`Balance reconciliation: ${input.reason}`},
          ${input.idempotencyKey}, ${actorId}::uuid, ${nowIso}::timestamptz
        FROM acc
        RETURNING *
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, previous_value_json, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'ACCOUNT_RECONCILED', 'financial_accounts', ${input.accountId}::uuid,
          jsonb_build_object('calculatedBalancePaise', ${input.calculatedBalancePaise}),
          jsonb_build_object('statementBalancePaise', ${input.statementBalancePaise}, 'adjustmentPaise', ${input.adjustmentPaise}, 'direction', ${input.direction}),
          ${input.reason}, ${input.requestId ?? null}, ${nowIso}::timestamptz
        FROM ins_tx
      )
      SELECT row_to_json(it.*) AS tx_json FROM ins_tx it
    `);

    const txJson = (res.rows?.[0] as { tx_json?: Record<string, unknown> } | undefined)?.tx_json;
    if (!txJson) {
      throw new AppError('NOT_FOUND', 'Financial account not found.', 404);
    }
    return this.mapAccountTxRow(txJson);
  }

  async recordStudentPaymentCredit(input: {
    accountId: string;
    paymentId: string;
    amountPaise: number;
    transactionDate: string;
    counterparty: string | null;
    description: string;
    idempotencyKey: string;
    actorUserId: string;
  }): Promise<AccountTransactionRecord | null> {
    if (!UUID_RE.test(input.accountId)) return null;
    const [inserted] = await this.db
      .insert(accountTransactions)
      .values({
        accountId: input.accountId,
        direction: 'CREDIT',
        amountPaise: input.amountPaise,
        currency: 'INR',
        transactionDate: input.transactionDate,
        sourceType: 'STUDENT_PAYMENT',
        sourceId: safeUuid(input.paymentId),
        counterparty: input.counterparty,
        description: input.description,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: safeUuid(input.actorUserId),
      })
      .onConflictDoNothing()
      .returning();
    if (!inserted) return null;
    return {
      ...inserted,
      direction: inserted.direction as LedgerDirection,
      sourceType: inserted.sourceType as AccountTransactionRecord['sourceType'],
    };
  }

  async listExpenses(filter?: {
    categoryId?: string;
    paymentStatus?: ExpensePaymentStatus;
    fromDate?: string;
    toDate?: string;
  }): Promise<HostelExpenseRecord[]> {
    const conds = [];
    if (filter?.categoryId && UUID_RE.test(filter.categoryId)) {
      conds.push(eq(hostelExpenses.categoryId, filter.categoryId));
    }
    if (filter?.paymentStatus) {
      conds.push(eq(hostelExpenses.paymentStatus, filter.paymentStatus));
    }
    if (filter?.fromDate) {
      conds.push(gte(hostelExpenses.expenseDate, filter.fromDate));
    }
    if (filter?.toDate) {
      conds.push(lte(hostelExpenses.expenseDate, filter.toDate));
    }
    const rows =
      conds.length > 0
        ? await this.db
            .select()
            .from(hostelExpenses)
            .where(and(...conds))
            .orderBy(desc(hostelExpenses.expenseDate), desc(hostelExpenses.createdAt))
        : await this.db
            .select()
            .from(hostelExpenses)
            .orderBy(desc(hostelExpenses.expenseDate), desc(hostelExpenses.createdAt));
    return rows.map((r) => ({
      ...r,
      paymentStatus: r.paymentStatus as ExpensePaymentStatus,
    }));
  }

  async findExpenseById(id: string): Promise<HostelExpenseRecord | null> {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.db
      .select()
      .from(hostelExpenses)
      .where(eq(hostelExpenses.id, id))
      .limit(1);
    const r = rows[0];
    return r ? { ...r, paymentStatus: r.paymentStatus as ExpensePaymentStatus } : null;
  }

  async findExpenseByIdempotencyKey(
    key: string
  ): Promise<HostelExpenseRecord | null> {
    const rows = await this.db
      .select()
      .from(hostelExpenses)
      .where(eq(hostelExpenses.idempotencyKey, key))
      .limit(1);
    const r = rows[0];
    return r ? { ...r, paymentStatus: r.paymentStatus as ExpensePaymentStatus } : null;
  }

  async createExpenseAtomic(input: {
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
  }> {
    const actorId = safeUuid(input.actorUserId);
    const nowIso = new Date().toISOString();
    const paidPaise = input.initialPayment ? input.initialPayment.amountPaise : 0;
    const status: ExpensePaymentStatus =
      paidPaise === 0
        ? 'UNPAID'
        : paidPaise >= input.amountPaise
          ? 'PAID'
          : 'PARTIAL';

    const res = await this.db.execute(sql`
      WITH ins_exp AS (
        INSERT INTO hostel_expenses (
          expense_number, title, category_id, amount_paise, paid_paise, currency,
          expense_date, due_date, vendor_name, payment_status, recurring_schedule_id,
          schedule_period_key, notes, idempotency_key, created_by_user_id, created_at, updated_at
        )
        VALUES (
          ${input.expenseNumber}, ${input.title}, ${input.categoryId}::uuid,
          ${input.amountPaise}::bigint, ${paidPaise}::bigint, 'INR',
          ${input.expenseDate}::date, ${input.dueDate}::date, ${input.vendorName},
          ${status}, ${safeUuid(input.recurringScheduleId)}::uuid, ${input.schedulePeriodKey},
          ${input.notes}, ${input.idempotencyKey}, ${actorId}::uuid, ${nowIso}::timestamptz, ${nowIso}::timestamptz
        )
        RETURNING *
      ),
      ins_pay AS (
        INSERT INTO expense_payments (
          expense_id, account_id, amount_paise, payment_date, payment_method,
          reference_number, notes, is_reversal, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ie.id, ${safeUuid(input.initialPayment?.accountId)}::uuid,
          ${paidPaise}::bigint, ${input.initialPayment?.paymentDate ?? input.expenseDate}::date,
          ${input.initialPayment?.paymentMethod ?? 'CASH'},
          ${input.initialPayment?.referenceNumber ?? null},
          ${input.initialPayment?.notes ?? null}, false,
          ${input.initialPayment?.idempotencyKey ?? null}, ${actorId}::uuid, ${nowIso}::timestamptz
        FROM ins_exp ie
        WHERE ${paidPaise > 0}
        RETURNING *
      ),
      ins_tx AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, source_id, counterparty, description, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ip.account_id, 'DEBIT', ip.amount_paise, 'INR', ip.payment_date,
          'EXPENSE_PAYMENT', ip.id, ${input.vendorName ?? input.title},
          ${`Expense payment: ${input.title} (${input.expenseNumber})`},
          ${input.initialPayment ? `exp-pay:${input.initialPayment.idempotencyKey}` : null},
          ${actorId}::uuid, ${nowIso}::timestamptz
        FROM ins_pay ip
        RETURNING id
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'EXPENSE_CREATED', 'hostel_expenses', ie.id,
          jsonb_build_object(
            'expenseNumber', ie.expense_number,
            'title', ie.title,
            'amountPaise', ie.amount_paise,
            'paidPaise', ie.paid_paise,
            'paymentStatus', ie.payment_status
          ),
          'Recorded hostel expense', ${input.requestId ?? null}, ${nowIso}::timestamptz
        FROM ins_exp ie
      )
      SELECT
        (SELECT row_to_json(ie.*) FROM ins_exp ie) AS exp_json,
        (SELECT row_to_json(ip.*) FROM ins_pay ip) AS pay_json
    `);

    const row = (res.rows?.[0] ?? {}) as {
      exp_json?: Record<string, unknown> | null;
      pay_json?: Record<string, unknown> | null;
    };
    if (!row.exp_json) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create hostel expense.', 500);
    }
    return {
      expense: this.mapExpenseRow(row.exp_json),
      payment: row.pay_json ? this.mapExpensePaymentRow(row.pay_json) : null,
    };
  }

  async listExpensePayments(expenseId?: string): Promise<ExpensePaymentRecord[]> {
    const rows =
      expenseId && UUID_RE.test(expenseId)
        ? await this.db
            .select()
            .from(expensePayments)
            .where(eq(expensePayments.expenseId, expenseId))
            .orderBy(desc(expensePayments.paymentDate), desc(expensePayments.createdAt))
        : await this.db
            .select()
            .from(expensePayments)
            .orderBy(desc(expensePayments.paymentDate), desc(expensePayments.createdAt));
    return rows.map((r) => ({
      ...r,
      paymentMethod: r.paymentMethod as ExpensePaymentMethod,
    }));
  }

  async recordExpensePaymentAtomic(input: {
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
  }> {
    if (!UUID_RE.test(input.expenseId) || !UUID_RE.test(input.accountId)) {
      throw new AppError('INVALID_INPUT', 'Invalid expense or account identifier.', 400);
    }
    const actorId = safeUuid(input.actorUserId);
    const nowIso = new Date().toISOString();

    const res = await this.db.execute(sql`
      WITH existing_pay AS (
        SELECT * FROM expense_payments WHERE idempotency_key = ${input.idempotencyKey} LIMIT 1
      ),
      locked_exp AS (
        SELECT * FROM hostel_expenses WHERE id = ${input.expenseId}::uuid FOR UPDATE
      ),
      locked_acc AS (
        SELECT id, is_active FROM financial_accounts WHERE id = ${input.accountId}::uuid FOR UPDATE
      ),
      guard AS (
        SELECT
          EXISTS(SELECT 1 FROM existing_pay) AS is_replay,
          EXISTS(SELECT 1 FROM locked_exp) AS has_exp,
          EXISTS(SELECT 1 FROM locked_acc WHERE is_active = true) AS has_acc,
          (SELECT payment_status FROM locked_exp) AS current_status,
          COALESCE((SELECT amount_paise - paid_paise FROM locked_exp), 0)::bigint AS remaining_paise
      ),
      upd_exp AS (
        UPDATE hostel_expenses he
        SET
          paid_paise = he.paid_paise + ${input.amountPaise}::bigint,
          payment_status = CASE
            WHEN (he.paid_paise + ${input.amountPaise}::bigint) >= he.amount_paise THEN 'PAID'
            ELSE 'PARTIAL'
          END,
          updated_at = ${nowIso}::timestamptz
        FROM guard g
        WHERE he.id = ${input.expenseId}::uuid
          AND NOT g.is_replay
          AND g.has_exp
          AND g.has_acc
          AND g.current_status <> 'REVERSED'
          AND g.remaining_paise >= ${input.amountPaise}::bigint
        RETURNING he.*
      ),
      ins_pay AS (
        INSERT INTO expense_payments (
          expense_id, account_id, amount_paise, payment_date, payment_method,
          reference_number, notes, is_reversal, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ue.id, ${input.accountId}::uuid, ${input.amountPaise}::bigint,
          ${input.paymentDate}::date, ${input.paymentMethod}, ${input.referenceNumber},
          ${input.notes}, false, ${input.idempotencyKey}, ${actorId}::uuid, ${nowIso}::timestamptz
        FROM upd_exp ue
        RETURNING *
      ),
      ins_tx AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, source_id, counterparty, description, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ip.account_id, 'DEBIT', ip.amount_paise, 'INR', ip.payment_date,
          'EXPENSE_PAYMENT', ip.id, COALESCE((SELECT vendor_name FROM upd_exp), (SELECT title FROM upd_exp)),
          ${`Expense payment (${input.paymentMethod})`},
          ${`exp-pay:${input.idempotencyKey}`}, ${actorId}::uuid, ${nowIso}::timestamptz
        FROM ins_pay ip
        RETURNING id
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'EXPENSE_PAYMENT_RECORDED', 'hostel_expenses', ue.id,
          jsonb_build_object(
            'paymentAmountPaise', ${input.amountPaise},
            'paidPaise', ue.paid_paise,
            'paymentStatus', ue.payment_status,
            'accountId', ${input.accountId}
          ),
          ${input.notes ?? 'Recorded expense payment'}, ${input.requestId ?? null}, ${nowIso}::timestamptz
        FROM upd_exp ue
      )
      SELECT
        (SELECT is_replay FROM guard) AS is_replay,
        (SELECT has_exp FROM guard) AS has_exp,
        (SELECT has_acc FROM guard) AS has_acc,
        (SELECT current_status FROM guard) AS current_status,
        (SELECT remaining_paise FROM guard) AS remaining_paise,
        (SELECT row_to_json(ue.*) FROM upd_exp ue) AS exp_json,
        (SELECT row_to_json(ip.*) FROM ins_pay ip) AS pay_json
    `);

    const row = (res.rows?.[0] ?? {}) as {
      is_replay?: boolean;
      has_exp?: boolean;
      has_acc?: boolean;
      current_status?: string;
      remaining_paise?: number;
      exp_json?: Record<string, unknown> | null;
      pay_json?: Record<string, unknown> | null;
    };

    if (row.is_replay) {
      const exp = (await this.findExpenseById(input.expenseId))!;
      const pays = await this.listExpensePayments(input.expenseId);
      const pay = pays.find((p) => p.idempotencyKey === input.idempotencyKey)!;
      return { expense: exp, payment: pay };
    }
    if (!row.has_exp) {
      throw new AppError('NOT_FOUND', 'Expense not found.', 404);
    }
    if (!row.has_acc) {
      throw new AppError('NOT_FOUND', 'Payment account not found or inactive.', 404);
    }
    if (row.current_status === 'REVERSED') {
      throw new AppError('EXPENSE_REVERSED', 'Cannot pay a reversed expense.', 409);
    }
    if (Number(row.remaining_paise ?? 0) < input.amountPaise) {
      throw new AppError(
        'EXCEEDS_REMAINING_BALANCE',
        'Payment amount exceeds remaining payable balance on this expense.',
        409
      );
    }
    if (!row.exp_json || !row.pay_json) {
      throw new AppError('INTERNAL_ERROR', 'Failed to record expense payment.', 500);
    }
    return {
      expense: this.mapExpenseRow(row.exp_json),
      payment: this.mapExpensePaymentRow(row.pay_json),
    };
  }

  async reverseExpenseAtomic(input: {
    expenseId: string;
    reason: string;
    reversalDate: string;
    idempotencyKey: string;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<HostelExpenseRecord> {
    if (!UUID_RE.test(input.expenseId)) {
      throw new AppError('NOT_FOUND', 'Expense not found.', 404);
    }
    const actorId = safeUuid(input.actorUserId);
    const nowIso = new Date().toISOString();

    const res = await this.db.execute(sql`
      WITH locked_exp AS (
        SELECT * FROM hostel_expenses WHERE id = ${input.expenseId}::uuid FOR UPDATE
      ),
      upd_exp AS (
        UPDATE hostel_expenses he
        SET
          payment_status = 'REVERSED',
          reversed_at = ${nowIso}::timestamptz,
          reversal_reason = ${input.reason},
          updated_at = ${nowIso}::timestamptz
        FROM locked_exp le
        WHERE he.id = le.id AND le.payment_status <> 'REVERSED'
        RETURNING he.*, le.paid_paise AS prev_paid_paise, le.payment_status AS prev_status
      ),
      pay_by_acc AS (
        SELECT account_id, SUM(amount_paise)::bigint AS sum_paise
        FROM expense_payments
        WHERE expense_id = ${input.expenseId}::uuid AND is_reversal = false
        GROUP BY account_id
        HAVING SUM(amount_paise) > 0
      ),
      ins_rev_tx AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, source_id, counterparty, description, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          pba.account_id, 'CREDIT', pba.sum_paise, 'INR', ${input.reversalDate}::date,
          'REVERSAL', ue.id, COALESCE(ue.vendor_name, ue.title),
          ${`Expense reversal: ${input.reason}`},
          (${input.idempotencyKey} || ':' || pba.account_id::text), ${actorId}::uuid, ${nowIso}::timestamptz
        FROM pay_by_acc pba
        CROSS JOIN upd_exp ue
        RETURNING id
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, previous_value_json, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'EXPENSE_REVERSED', 'hostel_expenses', ue.id,
          jsonb_build_object('paymentStatus', ue.prev_status, 'paidPaise', ue.prev_paid_paise),
          jsonb_build_object('paymentStatus', 'REVERSED'),
          ${input.reason}, ${input.requestId ?? null}, ${nowIso}::timestamptz
        FROM upd_exp ue
      )
      SELECT
        EXISTS(SELECT 1 FROM locked_exp) AS found,
        (SELECT payment_status FROM locked_exp) AS prev_status,
        (SELECT row_to_json(ue.*) FROM upd_exp ue) AS exp_json
    `);

    const row = (res.rows?.[0] ?? {}) as {
      found?: boolean;
      prev_status?: string;
      exp_json?: Record<string, unknown> | null;
    };
    if (!row.found) {
      throw new AppError('NOT_FOUND', 'Expense not found.', 404);
    }
    if (row.prev_status === 'REVERSED') {
      throw new AppError('ALREADY_REVERSED', 'Expense is already reversed.', 409);
    }
    if (!row.exp_json) {
      throw new AppError('INTERNAL_ERROR', 'Failed to reverse expense.', 500);
    }
    return this.mapExpenseRow(row.exp_json);
  }

  async listExpenseAttachments(
    expenseId: string
  ): Promise<ExpenseAttachmentRecord[]> {
    if (!UUID_RE.test(expenseId)) return [];
    return this.db
      .select()
      .from(expenseAttachments)
      .where(eq(expenseAttachments.expenseId, expenseId))
      .orderBy(desc(expenseAttachments.createdAt));
  }

  async findAttachmentById(
    id: string
  ): Promise<ExpenseAttachmentRecord | null> {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.db
      .select()
      .from(expenseAttachments)
      .where(eq(expenseAttachments.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async insertExpenseAttachment(input: {
    expenseId: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hex: string;
    storageBackend: string;
    objectKey: string;
    uploadedByUserId: string;
    requestId?: string | null;
  }): Promise<ExpenseAttachmentRecord> {
    const actorId = safeUuid(input.uploadedByUserId);
    const [created] = await this.db
      .insert(expenseAttachments)
      .values({
        expenseId: input.expenseId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Hex: input.sha256Hex,
        storageBackend: input.storageBackend,
        objectKey: input.objectKey,
        uploadedByUserId: actorId,
      })
      .returning();

    await this.db.insert(financialAuditLogs).values({
      actorUserId: actorId,
      action: 'EXPENSE_ATTACHMENT_ADDED',
      entityType: 'expense_attachments',
      entityId: created!.id,
      newValueJson: {
        expenseId: input.expenseId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
      },
      reason: 'Uploaded expense bill/receipt attachment',
      requestId: input.requestId ?? null,
    });
    return created!;
  }

  async deleteExpenseAttachment(
    attachmentId: string,
    actorUserId: string,
    requestId?: string | null
  ): Promise<void> {
    if (!UUID_RE.test(attachmentId)) return;
    const actorId = safeUuid(actorUserId);
    const [deleted] = await this.db
      .delete(expenseAttachments)
      .where(eq(expenseAttachments.id, attachmentId))
      .returning();
    if (deleted) {
      await this.db.insert(financialAuditLogs).values({
        actorUserId: actorId,
        action: 'EXPENSE_ATTACHMENT_DELETED',
        entityType: 'expense_attachments',
        entityId: deleted.id,
        previousValueJson: {
          expenseId: deleted.expenseId,
          fileName: deleted.fileName,
        },
        reason: 'Removed expense attachment',
        requestId: requestId ?? null,
      });
    }
  }

  async listRecurringSchedules(): Promise<RecurringExpenseScheduleRecord[]> {
    const rows = await this.db
      .select()
      .from(recurringExpenseSchedules)
      .orderBy(desc(recurringExpenseSchedules.createdAt));
    return rows.map((r) => ({
      ...r,
      frequency: r.frequency as RecurringFrequency,
      status: r.status as RecurringScheduleStatus,
    }));
  }

  async findRecurringScheduleById(
    id: string
  ): Promise<RecurringExpenseScheduleRecord | null> {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.db
      .select()
      .from(recurringExpenseSchedules)
      .where(eq(recurringExpenseSchedules.id, id))
      .limit(1);
    const r = rows[0];
    return r
      ? {
          ...r,
          frequency: r.frequency as RecurringFrequency,
          status: r.status as RecurringScheduleStatus,
        }
      : null;
  }

  async createRecurringSchedule(input: {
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
  }): Promise<RecurringExpenseScheduleRecord> {
    const actorId = safeUuid(input.actorUserId);
    const [created] = await this.db
      .insert(recurringExpenseSchedules)
      .values({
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
        vendorName: input.vendorName,
        defaultAccountId: safeUuid(input.defaultAccountId),
        status: 'ACTIVE',
        notes: input.notes,
        createdByUserId: actorId,
      })
      .returning();

    await this.db.insert(financialAuditLogs).values({
      actorUserId: actorId,
      action: 'RECURRING_SCHEDULE_CREATED',
      entityType: 'recurring_expense_schedules',
      entityId: created!.id,
      newValueJson: {
        scheduleName: created!.scheduleName,
        expectedAmountPaise: created!.expectedAmountPaise,
        frequency: created!.frequency,
        intervalCount: created!.intervalCount,
        nextExpectedDate: created!.nextExpectedDate,
      },
      reason: 'Created recurring expense schedule',
      requestId: input.requestId ?? null,
    });

    return {
      ...created!,
      frequency: created!.frequency as RecurringFrequency,
      status: created!.status as RecurringScheduleStatus,
    };
  }

  async updateRecurringSchedule(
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
  ): Promise<RecurringExpenseScheduleRecord> {
    const [updated] = await this.db
      .update(recurringExpenseSchedules)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(recurringExpenseSchedules.id, id))
      .returning();
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Recurring schedule not found.', 404);
    }

    await this.db.insert(financialAuditLogs).values({
      actorUserId: safeUuid(audit.actorUserId),
      action: audit.action,
      entityType: 'recurring_expense_schedules',
      entityId: updated.id,
      newValueJson: patch as Record<string, unknown>,
      reason: audit.reason,
      requestId: audit.requestId ?? null,
    });

    return {
      ...updated,
      frequency: updated.frequency as RecurringFrequency,
      status: updated.status as RecurringScheduleStatus,
    };
  }

  async listRecurringOccurrences(filter?: {
    scheduleId?: string;
    status?: RecurringOccurrenceStatus;
  }): Promise<RecurringExpenseOccurrenceRecord[]> {
    const conds = [];
    if (filter?.scheduleId && UUID_RE.test(filter.scheduleId)) {
      conds.push(eq(recurringExpenseOccurrences.scheduleId, filter.scheduleId));
    }
    if (filter?.status) {
      conds.push(eq(recurringExpenseOccurrences.status, filter.status));
    }
    const rows =
      conds.length > 0
        ? await this.db
            .select()
            .from(recurringExpenseOccurrences)
            .where(and(...conds))
            .orderBy(recurringExpenseOccurrences.occurrenceDate)
        : await this.db
            .select()
            .from(recurringExpenseOccurrences)
            .orderBy(recurringExpenseOccurrences.occurrenceDate);
    return rows.map((r) => ({
      ...r,
      status: r.status as RecurringOccurrenceStatus,
    }));
  }

  async findRecurringOccurrenceById(
    id: string
  ): Promise<RecurringExpenseOccurrenceRecord | null> {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.db
      .select()
      .from(recurringExpenseOccurrences)
      .where(eq(recurringExpenseOccurrences.id, id))
      .limit(1);
    const r = rows[0];
    return r ? { ...r, status: r.status as RecurringOccurrenceStatus } : null;
  }

  async ensureRecurringOccurrence(input: {
    scheduleId: string;
    occurrenceDate: string;
    periodKey: string;
    expectedAmountPaise: number;
  }): Promise<RecurringExpenseOccurrenceRecord> {
    await this.db
      .insert(recurringExpenseOccurrences)
      .values({
        scheduleId: input.scheduleId,
        occurrenceDate: input.occurrenceDate,
        periodKey: input.periodKey,
        expectedAmountPaise: input.expectedAmountPaise,
        status: 'PENDING',
      })
      .onConflictDoNothing();

    const rows = await this.db
      .select()
      .from(recurringExpenseOccurrences)
      .where(
        and(
          eq(recurringExpenseOccurrences.scheduleId, input.scheduleId),
          eq(recurringExpenseOccurrences.occurrenceDate, input.occurrenceDate)
        )
      )
      .limit(1);
    const r = rows[0]!;
    return { ...r, status: r.status as RecurringOccurrenceStatus };
  }

  async confirmOccurrenceAtomic(input: {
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
  }> {
    if (!UUID_RE.test(input.occurrenceId)) {
      throw new AppError('NOT_FOUND', 'Recurring occurrence not found.', 404);
    }
    const actorId = safeUuid(input.actorUserId);
    const nowIso = new Date().toISOString();
    const initPay = input.initialPayment;
    const paidPaise = initPay ? initPay.amountPaise : 0;
    const paymentStatus: ExpensePaymentStatus =
      paidPaise >= input.amountPaise
        ? 'PAID'
        : paidPaise > 0
          ? 'PARTIAL'
          : 'UNPAID';

    if (initPay && !UUID_RE.test(initPay.accountId)) {
      throw new AppError('NOT_FOUND', 'Payment account not found.', 404);
    }

    const res = await this.db.execute(sql`
      WITH locked_occ AS (
        SELECT id, schedule_id, occurrence_date, period_key, status
        FROM recurring_expense_occurrences
        WHERE id = ${input.occurrenceId}::uuid
        FOR UPDATE
      ),
      eligible_occ AS (
        SELECT * FROM locked_occ WHERE status IN ('PENDING', 'POSTPONED')
      ),
      acc_bal AS (
        SELECT
          fa.id,
          fa.is_active,
          (fa.opening_balance_paise + COALESCE(SUM(
            CASE WHEN atx.direction = 'CREDIT' THEN atx.amount_paise ELSE -atx.amount_paise END
          ), 0))::bigint AS current_balance_paise
        FROM financial_accounts fa
        LEFT JOIN account_transactions atx ON atx.account_id = fa.id
        WHERE ${initPay ? sql`fa.id = ${initPay.accountId}::uuid` : sql`FALSE`}
        GROUP BY fa.id, fa.is_active, fa.opening_balance_paise
      ),
      can_pay AS (
        SELECT CASE
          WHEN ${initPay === null} THEN TRUE
          ELSE EXISTS(
            SELECT 1 FROM acc_bal
            WHERE is_active = true AND current_balance_paise >= ${paidPaise}::bigint
          )
        END AS ok
      ),
      ins_exp AS (
        INSERT INTO hostel_expenses (
          expense_number, title, category_id, amount_paise, paid_paise, currency,
          expense_date, due_date, vendor_name, payment_status, recurring_schedule_id,
          schedule_period_key, notes, idempotency_key, created_by_user_id, created_at, updated_at
        )
        SELECT
          ${input.expenseNumber}, ${input.title}, ${input.categoryId}::uuid,
          ${input.amountPaise}::bigint, ${paidPaise}::bigint, 'INR',
          ${input.expenseDate}::date, ${input.dueDate}::date, ${input.vendorName},
          ${paymentStatus}, eo.schedule_id, eo.period_key,
          ${input.notes}, ${input.idempotencyKey}, ${actorId}::uuid,
          ${nowIso}::timestamptz, ${nowIso}::timestamptz
        FROM eligible_occ eo
        CROSS JOIN can_pay cp
        WHERE cp.ok = true
        RETURNING *
      ),
      ins_pay AS (
        INSERT INTO expense_payments (
          expense_id, account_id, amount_paise, payment_date, payment_method,
          reference_number, notes, is_reversal, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ie.id, ${initPay?.accountId ?? null}::uuid, ${paidPaise}::bigint,
          ${initPay?.paymentDate ?? input.expenseDate}::date,
          ${initPay?.paymentMethod ?? 'CASH'},
          ${initPay?.referenceNumber ?? null},
          ${initPay?.notes ?? null},
          false,
          ${initPay?.idempotencyKey ?? null},
          ${actorId}::uuid, ${nowIso}::timestamptz
        FROM ins_exp ie
        WHERE ${initPay !== null}
        RETURNING *
      ),
      ins_tx AS (
        INSERT INTO account_transactions (
          account_id, direction, amount_paise, currency, transaction_date,
          source_type, source_id, counterparty, description, idempotency_key, created_by_user_id, created_at
        )
        SELECT
          ip.account_id, 'DEBIT', ip.amount_paise, 'INR', ip.payment_date,
          'EXPENSE_PAYMENT', ie.id, COALESCE(ie.vendor_name, ie.title),
          ${`Expense payment: ${input.title}`},
          ${initPay ? `exp-pay:${initPay.idempotencyKey}` : null},
          ${actorId}::uuid, ${nowIso}::timestamptz
        FROM ins_pay ip
        CROSS JOIN ins_exp ie
        RETURNING id
      ),
      upd_occ AS (
        UPDATE recurring_expense_occurrences ro
        SET
          status = 'CONFIRMED',
          confirmed_expense_id = ie.id,
          decided_by_user_id = ${actorId}::uuid,
          decided_at = ${nowIso}::timestamptz,
          updated_at = ${nowIso}::timestamptz
        FROM ins_exp ie
        WHERE ro.id = ${input.occurrenceId}::uuid
        RETURNING ro.*
      ),
      upd_sched AS (
        UPDATE recurring_expense_schedules rs
        SET
          last_confirmed_date = ${input.expenseDate}::date,
          next_expected_date = ${input.nextExpectedDate}::date,
          status = COALESCE(${input.nextScheduleStatus}, rs.status),
          updated_at = ${nowIso}::timestamptz
        FROM ins_exp ie
        WHERE rs.id = ie.recurring_schedule_id
        RETURNING rs.id
      ),
      audit_row AS (
        INSERT INTO financial_audit_logs (
          actor_user_id, action, entity_type, entity_id, new_value_json, reason, request_id, created_at
        )
        SELECT
          ${actorId}::uuid, 'RECURRING_OCCURRENCE_CONFIRMED', 'recurring_expense_occurrences', uo.id,
          jsonb_build_object(
            'expenseId', ie.id,
            'expenseNumber', ie.expense_number,
            'amountPaise', ie.amount_paise,
            'paidPaise', ie.paid_paise,
            'paymentStatus', ie.payment_status
          ),
          ${`Confirmed recurring occurrence into ${input.expenseNumber}`},
          ${input.requestId ?? null},
          ${nowIso}::timestamptz
        FROM upd_occ uo
        CROSS JOIN ins_exp ie
      )
      SELECT
        EXISTS(SELECT 1 FROM locked_occ) AS occ_found,
        (SELECT status FROM locked_occ) AS occ_status,
        (SELECT ok FROM can_pay) AS can_pay,
        (SELECT row_to_json(uo.*) FROM upd_occ uo) AS occ_json,
        (SELECT row_to_json(ie.*) FROM ins_exp ie) AS exp_json,
        (SELECT row_to_json(ip.*) FROM ins_pay ip) AS pay_json
    `);

    const row = (res.rows[0] ?? {}) as Record<string, unknown>;
    if (!row.occ_found) {
      throw new AppError('NOT_FOUND', 'Recurring occurrence not found.', 404);
    }
    if (row.occ_status === 'CONFIRMED') {
      throw new AppError(
        'ALREADY_CONFIRMED',
        'This recurring occurrence has already been confirmed.',
        409
      );
    }
    if (row.occ_status === 'DISMISSED') {
      throw new AppError(
        'ALREADY_DISMISSED',
        'This recurring occurrence was already dismissed.',
        409
      );
    }
    if (!row.can_pay) {
      throw new AppError(
        'INSUFFICIENT_ACCOUNT_BALANCE',
        'Selected account does not have sufficient balance or is inactive.',
        409
      );
    }
    if (!row.occ_json || !row.exp_json) {
      throw new AppError(
        'OCCURRENCE_CONFIRM_FAILED',
        'Could not confirm recurring occurrence.',
        409
      );
    }

    return {
      occurrence: this.mapOccurrenceRow(
        row.occ_json as Record<string, unknown>
      ),
      expense: this.mapExpenseRow(row.exp_json as Record<string, unknown>),
      payment: row.pay_json
        ? this.mapExpensePaymentRow(row.pay_json as Record<string, unknown>)
        : null,
    };
  }

  async decideOccurrenceStatus(input: {
    occurrenceId: string;
    status: 'DISMISSED' | 'POSTPONED';
    postponedToDate: string | null;
    reason: string;
    nextExpectedDate: string | null;
    nextScheduleStatus: RecurringScheduleStatus | null;
    actorUserId: string;
    requestId?: string | null;
  }): Promise<RecurringExpenseOccurrenceRecord> {
    if (!UUID_RE.test(input.occurrenceId)) {
      throw new AppError('NOT_FOUND', 'Recurring occurrence not found.', 404);
    }
    const existing = await this.findRecurringOccurrenceById(
      input.occurrenceId
    );
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Recurring occurrence not found.', 404);
    }
    if (existing.status === 'CONFIRMED') {
      throw new AppError(
        'ALREADY_CONFIRMED',
        'Confirmed occurrences cannot be dismissed or postponed.',
        409
      );
    }
    const [updated] = await this.db
      .update(recurringExpenseOccurrences)
      .set({
        status: input.status,
        postponedToDate: input.postponedToDate,
        decisionReason: input.reason,
        decidedByUserId: safeUuid(input.actorUserId),
        decidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(recurringExpenseOccurrences.id, input.occurrenceId))
      .returning();

    if (input.nextExpectedDate || input.nextScheduleStatus) {
      const schedPatch: Partial<{
        nextExpectedDate: string;
        status: RecurringScheduleStatus;
      }> = {};
      if (input.nextExpectedDate) {
        schedPatch.nextExpectedDate = input.nextExpectedDate;
      }
      if (input.nextScheduleStatus) {
        schedPatch.status = input.nextScheduleStatus;
      }
      await this.db
        .update(recurringExpenseSchedules)
        .set({ ...schedPatch, updatedAt: new Date() })
        .where(eq(recurringExpenseSchedules.id, existing.scheduleId));
    }

    await this.db.insert(financialAuditLogs).values({
      actorUserId: safeUuid(input.actorUserId),
      action: `RECURRING_OCCURRENCE_${input.status}`,
      entityType: 'recurring_expense_occurrences',
      entityId: updated!.id,
      newValueJson: {
        status: input.status,
        postponedToDate: input.postponedToDate,
      },
      reason: input.reason,
      requestId: input.requestId ?? null,
    });

    return {
      ...updated!,
      status: updated!.status as RecurringOccurrenceStatus,
    };
  }

  private mapOccurrenceRow(
    r: Record<string, unknown>
  ): RecurringExpenseOccurrenceRecord {
    return {
      id: String(r.id),
      scheduleId: String(r.schedule_id),
      occurrenceDate: String(r.occurrence_date),
      periodKey: String(r.period_key),
      expectedAmountPaise: Number(r.expected_amount_paise),
      status: String(r.status) as RecurringOccurrenceStatus,
      postponedToDate: r.postponed_to_date
        ? String(r.postponed_to_date)
        : null,
      confirmedExpenseId: r.confirmed_expense_id
        ? String(r.confirmed_expense_id)
        : null,
      decisionReason: r.decision_reason ? String(r.decision_reason) : null,
      decidedByUserId: r.decided_by_user_id
        ? String(r.decided_by_user_id)
        : null,
      decidedAt: r.decided_at ? new Date(String(r.decided_at)) : null,
      createdAt: new Date(String(r.created_at)),
      updatedAt: new Date(String(r.updated_at)),
    };
  }

  private mapAccountTxRow(r: Record<string, unknown>): AccountTransactionRecord {
    return {
      id: String(r.id),
      accountId: String(r.account_id),
      direction: String(r.direction) as LedgerDirection,
      amountPaise: Number(r.amount_paise),
      currency: String(r.currency),
      transactionDate: String(r.transaction_date),
      sourceType: String(r.source_type) as AccountTransactionRecord['sourceType'],
      sourceId: r.source_id ? String(r.source_id) : null,
      transferGroupId: r.transfer_group_id ? String(r.transfer_group_id) : null,
      counterparty: r.counterparty ? String(r.counterparty) : null,
      description: String(r.description),
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : null,
      createdAt: new Date(String(r.created_at)),
    };
  }

  private mapExpenseRow(r: Record<string, unknown>): HostelExpenseRecord {
    return {
      id: String(r.id),
      expenseNumber: String(r.expense_number),
      title: String(r.title),
      categoryId: String(r.category_id),
      amountPaise: Number(r.amount_paise),
      paidPaise: Number(r.paid_paise),
      currency: String(r.currency),
      expenseDate: String(r.expense_date),
      dueDate: r.due_date ? String(r.due_date) : null,
      vendorName: r.vendor_name ? String(r.vendor_name) : null,
      paymentStatus: String(r.payment_status) as ExpensePaymentStatus,
      recurringScheduleId: r.recurring_schedule_id
        ? String(r.recurring_schedule_id)
        : null,
      schedulePeriodKey: r.schedule_period_key
        ? String(r.schedule_period_key)
        : null,
      reversedAt: r.reversed_at ? new Date(String(r.reversed_at)) : null,
      reversalReason: r.reversal_reason ? String(r.reversal_reason) : null,
      notes: r.notes ? String(r.notes) : null,
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : null,
      createdAt: new Date(String(r.created_at)),
      updatedAt: new Date(String(r.updated_at)),
    };
  }

  private mapExpensePaymentRow(
    r: Record<string, unknown>
  ): ExpensePaymentRecord {
    return {
      id: String(r.id),
      expenseId: String(r.expense_id),
      accountId: String(r.account_id),
      amountPaise: Number(r.amount_paise),
      paymentDate: String(r.payment_date),
      paymentMethod: String(r.payment_method) as ExpensePaymentMethod,
      referenceNumber: r.reference_number ? String(r.reference_number) : null,
      notes: r.notes ? String(r.notes) : null,
      isReversal: Boolean(r.is_reversal),
      reversedPaymentId: r.reversed_payment_id
        ? String(r.reversed_payment_id)
        : null,
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : null,
      createdAt: new Date(String(r.created_at)),
    };
  }
}
