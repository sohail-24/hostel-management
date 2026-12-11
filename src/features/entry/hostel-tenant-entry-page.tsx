import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { BrandMark } from '@/components/shared/brand-mark';
import { PortalIcon } from '@/components/shared/portal-icon';
import { cn } from '@/lib/cn';
import { PORTAL_CONFIGS, resolvePortalPaths } from '@/lib/portals';

/**
 * Local-development gateway for `/hostel/:hostelSlug` linking directly
 * to that tenant's Student Login and Hostel Admin Login pages.
 */
export function HostelTenantEntryPage() {
  const { hostelSlug } = useParams<{ hostelSlug: string }>();
  const tenantPortals = PORTAL_CONFIGS.filter(
    (portal) => portal.id !== 'super-master'
  );

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-14 sm:h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="hover:opacity-85 transition-opacity">
            <BrandMark compact />
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Platform Home</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8 sm:px-6">
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="border-b border-slate-200/80 px-5 py-4 sm:px-6 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Building2 className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>Local Development Tenant Route</span>
              </div>
              <Badge className="bg-slate-100 text-slate-700 border-slate-200 font-mono">
                {hostelSlug}
              </Badge>
            </div>
            <h1 className="text-lg sm:text-xl font-semibold text-slate-950">
              Choose your portal for this hostel
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Sessions resolve strictly against the registered hostel slug and
              its independent PostgreSQL database.
            </p>
          </div>

          <div className="divide-y divide-slate-200/80">
            {tenantPortals.map((portal) => {
              const paths = resolvePortalPaths(portal.id, hostelSlug);
              return (
                <Link
                  key={portal.id}
                  to={paths.loginPath}
                  className={cn(
                    'group flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 px-5 py-4 sm:px-6 sm:py-5 transition-colors hover:bg-slate-50/90',
                    portal.accentRingClass
                  )}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <span
                      className={cn(
                        'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                        portal.accentIconBgClass
                      )}
                    >
                      <PortalIcon role={portal.id} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-slate-950">
                          {portal.loginLabel}
                        </span>
                        <Badge className={portal.accentBadgeClass}>
                          {portal.responsiveStrategy}
                        </Badge>
                      </div>
                      <p className="text-xs leading-snug text-slate-600">
                        {portal.summary}
                      </p>
                    </div>
                  </div>

                  <span
                    className={cn(
                      'inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors',
                      portal.accentButtonClass
                    )}
                  >
                    <span>Open</span>
                    <ArrowRight
                      className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
}
