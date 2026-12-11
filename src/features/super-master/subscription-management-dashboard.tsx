import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  History,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatPaise, rupeesInputToPaise } from '@/lib/hostel-billing-api';
import {
  createSuperMasterSubscriptionApi,
  type DurationUnit,
  type PlanLifecycleStatus,
  type SuperMasterSubscriptionDashboardDto,
} from '@/lib/subscription-api';

export type SubscriptionDashboardTab =
  | 'overview'
  | 'plans'
  | 'subscriptions'
  | 'requests'
  | 'payments'
  | 'expiring'
  | 'history';

interface SubscriptionManagementDashboardProps {
  csrfToken: string;
  initialTab?: SubscriptionDashboardTab;
  preselectedPlanId?: string;
  initialBanner?: string | null;
  onNavigateCreatePlan: () => void;
  onNavigateViewPlan: (planId: string) => void;
  onNavigateEditPlan: (planId: string) => void;
}

export function SubscriptionManagementDashboard({
  csrfToken,
  initialTab = 'overview',
  preselectedPlanId,
  initialBanner,
  onNavigateCreatePlan,
  onNavigateViewPlan,
  onNavigateEditPlan,
}: SubscriptionManagementDashboardProps) {
  const api = useMemo(
    () => createSuperMasterSubscriptionApi(csrfToken),
    [csrfToken]
  );

  const [tab, setTab] = useState<SubscriptionDashboardTab>(initialTab);
  const [data, setData] = useState<SuperMasterSubscriptionDashboardDto | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(initialBanner ?? null);

  // Hostel Subscription Assignment form state
  const [asgHostelId, setAsgHostelId] = useState('');
  const [asgPlanId, setAsgPlanId] = useState(preselectedPlanId ?? '');
  const [asgAction, setAsgAction] = useState<
    'ASSIGNED' | 'RENEWED' | 'UPGRADED' | 'DOWNGRADED'
  >('ASSIGNED');
  const [asgDurVal, setAsgDurVal] = useState('1');
  const [asgDurUnit, setAsgDurUnit] = useState<DurationUnit>('MONTHS');
  const [asgCustomEnd, setAsgCustomEnd] = useState('');
  const [asgPriceRs, setAsgPriceRs] = useState('1499');
  const [asgGrace, setAsgGrace] = useState('7');
  const [asgPayRef, setAsgPayRef] = useState('');
  const [asgReason, setAsgReason] = useState('');

  // Inline request & suspension inputs
  const [reqConfirmPriceRs, setReqConfirmPriceRs] = useState<
    Record<string, string>
  >({});
  const [reqReasonInput, setReqReasonInput] = useState<Record<string, string>>(
    {}
  );
  const [reqPayRefInput, setReqPayRefInput] = useState<Record<string, string>>(
    {}
  );
  const [subActionReason, setSubActionReason] = useState<Record<string, string>>(
    {}
  );

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (preselectedPlanId) {
      setAsgPlanId(preselectedPlanId);
    }
  }, [preselectedPlanId]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getOverview();
      setData(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to load subscription management console.'
      );
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Pre-fill commercial terms when choosing a plan in assignment panel
  const activePlans = useMemo(
    () => (data?.plans ?? []).filter((p) => p.lifecycleStatus === 'ACTIVE'),
    [data]
  );

  const selectedAssignPlan = useMemo(
    () => activePlans.find((p) => p.id === (asgPlanId || activePlans[0]?.id)),
    [activePlans, asgPlanId]
  );

  useEffect(() => {
    if (!selectedAssignPlan) return;
    setAsgPriceRs(String(selectedAssignPlan.pricePaise / 100));
    setAsgDurVal(String(selectedAssignPlan.durationValue));
    setAsgDurUnit(selectedAssignPlan.durationUnit);
    setAsgGrace(String(selectedAssignPlan.defaultGracePeriodDays));
  }, [selectedAssignPlan?.id]);

  async function runAction(fn: () => Promise<void>, message: string) {
    setBusy(true);
    setErrorMsg(null);
    setOkMsg(null);
    try {
      await fn();
      await loadDashboard();
      setOkMsg(message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  const handleAssignSubscription = (e: FormEvent) => {
    e.preventDefault();
    const hostelId = asgHostelId || data?.hostels[0]?.hostelId;
    const planId = selectedAssignPlan?.id;
    const agreedPricePaise = rupeesInputToPaise(asgPriceRs);
    if (!hostelId || !planId || agreedPricePaise < 0) {
      setErrorMsg('Select a registered hostel, active plan, and valid price.');
      return;
    }
    if (agreedPricePaise > 0 && asgReason.trim().length < 3) {
      setErrorMsg(
        'Provide a verified payment confirmation reason before activating a paid subscription.'
      );
      return;
    }
    void runAction(async () => {
      await api.assignSubscription({
        hostelId,
        planId,
        actionType: asgAction,
        durationValue: Number(asgDurVal) || 1,
        durationUnit: asgDurUnit,
        customEndDate:
          asgDurUnit === 'CUSTOM' && asgCustomEnd
            ? new Date(asgCustomEnd).toISOString()
            : null,
        agreedPricePaise,
        gracePeriodDays: Number(asgGrace) || 7,
        paymentReference: asgPayRef || undefined,
        verificationReason: asgReason,
      });
      setAsgPayRef('');
      setAsgReason('');
    }, `Subscription ${asgAction.toLowerCase()} and activated cleanly.`);
  };

  const TABS: Array<{ id: SubscriptionDashboardTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'plans', label: `Plans (${data?.plans.length ?? 0})` },
    {
      id: 'subscriptions',
      label: `Hostel Subscriptions (${data?.subscriptions.length ?? 0})`,
    },
    {
      id: 'requests',
      label: `Upgrade Requests (${data?.metrics.pendingUpgradeRequests ?? 0})`,
    },
    {
      id: 'payments',
      label: `Subscription Payments (${data?.payments.length ?? 0})`,
    },
    {
      id: 'expiring',
      label: `Expiring & Grace (${
        (data?.metrics.expiringSubscriptionsCount ?? 0) +
        (data?.metrics.expiredOrGraceCount ?? 0)
      })`,
    },
    { id: 'history', label: 'History & Audit' },
  ];

  const expiringOrGraceSubs =
    data?.subscriptions.filter(
      (s) =>
        s.status === 'GRACE_PERIOD' ||
        s.status === 'PAST_DUE' ||
        s.status === 'SUSPENDED' ||
        new Date(s.currentPeriodEnd).getTime() - Date.now() <= 14 * 86_400_000
    ) ?? [];

  const selectedHostelId = asgHostelId || data?.hostels[0]?.hostelId || '';
  const selectedHostelCurrentSub = data?.subscriptions.find(
    (s) => s.hostelId === selectedHostelId && s.status !== 'CANCELLED'
  );

  return (
    <div className="space-y-6">
      {/* Header per Part 3 */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Subscription Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create subscription plans, manage hostel subscriptions and control platform entitlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void loadDashboard()}
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button size="sm" onClick={onNavigateCreatePlan}>
            <Plus className="h-4 w-4" />
            Create Plan
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {okMsg ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {okMsg}
        </div>
      ) : null}

      {/* Main 7-Tab Sub-Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
              tab === t.id
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!data ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
          Loading subscription metrics from Platform Control Database...
        </div>
      ) : null}

      {/* 1. OVERVIEW TAB (No Duplicate Razorpay Gateway Card!) */}
      {data && tab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Active Subscriptions
              </span>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {data.metrics.totalActiveSubscriptions}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Across {data.hostels.length} registered hostel(s)
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Available Plans
              </span>
              <p className="mt-1.5 text-2xl font-bold text-indigo-700">
                {data.metrics.availablePlansCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {data.metrics.totalPlansCount} total configured in catalog
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Basic / Advanced / Other
              </span>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {data.metrics.basicSubscribers} /{' '}
                {data.metrics.advancedSubscribers} /{' '}
                {data.metrics.otherPlanSubscribers}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Active distribution by plan code
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Pending Upgrade Requests
              </span>
              <p className="mt-1.5 text-2xl font-bold text-indigo-700">
                {data.metrics.pendingUpgradeRequests}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Awaiting Super Master review
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Payments Awaiting Verification
              </span>
              <p className="mt-1.5 text-2xl font-bold text-amber-700">
                {data.metrics.paymentsAwaitingVerification}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Requires webhook or manual verification
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Expiring Subscriptions
              </span>
              <p className="mt-1.5 text-2xl font-bold text-amber-700">
                {data.metrics.expiringSubscriptionsCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Expiring within 14 days
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                In Grace / Past Due
              </span>
              <p className="mt-1.5 text-2xl font-bold text-rose-700">
                {data.metrics.expiredOrGraceCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Capacity expansion locked
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-medium text-slate-500">
                Suspended Subscriptions
              </span>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {data.metrics.suspendedSubscriptionsCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Suspended pending intervention
              </p>
            </div>
          </div>

          {/* Actionable Overview Workspace Panels */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Active Commercial Plans
                  </h2>
                  <p className="text-xs text-slate-500">
                    Dynamic plans created in Control DB ready for hostel assignment.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTab('plans')}
                >
                  Manage Plans
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="space-y-2.5">
                {data.plans.slice(0, 4).map((p) => {
                  const assignedCount = data.subscriptions.filter(
                    (s) => s.planId === p.id && s.status !== 'CANCELLED'
                  ).length;
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {p.name}
                          </span>
                          <Badge className="border-slate-200 bg-slate-100 font-mono text-slate-700 text-[10px]">
                            {p.code} v{p.currentVersionNumber}
                          </Badge>
                          <Badge
                            className={
                              p.lifecycleStatus === 'ACTIVE'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 text-[10px]'
                                : 'border-slate-200 bg-slate-100 text-slate-600 text-[10px]'
                            }
                          >
                            {p.lifecycleStatus}
                          </Badge>
                        </div>
                        <p className="text-slate-500 mt-0.5">
                          {formatPaise(p.pricePaise, p.currency)} /{' '}
                          {p.durationValue} {p.durationUnit} · {p.maxBuildings}B
                          / {p.maxStudents ?? 0}S · {assignedCount} hostel(s)
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onNavigateViewPlan(p.id)}
                      >
                        View
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Registered Hostels & Subscription Coverage
                  </h2>
                  <p className="text-xs text-slate-500">
                    Live hostel records resolved from the Super Master Registry.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTab('subscriptions')}
                >
                  Assign Plan
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
              {data.hostels.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No hostels registered yet in Hostel Registry.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.hostels.map((h) => {
                    const sub = data.subscriptions.find(
                      (s) => s.hostelId === h.hostelId && s.status !== 'CANCELLED'
                    );
                    return (
                      <div
                        key={h.hostelId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs"
                      >
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {h.hostelName}
                          </p>
                          <p className="text-slate-500 font-mono">
                            {h.hostelSlug} · Registry {h.status}
                          </p>
                        </div>
                        {sub ? (
                          <div className="text-right">
                            <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
                              {sub.planName} v{sub.planVersionNumber}
                            </Badge>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {sub.status} · Exp {sub.currentPeriodEnd.slice(0, 10)}
                            </p>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => {
                              setAsgHostelId(h.hostelId);
                              setTab('subscriptions');
                            }}
                          >
                            Assign Plan
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}

      {/* 2. PLANS MANAGEMENT TAB (Part 6) */}
      {data && tab === 'plans' ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-600" />
                Subscription Plan Catalog & Versions ({data.plans.length})
              </h2>
              <p className="text-xs text-slate-500">
                Editing any plan creates a new immutable version while active subscribers keep their snapped version.
              </p>
            </div>
            <Button size="sm" onClick={onNavigateCreatePlan}>
              <Plus className="h-4 w-4" />
              Create Plan
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 pr-3">Plan Name & Code</th>
                  <th className="py-2.5 pr-3">Price & Duration</th>
                  <th className="py-2.5 pr-3">Capacity Limits</th>
                  <th className="py-2.5 pr-3">Feature Summary</th>
                  <th className="py-2.5 pr-3">Version</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Hostels</th>
                  <th className="py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.plans.map((p) => {
                  const latestVer = p.versions[0];
                  const featuresMap = latestVer?.featureEntitlementsJson ?? {};
                  const enabledCount = Object.values(featuresMap).filter(
                    Boolean
                  ).length;
                  const levelEntries = Object.entries(
                    latestVer?.featureLevelsJson ?? {}
                  );
                  const assignedHostelsCount = data.subscriptions.filter(
                    (s) => s.planId === p.id && s.status !== 'CANCELLED'
                  ).length;

                  return (
                    <tr key={p.id} className="align-top">
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900">
                            {p.name}
                          </span>
                          {p.isRecommended ? (
                            <Badge className="border-amber-200 bg-amber-50 text-amber-800 text-[10px]">
                              <Sparkles className="h-2.5 w-2.5" />
                              {p.recommendedLabel ?? 'Popular'}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {p.code}
                        </p>
                        {p.subtitle ? (
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            {p.subtitle}
                          </p>
                        ) : null}
                      </td>

                      <td className="py-3 pr-3">
                        <span className="font-semibold text-slate-900">
                          {formatPaise(p.pricePaise, p.currency)}
                        </span>
                        <p className="text-slate-500 mt-0.5">
                          {p.durationValue} {p.durationUnit}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {p.defaultGracePeriodDays}d grace
                        </p>
                      </td>

                      <td className="py-3 pr-3 text-slate-700">
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          {p.maxBuildings} Building(s)
                        </span>
                        <br />
                        <span className="inline-flex items-center gap-1 mt-0.5">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          {p.maxStudents ?? 0} Active Students
                        </span>
                      </td>

                      <td className="py-3 pr-3">
                        <span className="font-medium text-slate-900">
                          {enabledCount} features enabled
                        </span>
                        {levelEntries.length > 0 ? (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {levelEntries.map(([k, lvl]) => (
                              <Badge
                                key={k}
                                className="border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px]"
                              >
                                {k === 'ADVANCED_ANALYTICS'
                                  ? 'Analytics'
                                  : k === 'FINANCIAL_REPORTS'
                                    ? 'Reports'
                                    : 'Notify'}
                                : {lvl}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3 pr-3">
                        <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
                          v{p.currentVersionNumber}
                        </Badge>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {p.versions.length} ver total
                        </p>
                      </td>

                      <td className="py-3 pr-3">
                        <Badge
                          className={
                            p.lifecycleStatus === 'ACTIVE'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : p.lifecycleStatus === 'INACTIVE'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-slate-200 bg-slate-100 text-slate-600'
                          }
                        >
                          {p.lifecycleStatus}
                        </Badge>
                      </td>

                      <td className="py-3 pr-3 font-semibold text-slate-900">
                        {assignedHostelsCount}
                      </td>

                      <td className="py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onNavigateViewPlan(p.id)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onNavigateEditPlan(p.id)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            New Version
                          </Button>
                          {(
                            ['ACTIVE', 'INACTIVE', 'ARCHIVED'] as PlanLifecycleStatus[]
                          ).map((st) =>
                            st !== p.lifecycleStatus ? (
                              <Button
                                key={st}
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    st !== 'ACTIVE' &&
                                    !window.confirm(
                                      `Set ${p.name} (${p.code}) status to ${st}? Existing active hostel subscriptions will not be deleted.`
                                    )
                                  ) {
                                    return;
                                  }
                                  void runAction(
                                    () =>
                                      api
                                        .setPlanLifecycle(
                                          p.id,
                                          st,
                                          `Super Master set ${st}`
                                        )
                                        .then(() => undefined),
                                    `Plan ${p.code} marked ${st}.`
                                  );
                                }}
                              >
                                {st === 'ACTIVE'
                                  ? 'Activate'
                                  : st === 'INACTIVE'
                                    ? 'Deactivate'
                                    : 'Archive'}
                              </Button>
                            ) : null
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* 3. HOSTEL SUBSCRIPTIONS TAB (Part 7) */}
      {data && tab === 'subscriptions' ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Assign, Renew, or Change Hostel Subscription
              </h2>
              <p className="text-xs text-slate-500">
                Only active catalog plans are eligible for assignment. Verified payment confirmation and an audit reason are required for paid subscriptions.
              </p>
            </div>

            {selectedHostelCurrentSub ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Current assignment for{' '}
                  <strong>{selectedHostelCurrentSub.hostelName}</strong>:{' '}
                  {selectedHostelCurrentSub.planName} v
                  {selectedHostelCurrentSub.planVersionNumber} (
                  {selectedHostelCurrentSub.status} · expires{' '}
                  {selectedHostelCurrentSub.currentPeriodEnd.slice(0, 10)})
                </span>
                <span>
                  Usage:{' '}
                  {selectedHostelCurrentSub.usage?.buildingsCount ?? 0}/
                  {selectedHostelCurrentSub.maxBuildingsSnapshot}B ·{' '}
                  {selectedHostelCurrentSub.usage?.activeStudentAccountsCount ??
                    0}
                  /{selectedHostelCurrentSub.maxStudentsSnapshot}S
                </span>
              </div>
            ) : null}

            <form
              onSubmit={handleAssignSubscription}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800">
                  Registered Hostel
                </label>
                <select
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={selectedHostelId}
                  onChange={(e) => setAsgHostelId(e.target.value)}
                >
                  {data.hostels.map((h) => (
                    <option key={h.hostelId} value={h.hostelId}>
                      {h.hostelName} ({h.hostelSlug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800">
                  Available Active Plan
                </label>
                <select
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={selectedAssignPlan?.id ?? ''}
                  onChange={(e) => setAsgPlanId(e.target.value)}
                >
                  {activePlans.length === 0 ? (
                    <option value="">No active plans available</option>
                  ) : null}
                  {activePlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} v{p.currentVersionNumber} ({p.maxBuildings}B/
                      {p.maxStudents ?? 0}S)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800">
                  Lifecycle Action
                </label>
                <select
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={asgAction}
                  onChange={(e) =>
                    setAsgAction(
                      e.target.value as
                        | 'ASSIGNED'
                        | 'RENEWED'
                        | 'UPGRADED'
                        | 'DOWNGRADED'
                    )
                  }
                >
                  <option value="ASSIGNED">Assign Initial Plan</option>
                  <option value="RENEWED">Renew Subscription</option>
                  <option value="UPGRADED">Upgrade Plan</option>
                  <option value="DOWNGRADED">Downgrade Plan</option>
                </select>
              </div>

              <Input
                id="asg-price"
                label="Agreed Price (INR)"
                type="number"
                min="0"
                step="0.01"
                value={asgPriceRs}
                onChange={(e) => setAsgPriceRs(e.target.value)}
                required
              />

              <Input
                id="asg-dval"
                label="Duration Value"
                type="number"
                min="1"
                value={asgDurVal}
                onChange={(e) => setAsgDurVal(e.target.value)}
              />

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800">
                  Duration Unit
                </label>
                <select
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={asgDurUnit}
                  onChange={(e) =>
                    setAsgDurUnit(e.target.value as DurationUnit)
                  }
                >
                  <option value="DAYS">DAYS</option>
                  <option value="MONTHS">MONTHS</option>
                  <option value="YEARS">YEARS</option>
                  <option value="CUSTOM">CUSTOM END DATE</option>
                </select>
              </div>

              {asgDurUnit === 'CUSTOM' ? (
                <Input
                  id="asg-cend"
                  label="Custom End Date"
                  type="date"
                  value={asgCustomEnd}
                  onChange={(e) => setAsgCustomEnd(e.target.value)}
                />
              ) : (
                <Input
                  id="asg-grace"
                  label="Grace Period (Days)"
                  type="number"
                  min="0"
                  value={asgGrace}
                  onChange={(e) => setAsgGrace(e.target.value)}
                />
              )}

              <Input
                id="asg-payref"
                label="Verified Payment Reference"
                placeholder="UTR / Receipt / Order Ref"
                value={asgPayRef}
                onChange={(e) => setAsgPayRef(e.target.value)}
              />

              <div className="sm:col-span-2 lg:col-span-3">
                <Input
                  id="asg-rsn"
                  label="Payment Confirmation & Audit Reason"
                  placeholder="e.g. Manual NEFT payment verified against platform bank statement"
                  value={asgReason}
                  onChange={(e) => setAsgReason(e.target.value)}
                  required
                />
              </div>

              <div className="flex items-end">
                <Button
                  type="submit"
                  disabled={busy || activePlans.length === 0}
                  fullWidth
                >
                  Confirm & Activate Plan
                </Button>
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-600" />
              Hostel Subscriptions ({data.subscriptions.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Hostel</th>
                    <th className="py-2 pr-3">Assigned Plan & Version</th>
                    <th className="py-2 pr-3">Status & Grace</th>
                    <th className="py-2 pr-3">Building Usage</th>
                    <th className="py-2 pr-3">Active Students</th>
                    <th className="py-2 pr-3">Start & Expiry</th>
                    <th className="py-2">Governance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.subscriptions.map((sub) => (
                    <tr key={sub.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-slate-900">
                          {sub.hostelName}
                        </p>
                        <p className="font-mono text-slate-500">
                          {sub.hostelSlug}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold text-slate-900">
                          {sub.planName}
                        </span>{' '}
                        <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800 text-[10px]">
                          v{sub.planVersionNumber}
                        </Badge>
                        <p className="text-slate-500">
                          {formatPaise(sub.agreedPricePaise, sub.currency)}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          className={
                            sub.status === 'ACTIVE'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : sub.status === 'GRACE_PERIOD'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-rose-200 bg-rose-50 text-rose-800'
                          }
                        >
                          {sub.status}
                        </Badge>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Grace: {sub.gracePeriodDays}d ({sub.restrictionMode})
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">
                        {sub.usage?.buildingsCount ?? '—'} /{' '}
                        {sub.maxBuildingsSnapshot}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">
                        {sub.usage?.activeStudentAccountsCount ?? '—'} /{' '}
                        {sub.maxStudentsSnapshot}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {sub.currentPeriodStart.slice(0, 10)} →{' '}
                        {sub.currentPeriodEnd.slice(0, 10)}
                        {sub.graceUntil ? (
                          <p className="text-[11px] text-slate-400">
                            Grace ends {sub.graceUntil.slice(0, 10)}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-2.5 space-y-1">
                        <input
                          type="text"
                          placeholder="Reason..."
                          className="w-36 rounded border border-slate-300 px-2 py-1 text-xs"
                          value={subActionReason[sub.id] ?? ''}
                          onChange={(e) =>
                            setSubActionReason((p) => ({
                              ...p,
                              [sub.id]: e.target.value,
                            }))
                          }
                        />
                        <div className="flex gap-1">
                          {sub.status !== 'SUSPENDED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    api
                                      .suspendSubscription(
                                        sub.id,
                                        subActionReason[sub.id] || ''
                                      )
                                      .then(() => undefined),
                                  'Subscription suspended.'
                                )
                              }
                            >
                              Suspend
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    api
                                      .restoreSubscription(
                                        sub.id,
                                        subActionReason[sub.id] || ''
                                      )
                                      .then(() => undefined),
                                  'Subscription restored cleanly.'
                                )
                              }
                            >
                              Restore
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}

      {/* 4. UPGRADE REQUESTS TAB */}
      {data && tab === 'requests' ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Hostel Upgrade Requests Workflow ({data.requests.length})
          </h2>
          {data.requests.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No hostel upgrade or renewal requests submitted yet.
            </p>
          ) : (
            <div className="space-y-3">
              {data.requests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-lg border border-slate-200 p-4 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-slate-900">
                        {req.hostelName ?? req.hostelId} ({req.requestedByEmail})
                      </span>
                      <p className="text-slate-600">
                        {req.requestType}: {req.requestedPlanName} v
                        {req.requestedVersionNumber} · Proposed{' '}
                        {formatPaise(req.proposedPricePaise, req.currency)} ·{' '}
                        {req.durationValue} {req.durationUnit}
                      </p>
                    </div>
                    <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
                      {req.status}
                    </Badge>
                  </div>
                  {req.requestNotes ? (
                    <p className="text-slate-600">Notes: {req.requestNotes}</p>
                  ) : null}

                  {req.status === 'PENDING' ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="number"
                        placeholder={`Confirmed INR (${req.proposedPricePaise / 100})`}
                        className="w-36 rounded border border-slate-300 px-2 py-1"
                        value={
                          reqConfirmPriceRs[req.id] ??
                          String(req.proposedPricePaise / 100)
                        }
                        onChange={(e) =>
                          setReqConfirmPriceRs((p) => ({
                            ...p,
                            [req.id]: e.target.value,
                          }))
                        }
                      />
                      <input
                        type="text"
                        placeholder="Review / rejection reason..."
                        className="w-56 rounded border border-slate-300 px-2 py-1"
                        value={reqReasonInput[req.id] ?? ''}
                        onChange={(e) =>
                          setReqReasonInput((p) => ({
                            ...p,
                            [req.id]: e.target.value,
                          }))
                        }
                      />
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api
                                .reviewRequest(req.id, {
                                  decision: 'APPROVE',
                                  confirmedPricePaise: rupeesInputToPaise(
                                    reqConfirmPriceRs[req.id] ??
                                      String(req.proposedPricePaise / 100)
                                  ),
                                  reviewNotes: reqReasonInput[req.id],
                                })
                                .then(() => undefined),
                            'Request approved awaiting payment verification.'
                          )
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api
                                .reviewRequest(req.id, {
                                  decision: 'REJECT',
                                  rejectionReason: reqReasonInput[req.id] || '',
                                })
                                .then(() => undefined),
                            'Request rejected cleanly.'
                          )
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  ) : null}

                  {req.status === 'APPROVED' ||
                  req.status === 'PAYMENT_PENDING' ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api.createPaymentOrder(req.id).then(() => undefined),
                            'Platform subscription payment order initiated.'
                          )
                        }
                      >
                        Initiate Payment Order
                      </Button>
                      <input
                        type="text"
                        placeholder="Payment Ref (UTR/Receipt)..."
                        className="w-44 rounded border border-slate-300 px-2 py-1"
                        value={reqPayRefInput[req.id] ?? ''}
                        onChange={(e) =>
                          setReqPayRefInput((p) => ({
                            ...p,
                            [req.id]: e.target.value,
                          }))
                        }
                      />
                      <input
                        type="text"
                        placeholder="Manual verification reason..."
                        className="w-48 rounded border border-slate-300 px-2 py-1"
                        value={reqReasonInput[req.id] ?? ''}
                        onChange={(e) =>
                          setReqReasonInput((p) => ({
                            ...p,
                            [req.id]: e.target.value,
                          }))
                        }
                      />
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api
                                .verifyManualPayment(req.id, {
                                  paymentReference: reqPayRefInput[req.id] || '',
                                  reason: reqReasonInput[req.id] || '',
                                })
                                .then(() => undefined),
                            'Manual subscription payment verified and recorded.'
                          )
                        }
                      >
                        Verify Manual Payment
                      </Button>
                    </div>
                  ) : null}

                  {req.status === 'PAYMENT_VERIFIED' ? (
                    <div className="flex items-center gap-2 pt-1">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-800 font-medium">
                        Payment Verified — ready to activate new entitlements.
                      </span>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api
                                .activateRequest(
                                  req.id,
                                  'Super Master activated after payment verification'
                                )
                                .then(() => undefined),
                            'Subscription activated cleanly.'
                          )
                        }
                      >
                        Activate Subscription
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* 5. SUBSCRIPTION PAYMENTS TAB */}
      {data && tab === 'payments' ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-emerald-600" />
            Subscription Payments Ledger ({data.payments.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Hostel</th>
                  <th className="py-2 pr-3">Reference / Order</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Verification Source</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.payments.map((pay) => (
                  <tr key={pay.id}>
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {pay.hostelName ?? pay.hostelId}
                    </td>
                    <td className="py-2 pr-3">
                      {pay.paymentReference}
                      {pay.gatewayOrderId ? (
                        <p className="text-slate-400">{pay.gatewayOrderId}</p>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 font-semibold">
                      {formatPaise(pay.amountPaise, pay.currency)}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge className="border-slate-200 bg-slate-50">
                        {pay.status}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3">
                      {pay.verificationSource ?? 'PENDING'}
                    </td>
                    <td className="py-2 text-slate-600">
                      {pay.verifiedByReason ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* 6. EXPIRING & GRACE TAB */}
      {data && tab === 'expiring' ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Expiring, Grace Period, Restricted & Suspended (
            {expiringOrGraceSubs.length})
          </h2>
          {expiringOrGraceSubs.length === 0 ? (
            <p className="text-xs text-slate-500">
              All subscriptions are healthy and outside the 14-day expiry window.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {expiringOrGraceSubs.map((sub) => (
                <div
                  key={sub.id}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {sub.hostelName} — {sub.planName} v{sub.planVersionNumber}
                    </p>
                    <p className="text-slate-600">
                      Period ends {sub.currentPeriodEnd.slice(0, 10)} · Grace
                      until {sub.graceUntil?.slice(0, 10) ?? '—'}
                    </p>
                  </div>
                  <Badge className="border-amber-200 bg-amber-50 text-amber-800">
                    {sub.status} ({sub.restrictionMode})
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* 7. HISTORY & AUDIT TAB */}
      {data && tab === 'history' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-600" />
              Subscription Renewal & Lifecycle Ledger ({data.renewals.length})
            </h2>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
              {data.renewals.map((r) => (
                <div key={r.id} className="py-2 space-y-0.5">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>
                      {r.hostelName ?? r.hostelId} · {r.actionType}
                    </span>
                    <span>
                      {r.planCode} v{r.planVersionNumber}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    {r.periodStart.slice(0, 10)} → {r.periodEnd.slice(0, 10)} ·{' '}
                    {r.maxBuildingsSnapshot}B/{r.maxStudentsSnapshot}S ·{' '}
                    {formatPaise(r.agreedPricePaise, r.currency)}
                  </p>
                  {r.reason ? (
                    <p className="text-slate-500">Reason: {r.reason}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-emerald-600" />
              Subscription Audit Log ({data.auditLogs.length})
            </h2>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
              {data.auditLogs.map((a) => (
                <div key={a.id} className="py-2">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>{a.action}</span>
                    <span className="text-slate-400">
                      {new Date(a.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Actor: {a.actorType}
                    {a.reason ? ` · ${a.reason}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
