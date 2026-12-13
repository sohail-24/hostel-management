import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Crown,
  IndianRupee,
  Layers,
  Lock,
  Mail,
  MessageSquare,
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

function getCategoryStyle(category: string): {
  icon: typeof Building2;
  gradient: string;
  badgeBg: string;
} {
  const lower = category.toLowerCase();
  if (lower.includes('operation')) {
    return {
      icon: Building2,
      gradient: 'from-indigo-500 to-purple-600',
      badgeBg: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    };
  }
  if (lower.includes('daily')) {
    return {
      icon: ClipboardList,
      gradient: 'from-blue-500 to-cyan-600',
      badgeBg: 'border-blue-200 bg-blue-50 text-blue-800',
    };
  }
  if (lower.includes('finance')) {
    return {
      icon: IndianRupee,
      gradient: 'from-emerald-500 to-green-600',
      badgeBg: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    };
  }
  if (lower.includes('comm')) {
    return {
      icon: MessageSquare,
      gradient: 'from-amber-500 to-orange-600',
      badgeBg: 'border-amber-200 bg-amber-50 text-amber-800',
    };
  }
  return {
    icon: Layers,
    gradient: 'from-slate-600 to-slate-800',
    badgeBg: 'border-slate-200 bg-slate-50 text-slate-800',
  };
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
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-xs">
        Loading hostel subscription &amp; entitlement details...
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

  const razorpayConfigured = Boolean(data.integrationStatus?.razorpay?.configured);
  const resendConfigured = Boolean(data.integrationStatus?.resend?.configured);

  return (
    <div className="space-y-6 min-w-0">
      {/* SECTION A — Page Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white shadow-sm">
              <Crown className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Hostel Subscription, Usage &amp; Entitlements
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-600">
                View your active platform plan, real-time building &amp; student
                account usage, enabled features, and request plan upgrades from
                Super Master.
              </p>
            </div>
          </div>
          <Badge
            className={`self-start sm:self-center shrink-0 px-3 py-1 text-xs font-semibold ${
              sub?.effectiveLifecycle === 'ACTIVE'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : sub?.effectiveLifecycle === 'GRACE_PERIOD'
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {sub?.hasSubscription ? sub.effectiveLifecycle : 'NO PLAN'}
          </Badge>
        </div>
      </div>

      {/* Warning Banners for Grace / Expiry / Approaching Limits */}
      {sub?.effectiveLifecycle === 'GRACE_PERIOD' ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-xs sm:text-sm text-amber-900 shadow-xs">
          <Clock className="h-5 w-5 mt-0.5 shrink-0 text-amber-700" />
          <div>
            <strong>Grace Period Active:</strong> Your subscription expired on{' '}
            {sub.currentPeriodEnd?.slice(0, 10)}. Existing student access, rooms,
            attendance, invoices, and payments remain operational until{' '}
            <strong>{sub.graceUntil?.slice(0, 10)}</strong>, but adding new
            buildings or activating new student accounts is locked until renewal.
          </div>
        </div>
      ) : null}

      {sub &&
      (sub.effectiveLifecycle === 'RESTRICTED' ||
        sub.effectiveLifecycle === 'SUSPENDED' ||
        !sub.hasSubscription) ? (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 flex items-start gap-3 text-xs sm:text-sm text-rose-900 shadow-xs">
          <AlertTriangle className="h-5 w-5 mt-0.5 shrink-0 text-rose-700" />
          <div>
            <strong>Subscription Action Required:</strong> Status is{' '}
            <code>{sub.effectiveLifecycle}</code>. Submit an upgrade or renewal
            request below so Super Master can verify payment and restore full
            capacity.
          </div>
        </div>
      ) : null}

      {sub?.renewalReminderDue && sub.effectiveLifecycle === 'ACTIVE' ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs sm:text-sm text-amber-900 shadow-xs">
          <strong>Renewal Reminder:</strong> Your subscription renews/expires in{' '}
          {sub.daysUntilExpiry} day(s) ({sub.currentPeriodEnd?.slice(0, 10)}).
        </div>
      ) : null}

      {/* SECTION B & C — Current Subscription Card & Entitlement Capacity Usage */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* SECTION B — Current Subscription Card */}
        <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-purple-50/50 p-5 shadow-xs flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm">
                <Crown className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
                  Current Plan
                </span>
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {sub?.hasSubscription ? sub.planName : 'No Active Plan'}
                </h2>
              </div>
            </div>
            <Badge
              className={`shrink-0 ${
                sub?.effectiveLifecycle === 'ACTIVE'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {sub?.hasSubscription ? sub.effectiveLifecycle : 'NO PLAN'}
            </Badge>
          </div>

          {sub?.hasSubscription ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-indigo-100 bg-white/90 px-4 py-3">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">
                    Agreed Subscription Price
                  </span>
                  <p className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {formatPaise(sub.agreedPricePaise, sub.currency)}
                  </p>
                </div>
                <Badge className="border-indigo-200 bg-indigo-50 text-indigo-700">
                  v{sub.planVersionNumber}
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 text-xs">
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-2.5">
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <CalendarDays className="h-3.5 w-3.5 text-indigo-500" />
                    Start Date
                  </span>
                  <p className="mt-1 font-semibold text-slate-900">
                    {sub.currentPeriodStart?.slice(0, 10) ?? '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-2.5">
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <CalendarDays className="h-3.5 w-3.5 text-purple-500" />
                    Expiry Date
                  </span>
                  <p className="mt-1 font-semibold text-slate-900">
                    {sub.currentPeriodEnd?.slice(0, 10) ?? '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-2.5">
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Clock className="h-3.5 w-3.5 text-amber-500" />
                    Grace Period
                  </span>
                  <p className="mt-1 font-semibold text-slate-900">
                    {sub.gracePeriodDays} day(s)
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-4 text-xs sm:text-sm text-slate-600">
              No active plan assigned yet. Submit a plan request below.
            </p>
          )}
        </section>

        {/* SECTION C & D — Entitlement Capacity Usage + Platform-Managed Integrations */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-5 lg:col-span-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Entitlement Capacity Usage
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Live hostel building and student account usage against your active
              plan limits.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Buildings Used */}
            <div className="rounded-2xl border border-purple-200 bg-purple-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500 to-indigo-600 text-white shadow-sm">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-purple-950">
                      Buildings Used
                    </span>
                    <span className="text-[11px] text-purple-700">
                      {bPct}% of capacity
                    </span>
                  </div>
                </div>
                <span className="text-xl font-bold text-slate-900 tabular-nums shrink-0">
                  {usage.buildingsCount}{' '}
                  <span className="text-sm font-medium text-slate-500">
                    / {maxBuildings}
                  </span>
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-purple-200/70 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    bPct >= 100
                      ? 'bg-rose-600'
                      : bPct >= 80
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-purple-600 to-indigo-600'
                  }`}
                  style={{ width: `${bPct}%` }}
                />
              </div>

              {usage.buildingsCount > maxBuildings && maxBuildings > 0 ? (
                <p className="text-[11px] font-medium text-rose-700">
                  Over downgraded building limit. Existing buildings are
                  preserved; adding new buildings is blocked until within limit.
                </p>
              ) : (
                <p className="text-[11px] text-slate-600">
                  {Math.max(0, maxBuildings - usage.buildingsCount)} building
                  slot(s) remaining
                </p>
              )}
            </div>

            {/* Active Student Accounts */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-sm">
                    <Users className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-emerald-950">
                      Active Student Accounts
                    </span>
                    <span className="text-[11px] text-emerald-700">
                      {sPct}% of capacity
                    </span>
                  </div>
                </div>
                <span className="text-xl font-bold text-slate-900 tabular-nums shrink-0">
                  {usage.activeStudentAccountsCount}{' '}
                  <span className="text-sm font-medium text-slate-500">
                    / {maxStudents}
                  </span>
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-emerald-200/70 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    sPct >= 100
                      ? 'bg-rose-600'
                      : sPct >= 85
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-emerald-500 to-green-600'
                  }`}
                  style={{ width: `${sPct}%` }}
                />
              </div>

              <p className="text-[11px] text-slate-600 leading-relaxed">
                Checked-out with active login:{' '}
                <strong>{usage.checkedOutWithActiveAccountCount}</strong> ·
                Pending unactivated applicants:{' '}
                <strong>{usage.pendingApplicantAccountsCount}</strong>
              </p>
            </div>
          </div>

          {/* SECTION D — Platform-Managed Integrations (Read-Only) */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <ShieldCheck
                className="h-4 w-4 text-emerald-600 shrink-0"
                aria-hidden="true"
              />
              <span>
                Platform-Managed Integrations (Configured by Super Master)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs">
                    <CreditCard className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">Razorpay</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Online fee gateway
                    </p>
                  </div>
                </div>
                <Badge
                  className={`shrink-0 ${
                    razorpayConfigured
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {razorpayConfigured
                    ? `${data.integrationStatus?.razorpay?.activeMode} (${data.integrationStatus?.razorpay?.status})`
                    : 'Not Configured'}
                </Badge>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs">
                    <Mail className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">Resend</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Email alerts &amp; credentials
                    </p>
                  </div>
                </div>
                <Badge
                  className={`shrink-0 ${
                    resendConfigured
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {resendConfigured
                    ? data.integrationStatus?.resend?.status
                    : 'Not Configured'}
                </Badge>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* SECTION E — Plan Feature Availability & Capability Levels */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Plan Feature Availability &amp; Capability Levels
            </h2>
            <p className="text-xs text-slate-500">
              Features enabled under your current subscription plan and their
              capability tiers.
            </p>
          </div>
          {sub?.featureLevels && Object.keys(sub.featureLevels).length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(sub.featureLevels).map(([key, level]) => (
                <Badge
                  key={key}
                  className="border-indigo-200 bg-indigo-50 text-indigo-800 text-[11px] font-semibold"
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
            const catStyle = getCategoryStyle(category);
            const CatIcon = catStyle.icon;
            return (
              <div
                key={category}
                className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${catStyle.gradient} text-white shadow-xs`}
                  >
                    <CatIcon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {category}
                  </h3>
                </div>

                <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white px-3.5">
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
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <span
                          className={
                            enabled
                              ? 'font-semibold text-slate-800'
                              : 'text-slate-500'
                          }
                        >
                          {feat.label}
                        </span>
                        {enabled ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 shrink-0">
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-emerald-600"
                              aria-hidden="true"
                            />
                            {level ? `Enabled (${level})` : 'Enabled'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 shrink-0">
                            <Lock
                              className="h-3.5 w-3.5 text-amber-600"
                              aria-hidden="true"
                            />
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
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
              <ArrowUpCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Available Plans &amp; Request Upgrade
              </h2>
              <p className="text-xs text-slate-500">
                Select a plan below to submit an upgrade request to Super Master.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {data.availablePlans
              .filter((p) => p.acceptUpgradeRequests !== false)
              .map((plan) => {
                const selected =
                  (selectedPlanId || data.availablePlans[0]?.id) === plan.id;
                return (
                  <label
                    key={plan.id}
                    className={`block cursor-pointer rounded-xl border p-3.5 transition-colors ${
                      selected
                        ? 'border-indigo-400 bg-indigo-50/40'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="radio"
                          name="upgrade-plan"
                          checked={selected}
                          onChange={() => setSelectedPlanId(plan.id)}
                          className="mt-1 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900">
                            {plan.name}{' '}
                            <span className="text-xs font-normal text-slate-500">
                              ({plan.code} v{plan.currentVersionNumber})
                            </span>
                          </p>
                          <p className="text-xs text-slate-600">
                            {plan.maxBuildings} building(s) · {plan.maxStudents}{' '}
                            active students · {plan.defaultGracePeriodDays}d
                            grace
                          </p>
                          {plan.featureLevels &&
                          Object.keys(plan.featureLevels).length > 0 ? (
                            <div className="flex flex-wrap gap-1 mt-1.5">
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
                      <div className="text-right text-xs shrink-0">
                        <p className="font-bold text-indigo-700 tabular-nums">
                          {formatPaise(plan.pricePaise, plan.currency)}
                        </p>
                        <p className="text-slate-500">
                          / {plan.durationValue} {plan.durationUnit}
                        </p>
                      </div>
                    </div>
                  </label>
                );
              })}
          </div>

          <form
            onSubmit={(e) => void handleSubmitRequest(e)}
            className="space-y-3"
          >
            <textarea
              rows={2}
              placeholder="Optional notes for Super Master (e.g. expanding Block B next month)..."
              className="block w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900"
              value={requestNotes}
              onChange={(e) => setRequestNotes(e.target.value)}
            />
            <Button
              type="submit"
              disabled={busy}
              fullWidth
              className="min-h-[44px] rounded-xl font-semibold"
            >
              Submit Plan Request to Super Master
            </Button>
          </form>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-600 to-slate-800 text-white shadow-sm">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Upgrade Request History ({data.requests.length})
              </h2>
              <p className="text-xs text-slate-500">
                Track submitted upgrade or renewal requests.
              </p>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
            {data.requests.length === 0 ? (
              <p className="py-6 text-center text-slate-500">
                No subscription requests submitted yet.
              </p>
            ) : (
              data.requests.map((req) => (
                <div key={req.id} className="py-3 space-y-1.5">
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
                      className="min-h-[36px] rounded-lg"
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
