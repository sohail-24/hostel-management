import { Building2, GraduationCap, ShieldCheck } from 'lucide-react';
import type { PortalRole } from '@/types/portal';

interface PortalIconProps {
  role: PortalRole;
  className?: string;
}

/** Consistent icon mapping across entry screens, login views, and portal shells. */
export function PortalIcon({ role, className = 'h-5 w-5' }: PortalIconProps) {
  switch (role) {
    case 'student':
      return <GraduationCap className={className} aria-hidden="true" />;
    case 'hostel-admin':
      return <Building2 className={className} aria-hidden="true" />;
    case 'super-master':
      return <ShieldCheck className={className} aria-hidden="true" />;
  }
}
