import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  Landmark,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type {
  AccountTransactionDto,
  BillingAdjustmentDto,
  CapturedPaymentDto,
  ExpenseCategoryDto,
  FinanceOverviewDto,
  FinancialAccountDto,
  FinancialAuditDto,
  HostelBillingApiClient,
  HostelExpenseDto,
  InvoiceDto,
  PaymentRefundDto,
  PendingRecurringOccurrenceDto,
  ProRataCalculationDto,
  RecurringExpenseScheduleDto,
  StudentDto,
} from '@/lib/hostel-billing-api';
import { CashAccountsTab } from './finance/cash-accounts-tab';
import { ExpenseManagementTab } from './finance/expense-management-tab';
import { FinanceOverviewTab } from './finance/finance-overview-tab';
import { ProfitLossTab } from './finance/profit-loss-tab';
import { ReportsAuditTab } from './finance/reports-audit-tab';
import { StudentIncomeTab } from './finance/student-income-tab';

interface InvoicesAuditPanelProps {
  api: HostelBillingApiClient;
  students: StudentDto[];
  invoices: InvoiceDto[];
  adjustments: BillingAdjustmentDto[];
  proRataCalculations: ProRataCalculationDto[];
  payments: CapturedPaymentDto[];
  refunds: PaymentRefundDto[];
  auditLogs: FinancialAuditDto[];
  onChanged: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

type FinanceTabId =
  | 'overview'
  | 'student-income'
  | 'expenses'
  | 'accounts'
  | 'profit-loss'
  | 'reports-audit';

const TABS: Array<{ id: FinanceTabId; label: string; icon: typeof BarChart3 }> =
  [
    { id: 'overview', label: 'Financial Overview', icon: BarChart3 },
    { id: 'student-income', label: 'Student Income', icon: Users },
    { id: 'expenses', label: 'Expense Management', icon: Receipt },
    { id: 'accounts', label: 'Cash & Accounts', icon: Landmark },
    { id: 'profit-loss', label: 'Profit & Loss', icon: TrendingUp },
    {
      id: 'reports-audit',
      label: 'Reports & Financial Audit',
      icon: FileSpreadsheet,
    },
  ];

export function InvoicesAuditPanel({
  api,
  students,
  invoices,
  adjustments,
  proRataCalculations,
  payments,
  refunds,
  auditLogs,
  onChanged,
  onError,
  onSuccess,
}: InvoicesAuditPanelProps) {
  const [activeTab, setActiveTab] = useState<FinanceTabId>('overview');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const [overview, setOverview] = useState<FinanceOverviewDto | null>(null);
  const [categories, setCategories] = useState<ExpenseCategoryDto[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccountDto[]>([]);
  const [transactions, setTransactions] = useState<AccountTransactionDto[]>([]);
  const [expenses, setExpenses] = useState<HostelExpenseDto[]>([]);
  const [schedules, setSchedules] = useState<RecurringExpenseScheduleDto[]>([]);
  const [pendingOccurrences, setPendingOccurrences] = useState<
    PendingRecurringOccurrenceDto[]
  >([]);

  const loadFinanceWorkspace = useCallback(async () => {
    setIsLoading(true);
    try {
      const dateParams = {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      };
      const [ov, cats, accs, txs, exps, schs, occs] = await Promise.all([
        api.getFinanceOverview(dateParams),
        api.listExpenseCategories(),
        api.listFinancialAccounts(),
        api.listAccountTransactions(dateParams),
        api.listExpenses(dateParams),
        api.listRecurringSchedules(),
        api.listPendingRecurringOccurrences(),
      ]);
      setOverview(ov);
      setCategories(cats.categories);
      setAccounts(accs.accounts);
      setTransactions(txs.transactions);
      setExpenses(exps.expenses);
      setSchedules(schs.schedules);
      setPendingOccurrences(occs.occurrences);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to load Hostel Finance workspace.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [api, fromDate, toDate, onError]);

  useEffect(() => {
    void loadFinanceWorkspace();
  }, [loadFinanceWorkspace]);

  const refreshAll = useCallback(async () => {
    await Promise.all([onChanged(), loadFinanceWorkspace()]);
  }, [onChanged, loadFinanceWorkspace]);

  return (
    <div className="space-y-4">
      {/* Workspace Header & Date Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Hostel Finance &amp; Business Management
          </h2>
          <p className="text-xs text-slate-500">
            Student fee collections, operating expenses, Cash/Bank/UPI accounts,
            P&amp;L, exports, and audit trail.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
          />
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="text-xs text-indigo-700 underline"
            >
              Clear
            </button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={isLoading}
            onClick={() => void refreshAll()}
          >
            <RefreshCw
              className={`mr-1 h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Responsive 6-Section Navigation Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Active Section */}
      {activeTab === 'overview' && (
        <FinanceOverviewTab overview={overview} isLoading={isLoading} />
      )}
      {activeTab === 'student-income' && (
        <StudentIncomeTab
          api={api}
          students={students}
          invoices={invoices}
          payments={payments}
          refunds={refunds}
          accounts={accounts}
          studentIncome={overview?.studentIncome ?? []}
          onChanged={refreshAll}
          onError={onError}
          onSuccess={onSuccess}
        />
      )}
      {activeTab === 'expenses' && (
        <ExpenseManagementTab
          api={api}
          categories={categories}
          accounts={accounts}
          expenses={expenses}
          schedules={schedules}
          pendingOccurrences={pendingOccurrences}
          onRefresh={refreshAll}
          onError={onError}
          onSuccess={onSuccess}
        />
      )}
      {activeTab === 'accounts' && (
        <CashAccountsTab
          api={api}
          accounts={accounts}
          transactions={transactions}
          onRefresh={refreshAll}
          onError={onError}
          onSuccess={onSuccess}
        />
      )}
      {activeTab === 'profit-loss' && (
        <ProfitLossTab
          overview={overview}
          fromDate={fromDate}
          toDate={toDate}
          onDateRangeChange={(f, t) => {
            setFromDate(f);
            setToDate(t);
          }}
        />
      )}
      {activeTab === 'reports-audit' && (
        <ReportsAuditTab
          overview={overview}
          expenses={expenses}
          accounts={accounts}
          transactions={transactions}
          adjustments={adjustments}
          proRataCalculations={proRataCalculations}
          auditLogs={auditLogs}
        />
      )}
    </div>
  );
}
