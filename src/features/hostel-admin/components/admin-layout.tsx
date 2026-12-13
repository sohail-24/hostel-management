import { useState, type ReactNode } from 'react';
import {
  BedDouble,
  Bell,
  Building2,
  CreditCard,
  Layers,
  LayoutGrid,
  LogOut,
  Menu,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BrandMark } from '@/components/shared/brand-mark';
import type { AuthenticatedSessionInfo } from '@/lib/auth-api';
import { cn } from '@/lib/cn';
import type { PortalConfig, PortalNavItem } from '@/types/portal';

const SIDEBAR_ORDER = [
  'overview',
  'admissions',
  'students',
  'rooms',
  'allocations',
  'fees',
  'notifications',
  'subscription',
] as const;

function getAdminNavIcon(moduleId: string) {
  switch (moduleId) {
    case 'overview':
      return LayoutGrid;
    case 'admissions':
      return UserPlus;
    case 'students':
      return Users;
    case 'rooms':
      return Building2;
    case 'allocations':
      return BedDouble;
    case 'fees':
      return CreditCard;
    case 'notifications':
      return Bell;
    case 'subscription':
      return Layers;
    default:
      return LayoutGrid;
  }
}

function sortAdminModules(
  modules: readonly PortalNavItem[]
): PortalNavItem[] {
  const rank = new Map<string, number>(SIDEBAR_ORDER.map((id, i) => [id, i]));
  return [...modules].sort(
    (a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99)
  );
}

interface AdminLayoutProps {
  portal: PortalConfig;
  activeModuleId: string;
  onSelectModule: (moduleId: string) => void;
  session: AuthenticatedSessionInfo;
  unreadAlertsCount: number;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
  children: ReactNode;
}

/**
 * Accessible, restrained layout shared across all Hostel Admin Portal modules.
 * Designed for clarity and effortless touch/desktop navigation.
 */
export function AdminLayout({
  portal,
  activeModuleId,
  onSelectModule,
  session,
  unreadAlertsCount,
  onLogout,
  isLoggingOut,
  children,
}: AdminLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const orderedModules = sortAdminModules(portal.plannedModules);
  const currentModule =
    orderedModules.find((m) => m.id === activeModuleId) ?? orderedModules[0];
  const hostelName = session.tenant?.displayName ?? 'Hostel Admin';
  const adminName = session.user.fullName?.trim() || 'Administrator';

  const handleSelect = (moduleId: string) => {
    onSelectModule(moduleId);
    setMobileMenuOpen(false);
  };

  const primaryBottomIds = new Set(['overview', 'admissions', 'students']);
  const bottomNavItems = orderedModules.filter((m) =>
    primaryBottomIds.has(m.id)
  );

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col">
      {/* Admin Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:block">
                <BrandMark compact />
              </div>
              <div className="hidden sm:block h-6 w-px bg-slate-200" />
              <div className="min-w-0">
                <p className="truncate text-sm sm:text-base font-bold text-slate-900">
                  {hostelName}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {currentModule?.label ?? 'Dashboard'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleSelect('admissions')}
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label={`Notifications (${unreadAlertsCount} unread)`}
              title="View admission alerts"
            >
              <Bell className="h-5 w-5" />
              {unreadAlertsCount > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-blue-600 px-1 text-[11px] font-bold text-white">
                  {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                </span>
              ) : null}
            </button>

            <div className="hidden md:flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
                <UserCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="max-w-[180px]">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {adminName}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {session.user.email}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                void onLogout();
              }}
              disabled={isLoggingOut}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">
                {isLoggingOut ? 'Signing Out…' : 'Sign Out'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Slide-Over Navigation Drawer (< lg) */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Hostel Admin navigation"
        >
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white border-r border-slate-200 shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {hostelName}
                </p>
                <p className="truncate text-xs text-slate-500">{adminName}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {orderedModules.map((item) => {
                const Icon = getAdminNavIcon(item.id);
                const active = item.id === activeModuleId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={cn(
                      'flex w-full min-h-[48px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-200'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-slate-200 p-3">
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => {
                  void onLogout();
                }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{isLoggingOut ? 'Signing Out…' : 'Sign Out'}</span>
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Body: Desktop Sidebar + Main Content */}
      <div className="flex flex-1">
        <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white">
          <div className="sticky top-16 flex h-[calc(100dvh-4rem)] flex-col justify-between p-4">
            <nav
              className="space-y-1.5 overflow-y-auto"
              aria-label="Hostel Admin sidebar"
            >
              {orderedModules.map((item) => {
                const Icon = getAdminNavIcon(item.id);
                const active = item.id === activeModuleId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer',
                      active
                        ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-200'
                        : 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-5 w-5 shrink-0',
                        active ? 'text-blue-600' : 'text-slate-500'
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <p className="font-semibold text-slate-900">Need help?</p>
              <p className="mt-1 leading-relaxed">
                Use the menu above to manage admissions, rooms, students, and
                hostel finances.
              </p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-7 lg:px-8 pb-24 lg:pb-10">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (< lg) */}
      <nav
        className="fixed bottom-0 inset-x-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Quick Admin navigation"
      >
        {bottomNavItems.map((item) => {
          const Icon = getAdminNavIcon(item.id);
          const active = item.id === activeModuleId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={cn(
                'flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-medium cursor-pointer',
                active ? 'text-blue-700 font-semibold' : 'text-slate-600'
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-medium text-slate-600 cursor-pointer"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
