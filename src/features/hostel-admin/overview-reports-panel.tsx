import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  Percent,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatPaise,
  type BillingCycle,
  type FinancialOverviewDto,
} from '@/lib/hostel-billing-api';

interface OverviewReportsPanelProps {
  overview: FinancialOverviewDto | null;
  isLoading: boolean;
  onRefresh: () => void;
  onNavigateModule: (moduleId: string) => void;
}

const CYCLE_LABELS: Record<BillingCycle, string> = {
  MONTHLY: 'Monthly Plans',
  QUARTERLY: 'Quarterly Plans',
  HALF_YEARLY: 'Half-Yearly Plans',
  ANNUAL: 'Annual Plans',
};

export function OverviewReportsPanel({
  overview,
  isLoading,
  onRefresh,
  onNavigateModule,
}: OverviewReportsPanelProps) {
  const cycles: BillingCycle[] = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Financial Overview & Billing Reports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time collections, outstanding balances, active fee overrides, and cycle-wise invoiced totals.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isLoading}
        >
          <RefreshCw className="h-4 w-4" />
          {isLoading ? 'Refreshing...' : 'Refresh Metrics'}
        </Button>
      </div>

      {overview ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Total Invoiced
                </span>
                <CreditCard className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {formatPaise(overview.totalInvoicedPaise)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Discounts: {formatPaise(overview.totalDiscountsPaise)} · Credits:{' '}
                {formatPaise(overview.totalCreditsPaise)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Net Collected Revenue
                </span>
                <TrendingUp className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700">
                {formatPaise(overview.netRevenuePaise)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Captured {formatPaise(overview.totalCollectedPaise)} · Refunded{' '}
                {formatPaise(overview.totalRefundedPaise)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Outstanding Dues
                </span>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-amber-700">
                {formatPaise(overview.totalOutstandingPaise)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Overdue invoices: {overview.overdueInvoicesCount}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Residents & Overrides
                </span>
                <Users className="h-4 w-4 text-slate-700" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {overview.activeResidents}{' '}
                <span className="text-sm font-normal text-slate-500">
                  / {overview.totalStudents} total
                </span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Active custom fee overrides: {overview.activeOverridesCount}
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Revenue Breakdown by Billing Cycle
              </h2>
              <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
                Flexible Cycles Enabled
              </Badge>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {cycles.map((cycle) => (
                <div
                  key={cycle}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <p className="text-xs font-medium text-slate-500">
                    {CYCLE_LABELS[cycle]}
                  </p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {formatPaise(overview.revenueByCycle[cycle] ?? 0)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Loading financial overview from your hostel database...
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Building2 className="h-4 w-4 text-indigo-600" />
              Fee Plans & Pricing
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Configure Monthly, Quarterly, Half-Yearly, or Annual rates by room, bed, building, or room type independent of room capacity.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigateModule('rooms')}
          >
            Configure Pricing
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Percent className="h-4 w-4 text-indigo-600" />
              Pro-Rata Transitions & Overrides
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Record mid-cycle admissions, room changes, bed changes, building transfers, or checkouts with previewed UTC calendar pro-rata math.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigateModule('students')}
          >
            Manage Residents
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CreditCard className="h-4 w-4 text-indigo-600" />
              Invoices, Adjustments & Gateways
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Review itemized invoices, post reason-logged manual billing adjustments, capture payments, and configure per-hostel gateway keys.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigateModule('fees')}
          >
            Open Billing Ledger
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </section>
    </div>
  );
}
