import { ArrowUpRight, Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { PortalIcon } from '@/components/shared/portal-icon';
import { cn } from '@/lib/cn';
import type { PortalConfig } from '@/types/portal';

interface PortalPlaceholderPanelProps {
  portal: PortalConfig;
  activeModuleId: string;
  onSelectModule: (moduleId: string) => void;
  scopeNote: string;
  gridColumnsClass?: string;
}

/**
 * Clean Stage 02A placeholder view for independent portal development.
 * Intentionally avoids mock operational data or unapproved module implementations.
 */
export function PortalPlaceholderPanel({
  portal,
  activeModuleId,
  onSelectModule,
  scopeNote,
  gridColumnsClass = 'grid-cols-1 sm:grid-cols-2',
}: PortalPlaceholderPanelProps) {
  const activeModule =
    portal.plannedModules.find((item) => item.id === activeModuleId) ??
    portal.plannedModules[0];

  return (
    <div className="space-y-6">
      {/* Portal & module heading */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                portal.accentIconBgClass
              )}
            >
              <PortalIcon role={portal.id} className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-lg sm:text-xl font-semibold tracking-tight text-slate-950">
                {activeModule.label}
              </h1>
              <p className="truncate text-xs text-slate-500">
                {portal.title} · {portal.responsiveStrategy}
              </p>
            </div>
          </div>

          <Badge className={portal.accentBadgeClass}>Authenticated Session</Badge>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {activeModule.description}
        </p>

        <div className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-3 text-xs leading-relaxed text-slate-600">
          <Layers className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span>{scopeNote}</span>
        </div>
      </section>

      {/* Planned independent route modules */}
      <section aria-labelledby="planned-modules-heading" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2
            id="planned-modules-heading"
            className="text-xs font-semibold uppercase tracking-wider text-slate-500"
          >
            Portal Modules Ready for Upcoming Stages
          </h2>
        </div>

        <div className={cn('grid gap-3', gridColumnsClass)}>
          {portal.plannedModules.map((moduleItem) => {
            const isActive = moduleItem.id === activeModule.id;
            return (
              <button
                key={moduleItem.id}
                type="button"
                onClick={() => onSelectModule(moduleItem.id)}
                className={cn(
                  'group flex min-h-[76px] flex-col justify-between rounded-xl border p-4 text-left transition-colors cursor-pointer',
                  isActive
                    ? 'border-slate-900 bg-white ring-1 ring-slate-900/10'
                    : 'border-slate-200/80 bg-white/80 hover:border-slate-300 hover:bg-white'
                )}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-sm font-semibold text-slate-900">
                    {moduleItem.label}
                  </span>
                  <ArrowUpRight
                    className={cn(
                      'h-4 w-4 shrink-0 transition-opacity',
                      isActive
                        ? 'text-slate-900 opacity-100'
                        : 'text-slate-400 opacity-60 group-hover:opacity-100'
                    )}
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  {moduleItem.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
