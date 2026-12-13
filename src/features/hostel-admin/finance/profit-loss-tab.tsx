import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  formatPaise,
  type FinanceOverviewDto,
} from '@/lib/hostel-billing-api';
import { DashboardStatCard } from '../components/dashboard-cards';

interface ProfitLossTabProps {
  overview: FinanceOverviewDto | null;
  fromDate: string;
  toDate: string;
  onDateRangeChange: (fromDate: string, toDate: string) => void;
}

type PeriodPreset = 'DAILY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | 'CUSTOM';

export function ProfitLossTab({
  overview,
  fromDate,
  toDate,
  onDateRangeChange,
}: ProfitLossTabProps) {
  const [preset, setPreset] = useState<PeriodPreset>('MONTHLY');

  const applyPreset = (next: PeriodPreset) => {
    setPreset(next);
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = now.getUTCMonth();
    const today = now.toISOString().slice(0, 10);
    if (next === 'DAILY') {
      onDateRangeChange(today, today);
    } else if (next === 'MONTHLY') {
      const start = new Date(Date.UTC(yyyy, mm, 1)).toISOString().slice(0, 10);
      onDateRangeChange(start, today);
    } else if (next === 'QUARTERLY') {
      const qStartMonth = Math.floor(mm / 3) * 3;
      const start = new Date(Date.UTC(yyyy, qStartMonth, 1))
        .toISOString()
        .slice(0, 10);
      onDateRangeChange(start, today);
    } else if (next === 'ANNUAL') {
      onDateRangeChange(`${yyyy}-01-01`, today);
    }
  };

  if (!overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Loading Profit &amp; Loss summary...
      </div>
    );
  }

  const { incomeSummary, expenseSummary, performance } = overview;

  return (
    <div className="space-y-5 min-w-0">
      {/* Period Selector */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
            <Calendar className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Profit &amp; Loss Statement
            </h3>
            <p className="text-xs text-slate-500">
              {performance.accountingBasisLabel}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['DAILY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'CUSTOM'] as const).map(
            (p) => (
              <button
                key={p}
                type="button"
                onClick={() => applyPreset(p)}
                className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  preset === p
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {p}
              </button>
            )
          )}
        </div>
      </div>

      {/* Top 4 P&L Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <DashboardStatCard
          title="Captured Income"
          value={formatPaise(performance.capturedIncomePaise)}
          helperText={`Invoiced: ${formatPaise(incomeSummary.totalStudentInvoicedPaise)}`}
          icon={ArrowUpRight}
          tone="emerald"
        />
        <DashboardStatCard
          title="Incurred Expenses"
          value={formatPaise(expenseSummary.totalExpensesIncurredPaise)}
          helperText={`Paid: ${formatPaise(performance.paidExpensesPaise)}`}
          icon={ArrowDownRight}
          tone="rose"
        />
        <DashboardStatCard
          title="Net Cash Surplus"
          value={formatPaise(performance.netCashFlowPaise)}
          helperText="Captured − Paid Expenses"
          icon={Wallet}
          tone={performance.netCashFlowPaise >= 0 ? 'blue' : 'rose'}
        />
        <DashboardStatCard
          title="Operational Surplus"
          value={formatPaise(performance.operationalSurplusPaise)}
          helperText="Captured − Incurred Expenses"
          icon={performance.operationalSurplusPaise >= 0 ? TrendingUp : TrendingDown}
          tone={performance.operationalSurplusPaise >= 0 ? 'purple' : 'rose'}
        />
      </div>

      {/* Dual View: Cash Flow vs Operational Income & Expense Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">
              1. Cash Flow View (Cash Collected − Paid Expenses)
            </h4>
            <Badge className="border-sky-200 bg-sky-50 text-sky-700">
              Cash Basis
            </Badge>
          </div>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between border-b border-slate-100 py-2">
              <dt className="text-slate-600">
                Net Captured Student Income (less refunds)
              </dt>
              <dd className="font-semibold text-emerald-700 tabular-nums">
                {formatPaise(performance.capturedIncomePaise)}
              </dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 py-2">
              <dt className="text-slate-600">Operating Expenses Paid</dt>
              <dd className="font-semibold text-rose-700 tabular-nums">
                − {formatPaise(performance.paidExpensesPaise)}
              </dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 py-2">
              <dt className="text-slate-500">
                Internal Cash / Bank / UPI Transfers
              </dt>
              <dd className="text-slate-500">Excluded (₹0.00)</dd>
            </div>
            <div className="flex justify-between pt-2 text-sm font-bold">
              <dt>Net Cash Surplus / (Deficit)</dt>
              <dd
                className={`tabular-nums ${
                  performance.netCashFlowPaise >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatPaise(performance.netCashFlowPaise)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">
              2. Operational View (Captured Income − Incurred Expenses)
            </h4>
            <Badge className="border-slate-200 bg-slate-100 text-slate-700">
              Operational
            </Badge>
          </div>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between border-b border-slate-100 py-2">
              <dt className="text-slate-600">
                Captured Student Income ({fromDate || 'All'} →{' '}
                {toDate || 'Now'})
              </dt>
              <dd className="font-semibold text-emerald-700 tabular-nums">
                {formatPaise(incomeSummary.totalCapturedStudentPaymentsPaise)}
              </dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 py-2">
              <dt className="text-slate-600">
                Total Operating Expenses Incurred (Paid + Unpaid)
              </dt>
              <dd className="font-semibold text-rose-700 tabular-nums">
                − {formatPaise(expenseSummary.totalExpensesIncurredPaise)}
              </dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 py-2">
              <dt className="text-slate-500">
                Student Invoiced (Accrual Reference)
              </dt>
              <dd className="text-slate-700 tabular-nums">
                {formatPaise(incomeSummary.totalStudentInvoicedPaise)}
              </dd>
            </div>
            <div className="flex justify-between pt-2 text-sm font-bold">
              <dt className="flex items-center gap-1.5">
                {performance.operationalSurplusPaise >= 0 ? (
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                ) : (
                  <TrendingDown className="h-4 w-4 text-rose-600" />
                )}
                Operating Surplus / (Deficit)
              </dt>
              <dd
                className={`tabular-nums ${
                  performance.operationalSurplusPaise >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatPaise(performance.operationalSurplusPaise)}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Category-wise Expense Contribution */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <h4 className="text-sm sm:text-base font-bold text-slate-900">
          Operating Expense Breakdown by Category
        </h4>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2 text-right">Entries</th>
                <th className="px-3 py-2 text-right">Incurred</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2 text-right">Unpaid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenseSummary.byCategory.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No operating expenses recorded for this period.
                  </td>
                </tr>
              ) : (
                expenseSummary.byCategory.map((c) => (
                  <tr key={c.categoryId}>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {c.categoryName}
                    </td>
                    <td className="px-3 py-2 text-right">{c.count}</td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {formatPaise(c.incurredPaise)}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-700">
                      {formatPaise(c.paidPaise)}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-700">
                      {formatPaise(Math.max(0, c.incurredPaise - c.paidPaise))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
