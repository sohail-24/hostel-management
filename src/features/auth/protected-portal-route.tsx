import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  AuthApiError,
  fetchPortalSession,
  logoutPortal,
  type AuthenticatedSessionInfo,
} from '@/lib/auth-api';
import { getPortalConfig, resolvePortalPaths } from '@/lib/portals';
import type { PortalRole } from '@/types/portal';
import { MandatoryPasswordResetPanel } from './mandatory-password-reset-panel';

interface ProtectedPortalRouteProps {
  role: PortalRole;
  children: (props: {
    session: AuthenticatedSessionInfo;
    onLogout: () => Promise<void>;
    isLoggingOut: boolean;
    onRefreshSession: () => Promise<void>;
  }) => ReactNode;
}

/**
 * Verifies an active server-side HttpOnly session on mount before rendering any
 * protected portal workspace. Never trusts client storage or URL navigation alone.
 */
export function ProtectedPortalRoute({
  role,
  children,
}: ProtectedPortalRouteProps) {
  const { hostelSlug } = useParams<{ hostelSlug?: string }>();
  const activeHostelSlug = role === 'super-master' ? undefined : hostelSlug;
  const portal = getPortalConfig(role);
  const paths = resolvePortalPaths(role, activeHostelSlug);
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthenticatedSessionInfo | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    setSession(null);
    setIsChecking(true);
    setAuthError(null);

    fetchPortalSession(role, activeHostelSlug)
      .then((verifiedSession) => {
        if (!active) return;
        setSession(verifiedSession);
        setIsChecking(false);
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err instanceof AuthApiError
            ? err.message
            : 'Authentication required to access this portal.';
        setSession(null);
        setAuthError(message);
        setIsChecking(false);
      });

    return () => {
      active = false;
    };
  }, [role, activeHostelSlug]);

  const handleRefreshSession = useCallback(async () => {
    try {
      const verifiedSession = await fetchPortalSession(role, activeHostelSlug);
      setSession(verifiedSession);
    } catch {
      // Preserve current session state if background refresh fails transiently
    }
  }, [role, activeHostelSlug]);

  const handleLogout = async () => {
    if (!session) return;
    setIsLoggingOut(true);
    try {
      await logoutPortal(role, session.csrfToken, activeHostelSlug);
    } finally {
      setSession(null);
      setIsLoggingOut(false);
      navigate(paths.loginPath, { replace: true });
    }
  };

  if (isChecking) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-slate-50 px-4 text-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
        <p className="mt-3 text-sm font-medium text-slate-700">
          Verifying {portal.title} session…
        </p>
      </div>
    );
  }

  if (!session) {
    return (
      <Navigate
        to={paths.loginPath}
        replace
        state={authError ? { authError } : undefined}
      />
    );
  }

  if (session.user.mustResetPassword && role !== 'super-master') {
    return (
      <MandatoryPasswordResetPanel
        role={role}
        hostelSlug={activeHostelSlug}
        session={session}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
        onPasswordUpdated={(notice) => {
          setSession(null);
          navigate(paths.loginPath, {
            replace: true,
            state: { statusNotice: notice },
          });
        }}
      />
    );
  }

  return (
    <>
      {children({
        session,
        onLogout: handleLogout,
        isLoggingOut,
        onRefreshSession: handleRefreshSession,
      })}
    </>
  );
}
