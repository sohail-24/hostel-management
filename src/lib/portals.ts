import type { PortalConfig, PortalRole } from '@/types/portal';
import type { HostelRegistrySummary } from './hostel-api';

/**
 * Portal registry ordered by mobile-first user priority:
 * 1. Student Portal (Phone-first primary audience)
 * 2. Hostel Admin (Mobile-first, tablet/desktop enhanced)
 * 3. Super Master (Desktop-optimized, fully responsive)
 */
export const PORTAL_CONFIGS: readonly PortalConfig[] = [
  {
    id: 'student',
    title: 'Student Portal',
    loginLabel: 'Student Login',
    shortLabel: 'Student',
    audienceLabel: 'Residents & Hostellers',
    responsiveStrategy: 'Phone-first',
    summary:
      'Access room allocation, attendance logs, fee receipts, notices, and support requests from your phone.',
    loginPath: '/student/login',
    workspacePath: '/student',
    identifierLabel: 'Student Code or Email',
    identifierPlaceholder: 'STU-267298',
    accentBadgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    accentIconBgClass: 'bg-emerald-600 text-white',
    accentButtonClass:
      'bg-emerald-700 text-white hover:bg-emerald-800 active:bg-emerald-900',
    accentRingClass: 'focus-visible:outline-emerald-700',
    accentActiveNavClass: 'text-emerald-700 bg-emerald-50/90',
    plannedModules: [
      {
        id: 'overview',
        label: 'Home',
        shortLabel: 'Home',
        description: 'Room status, upcoming fee reminders, and pinned hostel announcements.',
      },
      {
        id: 'room',
        label: 'Room & Bed',
        shortLabel: 'Room',
        description: 'Assigned room, bed allocation, and hostel residency details.',
      },
      {
        id: 'fees',
        label: 'Fees & Receipts',
        shortLabel: 'Fees',
        description: 'Fee schedule, payment history, and downloadable payment receipts.',
      },
      {
        id: 'complaints',
        label: 'Complaints',
        shortLabel: 'Help',
        description: 'Submit maintenance issues and track resolution status.',
      },
      {
        id: 'notices',
        label: 'Notices',
        shortLabel: 'Notices',
        description: 'Official hostel circulars and daily updates.',
      },
      {
        id: 'profile',
        label: 'Profile',
        shortLabel: 'Profile',
        description:
          'Personal details, original admission submission, and uploaded documents.',
      },
    ],
  },
  {
    id: 'hostel-admin',
    title: 'Hostel Admin Portal',
    loginLabel: 'Hostel Admin Login',
    shortLabel: 'Admin',
    audienceLabel: 'Wardens & Hostel Staff',
    responsiveStrategy: 'Mobile-first · Tablet & Desktop Ready',
    summary:
      'Manage admissions, rooms, beds, attendance, student fee collections, notices, and complaints for your hostel.',
    loginPath: '/admin/login',
    workspacePath: '/admin',
    identifierLabel: 'Admin Work Email',
    identifierPlaceholder: 'warden@hostel.example',
    accentBadgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    accentIconBgClass: 'bg-indigo-600 text-white',
    accentButtonClass:
      'bg-indigo-700 text-white hover:bg-indigo-800 active:bg-indigo-900',
    accentRingClass: 'focus-visible:outline-indigo-700',
    accentActiveNavClass: 'text-indigo-700 bg-indigo-50/90',
    plannedModules: [
      {
        id: 'overview',
        label: 'Financial Reports',
        shortLabel: 'Reports',
        description: 'Revenue by cycle, collections, outstanding dues, and overrides.',
      },
      {
        id: 'rooms',
        label: 'Accommodations & Pricing',
        shortLabel: 'Pricing',
        description: 'Buildings, rooms, beds, fee plans, and effective-dated rules.',
      },
      {
        id: 'admissions',
        label: 'Admissions & QR',
        shortLabel: 'Admissions',
        description: 'QR registration posters, application intake review, corrections, and student invitations.',
      },
      {
        id: 'allocations',
        label: 'Bed Holds & Transfers',
        shortLabel: 'Holds',
        description: 'Temporary candidate bed reservations and manual allocations/holds.',
      },
      {
        id: 'students',
        label: 'Students & Pro-Rata',
        shortLabel: 'Students',
        description: 'Residents, fee overrides, room transfers, and pro-rata previews.',
      },
      {
        id: 'fees',
        label: 'Finance & Business Management',
        shortLabel: 'Finance',
        description: 'Student income, expenses, cash/bank/UPI accounts, P&L, invoices, and financial audit.',
      },
      {
        id: 'notifications',
        label: 'Financial Notifications',
        shortLabel: 'Alerts',
        description: 'Customizable templates, channels, reminder sweeps, and logs.',
      },
      {
        id: 'subscription',
        label: 'Subscription & Plan',
        shortLabel: 'Subscription',
        description: 'Active plan, capacity limits, feature access, and upgrade requests.',
      },
    ],
  },
  {
    id: 'super-master',
    title: 'Super Master Console',
    loginLabel: 'Super Master Login',
    shortLabel: 'Super Master',
    audienceLabel: 'Platform Owner',
    responsiveStrategy: 'Desktop-optimized · Responsive',
    summary:
      'Govern isolated hostel tenants, custom domains, database secret references, subscriptions, and audit trails.',
    loginPath: '/',
    workspacePath: '/super-master',
    identifierLabel: 'Super Master Email',
    identifierPlaceholder: 'owner@platform.example',
    accentBadgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    accentIconBgClass: 'bg-slate-900 text-amber-300',
    accentButtonClass:
      'bg-slate-900 text-white hover:bg-slate-800 active:bg-slate-950',
    accentRingClass: 'focus-visible:outline-slate-900',
    accentActiveNavClass: 'text-slate-900 bg-slate-100',
    plannedModules: [
      {
        id: 'overview',
        label: 'Control Plane',
        shortLabel: 'Control',
        description: 'Platform health, active hostels, and domain resolution status.',
      },
      {
        id: 'hostels',
        label: 'Hostel Registry',
        shortLabel: 'Hostels',
        description: 'Provision isolated Neon projects, activation status, and initial admins.',
      },
      {
        id: 'subscriptions',
        label: 'Subscription Management',
        shortLabel: 'Subscriptions',
        description: 'Manage plans, versioning, entitlements, upgrade requests, and billing.',
      },
      {
        id: 'domains',
        label: 'Custom Domains',
        shortLabel: 'Domains',
        description: 'Hostname-to-hostel mappings and SSL verification state.',
      },
      {
        id: 'integrations',
        label: 'Integrations & Secrets',
        shortLabel: 'Integrations',
        description: 'Per-hostel Razorpay/Resend refs and global OAuth, WhatsApp, and R2.',
      },
      {
        id: 'audit',
        label: 'Platform Audits',
        shortLabel: 'Audits',
        description: 'Immutable control-plane security and provisioning logs.',
      },
    ],
  },
] as const;

export function getPortalConfig(role: PortalRole): PortalConfig {
  const match = PORTAL_CONFIGS.find((portal) => portal.id === role);
  if (!match) {
    throw new Error(`Unknown portal role: ${role}`);
  }
  return match;
}

export interface ResolvedPortalPaths {
  readonly loginPath: string;
  readonly workspacePath: string;
  readonly entryPath: string;
}

/**
 * Resolves login, workspace, and entry routes for either standard custom domains
 * or local-development `/hostel/:hostelSlug/...` paths.
 */
export function resolvePortalPaths(
  role: PortalRole,
  hostelSlug?: string
): ResolvedPortalPaths {
  const portal = getPortalConfig(role);
  const trimmedSlug = hostelSlug?.trim().toLowerCase();

  if (!trimmedSlug || role === 'super-master') {
    return {
      loginPath: portal.loginPath,
      workspacePath: portal.workspacePath,
      entryPath: '/',
    };
  }

  const encoded = encodeURIComponent(trimmedSlug);
  const roleSegment = role === 'hostel-admin' ? 'admin' : 'student';
  return {
    loginPath: `/hostel/${encoded}/${roleSegment}/login`,
    workspacePath: `/hostel/${encoded}/${roleSegment}`,
    entryPath: `/hostel/${encoded}`,
  };
}

export interface HostelAdminPortalAccess {
  readonly available: boolean;
  readonly href: string | null;
  readonly mode: 'DEV_PATH' | 'PRODUCTION_DOMAIN';
  readonly disabledReason: string | null;
}

/**
 * Resolves the environment-appropriate Admin Portal login destination for any registered hostel.
 * - Local development uses dynamic Stage 03D slug routing (`/hostel/:slug/admin/login`).
 * - Production strictly requires an ACTIVE hostel and ACTIVE, VERIFIED custom domain (`https://<host>/admin/login`).
 * - Never generates development slug URLs in production and never hardcodes hostel slugs.
 */
export function resolveHostelAdminPortalAccess(
  hostel: Pick<
    HostelRegistrySummary,
    'hostelSlug' | 'hostelStatus' | 'domain' | 'database' | 'readiness'
  >,
  options?: { isDevelopment?: boolean }
): HostelAdminPortalAccess {
  const isDev =
    options?.isDevelopment ??
    (import.meta.env.DEV ||
      import.meta.env.VITE_ENABLE_DEV_TENANT_PATHS === 'true');
  const mode = isDev ? 'DEV_PATH' : 'PRODUCTION_DOMAIN';

  if (
    hostel.hostelStatus === 'SUSPENDED' ||
    hostel.hostelStatus === 'ARCHIVED'
  ) {
    return {
      available: false,
      href: null,
      mode,
      disabledReason: 'Hostel is suspended or archived.',
    };
  }

  if (
    !hostel.database ||
    hostel.database.configStatus !== 'ACTIVE' ||
    !hostel.readiness.databaseConnected ||
    !hostel.readiness.schemaCompatible
  ) {
    return {
      available: false,
      href: null,
      mode,
      disabledReason:
        'Connect and initialize a compatible hostel database first.',
    };
  }

  if (isDev) {
    const { loginPath } = resolvePortalPaths('hostel-admin', hostel.hostelSlug);
    return {
      available: true,
      href: loginPath,
      mode: 'DEV_PATH',
      disabledReason: null,
    };
  }

  if (hostel.hostelStatus !== 'ACTIVE') {
    return {
      available: false,
      href: null,
      mode: 'PRODUCTION_DOMAIN',
      disabledReason:
        'Activate this hostel before opening its production Admin Portal.',
    };
  }

  const domain = hostel.domain;
  const hostname = domain?.hostname.trim().toLowerCase() ?? '';
  if (!domain || !hostname) {
    return {
      available: false,
      href: null,
      mode: 'PRODUCTION_DOMAIN',
      disabledReason:
        'Configure a custom domain to open the production Admin Portal.',
    };
  }

  if (domain.domainStatus !== 'ACTIVE') {
    return {
      available: false,
      href: null,
      mode: 'PRODUCTION_DOMAIN',
      disabledReason:
        'Enable the primary custom domain before opening the production Admin Portal.',
    };
  }

  if (domain.verificationStatus !== 'VERIFIED') {
    return {
      available: false,
      href: null,
      mode: 'PRODUCTION_DOMAIN',
      disabledReason:
        'Verify custom domain DNS ownership before opening the production Admin Portal.',
    };
  }

  return {
    available: true,
    href: `https://${hostname}/admin/login`,
    mode: 'PRODUCTION_DOMAIN',
    disabledReason: null,
  };
}
