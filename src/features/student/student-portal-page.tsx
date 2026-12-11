import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  BedDouble,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  Pencil,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { PortalShell } from '@/components/layout/portal-shell';
import type { AuthenticatedSessionInfo } from '@/lib/auth-api';
import {
  createStudentPortalApi,
  type StudentPortalSnapshotDto,
} from '@/lib/admissions-api';
import { formatPaise } from '@/lib/hostel-billing-api';
import { getPortalConfig, resolvePortalPaths } from '@/lib/portals';

interface PortalPageProps {
  session: AuthenticatedSessionInfo;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
  onRefreshSession?: () => Promise<void>;
}

export function resolveStudentModuleFromPath(
  pathname: string,
  workspaceBasePath: string,
  validModuleIds: readonly string[]
): string {
  const normalizedBase = workspaceBasePath.replace(/\/+$/, '');
  const normalizedPath = pathname.replace(/\/+$/, '');
  if (!normalizedPath.startsWith(normalizedBase)) {
    return validModuleIds[0] ?? 'overview';
  }
  const suffix = normalizedPath.slice(normalizedBase.length).replace(/^\/+/, '');
  if (!suffix) {
    return validModuleIds[0] ?? 'overview';
  }
  const segment = suffix.split('/')[0] ?? '';
  return validModuleIds.includes(segment)
    ? segment
    : (validModuleIds[0] ?? 'overview');
}

/**
 * Student Portal protected workspace (/student or /hostel/:hostelSlug/student).
 * Backed by tenant-isolated /student/portal API supporting both:
 * 1) Approved — Awaiting Bed Allocation (no fake rooms or fake invoices)
 * 2) Active Resident (building/floor/room/bed, fee plan, invoices, payments, notices)
 */
export function StudentPortalPage({
  session,
  onLogout,
  isLoggingOut,
  onRefreshSession,
}: PortalPageProps) {
  const portal = getPortalConfig('student');
  const { hostelSlug } = useParams<{ hostelSlug?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const resolvedSlug = hostelSlug ?? session.tenant?.tenantSlug;
  const workspaceBasePath = useMemo(
    () => resolvePortalPaths('student', hostelSlug).workspacePath,
    [hostelSlug]
  );
  const studentApi = useMemo(
    () => createStudentPortalApi(resolvedSlug, session.csrfToken),
    [resolvedSlug, session.csrfToken]
  );

  const validModuleIds = useMemo(
    () => portal.plannedModules.map((m) => m.id),
    [portal.plannedModules]
  );
  const activeModuleId = resolveStudentModuleFromPath(
    location.pathname,
    workspaceBasePath,
    validModuleIds
  );
  const handleSelectModule = useCallback(
    (moduleId: string) => {
      const targetPath =
        moduleId === 'overview'
          ? workspaceBasePath
          : `${workspaceBasePath}/${encodeURIComponent(moduleId)}`;
      if (location.pathname !== targetPath) {
        navigate(targetPath);
      }
    },
    [location.pathname, navigate, workspaceBasePath]
  );
  const [snapshot, setSnapshot] = useState<StudentPortalSnapshotDto | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await studentApi.getPortalSnapshot();
      setSnapshot(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load your student portal profile.'
      );
    } finally {
      setLoading(false);
    }
  }, [studentApi]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const profile = snapshot?.profile ?? null;
  const isAwaitingBed =
    profile?.residencyStatus === 'APPLICANT' && !snapshot?.accommodation;

  return (
    <PortalShell
      portal={portal}
      activeModuleId={activeModuleId}
      onSelectModule={handleSelectModule}
      session={session}
      onLogout={onLogout}
      isLoggingOut={isLoggingOut}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {snapshot?.hostel?.hostelName ?? 'Student Portal'}
            </h2>
            {profile && (
              <p className="text-xs text-slate-500">
                {profile.fullName} · Student Code:{' '}
                <strong className="font-mono">{profile.studentCode}</strong>
                {profile.applicationRef
                  ? ` · App Ref: ${profile.applicationRef}`
                  : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSnapshot()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {loading && !snapshot ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading your student records...
          </div>
        ) : (
          <>
            {/* Status Banner: Approved — Awaiting Bed vs Active Resident */}
            {profile && (
              <div
                className={`rounded-2xl border p-4 ${
                  isAwaitingBed
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-emerald-200 bg-emerald-50'
                }`}
              >
                <div className="flex items-start gap-3">
                  {isAwaitingBed ? (
                    <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                  )}
                  <div>
                    <p
                      className={`text-sm font-bold ${
                        isAwaitingBed ? 'text-amber-950' : 'text-emerald-950'
                      }`}
                    >
                      {isAwaitingBed
                        ? 'Admission Approved — Awaiting Bed Allocation'
                        : `Active Hostel Resident · ${snapshot?.accommodation?.buildingName ?? 'Hostel'} · Room ${snapshot?.accommodation?.roomNumber ?? '-'}`}
                    </p>
                    <p
                      className={`mt-1 text-xs ${
                        isAwaitingBed ? 'text-amber-800' : 'text-emerald-800'
                      }`}
                    >
                      {isAwaitingBed
                        ? 'Your admission is approved and your Student Portal account is active. Your room, bed assignment, and first fee invoice will appear here once confirmed by Hostel Administration.'
                        : `Bed ${snapshot?.accommodation?.bedCode ?? '-'} assigned effective ${snapshot?.accommodation?.effectiveFrom ?? profile.checkInDate ?? ''}.`}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Overview Module */}
            {activeModuleId === 'overview' && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <UserCheck className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-sm font-semibold">Student Profile</h3>
                  </div>
                  {profile ? (
                    <dl className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <dt className="text-slate-500">Email</dt>
                        <dd className="font-medium text-slate-900">
                          {profile.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Phone</dt>
                        <dd className="font-medium text-slate-900">
                          {profile.phone ?? '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Residency Status</dt>
                        <dd className="font-semibold text-slate-900">
                          {isAwaitingBed
                            ? 'Approved — Awaiting Bed'
                            : profile.residencyStatus}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Hostel Support</dt>
                        <dd className="font-medium text-slate-900">
                          {snapshot?.hostel?.supportPhone ??
                            snapshot?.hostel?.supportEmail ??
                            'Contact Warden'}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <BedDouble className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-sm font-semibold">
                      Accommodation &amp; Fee Summary
                    </h3>
                  </div>
                  {snapshot?.accommodation ? (
                    <div className="mt-3 space-y-2 text-xs">
                      <p className="text-sm font-bold text-slate-900">
                        {snapshot.accommodation.buildingName ?? 'Hostel'} ·{' '}
                        {snapshot.accommodation.floorLabel ?? 'Ground'} · Room{' '}
                        {snapshot.accommodation.roomNumber} · Bed{' '}
                        {snapshot.accommodation.bedCode}
                      </p>
                      <p className="text-slate-600">
                        Room Type: {snapshot.accommodation.roomType ?? '-'} ·{' '}
                        {snapshot.accommodation.occupancyPolicy === 'CO_LIVING'
                          ? 'Co-Living'
                          : 'Single-Gender'}
                      </p>
                      {snapshot.activeFeePlan && (
                        <p className="pt-1 font-semibold text-emerald-800">
                          Active Plan: {snapshot.activeFeePlan.billingCycle} ·{' '}
                          {formatPaise(
                            snapshot.activeFeePlan.standardAmountPaise,
                            snapshot.activeFeePlan.currency
                          )}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">
                      No room or bed has been assigned yet. Billing begins only when your bed allocation is confirmed.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Room & Bed Module */}
            {activeModuleId === 'room' && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">
                  Room &amp; Bed Assignment
                </h3>
                {snapshot?.accommodation ? (
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-slate-500">Building</span>
                      <p className="font-semibold text-slate-900">
                        {snapshot.accommodation.buildingName ?? '-'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Floor</span>
                      <p className="font-semibold text-slate-900">
                        {snapshot.accommodation.floorLabel ?? 'Ground'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Room</span>
                      <p className="font-semibold text-slate-900">
                        Room {snapshot.accommodation.roomNumber} (
                        {snapshot.accommodation.roomType})
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Bed Code</span>
                      <p className="font-mono font-semibold text-slate-900">
                        {snapshot.accommodation.bedCode}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Effective From</span>
                      <p className="font-semibold text-slate-900">
                        {snapshot.accommodation.effectiveFrom}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    Your admission is approved and awaiting bed allocation by the Hostel Admin.
                  </p>
                )}
              </div>
            )}

            {/* Fees & Invoices Module */}
            {activeModuleId === 'fees' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <CreditCard className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-sm font-semibold">
                      Invoices ({snapshot?.invoices.length ?? 0})
                    </h3>
                  </div>
                  {!snapshot || snapshot.invoices.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">
                      No invoices have been generated yet. Invoices start after your bed allocation is confirmed.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {snapshot.invoices.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-900">
                              {inv.invoiceNumber ?? inv.id} ·{' '}
                              {inv.billingPeriodLabel}
                            </p>
                            <p className="text-slate-500">Due: {inv.dueDate}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold text-slate-900">
                              {formatPaise(inv.amountDuePaise, inv.currency)}
                            </p>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {inv.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {snapshot && snapshot.payments.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Payments History ({snapshot.payments.length})
                    </h3>
                    <div className="mt-3 space-y-2">
                      {snapshot.payments.map((pay) => (
                        <div
                          key={pay.id}
                          className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
                        >
                          <span>
                            {pay.paymentMethod} · Ref{' '}
                            {pay.referenceCode ?? 'Recorded'}
                          </span>
                          <span className="font-semibold text-emerald-700">
                            {formatPaise(pay.amountPaise, pay.currency)} (
                            {pay.status})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Notices Module */}
            {(activeModuleId === 'notices' ||
              activeModuleId === 'complaints' ||
              activeModuleId === 'overview') && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2 text-slate-900">
                  <Bell className="h-4 w-4 text-emerald-700" />
                  <h3 className="text-sm font-semibold">
                    Official Hostel Notices ({snapshot?.notices.length ?? 0})
                  </h3>
                </div>
                {!snapshot || snapshot.notices.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    No published notices at this time.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {snapshot.notices.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <p className="font-semibold text-slate-900">
                          {n.title}
                        </p>
                        <p className="mt-1 text-slate-700">{n.body}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          Published{' '}
                          {new Date(
                            n.publishedAt ?? n.createdAt
                          ).toLocaleDateString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Profile Module */}
            {activeModuleId === 'profile' && profile && (
              <div className="space-y-4">
                {profileNotice && (
                  <div
                    className={`rounded-xl border px-4 py-3 text-sm ${
                      profileNotice.kind === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {profileNotice.text}
                  </div>
                )}

                {/* Personal Profile Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900">
                      <UserCheck className="h-4 w-4 text-emerald-700" />
                      <h3 className="text-sm font-semibold">
                        Personal Profile
                      </h3>
                    </div>
                    {!editingName && (
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(profile.fullName);
                          setEditingName(true);
                          setProfileNotice(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Profile
                      </button>
                    )}
                  </div>

                  {editingName && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = nameDraft.trim().replace(/\s+/g, ' ');
                        if (trimmed.length < 2 || trimmed.length > 160) {
                          setProfileNotice({
                            kind: 'error',
                            text: 'Full name must be between 2 and 160 characters.',
                          });
                          return;
                        }
                        setSavingName(true);
                        setProfileNotice(null);
                        void studentApi
                          .updateProfileName(trimmed)
                          .then(async () => {
                            await Promise.all([
                              loadSnapshot(),
                              onRefreshSession?.(),
                            ]);
                            setEditingName(false);
                            setProfileNotice({
                              kind: 'success',
                              text: 'Your profile name has been updated. Original admission records remain preserved.',
                            });
                          })
                          .catch((err) => {
                            setProfileNotice({
                              kind: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to update profile name.',
                            });
                          })
                          .finally(() => setSavingName(false));
                      }}
                      className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5"
                    >
                      <div>
                        <label
                          htmlFor="student-profile-fullname"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Full Name
                        </label>
                        <input
                          id="student-profile-fullname"
                          type="text"
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          maxLength={160}
                          required
                          disabled={savingName}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                        <p className="mt-1 text-[11px] text-slate-500">
                          Only your display name is editable. Submitted admission
                          details remain unchanged.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={savingName}
                          className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {savingName ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          disabled={savingName}
                          onClick={() => {
                            setEditingName(false);
                            setProfileNotice(null);
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <dt className="text-slate-500">Full Name</dt>
                      <dd className="mt-0.5 font-semibold text-slate-900">
                        {profile.fullName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Student Code</dt>
                      <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                        {profile.studentCode}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Date of Birth</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {profile.dateOfBirth ?? '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Gender</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {profile.gender ?? '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Mobile Number</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {profile.phone ?? '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Email Address</dt>
                      <dd className="mt-0.5 break-all font-medium text-slate-900">
                        {profile.email}
                      </dd>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <dt className="text-slate-500">Residential Address</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {profile.residentialAddress ?? '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">
                        Admission Application Reference
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                        {profile.applicationRef ?? '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">
                        Admission / Residency Status
                      </dt>
                      <dd className="mt-0.5 font-semibold text-slate-900">
                        {profile.applicationStatus
                          ? `${profile.applicationStatus} · `
                          : ''}
                        {isAwaitingBed
                          ? 'Approved — Awaiting Bed'
                          : profile.residencyStatus}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Accommodation Summary */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <BedDouble className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-sm font-semibold">
                      Accommodation Summary
                    </h3>
                  </div>
                  {snapshot?.accommodation ? (
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-5">
                      <div>
                        <dt className="text-slate-500">Building</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {snapshot.accommodation.buildingName ?? '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Floor</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {snapshot.accommodation.floorLabel ?? 'Ground'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Room</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {snapshot.accommodation.roomNumber ?? '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Bed Allocation</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                          {snapshot.accommodation.bedCode ?? '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Effective Date</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {snapshot.accommodation.effectiveFrom}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">
                      No bed allocation recorded yet.
                    </p>
                  )}
                </div>

                {/* Original Submitted Admission Details (Read-Only) */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900">
                      <FileText className="h-4 w-4 text-emerald-700" />
                      <h3 className="text-sm font-semibold">
                        Admission Details
                      </h3>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      Original Submission · Read-only
                    </span>
                  </div>
                  {snapshot?.admission ? (
                    <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <dt className="text-slate-500">Application Reference</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                          {snapshot.admission.applicationRef}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Submitted Name</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {snapshot.admission.fullName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Date of Birth</dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          {snapshot.admission.dateOfBirth ?? '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Gender</dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          {snapshot.admission.gender ?? '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Mobile Number</dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          {snapshot.admission.mobile}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Email</dt>
                        <dd className="mt-0.5 break-all font-medium text-slate-900">
                          {snapshot.admission.email}
                        </dd>
                      </div>
                      <div className="sm:col-span-2 lg:col-span-3">
                        <dt className="text-slate-500">Residential Address</dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          {snapshot.admission.residentialAddress ?? '-'}
                        </dd>
                      </div>
                      {snapshot.admission.campaignNameSnapshot && (
                        <div>
                          <dt className="text-slate-500">Source Campaign</dt>
                          <dd className="mt-0.5 font-medium text-slate-900">
                            {snapshot.admission.campaignNameSnapshot}
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-slate-500">Submission Date</dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          {new Date(
                            snapshot.admission.submittedAt
                          ).toLocaleDateString()}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">
                          Current Admission Status
                        </dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {snapshot.admission.status}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">
                      Original admission submission details are unavailable.
                    </p>
                  )}
                </div>

                {/* My Documents */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <FileText className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-sm font-semibold">
                      My Documents ({snapshot?.documents?.length ?? 0})
                    </h3>
                  </div>
                  {!snapshot?.documents || snapshot.documents.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      No uploaded admission documents found.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {snapshot.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-900">
                              {doc.documentType} · {doc.fileName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB
                              · Uploaded{' '}
                              {new Date(doc.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <a
                            href={studentApi.getDocumentUrl(doc.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open / Preview
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </PortalShell>
  );
}
