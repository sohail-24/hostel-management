import { Building } from 'lucide-react';
import { cn } from '@/lib/cn';

interface BrandMarkProps {
  compact?: boolean;
  className?: string;
}

/** Unified application brand mark for HOSTEL MANAGEMENT. */
export function BrandMark({ compact = false, className }: BrandMarkProps) {
  return (
    <div className={cn('inline-flex items-center gap-2.5 min-w-0', className)}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
        <Building className="h-4.5 w-4.5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <span className="block truncate text-sm font-semibold tracking-wider text-slate-900">
          HOSTEL MANAGEMENT
        </span>
        {!compact ? (
          <span className="block truncate text-[11px] font-medium text-slate-500">
            Multi-Tenant Operations Platform
          </span>
        ) : null}
      </div>
    </div>
  );
}
