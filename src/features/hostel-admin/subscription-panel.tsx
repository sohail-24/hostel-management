import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Building2,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatPaise } from '@/lib/hostel-billing-api';
import {
  DEFAULT_FEATURE_CATALOG,
  FEATURE_CATEGORY_ORDER,
  type createHostelAdminSubscriptionApi,
  type TenantSubscriptionOverviewDto,
} from '@/lib/subscription-api';

interface SubscriptionPanelProps {
  api: ReturnType<typeof createHostelAdminSubscriptionApi>;
  data: TenantSubscriptionOverviewDto | null;
  onChanged: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

function ratioPct(used: number, max: number): number {
  if (max <= 0) return 100;
  return Math.min(100, Math.round((used / max) * 100));
}

export function HostelAdminSubscriptionPanel({
  api,
  data,
  onChanged,
  onError,
  onSuccess,
}: SubscriptionPanelProps) {
  const [busy, setBusy] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [requestNotes, setRequestNotes] = useState('');

  if (!data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Loading hostel subscription & entitlement details...
      </div>
    );
  }

  const sub = data.subscription;
  const usage = data.usage;
  const maxBuildings = sub?.maxBuildings ?? 0;
  const maxStudents = sub?.maxStudents ?? 0;
  const bPct = ratioPct(usage.buildingsCount, maxBuildings);
  const sPct = ratioPct(usage.activeStudentAccountsCount, maxStudents);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    const targetPlanId = selectedPlanId || data.availablePlans[0]?.id;
    if (!targetPlanId) {
      onError('Select an available plan to request.');
      return;
    }
    setBusy(true);
    try {
      await api.submitUpgradeRequest({
        requestedPlanId: targetPlanId,
        requestNotes: requestNotes.trim() || undefined,
      });
      setRequestNotes('');
      await onChanged();
      onSuccess(
        'Subscription upgrade request submitted to Super Master for review and activation.'
      );
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Could not submit upgrade request.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setBusy(true);
    try {
      await api.cancelUpgradeRequest(requestId);
      await onChanged();
      onSuccess('Subscription request cancelled.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not cancel request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Hostel Subscription, Usage & Entitlements
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          View your active platform plan, real-time building & student account usage, enabled features, and request plan upgrades from Super Master.
        </p>
      </div>

      {/* Warning Banners for Grace / Expiry / Approaching Limits */}
      {sub?.effectiveLifecycle === 'GRACE_PERIOD' ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-900">
          <Clock className="h-4 w-4 mt-0.5 shrink-0 text-amber-700" />
          <div>
            <strong>Grace Period Active:</strong> Your subscription expired on{' '}
            {sub.currentPeriodEnd?.slice(0, 10)}. Existing student access, rooms, attendance, invoices, and payments remain operational until{' '}
            <strong>{sub.graceUntil?.slice(0, 10)}</strong>, but adding new buildings or activating new student accounts is locked until renewal.
          </div>
        </div>
      ) : null}

      {sub &&
      (sub.effectiveLifecycle === 'RESTRICTED' ||
        sub.effectiveLifecycle === 'SUSPENDED' ||
        !sub.hasSubscription) ? (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 flex items-start gap-3 text-xs text-rose-900">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-rose-700" />
          <div>
            <strong>Subscription Action Required:</strong> Status is{' '}
            <code>{sub.effectiveLifecycle}</code>. Submit an upgrade or renewal request below so Super Master can verify payment and restore full capacity.
          </div>
        </div>
      ) : null}

      {sub?.renewalReminderDue && sub.effectiveLifecycle === 'ACTIVE' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900">
          <strong>Renewal Reminder:</strong> Your subscription renews/expires in{' '}
          {sub.daysUntilExpiry} day(s) ({sub.currentPeriodEnd?.slice(0, 10)}).
        </div>
      ) : null}

      {/* Current Plan & Usage Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Current Plan
            </h2>
            <Badge
              className={
                sub?.effectiveLifecycle === 'ACTIVE'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }
            >
              {sub?.hasSubscription ? sub.effectiveLifecycle : 'NO PLAN'}
            </Badge>
          </div>
          {sub?.hasSubscription ? (
            <div className="space-y-1.5 text-xs text-slate-600">
              <p className="text-lg font-bold text-slate-900">
                {sub.planName}{' '}
                <span className="text-xs font-medium text-indigo-700">
                  v{sub.planVersionNumber}
                </span>
              </p>
              <p>
                Agreed Price:{' '}
                <strong>{formatPaise(sub.agreedPricePaise, sub.currency)}</strong>
              </p>
              <p>Start: {sub.currentPeriodStart?.slice(0, 10) ?? '—'}</p>
              <p>Expiry: {sub.currentPeriodEnd?.slice(0, 10) ?? '—'}</p>
              <p>Grace Period: {sub.gracePeriodDays} day(s)</p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              No active plan assigned yet. Submit a plan request below.
            </p>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900">
            Entitlement Capacity Usage
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Building2 className="h-4 w-4 text-indigo-600" />
                  Buildings Used
                </span>
                <span className="font-bold text-slate-900">
                  {usage.buildingsCount} / {maxBuildings}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={
                    bPct >= 100
                      ? 'h-full bg-rose-600'
                      : bPct >= 80
                        ? 'h-full bg-amber-500'
                        : 'h-full bg-indigo-600'
                  }
                  style={{ width: `${bPct}%` }}
                />
              </div>
              {usage.buildingsCount > maxBuildings && maxBuildings > 0 ? (
                <p className="text-[11px] text-rose-700">
                  Over downgraded building limit. Existing buildings are preserved; adding new buildings is blocked until within limit.
                </p>
              ) : null}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-indigo-600" />
                  Active Student Accounts
                </span>
                <span className="font-bold text-slate-900">
                  {usage.activeStudentAccountsCount} / {maxStudents}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={
                    sPct >= 100
                      ? 'h-full bg-rose-600'
                      : sPct >= 85
                        ? 'h-full bg-amber-500'
                        : 'h-full bg-emerald-600'
                  }
                  style={{ width: `${sPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Checked-out with active login: {usage.checkedOutWithActiveAccountCount} · Pending unactivated applicants: {usage.pendingApplicantAccountsCount}
              </p>
            </div>
          </div>

          {/* Safe Platform Integration Status (Read-Only) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-slate-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Platform-Managed Integrations (Configured by Super Master):
            </span>
            <div className="flex flex-wrap gap-2">
              <Badge className="border-slate-200 bg-white text-slate-700">
                Razorpay:{' '}
                {data.integrationStatus?.razorpay?.configured
                  ? `${data.integrationStatus.razorpay.activeMode} (${data.integrationStatus.razorpay.status})`
                  : 'Not Configured'}
              </Badge>
              <Badge className="border-slate-200 bg-white text-slate-700">
                Resend:{' '}
                {data.integrationStatus?.resend?.configured
                  ? data.integrationStatus.resend.status
                  : 'Not Configured'}
              </Badge>
            </div>
          </div>
        </section>
      </div>

      {/* Feature Entitlement Matrix with Hybrid Capability Levels */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Plan Feature Availability & Capability Levels
          </h2>
          {sub?.featureLevels && Object.keys(sub.featureLevels).length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(sub.featureLevels).map(([key, level]) => (
                <Badge
                  key={key}
                  className="border-indigo-200 bg-indigo-50 text-indigo-800 text-[11px]"
                >
                  {key.replace(/_/g, ' ')}: {level}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {FEATURE_CATEGORY_ORDER.map((category) => {
            const catalog = data.featureCatalog ?? DEFAULT_FEATURE_CATALOG;
            const items = catalog.filter(
              (item) => item.category === category && !item.isFutureModule
            );
            if (items.length === 0) return null;
            return (
              <div
                key={category}
                className="rounded-lg border border-slate-200 p-3.5 space-y-2"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {category}
                </p>
                <div className="space-y-1.5 text-xs">
                  {items.map((feat) => {
                    const enabled = Boolean(sub?.features?.[feat.key]);
                    const level =
                      enabled && feat.supportsLevels
                        ? (sub?.featureLevels?.[feat.key] ??
                          feat.defaultLevel ??
                          'BASIC')
                        : null;
                    return (
                      <div
                        key={feat.key}
                        className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0"
                      >
                        <span
                          className={
                            enabled
                              ? 'font-medium text-slate-800'
                              : 'text-slate-400'
                          }
                        >
                          {feat.label}
                        </span>
                        {enabled ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {level ? `Enabled (${level})` : 'Enabled'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400 shrink-0">
                            <Lock className="h-3.5 w-3.5" />
                            Upgrade Required
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Available Plans & Upgrade Request Form */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <ArrowUpCircle className="h-4 w-4 text-indigo-600" />
            Available Plans & Request Upgrade
          </h2>
          <div className="space-y-2">
            {data.availablePlans
              .filter((p) => p.acceptUpgradeRequests !== false)
              .map((plan) => (
                <label
                  key={plan.id}
                  className="block cursor-pointer rounded-lg border border-slate-200 p-3 hover:border-indigo-300"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <input
                        type="radio"
                        name="upgrade-plan"
                        checked={
                          (selectedPlanId || data.availablePlans[0]?.id) ===
                          plan.id
                        }
                        onChange={() => setSelectedPlanId(plan.id)}
                        className="mt-1"
                      />
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {plan.name}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            ({plan.code} v{plan.currentVersionNumber})
                          </span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {plan.maxBuildings} building(s) · {plan.maxStudents}{' '}
                          active students · {plan.defaultGracePeriodDays}d grace
                        </p>
                        {plan.featureLevels &&
                        Object.keys(plan.featureLevels).length > 0 ? (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {Object.entries(plan.featureLevels).map(
                              ([k, lvl]) => (
                                <Badge
                                  key={k}
                                  className="border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px]"
                                >
                                  {k.replace(/_/g, ' ')}: {lvl}
                                </Badge>
                              )
                            )}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <p className="font-bold text-indigo-700">
                        {formatPaise(plan.pricePaise, plan.currency)}
                      </p>
                      <p className="text-slate-500">
                        / {plan.durationValue} {plan.durationUnit}
                      </p>
                    </div>
                  </div>
                </label>
              ))}
          </div>

          <form onSubmit={(e) => void handleSubmitRequest(e)} className="space-y-3">
            <textarea
              rows={2}
              placeholder="Optional notes for Super Master (e.g. expanding Block B next month)..."
              className="block w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900"
              value={requestNotes}
              onChange={(e) => setRequestNotes(e.target.value)}
            />
            <Button type="submit" disabled={busy} fullWidth>
              Submit Plan Request to Super Master
            </Button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Upgrade Request History ({data.requests.length})
          </h2>
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
            {data.requests.length === 0 ? (
              <p className="py-4 text-slate-500">
                No subscription requests submitted yet.
              </p>
            ) : (
              data.requests.map((req) => (
                <div key={req.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {req.requestType}: {req.requestedPlanName} v
                      {req.requestedVersionNumber}
                    </span>
                    <Badge className="border-slate-200 bg-slate-50 text-slate-800">
                      {req.status}
                    </Badge>
                  </div>
                  <p className="text-slate-600">
                    Price:{' '}
                    {formatPaise(
                      req.confirmedPricePaise ?? req.proposedPricePaise,
                      req.currency
                    )}{' '}
                    · Duration: {req.durationValue} {req.durationUnit}
                  </p>
                  {req.rejectionReason ? (
                    <p className="text-rose-700">
                      Rejection / Note: {req.rejectionReason}
                    </p>
                  ) : null}
                  {req.status === 'PENDING' || req.status === 'APPROVED' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleCancelRequest(req.id)}
                    >
                      Cancel Request
                    </Button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
