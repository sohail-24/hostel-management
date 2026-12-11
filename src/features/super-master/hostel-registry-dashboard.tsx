import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import type {
  DatabaseActivityItem,
  HealthCheckHistoryItem,
} from '@/lib/database-api';
import {
  HostelApiError,
  activateHostelRecord,
  fetchHostelDetails,
  fetchHostelRegistry,
  type HostelRegistryOverview,
  type HostelRegistrySummary,
} from '@/lib/hostel-api';
import { HostelEditModal } from './components/hostel-edit-modal';
import {
  HostelDetailsModal,
  HostelFormModal,
  SuspendHostelModal,
} from './components/hostel-registry-modals';
import { OpenAdminPortalAction } from './components/open-admin-portal-action';
import {
  DomainVerificationBadge,
  OnboardingStatusBadge,
  TenantDatabaseDisplayBadge,
} from './components/status-badge';

const FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Hostels' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive (Pending / Suspended)' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'DATABASE_PENDING', label: 'Database Pending' },
  { value: 'DATABASE_CONNECTED', label: 'Database Connected' },
  { value: 'DOMAIN_PENDING', label: 'Domain Pending' },
  { value: 'READY', label: 'Ready' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;

export function HostelRegistryDashboard({
  csrfToken,
}: {
  csrfToken: string;
}) {
  const [overview, setOverview] = useState<HostelRegistryOverview | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [busyHostelId, setBusyHostelId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [editingHostel, setEditingHostel] =
    useState<HostelRegistrySummary | null>(null);
  const [suspendingHostel, setSuspendingHostel] =
    useState<HostelRegistrySummary | null>(null);
  const [detailsModal, setDetailsModal] = useState<{
    hostel: HostelRegistrySummary;
    healthHistory: HealthCheckHistoryItem[];
    auditLogs: DatabaseActivityItem[];
  } | null>(null);

  const loadRegistry = useCallback(
    async (opts?: { background?: boolean }) => {
      if (opts?.background) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorBanner(null);

      try {
        const data = await fetchHostelRegistry({
          search,
          status: statusFilter,
        });
        setOverview(data);
      } catch (error) {
        setErrorBanner(
          error instanceof HostelApiError
            ? error.message
            : 'Unable to load Hostel Registry.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [search, statusFilter]
  );

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        void loadRegistry();
      },
      search ? 250 : 0
    );
    return () => window.clearTimeout(timer);
  }, [loadRegistry, search]);

  const handleOpenDetails = async (hostel: HostelRegistrySummary) => {
    setErrorBanner(null);
    setBusyHostelId(hostel.hostelId);
    try {
      const data = await fetchHostelDetails(hostel.hostelId);
      setDetailsModal(data);
    } catch (error) {
      setErrorBanner(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to load hostel details.'
      );
    } finally {
      setBusyHostelId(null);
    }
  };

  const handleActivate = async (hostel: HostelRegistrySummary) => {
    setErrorBanner(null);
    setFeedbackBanner(null);
    setBusyHostelId(hostel.hostelId);
    try {
      const res = await activateHostelRecord(csrfToken, hostel.hostelId);
      setFeedbackBanner(
        `Activated "${res.hostel.hostelName}" (${res.hostel.onboardingStatus}).`
      );
      await loadRegistry({ background: true });
    } catch (error) {
      setErrorBanner(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to activate hostel.'
      );
      await loadRegistry({ background: true });
    } finally {
      setBusyHostelId(null);
    }
  };

  if (isLoading && !overview) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-56 rounded-2xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Primary Action */}
      <section aria-labelledby="hostel-registry-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1
              id="hostel-registry-heading"
              className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950"
            >
              Hostel Registry &amp; Onboarding
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Register multi-tenant hostels, track Neon database &amp; domain
              readiness, and manage tenant activation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              onClick={() => {
                void loadRegistry({ background: true });
              }}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={cn('h-4 w-4', isRefreshing && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>ADD NEW HOSTEL</span>
            </Button>
          </div>
        </div>

        {errorBanner ? (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs sm:text-sm text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-xs font-medium underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {feedbackBanner ? (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs sm:text-sm text-emerald-900"
          >
            <div className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{feedbackBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-xs font-medium underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Registry Overview Metrics */}
        {overview ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
            <MetricTile
              label="Total Registered Hostels"
              value={String(overview.metrics.totalHostels)}
            />
            <MetricTile
              label="Active Hostels"
              value={String(overview.metrics.activeHostels)}
              accent="text-emerald-700"
            />
            <MetricTile
              label="Inactive Hostels"
              value={String(overview.metrics.inactiveHostels)}
              sublabel="Draft, Pending, or Suspended"
            />
            <MetricTile
              label="Database Connected"
              value={String(overview.metrics.databaseConnectedCount)}
              sublabel="Schema compatible"
              accent="text-sky-700"
            />
          </div>
        ) : null}
      </section>

      {/* Search, Filter & Registry List */}
      <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative sm:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search hostels by name, unique ID, domain, or email..."
                aria-label="Search registered hostels"
                className="block w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter hostels by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="block w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!overview || overview.hostels.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <Building2
              className="mx-auto h-8 w-8 text-slate-400"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                No hostels match the current filter
              </p>
              <p className="text-xs text-slate-500">
                Use + ADD NEW HOSTEL to register your first pilot hostel or
                clear active filters.
              </p>
            </div>
            <div className="pt-1">
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>+ ADD NEW HOSTEL</span>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3">Hostel</th>
                    <th className="px-4 py-3">Onboarding Status</th>
                    <th className="px-4 py-3">Custom Domain</th>
                    <th className="px-4 py-3">Neon Database</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-sm">
                  {overview.hostels.map((hostel) => {
                    const busy = busyHostelId === hostel.hostelId;
                    return (
                      <tr
                        key={hostel.hostelId}
                        className="hover:bg-slate-50/60 transition-colors"
                      >
                        <td className="px-5 py-3.5 align-top">
                          <p className="font-semibold text-slate-950">
                            {hostel.hostelName}
                          </p>
                          <p className="text-xs font-mono text-slate-500">
                            {hostel.hostelSlug}
                          </p>
                          {hostel.contactEmail ? (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {hostel.contactEmail}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top space-y-1">
                          <OnboardingStatusBadge
                            status={hostel.onboardingStatus}
                          />
                          <p className="text-[11px] text-slate-500">
                            {hostel.readiness.readyForAdminBootstrap
                              ? 'DB ready for admin bootstrap'
                              : hostel.readiness.blockers[0] ?? ''}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          {hostel.domain ? (
                            <div className="space-y-1">
                              <p className="font-mono text-xs text-slate-900">
                                {hostel.domain.hostname}
                              </p>
                              <DomainVerificationBadge
                                status={hostel.domain.verificationStatus}
                              />
                            </div>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                              Not Configured
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          {hostel.database ? (
                            <div className="space-y-1">
                              <TenantDatabaseDisplayBadge
                                status={hostel.database.displayStatus}
                              />
                              <p className="text-[11px] text-slate-500">
                                {hostel.database.schemaVersion ??
                                  hostel.database.schemaCompatibility}
                              </p>
                            </div>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                              <Database
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>Not Registered</span>
                            </Badge>
                          )}
                        </td>
                        <td className="px-5 py-3.5 align-top">
                          <div className="flex flex-wrap items-start justify-end gap-1.5">
                            <OpenAdminPortalAction
                              hostel={hostel}
                              showDisabledReason
                            />
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => {
                                void handleOpenDetails(hostel);
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Details</span>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => setEditingHostel(hostel)}
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Edit</span>
                            </Button>
                            {hostel.hostelStatus === 'ACTIVE' ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={() => setSuspendingHostel(hostel)}
                                className="text-red-700 hover:bg-red-50 hover:text-red-800"
                              >
                                <Power
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Suspend</span>
                              </Button>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  void handleActivate(hostel);
                                }}
                                className="border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                              >
                                <Power
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Activate</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="lg:hidden divide-y divide-slate-200/80">
              {overview.hostels.map((hostel) => {
                const busy = busyHostelId === hostel.hostelId;
                return (
                  <div key={hostel.hostelId} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-semibold text-slate-950">
                          {hostel.hostelName}
                        </h3>
                        <p className="text-xs font-mono text-slate-500">
                          {hostel.hostelSlug}
                        </p>
                      </div>
                      <OnboardingStatusBadge status={hostel.onboardingStatus} />
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-slate-400">Custom Domain</dt>
                        <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-slate-800">
                          <span>
                            {hostel.domain?.hostname ?? 'Not configured'}
                          </span>
                          {hostel.domain ? (
                            <DomainVerificationBadge
                              status={hostel.domain.verificationStatus}
                            />
                          ) : null}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Neon Database</dt>
                        <dd className="mt-0.5">
                          {hostel.database ? (
                            <TenantDatabaseDisplayBadge
                              status={hostel.database.displayStatus}
                            />
                          ) : (
                            <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                              NOT CONFIGURED
                            </Badge>
                          )}
                        </dd>
                      </div>
                    </dl>

                    <div className="space-y-2 pt-1">
                      <OpenAdminPortalAction
                        hostel={hostel}
                        fullWidth
                        showDisabledReason
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            void handleOpenDetails(hostel);
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Details</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => setEditingHostel(hostel)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </Button>
                        {hostel.hostelStatus === 'ACTIVE' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => setSuspendingHostel(hostel)}
                            className="border-red-200 text-red-700 hover:bg-red-50"
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Suspend</span>
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              void handleActivate(hostel);
                            }}
                            className="border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Activate</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Modals */}
      {addOpen ? (
        <HostelFormModal
          mode="create"
          secretEncryptionConfigured={
            overview?.secretEncryptionConfigured ?? false
          }
          csrfToken={csrfToken}
          onClose={() => setAddOpen(false)}
          onCompleted={async (message) => {
            setFeedbackBanner(message);
            await loadRegistry({ background: true });
          }}
        />
      ) : null}

      {editingHostel ? (
        <HostelEditModal
          initialHostel={editingHostel}
          secretEncryptionConfigured={
            overview?.secretEncryptionConfigured ?? false
          }
          csrfToken={csrfToken}
          onClose={() => setEditingHostel(null)}
          onUpdated={async (message) => {
            if (message) setFeedbackBanner(message);
            await loadRegistry({ background: true });
          }}
        />
      ) : null}

      {detailsModal ? (
        <HostelDetailsModal
          {...detailsModal}
          onClose={() => setDetailsModal(null)}
        />
      ) : null}

      {suspendingHostel ? (
        <SuspendHostelModal
          hostel={suspendingHostel}
          csrfToken={csrfToken}
          onClose={() => setSuspendingHostel(null)}
          onCompleted={async (message) => {
            setFeedbackBanner(message);
            await loadRegistry({ background: true });
          }}
        />
      ) : null}
    </div>
  );
}

function MetricTile({
  label,
  value,
  sublabel,
  accent,
}: {
  label: string;
  value: string;
  sublabel?: string;
  accent?: string;
}) {
  return (
    <div className="px-4 py-3.5 sm:px-5 sm:py-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-slate-950 tabular-nums',
          accent
        )}
      >
        {value}
      </p>
      {sublabel ? (
        <p className="mt-0.5 text-[11px] text-slate-400">{sublabel}</p>
      ) : null}
    </div>
  );
}
