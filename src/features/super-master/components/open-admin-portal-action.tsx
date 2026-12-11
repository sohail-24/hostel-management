import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { HostelRegistrySummary } from '@/lib/hostel-api';
import { resolveHostelAdminPortalAccess } from '@/lib/portals';

interface OpenAdminPortalActionProps {
  hostel: Pick<
    HostelRegistrySummary,
    'hostelName' | 'hostelSlug' | 'hostelStatus' | 'domain' | 'database' | 'readiness'
  >;
  isDevelopment?: boolean;
  fullWidth?: boolean;
  showDisabledReason?: boolean;
}

/**
 * Environment-aware navigation link to a registered hostel's Admin login page.
 * Navigates cleanly without impersonation, cookie sharing, or automatic login.
 */
export function OpenAdminPortalAction({
  hostel,
  isDevelopment,
  fullWidth = false,
  showDisabledReason = false,
}: OpenAdminPortalActionProps) {
  const access = resolveHostelAdminPortalAccess(hostel, { isDevelopment });
  const baseClass = cn(
    'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors text-xs min-h-[36px] px-3 border',
    fullWidth && 'w-full'
  );

  if (access.available && access.href) {
    return (
      <a
        href={access.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open Admin Portal for ${hostel.hostelName}`}
        className={cn(
          baseClass,
          'border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100/80 hover:border-indigo-300'
        )}
      >
        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Open Admin Portal</span>
      </a>
    );
  }

  return (
    <div
      className={cn(
        fullWidth
          ? 'w-full'
          : 'inline-flex flex-col items-end text-right'
      )}
    >
      <button
        type="button"
        disabled
        title={access.disabledReason ?? 'Admin Portal unavailable'}
        aria-label={`Open Admin Portal unavailable for ${hostel.hostelName}: ${access.disabledReason ?? ''}`}
        className={cn(
          baseClass,
          'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
        )}
      >
        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Open Admin Portal</span>
      </button>
      {showDisabledReason && access.disabledReason ? (
        <p className="mt-1 max-w-[240px] text-[11px] leading-snug text-slate-500">
          {access.disabledReason}
        </p>
      ) : null}
    </div>
  );
}
