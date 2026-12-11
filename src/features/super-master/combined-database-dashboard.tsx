import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  History,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DatabaseApiError,
  enableHostelDatabase,
  fetchDatabaseOverview,
  fetchHostelDatabaseDetails,
  fetchPlatformDatabaseHistory,
  testHostelDatabaseConnection,
  testPlatformDatabaseConnection,
  type CombinedDatabaseOverview,
  type DatabaseActivityItem,
  type DatabaseHealthStatus,
  type HealthCheckHistoryItem,
  type HostelDatabaseSummary,
} from '@/lib/database-api';
import { cn } from '@/lib/cn';
import {
  DatabaseHistoryAndDetailsModal,
  DisableHostelDbModal,
  RegisterOrEditHostelDbModal,
} from './components/hostel-db-modals';
import { DatabaseStatusBadge } from './components/status-badge';

const STATUS_FILTER_OPTIONS: ReadonlyArray<{
  value: 'ALL' | DatabaseHealthStatus;
  label: string;
}> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'CONNECTED', label: 'Connected' },
  { value: 'DISCONNECTED', label: 'Disconnected' },
  { value: 'DEGRADED', label: 'Degraded' },
  { value: 'SCHEMA_MISMATCH', label: 'Schema Mismatch' },
  { value: 'UNCONFIGURED', label: 'Unconfigured' },
  { value: 'DISABLED', label: 'Disabled' },
];

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString();
}

export function CombinedDatabaseDashboard({
  csrfToken,
}: {
  csrfToken: string;
}) {
  const [overview, setOverview] = useState<CombinedDatabaseOverview | null>(
    null
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isTestingPlatform, setIsTestingPlatform] = useState(false);
  const [testingHostelId, setTestingHostelId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingHostel, setEditingHostel] =
    useState<HostelDatabaseSummary | null>(null);
  const [disablingHostel, setDisablingHostel] =
    useState<HostelDatabaseSummary | null>(null);

  const [historyModal, setHistoryModal] = useState<{
    title: string;
    subtitle: string;
    hostel?: HostelDatabaseSummary;
    healthHistory: HealthCheckHistoryItem[];
    auditLogs: DatabaseActivityItem[];
    isLoading: boolean;
    errorMsg: string | null;
  } | null>(null);

  const loadOverview = useCallback(
    async (opts: { background?: boolean } = {}) => {
      if (opts.background) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorBanner(null);

      try {
        const data = await fetchDatabaseOverview({
          search,
          status: statusFilter,
        });
        setOverview(data);
      } catch (error) {
        setErrorBanner(
          error instanceof DatabaseApiError
            ? error.message
            : 'Unable to load infrastructure overview.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [search, statusFilter]
  );

  useEffect(() => {
    void loadOverview({ background: overview !== null });
  }, [loadOverview]);

  const handleTestPlatform = async () => {
    setIsTestingPlatform(true);
    setErrorBanner(null);
    try {
      const res = await testPlatformDatabaseConnection(csrfToken);
      setOverview((prev) =>
        prev ? { ...prev, platformDatabase: res.platformDatabase } : prev
      );
      setFeedbackBanner(
        `Platform Control DB check: ${res.platformDatabase.status} (${res.platformDatabase.lastLatencyMs ?? '—'} ms).`
      );
      await loadOverview({ background: true });
    } catch (error) {
      setErrorBanner(
        error instanceof DatabaseApiError
          ? error.message
          : 'Platform database health check failed.'
      );
    } finally {
      setIsTestingPlatform(false);
    }
  };

  const handleOpenPlatformHistory = async () => {
    setHistoryModal({
      title: 'Platform Control Database History',
      subtitle: 'hostel-platform-control · Neon PostgreSQL',
      healthHistory: [],
      auditLogs: [],
      isLoading: true,
      errorMsg: null,
    });

    try {
      const data = await fetchPlatformDatabaseHistory();
      setHistoryModal((prev) =>
        prev
          ? {
              ...prev,
              healthHistory: data.checks,
              auditLogs: data.auditLogs,
              isLoading: false,
            }
          : null
      );
    } catch (error) {
      setHistoryModal((prev) =>
        prev
          ? {
              ...prev,
              isLoading: false,
              errorMsg:
                error instanceof DatabaseApiError
                  ? error.message
                  : 'Unable to load platform database history.',
            }
          : null
      );
    }
  };

  const handleTestHostel = async (hostel: HostelDatabaseSummary) => {
    setTestingHostelId(hostel.hostelId);
    setErrorBanner(null);
    try {
      const res = await testHostelDatabaseConnection(
        csrfToken,
        hostel.hostelId
      );
      setFeedbackBanner(
        `"${res.hostel.hostelName}" verified: ${res.hostel.healthStatus} (${res.hostel.lastLatencyMs ?? '—'} ms).`
      );
      await loadOverview({ background: true });
    } catch (error) {
      setErrorBanner(
        error instanceof DatabaseApiError
          ? error.message
          : 'Hostel connection test failed.'
      );
    } finally {
      setTestingHostelId(null);
    }
  };

  const handleEnableHostel = async (hostel: HostelDatabaseSummary) => {
    setTestingHostelId(hostel.hostelId);
    setErrorBanner(null);
    try {
      const res = await enableHostelDatabase(csrfToken, hostel.hostelId);
      setFeedbackBanner(
        `Activated "${res.hostel.hostelName}" (${res.hostel.healthStatus}).`
      );
      await loadOverview({ background: true });
    } catch (error) {
      setErrorBanner(
        error instanceof DatabaseApiError
          ? error.message
          : 'Unable to activate hostel database.'
      );
    } finally {
      setTestingHostelId(null);
    }
  };

  const handleOpenHostelDetails = async (hostel: HostelDatabaseSummary) => {
    setHistoryModal({
      title: hostel.hostelName,
      subtitle: `Hostel ID: ${hostel.hostelSlug}`,
      hostel,
      healthHistory: [],
      auditLogs: [],
      isLoading: true,
      errorMsg: null,
    });

    try {
      const details = await fetchHostelDatabaseDetails(hostel.hostelId);
      setHistoryModal((prev) =>
        prev
          ? {
              ...prev,
              hostel: details.hostel,
              healthHistory: details.healthHistory,
              auditLogs: details.auditLogs,
              isLoading: false,
            }
          : null
      );
    } catch (error) {
      setHistoryModal((prev) =>
        prev
          ? {
              ...prev,
              isLoading: false,
              errorMsg:
                error instanceof DatabaseApiError
                  ? error.message
                  : 'Unable to load hostel details.',
            }
          : null
      );
    }
  };

  if (isLoading && !overview) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-44 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-56 rounded-2xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Action Header & Overview Metrics */}
      <section aria-labelledby="infra-overview-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1
              id="infra-overview-heading"
              className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950"
            >
              Infrastructure &amp; Database Control
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Monitor the Platform Control Database and manage isolated hostel
              Neon PostgreSQL projects.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              onClick={() => {
                void loadOverview({ background: true });
              }}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={cn('h-4 w-4', isRefreshing && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
            <Button
              onClick={() => setAddModalOpen(true)}
              disabled={overview ? !overview.secretEncryptionConfigured : false}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Hostel Database</span>
            </Button>
          </div>
        </div>

        {overview && !overview.secretEncryptionConfigured ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-900"
          >
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <span>
              <strong>Secret Encryption Unconfigured:</strong>{' '}
              <code>SECRET_MASTER_KEK_B64</code> is not configured in the Worker
              environment. Hostel credential registration is disabled until
              configured.
            </span>
          </div>
        ) : null}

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

        {/* 5 Real Infrastructure Overview Metrics */}
        {overview ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
            <MetricCell
              label="Registered Hostels"
              value={String(overview.metrics.totalRegisteredHostels)}
            />
            <MetricCell
              label="Connected DBs"
              value={String(overview.metrics.connectedDatabases)}
              accent="text-emerald-700"
            />
            <MetricCell
              label="Disconnected / Issues"
              value={String(overview.metrics.disconnectedDatabases)}
              accent={
                overview.metrics.disconnectedDatabases > 0
                  ? 'text-red-700'
                  : undefined
              }
            />
            <MetricCell
              label="Unconfigured / Disabled"
              value={String(overview.metrics.unconfiguredOrDisabledDatabases)}
            />
            <MetricCell
              label="Avg Response Time"
              value={
                overview.metrics.averageResponseMs !== null
                  ? `${overview.metrics.averageResponseMs} ms`
                  : '—'
              }
              sublabel={
                overview.metrics.averageResponseMs === null
                  ? 'Awaiting hostel checks'
                  : 'Across verified checks'
              }
            />
          </div>
        ) : null}
      </section>

      {/* SECTION A — PLATFORM DATABASE */}
      {overview ? (
        <section
          aria-labelledby="platform-db-heading"
          className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-amber-300">
                <Server className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="platform-db-heading"
                    className="text-sm font-semibold uppercase tracking-wider text-slate-900"
                  >
                    PLATFORM DATABASE
                  </h2>
                  <DatabaseStatusBadge status={overview.platformDatabase.status} />
                </div>
                <p className="text-xs text-slate-500 truncate">
                  {overview.platformDatabase.projectName} ·{' '}
                  {overview.platformDatabase.role} ·{' '}
                  {overview.platformDatabase.provider}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void handleTestPlatform();
                }}
                disabled={isTestingPlatform}
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isTestingPlatform ? 'Testing…' : 'Test Connection'}
                </span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadOverview({ background: true });
                }}
                disabled={isRefreshing}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh Health</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void handleOpenPlatformHistory();
                }}
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View Connection History</span>
              </Button>
            </div>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 px-5 py-4 text-xs sm:text-sm">
            <div>
              <dt className="text-xs text-slate-500">Database Name</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {overview.platformDatabase.databaseName}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">PostgreSQL Version</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {overview.platformDatabase.postgresVersion ?? 'Unknown'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Response Time</dt>
              <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                {overview.platformDatabase.lastLatencyMs !== null
                  ? `${overview.platformDatabase.lastLatencyMs} ms`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Schema / Migrations</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {overview.platformDatabase.schemaCompatibility}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">Endpoint Identity</dt>
              <dd className="mt-0.5 font-mono text-xs text-slate-800 break-all">
                {overview.platformDatabase.endpointHost}
                {overview.platformDatabase.regionLabel
                  ? ` (${overview.platformDatabase.regionLabel})`
                  : ''}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">
                Last Successful Health Check
              </dt>
              <dd className="mt-0.5 text-slate-900">
                {formatTimestamp(
                  overview.platformDatabase.lastSuccessfulCheckAt
                )}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      {/* SECTION B — INDIVIDUAL HOSTEL DATABASES */}
      {overview ? (
        <section
          aria-labelledby="hostel-dbs-heading"
          className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2
                  id="hostel-dbs-heading"
                  className="text-sm font-semibold uppercase tracking-wider text-slate-900"
                >
                  INDIVIDUAL HOSTEL DATABASES
                </h2>
                <p className="text-xs text-slate-500">
                  Each hostel operates on an independent Neon PostgreSQL project
                  (Option B).
                </p>
              </div>
              <Badge className="bg-slate-100 text-slate-700 border-slate-200 self-start sm:self-auto">
                Manual Neon Provisioning
              </Badge>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by hostel name, ID, database, or host…"
                  aria-label="Search registered hostel databases"
                  className="block w-full min-h-[42px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter databases by health status"
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-slate-900 focus:outline-none"
              >
                {STATUS_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {overview.hostels.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Database
                className="mx-auto h-9 w-9 text-slate-300"
                aria-hidden="true"
              />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                {overview.metrics.totalRegisteredHostels === 0
                  ? 'No hostel databases registered yet'
                  : 'No hostel databases match your filters'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
                {overview.metrics.totalRegisteredHostels === 0
                  ? 'Create an independent Neon PostgreSQL project for a hostel, then register and validate its encrypted connection URL here.'
                  : 'Try clearing your search term or switching the status filter back to All Statuses.'}
              </p>
              {overview.metrics.totalRegisteredHostels === 0 ? (
                <div className="mt-5">
                  <Button
                    onClick={() => setAddModalOpen(true)}
                    disabled={!overview.secretEncryptionConfigured}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Add Hostel Database</span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-5 py-3">Hostel</th>
                      <th className="px-4 py-3">Database Identity</th>
                      <th className="px-4 py-3">Health</th>
                      <th className="px-4 py-3">Latency</th>
                      <th className="px-4 py-3">Schema</th>
                      <th className="px-4 py-3">Last Check</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80">
                    {overview.hostels.map((hostel) => {
                      const busy = testingHostelId === hostel.hostelId;
                      return (
                        <tr
                          key={hostel.hostelId}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="px-5 py-3.5 align-top">
                            <div className="font-semibold text-slate-950">
                              {hostel.hostelName}
                            </div>
                            <div className="text-xs font-mono text-slate-500">
                              {hostel.hostelSlug} · {hostel.hostelStatus}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="text-slate-900">
                              {hostel.databaseName}
                            </div>
                            <div className="text-xs text-slate-500">
                              {hostel.regionLabel ?? hostel.neonProjectId}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <DatabaseStatusBadge status={hostel.healthStatus} />
                            {hostel.lastErrorCategory ? (
                              <div className="mt-1 text-[11px] font-medium text-red-700">
                                {hostel.lastErrorCategory}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3.5 align-top tabular-nums text-slate-800">
                            {hostel.lastLatencyMs !== null
                              ? `${hostel.lastLatencyMs} ms`
                              : '—'}
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                            <div>{hostel.schemaCompatibility}</div>
                            <div className="text-slate-400">
                              {hostel.postgresVersion ?? '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs text-slate-600">
                            {formatTimestamp(
                              hostel.lastSuccessfulCheckAt ??
                                hostel.lastFailedCheckAt
                            )}
                          </td>
                          <td className="px-5 py-3.5 align-top text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  void handleTestHostel(hostel);
                                }}
                              >
                                <Activity className="h-3.5 w-3.5" />
                                <span>{busy ? 'Testing…' : 'Test'}</span>
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  void handleOpenHostelDetails(hostel);
                                }}
                                aria-label={`View details and history for ${hostel.hostelName}`}
                              >
                                <History className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingHostel(hostel)}
                                aria-label={`Edit configuration for ${hostel.hostelName}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              {hostel.configStatus === 'DISABLED' ||
                              hostel.configStatus === 'PROVISIONING' ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => {
                                    void handleEnableHostel(hostel);
                                  }}
                                >
                                  <Power className="h-3.5 w-3.5" />
                                  <span>Enable</span>
                                </Button>
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setDisablingHostel(hostel)}
                                  className="text-red-700 hover:bg-red-50 hover:text-red-800"
                                  aria-label={`Disable database for ${hostel.hostelName}`}
                                >
                                  <Power className="h-3.5 w-3.5" />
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

              {/* Mobile & Tablet Stacked Cards */}
              <div className="lg:hidden divide-y divide-slate-200/80">
                {overview.hostels.map((hostel) => {
                  const busy = testingHostelId === hostel.hostelId;
                  return (
                    <div key={hostel.hostelId} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-base font-semibold text-slate-950">
                            {hostel.hostelName}
                          </h3>
                          <p className="text-xs font-mono text-slate-500">
                            {hostel.hostelSlug} · {hostel.databaseName}
                          </p>
                        </div>
                        <DatabaseStatusBadge status={hostel.healthStatus} />
                      </div>

                      <dl className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                        <div>
                          <dt className="text-slate-400">Latency</dt>
                          <dd className="font-medium text-slate-900 tabular-nums">
                            {hostel.lastLatencyMs !== null
                              ? `${hostel.lastLatencyMs} ms`
                              : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">Schema</dt>
                          <dd className="font-medium text-slate-900">
                            {hostel.schemaCompatibility}
                          </dd>
                        </div>
                      </dl>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            void handleTestHostel(hostel);
                          }}
                        >
                          <Activity className="h-3.5 w-3.5" />
                          <span>{busy ? 'Testing…' : 'Test'}</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            void handleOpenHostelDetails(hostel);
                          }}
                        >
                          <History className="h-3.5 w-3.5" />
                          <span>Details</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingHostel(hostel)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </Button>
                        {hostel.configStatus === 'DISABLED' ||
                        hostel.configStatus === 'PROVISIONING' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              void handleEnableHostel(hostel);
                            }}
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>Enable</span>
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDisablingHostel(hostel)}
                            className="border-red-200 text-red-700 hover:bg-red-50"
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>Disable</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      ) : null}

      {/* Modals */}
      {addModalOpen ? (
        <RegisterOrEditHostelDbModal
          mode="create"
          csrfToken={csrfToken}
          onClose={() => setAddModalOpen(false)}
          onCompleted={async (message) => {
            setFeedbackBanner(message);
            await loadOverview({ background: true });
          }}
        />
      ) : null}

      {editingHostel ? (
        <RegisterOrEditHostelDbModal
          mode="edit"
          existingHostel={editingHostel}
          csrfToken={csrfToken}
          onClose={() => setEditingHostel(null)}
          onCompleted={async (message) => {
            setFeedbackBanner(message);
            await loadOverview({ background: true });
          }}
        />
      ) : null}

      {disablingHostel ? (
        <DisableHostelDbModal
          hostel={disablingHostel}
          csrfToken={csrfToken}
          onClose={() => setDisablingHostel(null)}
          onCompleted={async (message) => {
            setFeedbackBanner(message);
            await loadOverview({ background: true });
          }}
        />
      ) : null}

      {historyModal ? (
        <DatabaseHistoryAndDetailsModal
          {...historyModal}
          onClose={() => setHistoryModal(null)}
        />
      ) : null}
    </div>
  );
}

function MetricCell({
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
