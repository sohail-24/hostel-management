import { Badge } from '@/components/ui/badge';
import type { DatabaseHealthStatus } from '@/lib/database-api';
import type {
  DatabaseDisplayStatus,
  DomainVerificationStatus,
  HostelOnboardingStatus,
} from '@/lib/hostel-api';
import { cn } from '@/lib/cn';

const STATUS_STYLE: Record<DatabaseHealthStatus, string> = {
  CONNECTED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CONNECTING: 'bg-sky-50 text-sky-800 border-sky-200',
  DEGRADED: 'bg-amber-50 text-amber-800 border-amber-200',
  SCHEMA_MISMATCH: 'bg-orange-50 text-orange-800 border-orange-200',
  DISCONNECTED: 'bg-red-50 text-red-800 border-red-200',
  DISABLED: 'bg-slate-100 text-slate-600 border-slate-300',
  UNCONFIGURED: 'bg-slate-100 text-slate-700 border-slate-200',
};

const DOT_STYLE: Record<DatabaseHealthStatus, string> = {
  CONNECTED: 'bg-emerald-600',
  CONNECTING: 'bg-sky-600 animate-pulse',
  DEGRADED: 'bg-amber-500',
  SCHEMA_MISMATCH: 'bg-orange-600',
  DISCONNECTED: 'bg-red-600',
  DISABLED: 'bg-slate-400',
  UNCONFIGURED: 'bg-slate-400',
};

export function DatabaseStatusBadge({
  status,
  className,
}: {
  status: DatabaseHealthStatus;
  className?: string;
}) {
  return (
    <Badge className={cn(STATUS_STYLE[status], className)}>
      <span
        className={cn('h-1.5 w-1.5 rounded-full shrink-0', DOT_STYLE[status])}
        aria-hidden="true"
      />
      <span>{status.replace('_', ' ')}</span>
    </Badge>
  );
}

const ONBOARDING_STYLE: Record<HostelOnboardingStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  DATABASE_PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  DATABASE_CONNECTED: 'bg-sky-50 text-sky-800 border-sky-200',
  DOMAIN_PENDING: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  READY: 'bg-teal-50 text-teal-800 border-teal-200',
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  SUSPENDED: 'bg-red-50 text-red-800 border-red-200',
};

const ONBOARDING_DOT: Record<HostelOnboardingStatus, string> = {
  DRAFT: 'bg-slate-400',
  DATABASE_PENDING: 'bg-amber-500',
  DATABASE_CONNECTED: 'bg-sky-600',
  DOMAIN_PENDING: 'bg-indigo-600',
  READY: 'bg-teal-600',
  ACTIVE: 'bg-emerald-600',
  SUSPENDED: 'bg-red-600',
};

export function OnboardingStatusBadge({
  status,
  className,
}: {
  status: HostelOnboardingStatus;
  className?: string;
}) {
  return (
    <Badge className={cn(ONBOARDING_STYLE[status], className)}>
      <span
        className={cn('h-1.5 w-1.5 rounded-full shrink-0', ONBOARDING_DOT[status])}
        aria-hidden="true"
      />
      <span>{status.replace(/_/g, ' ')}</span>
    </Badge>
  );
}

const DOMAIN_STYLE: Record<DomainVerificationStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  FAILED: 'bg-red-50 text-red-800 border-red-200',
  REVOKED: 'bg-slate-100 text-slate-600 border-slate-300',
};

export function DomainVerificationBadge({
  status,
  className,
}: {
  status: DomainVerificationStatus;
  className?: string;
}) {
  return (
    <Badge className={cn(DOMAIN_STYLE[status], className)}>
      <span>{status}</span>
    </Badge>
  );
}

const DB_DISPLAY_STYLE: Record<DatabaseDisplayStatus, string> = {
  NOT_CONFIGURED: 'bg-slate-100 text-slate-700 border-slate-200',
  DATABASE_DISCONNECTED: 'bg-red-50 text-red-800 border-red-200',
  NOT_INITIALIZED: 'bg-amber-50 text-amber-800 border-amber-200',
  MIGRATING: 'bg-sky-50 text-sky-800 border-sky-200',
  CONNECTED: 'bg-sky-50 text-sky-800 border-sky-200',
  SCHEMA_MISMATCH: 'bg-orange-50 text-orange-800 border-orange-200',
  SCHEMA_COMPATIBLE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const DB_DISPLAY_DOT: Record<DatabaseDisplayStatus, string> = {
  NOT_CONFIGURED: 'bg-slate-400',
  DATABASE_DISCONNECTED: 'bg-red-600',
  NOT_INITIALIZED: 'bg-amber-500',
  MIGRATING: 'bg-sky-600 animate-pulse',
  CONNECTED: 'bg-sky-600',
  SCHEMA_MISMATCH: 'bg-orange-600',
  SCHEMA_COMPATIBLE: 'bg-emerald-600',
};

export function TenantDatabaseDisplayBadge({
  status,
  className,
}: {
  status: DatabaseDisplayStatus;
  className?: string;
}) {
  return (
    <Badge className={cn(DB_DISPLAY_STYLE[status], className)}>
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full shrink-0',
          DB_DISPLAY_DOT[status]
        )}
        aria-hidden="true"
      />
      <span>{status}</span>
    </Badge>
  );
}
