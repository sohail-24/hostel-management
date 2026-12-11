import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building2,
  Landmark,
  Smartphone,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  formatPaise,
  type FinanceOverviewDto,
} from '@/lib/hostel-billing-api';

interface FinanceOverviewTabProps {
  overview: FinanceOverviewDto | null;
  isLoading: boolean;
}

export function FinanceOverviewTab({
  overview,
  isLoading,
}: FinanceOverviewTabProps) {
  if (isLoading && !overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Loading live financial overview from tenant database...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        No financial overview data available for the selected period.
      </div>
    );
  }

  const { incomeSummary, expenseSummary, cashPosition, performance } = overview;
  const maxBarPaise = Math.max(
    100,
    ...performance.monthlyTrends.flatMap((m) => [
      m.capturedIncomePaise,
      m.incurredExpensesPaise,
    ])
  );
  const maxCategoryPaise = Math.max(
    100,
    ...expenseSummary.byCategory.map((c) => c.incurredPaise)
  );

  return (
    <div className="space-y-5">
      {/* Top 4 KPI summary cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-800">
            <span>Captured Student Income</span>
            <ArrowUpRight className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-slate-900">
            {formatPaise(incomeSummary.totalCapturedStudentPaymentsPaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            Invoiced: {formatPaise(incomeSummary.totalStudentInvoicedPaise)} ·
            Refunded: {formatPaise(incomeSummary.totalRefundedPaise)}
          </p>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-rose-800">
            <span>Expenses Incurred</span>
            <ArrowDownRight className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-slate-900">
            {formatPaise(expenseSummary.totalExpensesIncurredPaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            Paid: {formatPaise(expenseSummary.totalExpensesPaidPaise)} · Unpaid:{' '}
            {formatPaise(expenseSummary.unpaidExpensesPaise)}
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-amber-800">
            <span>Outstanding Receivables</span>
            <Building2 className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-slate-900">
            {formatPaise(incomeSummary.outstandingStudentFeesPaise)}
          </p>
          <p className="mt-1 text-[11px] text-rose-700">
            Overdue: {formatPaise(incomeSummary.overdueStudentFeesPaise)}
          </p>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-indigo-800">
            <span>Total Available Cash Position</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-slate-900">
            {formatPaise(cashPosition.totalAvailableBalancePaise)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            Cash + Bank + UPI ledger balances
          </p>
        </div>
      </div>

      {/* Cash Position Breakdown & Performance Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Cash & Account Position
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Live balances computed from opening balances and ledger entries.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                Cash in Hand
              </div>
              <p className="mt-1 text-base font-bold text-slate-900">
                {formatPaise(cashPosition.cashInHandPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Landmark className="h-3.5 w-3.5 text-indigo-600" />
                Bank Balances
              </div>
              <p className="mt-1 text-base font-bold text-slate-900">
                {formatPaise(cashPosition.bankBalancesPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Smartphone className="h-3.5 w-3.5 text-sky-600" />
                UPI Balances
              </div>
              <p className="mt-1 text-base font-bold text-slate-900">
                {formatPaise(cashPosition.upiBalancesPaise)}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Financial Performance
            </h3>
            <TrendingUp className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {performance.accountingBasisLabel}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 p-3">
              <span className="text-[11px] font-medium text-slate-500">
                Cash Flow Surplus / Deficit
              </span>
              <p
                className={`mt-1 text-base font-bold ${
                  performance.netCashFlowPaise >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatPaise(performance.netCashFlowPaise)}
              </p>
              <span className="text-[10px] text-slate-500">
                Captured Income − Paid Expenses
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <span className="text-[11px] font-medium text-slate-500">
                Operational Surplus / Deficit
              </span>
              <p
                className={`mt-1 text-base font-bold ${
                  performance.operationalSurplusPaise >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatPaise(performance.operationalSurplusPaise)}
              </p>
              <span className="text-[10px] text-slate-500">
                Captured Income − Incurred Expenses
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Monthly Income vs Expense Chart + Expense Category Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Monthly Income vs Expenses
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                Captured Income
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                Incurred Expenses
              </span>
            </div>
          </div>
          {performance.monthlyTrends.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              No monthly income or expense activity recorded in this period.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {performance.monthlyTrends.map((m) => {
                const incPct = Math.round(
                  (m.capturedIncomePaise / maxBarPaise) * 100
                );
                const expPct = Math.round(
                  (m.incurredExpensesPaise / maxBarPaise) * 100
                );
                return (
                  <div key={m.month} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">
                        {m.month}
                      </span>
                      <span className="text-[11px] text-slate-600">
                        In: {formatPaise(m.capturedIncomePaise)} · Out:{' '}
                        {formatPaise(m.incurredExpensesPaise)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${Math.min(100, incPct)}%` }}
                        />
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-rose-500 transition-all"
                          style={{ width: `${Math.min(100, expPct)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Expense Category Breakdown
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Non-reversed operating expenses grouped by category.
          </p>
          {expenseSummary.byCategory.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              No expenses recorded in this date range.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {expenseSummary.byCategory.map((cat) => {
                const pct = Math.round(
                  (cat.incurredPaise / maxCategoryPaise) * 100
                );
                return (
                  <div key={cat.categoryId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">
                        {cat.categoryName}{' '}
                        <span className="text-slate-400">({cat.count})</span>
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatPaise(cat.incurredPaise)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-indigo-500"
                        style={{ width: `${Math.min(100, pct)}%` }}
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
