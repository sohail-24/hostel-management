import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DatabaseApiError,
  disableHostelDatabase,
  registerHostelDatabase,
  updateHostelDatabaseConfig,
  type DatabaseActivityItem,
  type HealthCheckHistoryItem,
  type HostelDatabaseSummary,
} from '@/lib/database-api';
import { DatabaseStatusBadge } from './status-badge';

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-slate-950">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function RegisterOrEditHostelDbModal({
  mode,
  existingHostel,
  csrfToken,
  onClose,
  onCompleted,
}: {
  mode: 'create' | 'edit';
  existingHostel?: HostelDatabaseSummary;
  csrfToken: string;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}) {
  const [hostelName, setHostelName] = useState(
    existingHostel?.hostelName ?? ''
  );
  const [hostelSlug, setHostelSlug] = useState(
    existingHostel?.hostelSlug ?? ''
  );
  const [connectionUrl, setConnectionUrl] = useState('');
  const [description, setDescription] = useState(
    existingHostel?.description ?? ''
  );
  const [activateIfCompatible, setActivateIfCompatible] = useState(true);
  const [showUrl, setShowUrl] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      if (mode === 'create') {
        const res = await registerHostelDatabase(csrfToken, {
          hostelName,
          hostelSlug,
          connectionUrl,
          description: description.trim() || undefined,
          activateIfCompatible,
        });
        const statusMsg = res.activated
          ? `Registered "${res.hostel.hostelName}" (${res.hostel.healthStatus}) and activated.`
          : `Registered "${res.hostel.hostelName}" as PENDING (${res.hostel.healthStatus} · ${res.hostel.schemaCompatibility}).`;
        await onCompleted(statusMsg);
      } else if (existingHostel) {
        const res = await updateHostelDatabaseConfig(
          csrfToken,
          existingHostel.hostelId,
          {
            hostelName,
            description: description.trim() || null,
            ...(connectionUrl.trim()
              ? { connectionUrl: connectionUrl.trim() }
              : {}),
          }
        );
        await onCompleted(
          `Updated "${res.hostel.hostelName}" (${res.hostel.healthStatus}).`
        );
      }
      onClose();
    } catch (error) {
      setErrorMsg(
        error instanceof DatabaseApiError
          ? error.message
          : 'Failed to save hostel database configuration.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalFrame
      title={
        mode === 'create'
          ? 'Add Hostel Database'
          : `Edit ${existingHostel?.hostelName ?? 'Hostel Database'}`
      }
      subtitle="Manual Neon provisioning: register an independent Neon PostgreSQL project URL."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600"
        >
          <Lock
            className="mt-0.5 h-4 w-4 shrink-0 text-slate-600"
            aria-hidden="true"
          />
          <span>
            Connection URLs are validated for TLS + approved{' '}
            <code>*.neon.tech</code> hosts, encrypted with AES-256-GCM before
            storage, and never returned to the browser.
          </span>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <Input
          id="hostel-db-name"
          label="Hostel Name"
          placeholder="e.g. Sunrise Scholars Residence"
          value={hostelName}
          onChange={(e) => setHostelName(e.target.value)}
          disabled={isSubmitting}
          required
        />

        <Input
          id="hostel-db-slug"
          label="Unique Hostel ID"
          placeholder="e.g. sunrise-residence"
          hint={
            mode === 'create'
              ? 'Lowercase letters, digits, and hyphens only (3–64 characters).'
              : 'Unique Hostel ID cannot be changed after registration.'
          }
          value={hostelSlug}
          onChange={(e) => setHostelSlug(e.target.value.toLowerCase())}
          disabled={mode === 'edit' || isSubmitting}
          required
        />

        <div className="space-y-1.5">
          <label
            htmlFor="hostel-db-url"
            className="block text-sm font-medium text-slate-800"
          >
            {mode === 'create'
              ? 'Neon PostgreSQL Connection URL'
              : 'New Neon Connection URL (optional)'}
          </label>
          <div className="relative">
            <input
              id="hostel-db-url"
              type={showUrl ? 'text' : 'password'}
              autoComplete="off"
              placeholder={
                mode === 'create'
                  ? 'Paste Neon URL (ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require)'
                  : 'Leave blank to keep existing encrypted connection URL'
              }
              value={connectionUrl}
              onChange={(e) => setConnectionUrl(e.target.value)}
              disabled={isSubmitting}
              required={mode === 'create'}
              className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-12 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowUrl((prev) => !prev)}
              className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              aria-label={showUrl ? 'Hide connection URL' : 'Show connection URL'}
            >
              {showUrl ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Requires TLS (<code>sslmode=require</code>) and an official{' '}
            <code>*.neon.tech</code> endpoint.
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="hostel-db-desc"
            className="block text-sm font-medium text-slate-800"
          >
            Internal Description (optional)
          </label>
          <textarea
            id="hostel-db-desc"
            rows={2}
            placeholder="Notes about this Neon project or hostel deployment..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isSubmitting}
            className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
          />
        </div>

        {mode === 'create' ? (
          <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 px-3.5 py-3 text-xs sm:text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={activateIfCompatible}
              onChange={(e) => setActivateIfCompatible(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
            />
            <span>
              Activate hostel immediately if connection &amp; schema validation
              succeed.
            </span>
          </label>
        ) : null}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting
              ? 'Validating & Encrypting…'
              : mode === 'create'
                ? 'Validate & Register Database'
                : 'Save Configuration'}
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function DisableHostelDbModal({
  hostel,
  csrfToken,
  onClose,
  onCompleted,
}: {
  hostel: HostelDatabaseSummary;
  csrfToken: string;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDisable = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const res = await disableHostelDatabase(csrfToken, hostel.hostelId);
      await onCompleted(
        `Disabled database access for "${res.hostel.hostelName}". Hostel records and encrypted credentials remain preserved.`
      );
      onClose();
    } catch (error) {
      setErrorMsg(
        error instanceof DatabaseApiError
          ? error.message
          : 'Failed to disable hostel database.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalFrame
      title={`Disable ${hostel.hostelName}?`}
      subtitle={`Hostel ID: ${hostel.hostelSlug}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-900">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <span>
            Disabling this database marks the hostel suspended and blocks tenant
            database connections. It <strong>does not delete</strong> the Neon
            project, student records, or encrypted configuration.
          </span>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            {errorMsg}
          </div>
        ) : null}

        <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 px-3.5 py-3 text-xs sm:text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300"
          />
          <span>
            I confirm disabling database connectivity for{' '}
            <strong>{hostel.hostelName}</strong>.
          </span>
        </label>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleDisable();
            }}
            disabled={!confirmed || isSubmitting}
            className="bg-red-700 text-white hover:bg-red-800"
          >
            {isSubmitting ? 'Disabling…' : 'Confirm Disable Database'}
          </Button>
        </div>
      </div>
    </ModalFrame>
  );
}

export function DatabaseHistoryAndDetailsModal({
  title,
  subtitle,
  hostel,
  healthHistory,
  auditLogs,
  isLoading,
  errorMsg,
  onClose,
}: {
  title: string;
  subtitle: string;
  hostel?: HostelDatabaseSummary;
  healthHistory: HealthCheckHistoryItem[];
  auditLogs: DatabaseActivityItem[];
  isLoading: boolean;
  errorMsg: string | null;
  onClose: () => void;
}) {
  return (
    <ModalFrame title={title} subtitle={subtitle} onClose={onClose}>
      <div className="space-y-5">
        {isLoading ? (
          <div className="py-8 text-center text-sm text-slate-500">
            Loading verification history…
          </div>
        ) : errorMsg ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            {errorMsg}
          </div>
        ) : (
          <>
            {hostel ? (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <div>
                  <dt className="text-slate-500">Database Identity</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {hostel.databaseName} ({hostel.neonProjectId})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Endpoint Host</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-slate-900 break-all">
                    {hostel.endpointHost ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Status &amp; Schema</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <DatabaseStatusBadge status={hostel.healthStatus} />
                    <span className="text-slate-700">
                      {hostel.schemaCompatibility}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Encryption Key Version</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {hostel.keyVersion ?? '—'} (AES-256-GCM)
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Last Successful Check</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {hostel.lastSuccessfulCheckAt
                      ? new Date(hostel.lastSuccessfulCheckAt).toLocaleString()
                      : 'Never'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Last Failed Check / Category</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {hostel.lastFailedCheckAt
                      ? `${new Date(hostel.lastFailedCheckAt).toLocaleString()} (${hostel.lastErrorCategory ?? 'ERROR'})`
                      : 'None'}
                  </dd>
                </div>
              </dl>
            ) : null}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Connection Health Checks
              </h3>
              {healthHistory.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No connection checks recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                  {healthHistory.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <DatabaseStatusBadge status={item.status} />
                        <span className="text-slate-700">
                          {item.schemaStatus ?? '—'}
                        </span>
                        {item.errorCategory ? (
                          <span className="text-red-700 font-medium">
                            {item.errorCategory}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-slate-500 tabular-nums">
                        {item.latencyMs !== null ? `${item.latencyMs} ms · ` : ''}
                        {new Date(item.checkedAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Audit Events
              </h3>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No audit events recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {log.action}
                        </span>
                        <span className="text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </ModalFrame>
  );
}
