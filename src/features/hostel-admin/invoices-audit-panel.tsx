import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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

const TABS: Array<{
  id: FinanceTabId;
  label: string;
  icon: typeof BarChart3;
  iconColor: string;
  activeBg: string;
}> = [
  {
    id: 'overview',
    label: 'Financial Overview',
    icon: BarChart3,
    iconColor: 'text-blue-600',
    activeBg: 'border-blue-600 bg-blue-600 text-white shadow-sm',
  },
  {
    id: 'student-income',
    label: 'Student Income',
    icon: Users,
    iconColor: 'text-emerald-600',
    activeBg: 'border-emerald-600 bg-emerald-600 text-white shadow-sm',
  },
  {
    id: 'expenses',
    label: 'Expense Management',
    icon: Receipt,
    iconColor: 'text-rose-600',
    activeBg: 'border-rose-600 bg-rose-600 text-white shadow-sm',
  },
  {
    id: 'accounts',
    label: 'Cash & Accounts',
    icon: Landmark,
    iconColor: 'text-indigo-600',
    activeBg: 'border-indigo-600 bg-indigo-600 text-white shadow-sm',
  },
  {
    id: 'profit-loss',
    label: 'Profit & Loss',
    icon: TrendingUp,
    iconColor: 'text-amber-600',
    activeBg: 'border-amber-600 bg-amber-600 text-white shadow-sm',
  },
  {
    id: 'reports-audit',
    label: 'Reports & Financial Audit',
    icon: FileSpreadsheet,
    iconColor: 'text-cyan-600',
    activeBg: 'border-cyan-600 bg-cyan-600 text-white shadow-sm',
  },
];

const VALID_FINANCE_TABS = new Set<FinanceTabId>([
  'overview',
  'student-income',
  'expenses',
  'accounts',
  'profit-loss',
  'reports-audit',
]);

export function resolveFinanceTabFromLocation(
  pathname: string,
  search: string
): FinanceTabId {
  const normalized = pathname.replace(/\/+$/, '');
  const match = normalized.match(/\/(?:finance|fees)\/([^/]+)$/);
  const pathSegment = match?.[1]?.toLowerCase() as FinanceTabId | undefined;
  if (pathSegment && VALID_FINANCE_TABS.has(pathSegment)) {
    return pathSegment;
  }
  const params = new URLSearchParams(search);
  const queryTab = params.get('tab')?.toLowerCase() as FinanceTabId | undefined;
  if (queryTab && VALID_FINANCE_TABS.has(queryTab)) {
    return queryTab;
  }
  return 'overview';
}

export function buildFinanceTabUrl(
  pathname: string,
  search: string,
  hash: string,
  tabId: FinanceTabId
): string {
  const normalized = pathname.replace(/\/+$/, '');
  const baseMatch = normalized.match(/^(.*\/(?:finance|fees))(?:\/[^/]+)?$/);
  const params = new URLSearchParams(search);
  params.delete('tab');
  if (baseMatch) {
    const basePath = baseMatch[1]!;
    const targetPath = tabId === 'overview' ? basePath : `${basePath}/${tabId}`;
    const qs = params.toString();
    return `${targetPath}${qs ? `?${qs}` : ''}${hash}`;
  }
  if (tabId !== 'overview') {
    params.set('tab', tabId);
  }
  const qs = params.toString();
  return `${pathname || '/'}${qs ? `?${qs}` : ''}${hash}`;
}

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
  const location = useLocation();
  const navigate = useNavigate();
  const activeTab = resolveFinanceTabFromLocation(
    location.pathname,
    location.search
  );
  const setActiveTab = useCallback(
    (tabId: FinanceTabId) => {
      const targetUrl = buildFinanceTabUrl(
        location.pathname,
        location.search,
        location.hash,
        tabId
      );
      const currentUrl = `${location.pathname}${location.search}${location.hash}`;
      if (currentUrl !== targetUrl) {
        navigate(targetUrl);
      }
    },
    [location.hash, location.pathname, location.search, navigate]
  );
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
    <div className="space-y-5 min-w-0">
      {/* Compact Navigation Tabs + Global Date Range & Refresh Toolbar */}
      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="Finance sections"
          className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[44px] lg:min-h-[56px] items-center justify-center sm:justify-start gap-2 rounded-xl border px-3.5 py-2 lg:py-3.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  active
                    ? tab.activeBg
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-white' : tab.iconColor}`}
                  aria-hidden="true"
                />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-1 sm:flex-initial items-center gap-1.5 min-w-0">
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-[40px] w-full sm:w-auto rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
            />
            <span className="text-xs font-medium text-slate-400 shrink-0">
              to
            </span>
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-[40px] w-full sm:w-auto rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-blue-700 hover:bg-slate-50 cursor-pointer"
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
              className="min-h-[40px] rounded-xl px-4 text-xs sm:text-sm font-semibold"
            >
              <RefreshCw
                className={`mr-1.5 h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </div>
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
