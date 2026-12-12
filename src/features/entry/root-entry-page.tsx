import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { BrandMark } from '@/components/shared/brand-mark';
import {
  AuthApiError,
  fetchHostEntryResolution,
  type HostEntryResolution,
} from '@/lib/auth-api';
import { PortalLoginPage } from './portal-login-page';

interface RootEntryPageProps {
  initialEntry?: HostEntryResolution;
}

/**
 * Host-aware root entry page (`/`):
 * - Platform control host (e.g. master.s2prime.com) -> Super Master login
 * - Verified hostel custom domain (e.g. hostel-demo.s2prime.com) -> Hostel Admin login
 * - Unknown / unverified / suspended domain -> Fail-closed error (never falls back)
 */
export function RootEntryPage({ initialEntry }: RootEntryPageProps) {
  const [entry, setEntry] = useState<HostEntryResolution | null>(
    initialEntry ?? null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(!initialEntry);

  useEffect(() => {
    if (initialEntry) return;
    let active = true;
    setIsChecking(true);
    setErrorMessage(null);

    fetchHostEntryResolution()
      .then((resolved) => {
        if (!active) return;
        setEntry(resolved);
        setIsChecking(false);
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err instanceof AuthApiError
            ? err.message
            : 'This domain is not configured or verified for any hostel portal.';
        setEntry(null);
        setErrorMessage(message);
        setIsChecking(false);
      });

    return () => {
      active = false;
    };
  }, [initialEntry]);

  if (isChecking) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-slate-50 px-4 text-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
        <p className="mt-3 text-sm font-medium text-slate-700">
          Verifying portal domain…
        </p>
      </div>
    );
  }

  if (entry?.plane === 'CONTROL_PLANE') {
    return <PortalLoginPage role="super-master" />;
  }

  if (entry?.plane === 'TENANT_PLANE') {
    return <PortalLoginPage role="hostel-admin" />;
  }

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-14 sm:h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <BrandMark compact />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-rose-200 bg-white p-6 shadow-xs space-y-3">
          <div className="flex items-center gap-2.5 text-rose-700">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h1 className="text-base font-semibold text-slate-950">
              Portal Domain Unavailable
            </h1>
          </div>
          <p className="text-sm text-slate-600">
            {errorMessage ??
              'This domain is not registered or verified for any active portal.'}
          </p>
        </div>
      </main>
    </div>
  );
}
