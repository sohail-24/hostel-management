import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitBranch,
  Info,
  Layers,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatPaise, rupeesInputToPaise } from '@/lib/hostel-billing-api';
import {
  cascadeDisableDependentFeatures,
  createSuperMasterSubscriptionApi,
  DEFAULT_FEATURE_CATALOG,
  FEATURE_CATEGORY_ORDER,
  resolveMissingParents,
  type CustomStartPolicy,
  type DurationUnit,
  type FeatureCatalogItemDto,
  type FeatureLevel,
  type RenewalPolicy,
  type SubscriptionPlanDto,
} from '@/lib/subscription-api';
import { PlanPreviewCard } from './plan-preview-card';

interface PlanBuilderPageProps {
  csrfToken: string;
  mode: 'create' | 'edit';
  planId?: string;
  onBack: () => void;
  onSaved: (planId: string, message: string) => void;
}

const BUILDER_SECTIONS = [
  { id: 'sec-01', num: '01', label: 'Plan Identity' },
  { id: 'sec-02', num: '02', label: 'Pricing & Duration' },
  { id: 'sec-03', num: '03', label: 'Capacity Limits' },
  { id: 'sec-04', num: '04', label: 'Core Features' },
  { id: 'sec-05', num: '05', label: 'Advanced Levels' },
  { id: 'sec-06', num: '06', label: 'Subscription Policies' },
  { id: 'sec-07', num: '07', label: 'Review & Publish' },
] as const;

const DEFAULT_INITIAL_FEATURES: Record<string, boolean> = Object.fromEntries(
  DEFAULT_FEATURE_CATALOG.map((item) => [item.key, !item.isFutureModule])
);

const DEFAULT_INITIAL_LEVELS: Record<string, FeatureLevel> = {
  FINANCIAL_REPORTS: 'ADVANCED',
  NOTIFICATIONS: 'ADVANCED',
  ADVANCED_ANALYTICS: 'BASIC',
};

export function PlanBuilderPage({
  csrfToken,
  mode,
  planId,
  onBack,
  onSaved,
}: PlanBuilderPageProps) {
  const api = useMemo(
    () => createSuperMasterSubscriptionApi(csrfToken),
    [csrfToken]
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dependencyNotice, setDependencyNotice] = useState<string | null>(null);

  const [existingCodes, setExistingCodes] = useState<Set<string>>(new Set());
  const [catalog, setCatalog] = useState<readonly FeatureCatalogItemDto[]>(
    DEFAULT_FEATURE_CATALOG
  );
  const [loadedPlan, setLoadedPlan] = useState<SubscriptionPlanDto | null>(null);

  // Section 01 — Plan Identity
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [displayOrder, setDisplayOrder] = useState('30');
  const [isRecommended, setIsRecommended] = useState(false);
  const [recommendedLabel, setRecommendedLabel] = useState('Recommended');

  // Section 02 — Pricing & Duration
  const [priceRs, setPriceRs] = useState('2499');
  const [currency, setCurrency] = useState('INR');
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('MONTHS');
  const [durationValue, setDurationValue] = useState('1');
  const [customStartPolicy, setCustomStartPolicy] =
    useState<CustomStartPolicy>('IMMEDIATE');
  const [renewalPolicy, setRenewalPolicy] =
    useState<RenewalPolicy>('AUTO_REMINDER');
  const [graceDays, setGraceDays] = useState('7');

  // Section 03 — Capacity Entitlements
  const [maxBuildings, setMaxBuildings] = useState('2');
  const [maxStudents, setMaxStudents] = useState('60');

  // Section 04 & 05 — Core Features & Hybrid Levels
  const [features, setFeatures] = useState<Record<string, boolean>>(
    DEFAULT_INITIAL_FEATURES
  );
  const [featureLevels, setFeatureLevels] = useState<Record<string, FeatureLevel>>(
    DEFAULT_INITIAL_LEVELS
  );

  // Section 06 — Policies
  const [upgradeEligible, setUpgradeEligible] = useState(true);
  const [downgradeEligible, setDowngradeEligible] = useState(true);
  const [acceptNewSubscriptions, setAcceptNewSubscriptions] = useState(true);
  const [acceptUpgradeRequests, setAcceptUpgradeRequests] = useState(true);

  // Section 07 — Version Audit Note (edit mode)
  const [versionReason, setVersionReason] = useState('');

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const overview = await api.getOverview();
        if (!active) return;

        if (overview.featureCatalog && overview.featureCatalog.length > 0) {
          setCatalog(overview.featureCatalog);
        }
        setExistingCodes(
          new Set(overview.plans.map((p) => p.code.trim().toUpperCase()))
        );

        if (mode === 'edit' && planId) {
          const detail = await api.getPlanDetails(planId);
          if (!active) return;
          const p = detail.plan;
          const latestVer = p.versions[0];
          setLoadedPlan(p);
          setName(p.name);
          setCode(p.code);
          setSubtitle(p.subtitle ?? '');
          setDescription(p.description ?? '');
          setDisplayOrder(String(p.displayOrder ?? 100));
          setIsRecommended(Boolean(p.isRecommended));
          setRecommendedLabel(p.recommendedLabel ?? 'Recommended');
          setPriceRs(String(p.pricePaise / 100));
          setCurrency(p.currency);
          setDurationUnit(p.durationUnit);
          setDurationValue(String(p.durationValue));
          setCustomStartPolicy(p.customStartPolicy ?? 'IMMEDIATE');
          setRenewalPolicy(p.renewalPolicy ?? 'AUTO_REMINDER');
          setGraceDays(String(p.defaultGracePeriodDays));
          setMaxBuildings(String(p.maxBuildings));
          setMaxStudents(String(p.maxStudents ?? 30));
          setUpgradeEligible(p.upgradeEligible);
          setDowngradeEligible(p.downgradeEligible);
          setAcceptNewSubscriptions(p.acceptNewSubscriptions);
          setAcceptUpgradeRequests(p.acceptUpgradeRequests);

          const rawFeatures = latestVer?.featureEntitlementsJson ?? {};
          const rawLevels = (latestVer?.featureLevelsJson ?? {}) as Record<
            string,
            FeatureLevel
          >;
          const normalized = cascadeDisableDependentFeatures(
            rawFeatures,
            rawLevels,
            overview.featureCatalog ?? DEFAULT_FEATURE_CATALOG
          );
          setFeatures(normalized.features);
          setFeatureLevels(normalized.levels);
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to load plan builder.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [api, mode, planId]);

  const parsedPricePaise = rupeesInputToPaise(priceRs);
  const parsedDurationValue = Number(durationValue);
  const parsedMaxBuildings = Number(maxBuildings);
  const parsedMaxStudents = Number(maxStudents);
  const parsedGraceDays = Number(graceDays);
  const parsedDisplayOrder = Number(displayOrder) || 100;
  const normalizedCode = code.trim().toUpperCase();

  const handleToggleFeature = (item: FeatureCatalogItemDto, checked: boolean) => {
    setDependencyNotice(null);
    if (checked) {
      const missing = resolveMissingParents(item, features, catalog);
      if (missing.length > 0) {
        setErrorMsg(
          `${item.label} cannot be enabled until parent requirement(s) are enabled: ${missing
            .map((m) => m.label)
            .join(', ')}.`
        );
        return;
      }
      const next = { ...features, [item.key]: true };
      const nextLevels = { ...featureLevels };
      if (item.supportsLevels && !nextLevels[item.key]) {
        nextLevels[item.key] = item.defaultLevel ?? 'BASIC';
      }
      setFeatures(next);
      setFeatureLevels(nextLevels);
      return;
    }

    const cascaded = cascadeDisableDependentFeatures(
      { ...features, [item.key]: false },
      featureLevels,
      catalog
    );
    setFeatures(cascaded.features);
    setFeatureLevels(cascaded.levels);
    if (cascaded.autoDisabledLabels.length > 0) {
      setDependencyNotice(
        `Disabled ${item.label}. Dependent feature(s) automatically disabled: ${cascaded.autoDisabledLabels.join(
          ', '
        )}.`
      );
    }
  };

  const validationErrors: string[] = [];
  if (name.trim().length < 2) {
    validationErrors.push('Plan name must be at least 2 characters.');
  }
  if (mode === 'create') {
    if (!/^[A-Z0-9_-]{2,48}$/.test(normalizedCode)) {
      validationErrors.push(
        'Plan code must be 2–48 uppercase alphanumeric characters, hyphens, or underscores.'
      );
    } else if (existingCodes.has(normalizedCode)) {
      validationErrors.push(
        `Plan code "${normalizedCode}" already exists. Choose a unique code.`
      );
    }
  }
  if (parsedPricePaise < 0 || Number.isNaN(parsedPricePaise)) {
    validationErrors.push('Price must be a valid non-negative amount.');
  }
  if (
    durationUnit !== 'CUSTOM' &&
    (!Number.isInteger(parsedDurationValue) || parsedDurationValue <= 0)
  ) {
    validationErrors.push('Duration value must be a positive whole number.');
  }
  if (!Number.isInteger(parsedMaxBuildings) || parsedMaxBuildings <= 0) {
    validationErrors.push('Maximum buildings must be at least 1.');
  }
  if (!Number.isInteger(parsedMaxStudents) || parsedMaxStudents < 0) {
    validationErrors.push(
      'Maximum active student accounts must be 0 or greater.'
    );
  }
  if (!Number.isInteger(parsedGraceDays) || parsedGraceDays < 0) {
    validationErrors.push('Grace period must be 0 or more days.');
  }

  const enabledFeaturesCount = catalog.filter((f) => Boolean(features[f.key])).length;
  const hybridModules = catalog.filter((f) => f.supportsLevels);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (validationErrors.length > 0) {
      setErrorMsg(validationErrors[0]!);
      return;
    }

    setSaving(true);
    try {
      const policy = {
        customStartPolicy,
        renewalPolicy,
        upgradeEligible,
        downgradeEligible,
        acceptNewSubscriptions,
        acceptUpgradeRequests,
      };

      const sanitizedLevels: Record<string, FeatureLevel> = {};
      for (const mod of hybridModules) {
        if (features[mod.key]) {
          sanitizedLevels[mod.key] =
            featureLevels[mod.key] ?? mod.defaultLevel ?? 'BASIC';
        }
      }

      if (mode === 'edit' && planId) {
        const res = await api.updatePlanVersion(planId, {
          name: name.trim(),
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          recommendedLabel: isRecommended
            ? recommendedLabel.trim() || 'Recommended'
            : null,
          isRecommended,
          durationValue: durationUnit === 'CUSTOM' ? 1 : parsedDurationValue,
          durationUnit,
          pricePaise: parsedPricePaise,
          currency: currency.trim().toUpperCase(),
          maxBuildings: parsedMaxBuildings,
          maxStudents: parsedMaxStudents,
          defaultGracePeriodDays: parsedGraceDays,
          displayOrder: parsedDisplayOrder,
          policy,
          features,
          featureLevels: sanitizedLevels,
          reason:
            versionReason.trim() ||
            `Published new version of ${name.trim()} plan.`,
        });
        onSaved(
          res.plan.id,
          `Published version v${res.plan.currentVersionNumber} of ${res.plan.name}. Existing subscribers retain their purchased version until renewed or migrated.`
        );
      } else {
        const res = await api.createPlan({
          code: normalizedCode,
          name: name.trim(),
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          recommendedLabel: isRecommended
            ? recommendedLabel.trim() || 'Recommended'
            : null,
          isRecommended,
          durationValue: durationUnit === 'CUSTOM' ? 1 : parsedDurationValue,
          durationUnit,
          pricePaise: parsedPricePaise,
          currency: currency.trim().toUpperCase(),
          maxBuildings: parsedMaxBuildings,
          maxStudents: parsedMaxStudents,
          defaultGracePeriodDays: parsedGraceDays,
          displayOrder: parsedDisplayOrder,
          policy,
          features,
          featureLevels: sanitizedLevels,
        });
        onSaved(
          res.plan.id,
          `Subscription plan "${res.plan.name}" (${res.plan.code} v1) created cleanly. No hostels were automatically assigned.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save subscription plan.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
        Loading Subscription Plan Builder...
      </div>
    );
  }

  const targetVersion =
    mode === 'edit' && loadedPlan ? loadedPlan.currentVersionNumber + 1 : 1;

  return (
    <div className="space-y-6">
      {/* Top Builder Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Subscription Management
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {mode === 'edit'
                ? `Edit Plan & Publish Version v${targetVersion}`
                : 'Create Subscription Plan'}
            </h1>
            <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
              Version v{targetVersion}
            </Badge>
          </div>
          <p className="text-sm text-slate-600">
            Configure commercial terms, building and student limits, hybrid capability levels, and entitlement policies.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="outline" onClick={onBack}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving}
            onClick={(e) => {
              const form = document.getElementById(
                'plan-builder-form'
              ) as HTMLFormElement | null;
              if (form) form.requestSubmit();
              else void handleSubmit(e as unknown as FormEvent);
            }}
          >
            {saving
              ? 'Publishing...'
              : mode === 'edit'
                ? `Publish Version v${targetVersion}`
                : 'Create Subscription Plan'}
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {dependencyNotice ? (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2"
        >
          <Info className="h-4 w-4 mt-0.5 shrink-0 text-amber-700" />
          <span>{dependencyNotice}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left Section Stepper */}
        <nav
          aria-label="Plan builder sections"
          className="hidden xl:block xl:col-span-2 sticky top-20 rounded-xl border border-slate-200 bg-white p-3 space-y-1"
        >
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Sections
          </p>
          {BUILDER_SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <span className="font-mono text-[11px] text-slate-400">
                {sec.num}
              </span>
              <span className="truncate">{sec.label}</span>
            </a>
          ))}
        </nav>

        {/* Center 7-Section Form */}
        <form
          id="plan-builder-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-6 space-y-6"
        >
          {/* Section 01 — Plan Identity */}
          <section
            id="sec-01"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 01
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Plan Identity & Merchandising
              </h2>
              <p className="text-xs text-slate-500">
                Define commercial naming, unique identifier code, and catalog ordering (e.g., Starter, Professional, Business, Enterprise).
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                id="builder-name"
                label="Plan Name"
                placeholder="e.g. Professional"
                value={name}
                onChange={(e) => {
                  const v = e.target.value;
                  setName(v);
                  if (mode === 'create' && !code.trim()) {
                    // keep code editable manually; do not force overwrite once edited
                  }
                }}
                required
              />
              <Input
                id="builder-code"
                label="Unique Plan Code"
                placeholder="e.g. PROFESSIONAL"
                value={code}
                onChange={(e) =>
                  setCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '')
                  )
                }
                disabled={mode === 'edit'}
                hint={
                  mode === 'edit'
                    ? 'Plan code is immutable across versions.'
                    : 'Uppercase code stored in Control DB (2–48 chars).'
                }
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Input
                  id="builder-subtitle"
                  label="Subtitle (Optional)"
                  placeholder="e.g. Multi-block growth & automated alerts"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </div>
              <Input
                id="builder-order"
                label="Display Order"
                type="number"
                min="1"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="builder-desc"
                className="block text-sm font-medium text-slate-800"
              >
                Short Description
              </label>
              <textarea
                id="builder-desc"
                rows={2}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                placeholder="Concise summary shown in the Super Master catalog and Hostel Admin upgrade comparison..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecommended}
                  onChange={(e) => setIsRecommended(e.target.checked)}
                />
                Highlight as Recommended / Popular Plan
              </label>
              {isRecommended ? (
                <div className="flex-1 min-w-[180px]">
                  <input
                    type="text"
                    placeholder="Badge label (e.g. Most Popular)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                    value={recommendedLabel}
                    onChange={(e) => setRecommendedLabel(e.target.value)}
                  />
                </div>
              ) : null}
            </div>
          </section>

          {/* Section 02 — Pricing & Duration */}
          <section
            id="sec-02"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 02
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Pricing & Flexible Duration
              </h2>
              <p className="text-xs text-slate-500">
                Support days, months, years, or custom agreement timelines without hardcoded cycles.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Input
                id="builder-price"
                label="Price Amount"
                type="number"
                min="0"
                step="0.01"
                value={priceRs}
                onChange={(e) => setPriceRs(e.target.value)}
                required
              />
              <div className="space-y-1.5">
                <label
                  htmlFor="builder-currency"
                  className="block text-sm font-medium text-slate-800"
                >
                  Currency
                </label>
                <select
                  id="builder-currency"
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </div>
              <Input
                id="builder-grace"
                label="Default Grace Period (Days)"
                type="number"
                min="0"
                value={graceDays}
                onChange={(e) => setGraceDays(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="builder-dunit"
                  className="block text-sm font-medium text-slate-800"
                >
                  Duration Unit
                </label>
                <select
                  id="builder-dunit"
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={durationUnit}
                  onChange={(e) =>
                    setDurationUnit(e.target.value as DurationUnit)
                  }
                >
                  <option value="DAYS">Days (e.g. 14d / 30d / 90d)</option>
                  <option value="MONTHS">Months (e.g. 1m / 6m)</option>
                  <option value="YEARS">Years (e.g. 1y / 2y)</option>
                  <option value="CUSTOM">
                    Custom Start / End Dates at Assignment
                  </option>
                </select>
              </div>
              <Input
                id="builder-dval"
                label="Duration Value"
                type="number"
                min="1"
                disabled={durationUnit === 'CUSTOM'}
                value={durationUnit === 'CUSTOM' ? '1' : durationValue}
                onChange={(e) => setDurationValue(e.target.value)}
                hint={
                  durationUnit === 'CUSTOM'
                    ? 'Exact dates entered when assigning to a hostel.'
                    : undefined
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="builder-start-pol"
                  className="block text-sm font-medium text-slate-800"
                >
                  Start-Date Policy
                </label>
                <select
                  id="builder-start-pol"
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={customStartPolicy}
                  onChange={(e) =>
                    setCustomStartPolicy(e.target.value as CustomStartPolicy)
                  }
                >
                  <option value="IMMEDIATE">Immediate Activation on Verification</option>
                  <option value="ALLOW_CUSTOM_START">
                    Allow Custom Effective Start Date
                  </option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="builder-renew-pol"
                  className="block text-sm font-medium text-slate-800"
                >
                  Renewal Configuration
                </label>
                <select
                  id="builder-renew-pol"
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={renewalPolicy}
                  onChange={(e) =>
                    setRenewalPolicy(e.target.value as RenewalPolicy)
                  }
                >
                  <option value="AUTO_REMINDER">
                    Renewal Reminder (7d Prior) + Verified Renewal
                  </option>
                  <option value="MANUAL">Manual Super Master Renewal Only</option>
                </select>
              </div>
            </div>
          </section>

          {/* Section 03 — Capacity Entitlements */}
          <section
            id="sec-03"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 03
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Capacity Entitlements
              </h2>
              <p className="text-xs text-slate-500">
                Enforced server-side with concurrency locking across the tenant hostel database.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                id="builder-max-bld"
                label="Maximum Buildings"
                type="number"
                min="1"
                value={maxBuildings}
                onChange={(e) => setMaxBuildings(e.target.value)}
                hint="Total blocks/buildings allowed in accommodations."
                required
              />
              <Input
                id="builder-max-stu"
                label="Maximum Active Student Accounts"
                type="number"
                min="0"
                value={maxStudents}
                onChange={(e) => setMaxStudents(e.target.value)}
                hint="Invited unactivated applicants do not count; checked-out accounts stay counted until deactivated."
                required
              />
            </div>
          </section>

          {/* Section 04 — Core Feature Entitlements */}
          <section
            id="sec-04"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 04
              </span>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                Core Feature Entitlements & Dependency Rules
              </h2>
              <p className="text-xs text-slate-500">
                Toggle individual capabilities. Child features automatically lock cleanly if parent prerequisites are disabled.
              </p>
            </div>

            {FEATURE_CATEGORY_ORDER.map((category) => {
              const items = catalog.filter((f) => f.category === category);
              if (items.length === 0) return null;
              return (
                <div key={category} className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {category}
                  </h3>
                  <div className="space-y-2">
                    {items.map((item) => {
                      const missingParents = resolveMissingParents(
                        item,
                        features,
                        catalog
                      );
                      const lockedByDependency = missingParents.length > 0;
                      const enabled = Boolean(features[item.key]);
                      return (
                        <div
                          key={item.key}
                          className={`rounded-lg border p-3 transition-colors ${
                            lockedByDependency
                              ? 'border-slate-200 bg-slate-50/70 opacity-80'
                              : enabled
                                ? 'border-indigo-200 bg-indigo-50/30'
                                : 'border-slate-200 bg-white'
                          }`}
                        >
                          <label className="flex items-start justify-between gap-3 cursor-pointer">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900">
                                  {item.label}
                                </span>
                                {item.supportsLevels ? (
                                  <Badge className="border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px]">
                                    Hybrid Levels
                                  </Badge>
                                ) : null}
                                {item.isFutureModule ? (
                                  <Badge className="border-amber-200 bg-amber-50 text-amber-800 text-[10px]">
                                    Future Entitlement Reserved
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="text-xs text-slate-600">
                                {item.description}
                              </p>
                              {lockedByDependency ? (
                                <p className="text-[11px] font-medium text-rose-700 flex items-center gap-1">
                                  <GitBranch className="h-3 w-3 shrink-0" />
                                  Unavailable: requires{' '}
                                  {missingParents.map((p) => p.label).join(' & ')}
                                </p>
                              ) : item.dependsOn.length > 0 ? (
                                <p className="text-[11px] text-slate-400 flex items-center gap-1">
                                  <GitBranch className="h-3 w-3 shrink-0" />
                                  Depends on:{' '}
                                  {item.dependsOn
                                    .map(
                                      (pk) =>
                                        catalog.find((c) => c.key === pk)?.label ??
                                        pk
                                    )
                                    .join(', ')}
                                </p>
                              ) : null}
                            </div>

                            <input
                              type="checkbox"
                              aria-label={item.label}
                              checked={enabled}
                              disabled={lockedByDependency}
                              onChange={(e) =>
                                handleToggleFeature(item, e.target.checked)
                              }
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer disabled:cursor-not-allowed"
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          {/* Section 05 — Advanced Feature Levels */}
          <section
            id="sec-05"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 05
              </span>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
                Advanced Feature Capability Levels (Hybrid Model)
              </h2>
              <p className="text-xs text-slate-500">
                Configure capability depth (Basic, Advanced, Premium) for enabled advanced modules. Disabled modules never grant level access.
              </p>
            </div>

            <div className="space-y-4">
              {hybridModules.map((mod) => {
                const isEnabled = Boolean(features[mod.key]);
                const activeLevel =
                  featureLevels[mod.key] ?? mod.defaultLevel ?? 'BASIC';
                return (
                  <div
                    key={mod.key}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isEnabled
                        ? 'border-slate-200 bg-white'
                        : 'border-slate-200 bg-slate-50 opacity-75'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          {mod.label}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {mod.description}
                        </p>
                      </div>
                      {isEnabled ? (
                        <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800">
                          Enabled · {activeLevel}
                        </Badge>
                      ) : (
                        <Badge className="border-slate-200 bg-slate-100 text-slate-500">
                          <Lock className="h-3 w-3" />
                          Disabled in Section 04
                        </Badge>
                      )}
                    </div>

                    {!isEnabled ? (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                        Enable <strong>{mod.label}</strong> in Section 04 above to select a capability level.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {(['BASIC', 'ADVANCED', 'PREMIUM'] as const).map((lvl) => {
                          const selected = activeLevel === lvl;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                setFeatureLevels((prev) => ({
                                  ...prev,
                                  [mod.key]: lvl,
                                }))
                              }
                              className={`text-left rounded-lg border p-3 transition-all cursor-pointer ${
                                selected
                                  ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-slate-900">
                                  {lvl}
                                </span>
                                {selected ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                                ) : null}
                              </div>
                              <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                                {mod.levelDescriptions?.[lvl] ??
                                  `${lvl} feature tier behavior.`}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 06 — Subscription Policies */}
          <section
            id="sec-06"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 06
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Subscription Policies & Lifecycle Governance
              </h2>
              <p className="text-xs text-slate-500">
                Control whether hostels can newly subscribe or request upgrades/downgrades onto this plan. Existing subscribers stay version-pinned.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptNewSubscriptions}
                  onChange={(e) => setAcceptNewSubscriptions(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">
                    Accept New Initial Subscriptions
                  </strong>
                  <span className="text-slate-500">
                    Allow unsubscribed hostels to request this plan.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptUpgradeRequests}
                  onChange={(e) => setAcceptUpgradeRequests(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">
                    Accept Hostel Admin Requests
                  </strong>
                  <span className="text-slate-500">
                    Expose in Hostel Admin upgrade catalog when Active.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={upgradeEligible}
                  onChange={(e) => setUpgradeEligible(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">
                    Upgrade Target Eligible
                  </strong>
                  <span className="text-slate-500">
                    Hostels on smaller plans may upgrade to this plan.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downgradeEligible}
                  onChange={(e) => setDowngradeEligible(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">
                    Downgrade Target Eligible
                  </strong>
                  <span className="text-slate-500">
                    Existing buildings & student records remain preserved on downgrade.
                  </span>
                </span>
              </label>
            </div>

            {mode === 'edit' ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-900 flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0 text-indigo-700" />
                <span>
                  Modifying an existing plan always publishes{' '}
                  <strong>v{targetVersion}</strong> as an immutable snapshot.
                  Existing hostels on older versions are untouched until explicit renewal or migration.
                </span>
              </div>
            ) : null}
          </section>

          {/* Section 07 — Review & Publish */}
          <section
            id="sec-07"
            className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
          >
            <div className="border-b border-slate-100 pb-3">
              <span className="text-xs font-mono font-semibold text-indigo-600">
                SECTION 07
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Review & Publish
              </h2>
              <p className="text-xs text-slate-500">
                Verify commercial summary and validation status before persisting to Control DB.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
              <div>
                <span className="text-slate-500">Identity</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {name.trim() || '—'} ({normalizedCode || '—'})
                </p>
              </div>
              <div>
                <span className="text-slate-500">Price & Term</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {formatPaise(Math.max(0, parsedPricePaise), currency)} /{' '}
                  {durationUnit === 'CUSTOM'
                    ? 'Custom'
                    : `${parsedDurationValue} ${durationUnit}`}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Capacity</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {parsedMaxBuildings}B · {parsedMaxStudents} Active Students
                </p>
              </div>
              <div>
                <span className="text-slate-500">Enabled Features</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {enabledFeaturesCount} toggles enabled
                </p>
              </div>
              <div>
                <span className="text-slate-500">Grace Policy</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {parsedGraceDays} day(s) ·{' '}
                  {acceptNewSubscriptions ? 'Publicly Requestable' : 'Restricted'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Auto-Assign Behavior</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  Catalog Only (No Auto-Assign)
                </p>
              </div>
            </div>

            {mode === 'edit' ? (
              <Input
                id="builder-reason"
                label="Version Change Audit Reason"
                placeholder="e.g. Updated student quota and elevated analytics level for v2"
                value={versionReason}
                onChange={(e) => setVersionReason(e.target.value)}
                required
              />
            ) : null}

            {validationErrors.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">Fix before publishing:</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {validationErrors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                All plan identity, capacity, dependency, and hybrid capability validations passed.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={onBack}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || validationErrors.length > 0}
              >
                <Layers className="h-4 w-4" />
                {saving
                  ? 'Saving Plan...'
                  : mode === 'edit'
                    ? `Publish Plan Version v${targetVersion}`
                    : 'Create Subscription Plan'}
              </Button>
            </div>
          </section>
        </form>

        {/* Right Sticky Live Preview */}
        <div className="xl:col-span-4 xl:sticky xl:top-20">
          <PlanPreviewCard
            name={name}
            code={code}
            subtitle={subtitle}
            description={description}
            isRecommended={isRecommended}
            recommendedLabel={recommendedLabel}
            pricePaise={Number.isNaN(parsedPricePaise) ? 0 : parsedPricePaise}
            currency={currency}
            durationValue={parsedDurationValue || 1}
            durationUnit={durationUnit}
            maxBuildings={parsedMaxBuildings || 1}
            maxStudents={parsedMaxStudents || 0}
            gracePeriodDays={parsedGraceDays || 0}
            customStartPolicy={customStartPolicy}
            renewalPolicy={renewalPolicy}
            features={features}
            featureLevels={featureLevels}
            catalog={catalog}
            isEditMode={mode === 'edit'}
            targetVersionNumber={targetVersion}
          />
        </div>
      </div>
    </div>
  );
}
