import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Edit3,
  History,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatPaise } from '@/lib/hostel-billing-api';
import {
  createSuperMasterSubscriptionApi,
  DEFAULT_FEATURE_CATALOG,
  FEATURE_CATEGORY_ORDER,
  type FeatureLevel,
  type PlanLifecycleStatus,
  type SubscriptionPlanDto,
} from '@/lib/subscription-api';

interface PlanDetailPageProps {
  csrfToken: string;
  planId: string;
  initialNotice?: string | null;
  onBackToPlans: () => void;
  onEditPlan: (planId: string) => void;
  onAssignPlan: (planId: string) => void;
}

export function PlanDetailPage({
  csrfToken,
  planId,
  initialNotice,
  onBackToPlans,
  onEditPlan,
  onAssignPlan,
}: PlanDetailPageProps) {
  const api = useMemo(
    () => createSuperMasterSubscriptionApi(csrfToken),
    [csrfToken]
  );

  const [plan, setPlan] = useState<SubscriptionPlanDto | null>(null);
  const [assignedHostelsCount, setAssignedHostelsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(initialNotice ?? null);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getPlanDetails(planId);
      setPlan(res.plan);
      setAssignedHostelsCount(res.assignedHostelsCount);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not load plan details.'
      );
    } finally {
      setLoading(false);
    }
  }, [api, planId]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  const handleLifecycleChange = async (nextStatus: PlanLifecycleStatus) => {
    if (!plan) return;
    if (
      nextStatus !== 'ACTIVE' &&
      !window.confirm(
        `Mark ${plan.name} (${plan.code}) as ${nextStatus}? Existing hostel subscriptions remain intact, and new requests/assignments for this plan will stop.`
      )
    ) {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setOkMsg(null);
    try {
      await api.setPlanLifecycle(
        plan.id,
        nextStatus,
        `Super Master changed status to ${nextStatus}`
      );
      await loadPlan();
      setOkMsg(`Plan ${plan.code} lifecycle updated to ${nextStatus}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update plan status.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
        Loading plan details...
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="space-y-4">
        <Button size="sm" variant="outline" onClick={onBackToPlans}>
          <ArrowLeft className="h-4 w-4" />
          Back to Plans
        </Button>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {errorMsg ?? 'Subscription plan not found.'}
        </div>
      </div>
    );
  }

  const latestVersion = plan.versions[0];
  const latestFeatures = latestVersion?.featureEntitlementsJson ?? {};
  const latestLevels = (latestVersion?.featureLevelsJson ?? {}) as Record<
    string,
    FeatureLevel
  >;

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackToPlans}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Subscription Plans
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {plan.name}
            </h1>
            <Badge className="border-slate-200 bg-slate-100 font-mono text-slate-700">
              {plan.code}
            </Badge>
            <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
              v{plan.currentVersionNumber}
            </Badge>
            <Badge
              className={
                plan.lifecycleStatus === 'ACTIVE'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
              }
            >
              {plan.lifecycleStatus}
            </Badge>
            {plan.isRecommended ? (
              <Badge className="border-amber-200 bg-amber-50 text-amber-800">
                <Sparkles className="h-3 w-3" />
                {plan.recommendedLabel ?? 'Recommended'}
              </Badge>
            ) : null}
          </div>
          {plan.subtitle ? (
            <p className="text-sm font-medium text-slate-700">{plan.subtitle}</p>
          ) : null}
          {plan.description ? (
            <p className="text-xs text-slate-600 max-w-2xl">
              {plan.description}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {plan.lifecycleStatus === 'ACTIVE' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAssignPlan(plan.id)}
            >
              Assign to Hostel
            </Button>
          ) : null}
          <Button size="sm" onClick={() => onEditPlan(plan.id)}>
            <Edit3 className="h-3.5 w-3.5" />
            Edit / Create New Version
          </Button>
          {(['ACTIVE', 'INACTIVE', 'ARCHIVED'] as const).map((status) =>
            status !== plan.lifecycleStatus ? (
              <Button
                key={status}
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void handleLifecycleChange(status)}
              >
                {status === 'ACTIVE'
                  ? 'Activate'
                  : status === 'INACTIVE'
                    ? 'Deactivate'
                    : 'Archive'}
              </Button>
            ) : null
          )}
        </div>
      </div>

      {okMsg ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {okMsg}
        </div>
      ) : null}
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Commercial & Capacity KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Current Price & Term</span>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatPaise(plan.pricePaise, plan.currency)}
          </p>
          <p className="text-xs text-slate-500">
            per {plan.durationValue} {plan.durationUnit}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Building2 className="h-3.5 w-3.5 text-slate-500" />
            Building Limit
          </span>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {plan.maxBuildings}
          </p>
          <p className="text-xs text-slate-500">Buildings allowed</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-slate-500" />
            Student Limit
          </span>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {plan.maxStudents ?? 0}
          </p>
          <p className="text-xs text-slate-500">Active student accounts</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Assigned Hostels</span>
          <p className="mt-1 text-xl font-bold text-indigo-700">
            {assignedHostelsCount}
          </p>
          <p className="text-xs text-slate-500">Pinned to subscribed versions</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Grace & Renewal</span>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {plan.defaultGracePeriodDays}d Grace
          </p>
          <p className="text-xs text-slate-500">{plan.renewalPolicy}</p>
        </div>
      </div>

      {/* Policies & Metadata */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-indigo-600" />
          Commercial Policies & Availability Flags
        </h2>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge className="border-slate-200 bg-slate-50 text-slate-800">
            Start Policy: {plan.customStartPolicy}
          </Badge>
          <Badge className="border-slate-200 bg-slate-50 text-slate-800">
            New Subscriptions:{' '}
            {plan.acceptNewSubscriptions ? 'Accepted' : 'Paused'}
          </Badge>
          <Badge className="border-slate-200 bg-slate-50 text-slate-800">
            Admin Requests:{' '}
            {plan.acceptUpgradeRequests ? 'Accepted' : 'Paused'}
          </Badge>
          <Badge className="border-slate-200 bg-slate-50 text-slate-800">
            Upgrade Eligible: {plan.upgradeEligible ? 'Yes' : 'No'}
          </Badge>
          <Badge className="border-slate-200 bg-slate-50 text-slate-800">
            Downgrade Eligible: {plan.downgradeEligible ? 'Yes' : 'No'}
          </Badge>
        </div>
      </section>

      {/* Hybrid Feature Entitlements Matrix */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Configured Entitlements (Version v{plan.currentVersionNumber})
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {FEATURE_CATEGORY_ORDER.map((category) => {
            const items = DEFAULT_FEATURE_CATALOG.filter(
              (item) => item.category === category
            );
            return (
              <div
                key={category}
                className="rounded-lg border border-slate-200 p-4 space-y-2.5"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {category}
                </h3>
                <div className="space-y-1.5 text-xs">
                  {items.map((item) => {
                    const enabled = Boolean(latestFeatures[item.key]);
                    const level = item.supportsLevels
                      ? latestLevels[item.key] ?? item.defaultLevel ?? 'BASIC'
                      : null;
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0"
                      >
                        <span
                          className={
                            enabled
                              ? 'font-medium text-slate-900'
                              : 'text-slate-400'
                          }
                        >
                          {item.label}
                        </span>
                        {enabled ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {level ? `Enabled (${level})` : 'Enabled'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400 shrink-0">
                            <Lock className="h-3.5 w-3.5" />
                            Disabled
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

      {/* Immutable Version History */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
          <History className="h-4 w-4 text-indigo-600" />
          Immutable Plan Version History ({plan.versions.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3">Version</th>
                <th className="py-2 pr-3">Name & Price</th>
                <th className="py-2 pr-3">Term & Grace</th>
                <th className="py-2 pr-3">Capacity Limits</th>
                <th className="py-2 pr-3">Hybrid Feature Levels</th>
                <th className="py-2">Created At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.versions.map((ver) => {
                const levels = Object.entries(ver.featureLevelsJson ?? {});
                return (
                  <tr key={ver.id}>
                    <td className="py-2.5 pr-3">
                      <Badge
                        className={
                          ver.versionNumber === plan.currentVersionNumber
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                        }
                      >
                        v{ver.versionNumber}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-900">{ver.name}</p>
                      <p className="text-slate-600">
                        {formatPaise(ver.pricePaise, ver.currency)}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {ver.durationValue} {ver.durationUnit} · {ver.gracePeriodDays}d grace
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {ver.maxBuildings} Building(s) · {ver.maxStudents} Students
                    </td>
                    <td className="py-2.5 pr-3">
                      {levels.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {levels.map(([k, lvl]) => (
                            <Badge
                              key={k}
                              className="border-slate-200 bg-slate-50 text-slate-700 text-[10px]"
                            >
                              {k.replace(/_/g, ' ')}: {lvl}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">Standard toggles</span>
                      )}
                    </td>
                    <td className="py-2.5 text-slate-500">
                      {new Date(ver.createdAt).toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
