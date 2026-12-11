import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BrandMark } from '@/components/shared/brand-mark';
import { PortalIcon } from '@/components/shared/portal-icon';
import { AuthApiError, fetchDevTenantAvailability, loginPortal } from '@/lib/auth-api';
import { cn } from '@/lib/cn';
import {
  getPortalConfig,
  PORTAL_CONFIGS,
  resolvePortalPaths,
} from '@/lib/portals';
import type { PortalRole } from '@/types/portal';

interface PortalLoginPageProps {
  role: PortalRole;
}

interface LoginLocationState {
  authError?: string;
  statusNotice?: string;
}

/**
 * Real server-authenticated login view for Super Master, Hostel Admin, and Student portals.
 * Rejects all invalid/arbitrary credentials and never substitutes mock sessions.
 */
export function PortalLoginPage({ role }: PortalLoginPageProps) {
  const { hostelSlug } = useParams<{ hostelSlug?: string }>();
  const activeHostelSlug = role === 'super-master' ? undefined : hostelSlug;
  const portal = getPortalConfig(role);
  const paths = resolvePortalPaths(role, activeHostelSlug);
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as LoginLocationState | null;

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    locationState?.authError ?? null
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(
    locationState?.statusNotice ?? null
  );
  const [resolvedHostelName, setResolvedHostelName] = useState<string | null>(
    null
  );
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    null
  );
  const [checkingAvailability, setCheckingAvailability] = useState(
    Boolean(activeHostelSlug)
  );

  useEffect(() => {
    setErrorMessage(locationState?.authError ?? null);
    setStatusNotice(locationState?.statusNotice ?? null);
    setPassword('');
  }, [
    role,
    activeHostelSlug,
    locationState?.authError,
    locationState?.statusNotice,
  ]);

  useEffect(() => {
    if (!activeHostelSlug) {
      setResolvedHostelName(null);
      setAvailabilityError(null);
      setCheckingAvailability(false);
      return;
    }

    let cancelled = false;
    setCheckingAvailability(true);
    setAvailabilityError(null);
    setResolvedHostelName(null);

    fetchDevTenantAvailability(activeHostelSlug)
      .then((info) => {
        if (cancelled) return;
        setResolvedHostelName(info.displayName);
        setAvailabilityError(null);
        setCheckingAvailability(false);
      })
      .catch((error) => {
        if (cancelled) return;
        const message =
          error instanceof AuthApiError
            ? error.message
            : 'Authentication service unavailable.';
        setResolvedHostelName(null);
        setAvailabilityError(message);
        setCheckingAvailability(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeHostelSlug]);

  const displayedError = availabilityError ?? errorMessage;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusNotice(null);

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage(
        `Please enter both your ${portal.identifierLabel.toLowerCase()} and password.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await loginPortal(role, trimmedIdentifier, password, activeHostelSlug);
      navigate(paths.workspacePath, { replace: true });
    } catch (error) {
      if (error instanceof AuthApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(
          'Authentication failed. Please verify your credentials and try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-14 sm:h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to={paths.entryPath} className="hover:opacity-85 transition-opacity">
            <BrandMark compact />
          </Link>

          {role === 'super-master' ? (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              Platform Control Portal
            </span>
          ) : (
            <Link
              to={paths.entryPath}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{activeHostelSlug ? 'Hostel Portals' : 'All Portals'}</span>
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'flex h-11 w-11 items-center justify-center rounded-xl',
                  portal.accentIconBgClass
                )}
              >
                <PortalIcon role={portal.id} className="h-5 w-5" />
              </span>
              <Badge className={portal.accentBadgeClass}>
                {portal.responsiveStrategy}
              </Badge>
            </div>

            <div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950">
                {portal.loginLabel}
              </h1>
              <p className="mt-1 text-sm text-slate-600">{portal.summary}</p>
            </div>
          </div>

          <div
            role="note"
            className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs leading-relaxed text-slate-600"
          >
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
              aria-hidden="true"
            />
            <span>
              {role === 'super-master'
                ? 'Authenticates against the Super Master Platform Control Database via secure HTTP-only session cookies.'
                : activeHostelSlug
                  ? checkingAvailability
                    ? `Verifying registered hostel "${activeHostelSlug}" and its isolated Neon database…`
                    : resolvedHostelName
                      ? `Connected to ${resolvedHostelName} (${activeHostelSlug}) via its isolated Neon database.`
                      : `Local dev route bound to registered hostel slug "${activeHostelSlug}" and its isolated Neon database.`
                  : 'Authenticates strictly against the active hostel database resolved from your verified custom domain.'}
            </span>
          </div>

          {statusNotice ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 p-3 text-xs sm:text-sm leading-relaxed text-emerald-900"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <span>{statusNotice}</span>
            </div>
          ) : null}

          {displayedError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 p-3 text-xs sm:text-sm leading-relaxed text-red-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{displayedError}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Input
              id={`${portal.id}-identifier`}
              type={role === 'student' ? 'text' : 'email'}
              autoComplete="username"
              label={portal.identifierLabel}
              placeholder={portal.identifierPlaceholder}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              disabled={isSubmitting}
              required
            />

            <div className="space-y-1.5">
              <label
                htmlFor={`${portal.id}-password`}
                className="block text-sm font-medium text-slate-800"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id={`${portal.id}-password`}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={isSubmitting}
                  required
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-12 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              size="lg"
              fullWidth
              disabled={isSubmitting || Boolean(availabilityError)}
              className={portal.accentButtonClass}
            >
              <span>
                {isSubmitting ? 'Signing In…' : `Sign in to ${portal.title}`}
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          {role !== 'super-master' ? (
            <div className="border-t border-slate-200/80 pt-4">
              <p className="text-xs font-medium text-slate-500 mb-2">
                Switch tenant portal
              </p>
              <div className="flex flex-wrap gap-2">
                {PORTAL_CONFIGS.filter(
                  (item) => item.id !== portal.id && item.id !== 'super-master'
                ).map((other) => {
                  const target = resolvePortalPaths(other.id, activeHostelSlug);
                  return (
                    <Link
                      key={other.id}
                      to={target.loginPath}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors"
                    >
                      <PortalIcon role={other.id} className="h-3.5 w-3.5" />
                      <span>{other.loginLabel}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
