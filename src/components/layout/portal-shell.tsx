import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  ChevronRight,
  Compass,
  CreditCard,
  FileText,
  Globe,
  Home,
  KeyRound,
  Layers,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { BrandMark } from '@/components/shared/brand-mark';
import { PortalIcon } from '@/components/shared/portal-icon';
import type { AuthenticatedSessionInfo } from '@/lib/auth-api';
import { cn } from '@/lib/cn';
import type { PortalConfig, PortalRole } from '@/types/portal';

interface PortalShellProps {
  portal: PortalConfig;
  activeModuleId: string;
  onSelectModule: (moduleId: string) => void;
  session: AuthenticatedSessionInfo;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
  children: ReactNode;
}

function getModuleIcon(moduleId: string) {
  switch (moduleId) {
    case 'overview':
      return LayoutGrid;
    case 'room':
    case 'rooms':
      return Home;
    case 'fees':
      return CreditCard;
    case 'subscription':
    case 'subscriptions':
      return Layers;
    case 'complaints':
      return MessageSquare;
    case 'notices':
    case 'notifications':
      return Bell;
    case 'profile':
      return Users;
    case 'students':
    case 'attendance':
      return Users;
    case 'hostels':
      return Compass;
    case 'domains':
      return Globe;
    case 'integrations':
    case 'gateways':
      return KeyRound;
    case 'audit':
      return FileText;
    default:
      return LayoutGrid;
  }
}

/**
 * Unified responsive shell adapting navigation ergonomics per role priority:
 * - Student: Phone-first fixed bottom tab bar on mobile, clean rail on desktop.
 * - Hostel Admin: Mobile-first drawer + top bar, persistent sidebar on tablet/desktop.
 * - Super Master: Desktop-optimized governance sidebar, responsive drawer on tablet/phone.
 */
export function PortalShell({
  portal,
  activeModuleId,
  onSelectModule,
  session,
  onLogout,
  isLoggingOut,
  children,
}: PortalShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isStudent = portal.id === 'student';
  const isSuperMaster = portal.id === 'super-master';

  const handleModuleClick = (moduleId: string) => {
    onSelectModule(moduleId);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col">
      {/* Top application bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
        <div
          className={cn(
            'mx-auto flex h-14 sm:h-16 items-center justify-between gap-3 px-4 sm:px-6',
            isSuperMaster ? 'max-w-7xl' : 'max-w-6xl'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {!isStudent ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className={cn(
                  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer',
                  isSuperMaster ? 'lg:hidden' : 'md:hidden'
                )}
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
            ) : null}

            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-lg py-1 pr-2 hover:opacity-85 transition-opacity min-w-0"
              aria-label="Back to HOSTEL MANAGEMENT entry screen"
            >
              <BrandMark compact />
            </Link>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Badge className={cn('hidden sm:inline-flex', portal.accentBadgeClass)}>
              <PortalIcon role={portal.id} className="h-3.5 w-3.5" />
              <span>{session.user.email}</span>
            </Badge>
            <button
              type="button"
              onClick={() => {
                void onLogout();
              }}
              disabled={isLoggingOut}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isLoggingOut ? 'Signing Out…' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile slide-over drawer for Hostel Admin (< md) and Super Master (< lg) */}
      {!isStudent && mobileMenuOpen ? (
        <div
          className={cn(
            'fixed inset-0 z-50 flex',
            isSuperMaster ? 'lg:hidden' : 'md:hidden'
          )}
          role="dialog"
          aria-modal="true"
          aria-label={`${portal.title} navigation`}
        >
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[84vw] flex-col bg-white border-r border-slate-200 shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    portal.accentIconBgClass
                  )}
                >
                  <PortalIcon role={portal.id} className="h-4 w-4" />
                </span>
                <span className="truncate text-sm font-semibold text-slate-900">
                  {portal.title}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {portal.plannedModules.map((item) => {
                const Icon = getModuleIcon(item.id);
                const active = item.id === activeModuleId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleModuleClick(item.id)}
                    className={cn(
                      'flex w-full min-h-[46px] items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors cursor-pointer',
                      active
                        ? portal.accentActiveNavClass
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 opacity-40" aria-hidden="true" />
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-slate-200 p-3">
              <Link
                to="/"
                className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Exit to Portal Entry
              </Link>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main responsive body */}
      <div
        className={cn(
          'mx-auto flex w-full flex-1 gap-6 px-4 py-5 sm:px-6 sm:py-7',
          isSuperMaster ? 'max-w-7xl' : 'max-w-6xl',
          isStudent ? 'pb-24 md:pb-8' : 'pb-8'
        )}
      >
        {/* Tablet/Desktop navigation rail */}
        <aside
          className={cn(
            'hidden shrink-0 flex-col justify-between',
            isSuperMaster ? 'lg:flex lg:w-64' : 'md:flex md:w-60'
          )}
        >
          <div className="space-y-4">
            <div className="px-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                    portal.accentIconBgClass
                  )}
                >
                  <PortalIcon role={portal.id} className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {portal.title}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {portal.responsiveStrategy}
                  </p>
                </div>
              </div>
            </div>

            <nav aria-label={`${portal.title} sections`} className="space-y-1">
              {portal.plannedModules.map((item) => {
                const Icon = getModuleIcon(item.id);
                const active = item.id === activeModuleId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleModuleClick(item.id)}
                    className={cn(
                      'flex w-full min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors cursor-pointer',
                      active
                        ? portal.accentActiveNavClass
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <PortalContextNote role={portal.id} />
        </aside>

        {/* Active workspace canvas */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Phone-first fixed bottom navigation bar for Student Portal (< md) */}
      {isStudent ? (
        <nav
          aria-label="Student quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-sm md:hidden pb-safe"
        >
          <div className="grid grid-cols-5">
            {portal.plannedModules.map((item) => {
              const Icon = getModuleIcon(item.id);
              const active = item.id === activeModuleId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleModuleClick(item.id)}
                  className={cn(
                    'flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 pt-1.5 text-[11px] font-medium transition-colors cursor-pointer',
                    active ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-900'
                  )}
                >
                  <Icon
                    className={cn('h-4.5 w-4.5', active && 'stroke-[2.25]')}
                    aria-hidden="true"
                  />
                  <span className="truncate max-w-full">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

function PortalContextNote({ role }: { role: PortalRole }) {
  const label =
    role === 'super-master'
      ? 'Platform Control Plane'
      : role === 'hostel-admin'
        ? 'Isolated Hostel Tenant'
        : 'Student Self-Service';

  return (
    <div className="border-t border-slate-200/80 pt-3 px-2">
      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
        Boundary
      </p>
      <p className="mt-0.5 text-xs text-slate-600">{label}</p>
    </div>
  );
}
