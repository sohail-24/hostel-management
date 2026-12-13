import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Building2,
  Landmark,
  PieChart,
  Smartphone,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  formatPaise,
  type FinanceOverviewDto,
} from '@/lib/hostel-billing-api';
import { DashboardStatCard } from '../components/dashboard-cards';

interface FinanceOverviewTabProps {
  overview: FinanceOverviewDto | null;
  isLoading: boolean;
}

function safePaise(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function FinanceOverviewTab({
  overview,
  isLoading,
}: FinanceOverviewTabProps) {
  if (isLoading && !overview) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-xs">
        Loading live financial overview from tenant database...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-xs">
        No financial overview data available for the selected period.
      </div>
    );
  }

  const { incomeSummary, expenseSummary, cashPosition, performance } = overview;

  const normalizedTrends = performance.monthlyTrends.map((m) => {
    const capturedIncomePaise = safePaise(m.capturedIncomePaise);
    const incurredExpensesPaise = safePaise(
      m.expensesIncurredPaise ?? m.incurredExpensesPaise
    );
    return {
      month: m.month,
      capturedIncomePaise,
      incurredExpensesPaise,
    };
  });

  const maxBarPaise = Math.max(
    100,
    ...normalizedTrends.flatMap((m) => [
      m.capturedIncomePaise,
      m.incurredExpensesPaise,
    ])
  );

  const normalizedCategories = expenseSummary.byCategory.map((c) => ({
    ...c,
    incurredPaise: safePaise(c.incurredPaise),
  }));

  const totalCategoryPaise = normalizedCategories.reduce(
    (sum, c) => sum + c.incurredPaise,
    0
  );
  const maxCategoryPaise = Math.max(
    100,
    ...normalizedCategories.map((c) => c.incurredPaise)
  );

  const cashFlowPositive = safePaise(performance.netCashFlowPaise) >= 0;
  const operationalPositive = safePaise(performance.operationalSurplusPaise) >= 0;

  return (
    <div className="space-y-5 min-w-0">
      {/* Top 4 Financial KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <DashboardStatCard
          title="Captured Student Income"
          value={formatPaise(
            safePaise(incomeSummary.totalCapturedStudentPaymentsPaise)
          )}
          helperText={`Invoiced: ${formatPaise(safePaise(incomeSummary.totalStudentInvoicedPaise))} · Refunded: ${formatPaise(safePaise(incomeSummary.totalRefundedPaise))}`}
          icon={ArrowUpRight}
          tone="emerald"
        />

        <DashboardStatCard
          title="Expenses Incurred"
          value={formatPaise(safePaise(expenseSummary.totalExpensesIncurredPaise))}
          helperText={`Paid: ${formatPaise(safePaise(expenseSummary.totalExpensesPaidPaise))} · Unpaid: ${formatPaise(safePaise(expenseSummary.unpaidExpensesPaise))}`}
          icon={ArrowDownRight}
          tone="rose"
        />

        <DashboardStatCard
          title="Outstanding Receivables"
          value={formatPaise(safePaise(incomeSummary.outstandingStudentFeesPaise))}
          helperText={`Overdue: ${formatPaise(safePaise(incomeSummary.overdueStudentFeesPaise))}`}
          icon={Building2}
          tone="amber"
        />

        <DashboardStatCard
          title="Total Available Cash Position"
          value={formatPaise(safePaise(cashPosition.totalAvailableBalancePaise))}
          helperText="Cash + Bank + UPI ledger balances"
          icon={Wallet}
          tone="blue"
        />
      </div>

      {/* Cash Position Breakdown & Performance Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Cash &amp; Account Position
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Live balances computed from opening balances and ledger entries.
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-xs">
                  <Banknote className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-emerald-950">
                  Cash in Hand
                </span>
              </div>
              <p className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatPaise(safePaise(cashPosition.cashInHandPaise))}
              </p>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs">
                  <Landmark className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-blue-950">
                  Bank Balances
                </span>
              </div>
              <p className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatPaise(safePaise(cashPosition.bankBalancesPaise))}
              </p>
            </div>

            <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-xs">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-cyan-950">
                  UPI Balances
                </span>
              </div>
              <p className="mt-2.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatPaise(safePaise(cashPosition.upiBalancesPaise))}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Financial Performance
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {performance.accountingBasisLabel}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div
              className={`rounded-xl border p-3.5 ${
                cashFlowPositive
                  ? 'border-emerald-200 bg-emerald-50/60'
                  : 'border-rose-200 bg-rose-50/60'
              }`}
            >
              <span className="text-xs font-semibold text-slate-700">
                Cash Flow Surplus / Deficit
              </span>
              <p
                className={`mt-1.5 text-lg sm:text-xl font-bold tabular-nums ${
                  cashFlowPositive ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatPaise(safePaise(performance.netCashFlowPaise))}
              </p>
              <span className="mt-1 block text-[11px] text-slate-600">
                Captured Income − Paid Expenses
              </span>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                operationalPositive
                  ? 'border-emerald-200 bg-emerald-50/60'
                  : 'border-rose-200 bg-rose-50/60'
              }`}
            >
              <span className="text-xs font-semibold text-slate-700">
                Operational Surplus / Deficit
              </span>
              <p
                className={`mt-1.5 text-lg sm:text-xl font-bold tabular-nums ${
                  operationalPositive ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatPaise(safePaise(performance.operationalSurplusPaise))}
              </p>
              <span className="mt-1 block text-[11px] text-slate-600">
                Captured Income − Incurred Expenses
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Monthly Income vs Expense Chart + Expense Category Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs">
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Monthly Income vs Expenses
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Captured Income
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                Incurred Expenses
              </span>
            </div>
          </div>

          {normalizedTrends.length === 0 ? (
            <p className="mt-4 text-xs sm:text-sm text-slate-500">
              No monthly income or expense activity recorded in this period.
            </p>
          ) : (
            <div className="mt-4 space-y-3.5">
              {normalizedTrends.map((m) => {
                const incPct = Math.round(
                  (m.capturedIncomePaise / maxBarPaise) * 100
                );
                const expPct = Math.round(
                  (m.incurredExpensesPaise / maxBarPaise) * 100
                );
                return (
                  <div
                    key={m.month}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-800">
                        {m.month}
                      </span>
                      <span className="text-[11px] sm:text-xs font-medium text-slate-700 tabular-nums">
                        <span className="text-emerald-700">
                          In: {formatPaise(m.capturedIncomePaise)}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-rose-700">
                          Out: {formatPaise(m.incurredExpensesPaise)}
                        </span>
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-green-500 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, incPct))}%` }}
                        />
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-500 to-red-500 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, expPct))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Expense Category Breakdown
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Non-reversed operating expenses grouped by category.
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-xs">
              <PieChart className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>

          {normalizedCategories.length === 0 ? (
            <p className="mt-4 text-xs sm:text-sm text-slate-500">
              No expenses recorded in this date range.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {normalizedCategories.map((cat) => {
                const barPct = Math.round(
                  (cat.incurredPaise / maxCategoryPaise) * 100
                );
                const sharePct =
                  totalCategoryPaise > 0
                    ? Math.round((cat.incurredPaise / totalCategoryPaise) * 100)
                    : 0;
                return (
                  <div
                    key={cat.categoryId}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 truncate">
                        {cat.categoryName}{' '}
                        <span className="font-normal text-slate-500">
                          ({cat.count})
                        </span>
                      </span>
                      <span className="shrink-0 font-bold text-slate-900 tabular-nums">
                        {formatPaise(cat.incurredPaise)}{' '}
                        <span className="text-[11px] font-medium text-slate-500">
                          ({sharePct}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-blue-500 transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, barPct))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
