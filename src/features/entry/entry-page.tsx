import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Layers,
  Shield,
  Smartphone,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { BrandMark } from '@/components/shared/brand-mark';
import { PortalIcon } from '@/components/shared/portal-icon';
import { cn } from '@/lib/cn';
import { PORTAL_CONFIGS } from '@/lib/portals';

/**
 * Primary application entry screen for HOSTEL MANAGEMENT.
 * Mobile-first layout places Student Login first in comfortable thumb reach,
 * while desktop expands into an editorial two-column SaaS gateway.
 */
export function EntryPage() {
  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      {/* Clean top bar */}
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <BrandMark />
          <span className="hidden xs:inline-flex sm:inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Auth Protected
          </span>
        </div>
      </header>

      {/* Main entry workspace */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-6 sm:px-6 sm:py-10 lg:py-14">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
          {/* Brand & architectural positioning */}
          <section className="lg:col-span-5 space-y-5">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                Unified Hostel SaaS
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-4xl lg:leading-[1.15]">
                One platform for residents, hostel teams, and platform control.
              </h1>
              <p className="text-sm sm:text-base leading-relaxed text-slate-600">
                Select your portal below to continue. Designed mobile-first for
                students on smartphones while scaling cleanly for hostel staff
                and platform administrators.
              </p>
            </div>

            {/* Quiet desktop/tablet highlights without noisy card clutter */}
            <dl className="hidden sm:grid sm:grid-cols-3 lg:grid-cols-1 gap-4 border-t border-slate-200/80 pt-5">
              <div className="flex items-start gap-3">
                <Smartphone
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                <div>
                  <dt className="text-sm font-medium text-slate-900">
                    Phone-first for students
                  </dt>
                  <dd className="text-xs leading-relaxed text-slate-500">
                    Thumb-friendly navigation for room, attendance, fee receipts,
                    and notices.
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Layers
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700"
                  aria-hidden="true"
                />
                <div>
                  <dt className="text-sm font-medium text-slate-900">
                    Responsive hostel operations
                  </dt>
                  <dd className="text-xs leading-relaxed text-slate-500">
                    Fast mobile triage for wardens with full tablet and desktop
                    views.
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Shield
                  className="mt-0.5 h-4 w-4 shrink-0 text-slate-800"
                  aria-hidden="true"
                />
                <div>
                  <dt className="text-sm font-medium text-slate-900">
                    Isolated tenant boundaries
                  </dt>
                  <dd className="text-xs leading-relaxed text-slate-500">
                    Strict role separation across Student, Hostel Admin, and
                    Super Master portals.
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {/* Three clearly distinguishable portal entry points */}
          <section
            aria-labelledby="portal-entry-heading"
            className="lg:col-span-7"
          >
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <div className="border-b border-slate-200/80 px-4 py-3.5 sm:px-6 sm:py-4 flex items-center justify-between gap-2">
                <div>
                  <h2
                    id="portal-entry-heading"
                    className="text-sm font-semibold text-slate-900"
                  >
                    Portal Access
                  </h2>
                  <p className="text-xs text-slate-500">
                    Choose your role entry point
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-400">
                  Server-Verified
                </span>
              </div>

              <div className="divide-y divide-slate-200/80">
                {PORTAL_CONFIGS.map((portal) => (
                  <Link
                    key={portal.id}
                    to={portal.loginPath}
                    className={cn(
                      'group flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 px-4 py-4 sm:px-6 sm:py-5 transition-colors hover:bg-slate-50/90 active:bg-slate-100/70',
                      portal.accentRingClass
                    )}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <span
                        className={cn(
                          'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-[1.03]',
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
                        <p className="text-xs font-medium text-slate-500">
                          {portal.audienceLabel}
                        </p>
                        <p className="text-sm leading-snug text-slate-600">
                          {portal.summary}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end sm:pl-3 shrink-0">
                      <span
                        className={cn(
                          'inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors',
                          portal.accentButtonClass
                        )}
                      >
                        <span>Enter</span>
                        <ArrowRight
                          className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>HOSTEL MANAGEMENT · Unified Responsive Web Application</span>
          <span>Server-verified HTTP-only sessions · Isolated tenant databases</span>
        </div>
      </footer>
    </div>
  );
}
