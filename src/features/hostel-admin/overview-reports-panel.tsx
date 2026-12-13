import {
  AlertTriangle,
  BedDouble,
  Bell,
  Building2,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import type { AdminAlertDto, BedReservationDto } from '@/lib/admissions-api';
import {
  formatPaise,
  type BedDto,
  type BuildingDto,
  type CapturedPaymentDto,
  type FinancialAuditDto,
  type FinancialOverviewDto,
  type RoomDto,
} from '@/lib/hostel-billing-api';
import {
  DashboardQuickAction,
  DashboardSectionHeader,
  DashboardStatCard,
  RecentActivityList,
  type ActivityItem,
} from './components/dashboard-cards';

interface OverviewReportsPanelProps {
  overview: FinancialOverviewDto | null;
  adminName?: string;
  hostelName?: string;
  buildings?: BuildingDto[];
  rooms?: RoomDto[];
  beds?: BedDto[];
  payments?: CapturedPaymentDto[];
  auditLogs?: FinancialAuditDto[];
  adminAlerts?: AdminAlertDto[];
  reservations?: BedReservationDto[];
  isLoading: boolean;
  onRefresh: () => void;
  onNavigateModule: (moduleId: string) => void;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function formatAuditTitle(action: string): string {
  return action
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function OverviewReportsPanel({
  overview,
  adminName,
  hostelName,
  buildings = [],
  rooms = [],
  beds = [],
  payments = [],
  auditLogs = [],
  adminAlerts = [],
  reservations = [],
  isLoading,
  onRefresh,
  onNavigateModule,
}: OverviewReportsPanelProps) {
  const displayAdmin = adminName?.trim() || 'Admin';
  const displayHostel = hostelName?.trim() || 'your hostel';

  const activeRoomsCount = rooms.filter((r) => r.status !== 'INACTIVE').length;
  const totalBedsCount = beds.length;
  const occupiedBedsCount = beds.filter((b) => b.status === 'OCCUPIED').length;
  const vacantBedsCount = beds.filter((b) => b.status === 'VACANT').length;

  const unreadAlerts = adminAlerts.filter((a) => !a.isRead);
  const activeReservationsCount = reservations.filter(
    (r) => r.status === 'ACTIVE'
  ).length;
  const overdueCount = overview?.overdueInvoicesCount ?? 0;

  // Build recent activity feed from real payments and audit logs
  const activitySource: Array<ActivityItem & { sortMs: number }> = [
    ...payments.slice(0, 5).map((p) => ({
      id: `pay-${p.id}`,
      title: `Payment Received · ${formatPaise(p.amountPaise, p.currency)}`,
      subtitle: `${p.paymentMethod.replace(/_/g, ' ')} · ${p.status}`,
      timestamp: formatShortDate(p.paidAt),
      icon: Wallet,
      tone: 'emerald' as const,
      sortMs: new Date(p.paidAt).getTime() || 0,
    })),
    ...auditLogs.slice(0, 6).map((a) => ({
      id: `aud-${a.id}`,
      title: formatAuditTitle(a.action),
      subtitle: a.reason?.trim() || `${a.entityType} update recorded`,
      timestamp: formatShortDate(a.createdAt),
      icon: Building2,
      tone: 'blue' as const,
      sortMs: new Date(a.createdAt).getTime() || 0,
    })),
  ];

  const recentActivities: ActivityItem[] = activitySource
    .sort((a, b) => b.sortMs - a.sortMs)
    .slice(0, 6);

  return (
    <div className="space-y-5 sm:space-y-8">
      {/* Welcome Section */}
      <section className="flex flex-col gap-3 sm:gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Welcome, {displayAdmin}!
          </h1>
          <p className="mt-0.5 sm:mt-1 text-xs sm:text-base text-slate-600">
            Here is your hostel overview for{' '}
            <span className="font-semibold text-slate-800">{displayHostel}</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="inline-flex min-h-[44px] self-start sm:self-auto shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw
            className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isLoading ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </section>

      {/* Statistics Cards */}
      <section className="space-y-3">
        <DashboardSectionHeader
          title="Hostel Summary"
          subtitle="Live counts from your hostel database."
        />
        {overview ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <DashboardStatCard
              title="Total Students"
              value={overview.activeResidents}
              helperText={`${overview.totalStudents} total student profile(s)`}
              icon={Users}
              tone="blue"
            />
            <DashboardStatCard
              title="Total Rooms"
              value={activeRoomsCount}
              helperText={`Across ${buildings.length} building(s)`}
              icon={Building2}
              tone="emerald"
            />
            <DashboardStatCard
              title="Occupancy & Beds"
              value={`${occupiedBedsCount} / ${totalBedsCount}`}
              helperText={`${vacantBedsCount} available bed(s)`}
              icon={BedDouble}
              tone="amber"
            />
            <DashboardStatCard
              title="Pending Fees"
              value={formatPaise(overview.totalOutstandingPaise)}
              helperText={
                overdueCount > 0
                  ? `${overdueCount} overdue invoice(s)`
                  : 'No overdue invoices'
              }
              icon={CreditCard}
              tone="rose"
            />
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Loading hostel overview from your database…
          </div>
        )}
      </section>

      {/* Quick Actions */}
      <section className="space-y-3">
        <DashboardSectionHeader
          title="Quick Actions"
          subtitle="Jump straight to common daily tasks."
        />
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
          <DashboardQuickAction
            title="New Admission"
            description="Review applications & approve"
            icon={UserPlus}
            tone="blue"
            onClick={() => onNavigateModule('admissions')}
          />
          <DashboardQuickAction
            title="View Students"
            description="Residents, balances & checkouts"
            icon={Users}
            tone="emerald"
            onClick={() => onNavigateModule('students')}
          />
          <DashboardQuickAction
            title="Add Room"
            description="Buildings, rooms, beds & pricing"
            icon={Building2}
            tone="orange"
            onClick={() => onNavigateModule('rooms')}
          />
          <DashboardQuickAction
            title="Record Payment"
            description="Student income, expenses & ledger"
            icon={Wallet}
            tone="purple"
            onClick={() => onNavigateModule('fees')}
          />
          <DashboardQuickAction
            title="Bed Holds & Transfers"
            description="Manage reservations & bed changes"
            icon={BedDouble}
            tone="teal"
            onClick={() => onNavigateModule('allocations')}
          />
        </div>
      </section>

      {/* Important Alerts & Recent Activities */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between gap-2">
            <DashboardSectionHeader
              title="Important Alerts"
              subtitle="Items that may need your attention."
            />
            <Bell className="h-5 w-5 text-blue-600 shrink-0" aria-hidden="true" />
          </div>

          <div className="space-y-2.5">
            {unreadAlerts.length > 0 ? (
              unreadAlerts.slice(0, 3).map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => onNavigateModule('admissions')}
                  className="flex w-full items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-left hover:bg-amber-50 cursor-pointer"
                >
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {alert.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700">
                      {alert.message}
                    </p>
                  </div>
                </button>
              ))
            ) : null}

            {overdueCount > 0 ? (
              <button
                type="button"
                onClick={() => onNavigateModule('fees')}
                className="flex w-full items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-left hover:bg-rose-50 cursor-pointer"
              >
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-rose-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {overdueCount} Overdue Invoice(s)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-700">
                    Outstanding balance:{' '}
                    {formatPaise(overview?.totalOutstandingPaise ?? 0)}
                  </p>
                </div>
              </button>
            ) : null}

            {activeReservationsCount > 0 ? (
              <button
                type="button"
                onClick={() => onNavigateModule('allocations')}
                className="flex w-full items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-left hover:bg-blue-50 cursor-pointer"
              >
                <BedDouble
                  className="mt-0.5 h-5 w-5 shrink-0 text-blue-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {activeReservationsCount} Active Bed Hold(s)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-700">
                    Review temporary bed holds in Bed Holds &amp; Transfers.
                  </p>
                </div>
              </button>
            ) : null}

            {unreadAlerts.length === 0 &&
            overdueCount === 0 &&
            activeReservationsCount === 0 ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-emerald-900">
                <CheckCircle2
                  className="h-5 w-5 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                <span>All caught up — no urgent alerts right now.</span>
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3 sm:space-y-4">
          <DashboardSectionHeader
            title="Recent Activities"
            subtitle="Latest recorded payments and updates."
          />
          <RecentActivityList
            items={recentActivities}
            emptyMessage="No recent payments or activity records yet."
          />
        </section>
      </div>
    </div>
  );
}
