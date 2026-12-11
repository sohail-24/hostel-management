import { Building2, CheckCircle2, Layers, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatPaise } from '@/lib/hostel-billing-api';
import {
  type CustomStartPolicy,
  type DurationUnit,
  type FeatureCatalogItemDto,
  type FeatureLevel,
  type RenewalPolicy,
} from '@/lib/subscription-api';

interface PlanPreviewCardProps {
  name: string;
  code: string;
  subtitle: string;
  description: string;
  isRecommended: boolean;
  recommendedLabel: string;
  pricePaise: number;
  currency: string;
  durationValue: number;
  durationUnit: DurationUnit;
  maxBuildings: number;
  maxStudents: number;
  gracePeriodDays: number;
  customStartPolicy: CustomStartPolicy;
  renewalPolicy: RenewalPolicy;
  features: Record<string, boolean>;
  featureLevels: Record<string, FeatureLevel>;
  catalog: readonly FeatureCatalogItemDto[];
  isEditMode: boolean;
  targetVersionNumber: number;
}

export function PlanPreviewCard({
  name,
  code,
  subtitle,
  description,
  isRecommended,
  recommendedLabel,
  pricePaise,
  currency,
  durationValue,
  durationUnit,
  maxBuildings,
  maxStudents,
  gracePeriodDays,
  customStartPolicy,
  renewalPolicy,
  features,
  featureLevels,
  catalog,
  isEditMode,
  targetVersionNumber,
}: PlanPreviewCardProps) {
  const enabledOperationalCount = catalog.filter(
    (item) => !item.isFutureModule && Boolean(features[item.key])
  ).length;
  const totalOperationalCount = catalog.filter(
    (item) => !item.isFutureModule
  ).length;
  const hybridModules = catalog.filter((item) => item.supportsLevels);

  return (
    <aside className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-indigo-600" />
          Live Plan Preview
        </span>
        <Badge className="border-amber-200 bg-amber-50 text-amber-800 text-[11px]">
          Unsaved Draft · v{targetVersionNumber}
        </Badge>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {name.trim() || 'Untitled Plan'}
            </h3>
            <p className="text-xs font-mono text-slate-500">
              {code.trim().toUpperCase() || 'PLAN_CODE'}
            </p>
          </div>
          {isRecommended ? (
            <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
              <Sparkles className="h-3 w-3" />
              {recommendedLabel.trim() || 'Recommended'}
            </Badge>
          ) : null}
        </div>
        {subtitle.trim() ? (
          <p className="text-xs font-medium text-slate-700">{subtitle.trim()}</p>
        ) : null}
        {description.trim() ? (
          <p className="text-xs text-slate-500 line-clamp-3">
            {description.trim()}
          </p>
        ) : null}
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5">
        <p className="text-2xl font-bold text-slate-900">
          {formatPaise(Math.max(0, pricePaise), currency)}
        </p>
        <p className="text-xs text-slate-600 mt-0.5">
          per{' '}
          {durationUnit === 'CUSTOM'
            ? 'Custom billing schedule'
            : `${Math.max(1, durationValue)} ${durationUnit.toLowerCase()}`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="rounded-lg border border-slate-200 p-2.5">
          <span className="text-slate-500 flex items-center gap-1">
            <Building2 className="h-3.5 w-3.5 text-slate-600" />
            Max Buildings
          </span>
          <p className="mt-1 text-base font-bold text-slate-900">
            {Math.max(1, maxBuildings)}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 p-2.5">
          <span className="text-slate-500 flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-slate-600" />
            Active Students
          </span>
          <p className="mt-1 text-base font-bold text-slate-900">
            {Math.max(0, maxStudents)}
          </p>
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-600">Operational Features Enabled</span>
          <span className="font-semibold text-slate-900">
            {enabledOperationalCount} / {totalOperationalCount}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-600">Grace Period</span>
          <span className="font-medium text-slate-900">
            {Math.max(0, gracePeriodDays)} day(s)
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-600">Start / Renewal</span>
          <span className="font-medium text-slate-900">
            {customStartPolicy === 'ALLOW_CUSTOM_START'
              ? 'Custom Start'
              : 'Immediate'}{' '}
            · {renewalPolicy === 'MANUAL' ? 'Manual' : 'Auto Reminder'}
          </span>
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3">
        <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
          Advanced Capability Levels
        </p>
        <div className="space-y-1.5 text-xs">
          {hybridModules.map((mod) => {
            const enabled = Boolean(features[mod.key]);
            const level = featureLevels[mod.key] ?? mod.defaultLevel ?? 'BASIC';
            return (
              <div
                key={mod.key}
                className="flex items-center justify-between rounded-md border border-slate-200 px-2.5 py-1.5"
              >
                <span className="text-slate-700">{mod.label}</span>
                {enabled ? (
                  <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800 text-[10px]">
                    <CheckCircle2 className="h-3 w-3" />
                    {level}
                  </Badge>
                ) : (
                  <span className="text-[11px] text-slate-400">Disabled</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500 border border-slate-200">
        {isEditMode
          ? 'Preview only. Publishing saves a new immutable version without altering existing subscribers.'
          : 'Preview only. Saving creates the plan in the catalog without assigning any hostel.'}
      </p>
    </aside>
  );
}
