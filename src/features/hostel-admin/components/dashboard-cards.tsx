import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface DashboardSectionHeaderProps {
  title: string;
  subtitle?: string;
}

export function DashboardSectionHeader({
  title,
  subtitle,
}: DashboardSectionHeaderProps) {
  return (
    <div>
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      {subtitle ? (
        <p className="mt-0.5 text-sm text-slate-600">{subtitle}</p>
      ) : null}
    </div>
  );
}

export type StatTone =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'purple'
  | 'cyan'
  | 'slate';

const TONE_CLASSES: Record<
  StatTone,
  { card: string; iconBox: string; value: string }
> = {
  blue: {
    card: 'bg-[#EFF6FF] border-blue-200/80',
    iconBox:
      'bg-gradient-to-br from-blue-500 to-blue-700 text-white border-transparent shadow-sm',
    value: 'text-slate-900',
  },
  emerald: {
    card: 'bg-[#ECFDF5] border-emerald-200/80',
    iconBox:
      'bg-gradient-to-br from-emerald-500 to-emerald-700 text-white border-transparent shadow-sm',
    value: 'text-emerald-950',
  },
  amber: {
    card: 'bg-[#FFFBEB] border-amber-200/80',
    iconBox:
      'bg-gradient-to-br from-orange-400 to-orange-600 text-white border-transparent shadow-sm',
    value: 'text-amber-950',
  },
  rose: {
    card: 'bg-[#FFF1F2] border-rose-200/80',
    iconBox:
      'bg-gradient-to-br from-rose-500 to-red-600 text-white border-transparent shadow-sm',
    value: 'text-rose-950',
  },
  purple: {
    card: 'bg-purple-50 border-purple-200/80',
    iconBox:
      'bg-gradient-to-br from-purple-500 to-purple-700 text-white border-transparent shadow-sm',
    value: 'text-purple-950',
  },
  cyan: {
    card: 'bg-cyan-50 border-cyan-200/80',
    iconBox:
      'bg-gradient-to-br from-teal-500 to-cyan-600 text-white border-transparent shadow-sm',
    value: 'text-cyan-950',
  },
  slate: {
    card: 'bg-white border-slate-200',
    iconBox: 'bg-slate-100 text-slate-700 border-slate-200',
    value: 'text-slate-900',
  },
};

export interface DashboardStatCardProps {
  title: string;
  value: string | number;
  helperText: string;
  icon: LucideIcon;
  tone?: StatTone;
  footer?: ReactNode;
  valueClassName?: string;
}

export function DashboardStatCard({
  title,
  value,
  helperText,
  icon: Icon,
  tone = 'blue',
  footer,
  valueClassName,
}: DashboardStatCardProps) {
  const styles = TONE_CLASSES[tone];
  return (
    <div
      className={cn(
        'flex h-full flex-col justify-between overflow-hidden rounded-2xl border p-3.5 sm:p-4 lg:p-5 shadow-xs min-w-0',
        styles.card
      )}
    >
      <div className="flex items-start justify-between gap-2 sm:gap-3 min-w-0">
        <p className="min-w-0 text-xs sm:text-sm font-semibold leading-snug text-slate-700">
          {title}
        </p>
        <span
          className={cn(
            'flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl border',
            styles.iconBox
          )}
        >
          <Icon className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-2 sm:mt-3 min-w-0">
        <p
          className={cn(
            'text-lg sm:text-2xl font-bold tracking-tight leading-tight break-words',
            styles.value,
            valueClassName
          )}
        >
          {value}
        </p>
        <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs leading-snug text-slate-600">
          {helperText}
        </p>
        {footer ? <div className="mt-2">{footer}</div> : null}
      </div>
    </div>
  );
}

export type QuickActionTone = 'blue' | 'emerald' | 'orange' | 'purple' | 'teal';

const QUICK_ACTION_CLASSES: Record<
  QuickActionTone,
  { hover: string; iconBox: string }
> = {
  blue: {
    hover: 'hover:border-blue-300 hover:bg-blue-50/40',
    iconBox: 'bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-sm',
  },
  emerald: {
    hover: 'hover:border-emerald-300 hover:bg-emerald-50/40',
    iconBox:
      'bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-sm',
  },
  orange: {
    hover: 'hover:border-orange-300 hover:bg-orange-50/40',
    iconBox:
      'bg-gradient-to-br from-orange-400 to-orange-600 text-white shadow-sm',
  },
  purple: {
    hover: 'hover:border-purple-300 hover:bg-purple-50/40',
    iconBox:
      'bg-gradient-to-br from-purple-500 to-violet-700 text-white shadow-sm',
  },
  teal: {
    hover: 'hover:border-teal-300 hover:bg-teal-50/40',
    iconBox: 'bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-sm',
  },
};

export interface DashboardQuickActionProps {
  title: string;
  description: string;
  icon: LucideIcon;
  tone?: QuickActionTone;
  onClick: () => void;
}

export function DashboardQuickAction({
  title,
  description,
  icon: Icon,
  tone = 'blue',
  onClick,
}: DashboardQuickActionProps) {
  const styles = QUICK_ACTION_CLASSES[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group flex min-h-[60px] sm:min-h-[76px] w-full items-center justify-between gap-2 sm:gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 text-left shadow-xs transition-colors cursor-pointer min-w-0',
        styles.hover
      )}
    >
      <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
        <span
          className={cn(
            'flex h-10 w-10 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl',
            styles.iconBox
          )}
        >
          <Icon className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-bold leading-tight text-slate-900 sm:truncate">
            {title}
          </p>
          <p className="hidden sm:block truncate text-xs text-slate-600">
            {description}
          </p>
        </div>
      </div>
      <ArrowRight
        className="hidden sm:block h-5 w-5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-700"
        aria-hidden="true"
      />
    </button>
  );
}

export interface ActivityItem {
  id: string;
  title: string;
  subtitle: string;
  timestamp: string;
  icon: LucideIcon;
  tone?: StatTone;
}

export function RecentActivityList({
  items,
  emptyMessage,
}: {
  items: ActivityItem[];
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
        {emptyMessage}
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => {
        const Icon = item.icon;
        const tone = TONE_CLASSES[item.tone ?? 'slate'];
        return (
          <li
            key={item.id}
            className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span
                className={cn(
                  'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                  tone.iconBox
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {item.title}
                </p>
                <p className="text-xs text-slate-600">{item.subtitle}</p>
              </div>
            </div>
            <span className="shrink-0 text-xs text-slate-500">
              {item.timestamp}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
