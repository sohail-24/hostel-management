import { useState, type FormEvent } from 'react';
import { AlertCircle, KeyRound, LogOut, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BrandMark } from '@/components/shared/brand-mark';
import { PortalIcon } from '@/components/shared/portal-icon';
import {
  AuthApiError,
  changePortalPassword,
  type AuthenticatedSessionInfo,
} from '@/lib/auth-api';
import { cn } from '@/lib/cn';
import { getPortalConfig } from '@/lib/portals';
import type { PortalRole } from '@/types/portal';

interface MandatoryPasswordResetPanelProps {
  role: PortalRole;
  hostelSlug?: string;
  session: AuthenticatedSessionInfo;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
  onPasswordUpdated: (notice: string) => void;
}

/**
 * Enforces mandatory first-login password rotation when the user account
 * carries `mustResetPassword === true`. Blocks workspace rendering until complete.
 */
export function MandatoryPasswordResetPanel({
  role,
  hostelSlug,
  session,
  onLogout,
  isLoggingOut,
  onPasswordUpdated,
}: MandatoryPasswordResetPanelProps) {
  const portal = getPortalConfig(role);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setErrorMessage('Please complete all three password fields.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setErrorMessage('New password must be between 8 and 128 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation password do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMessage('New password must differ from your current password.');
      return;
    }

    setSubmitting(true);
    try {
      await changePortalPassword(
        session.csrfToken,
        {
          currentPassword,
          newPassword,
          confirmPassword,
        },
        hostelSlug
      );
      onPasswordUpdated(
        'Your initial password has been updated. Please sign in with your new password.'
      );
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : 'Unable to update your password. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-14 sm:h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <BrandMark compact />
          <button
            type="button"
            onClick={() => {
              void onLogout();
            }}
            disabled={isLoggingOut || submitting}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isLoggingOut ? 'Signing Out…' : 'Sign Out'}</span>
          </button>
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
              <Badge className="bg-amber-50 text-amber-800 border-amber-200">
                First-Login Security Step
              </Badge>
            </div>

            <div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950">
                Set your permanent password
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Signed in as{' '}
                <span className="font-medium text-slate-900">
                  {session.user.email}
                </span>
                {session.tenant ? ` · ${session.tenant.displayName}` : ''}.
              </p>
            </div>
          </div>

          <div
            role="note"
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900"
          >
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <span>
              Your temporary bootstrap password must be changed before you can
              access the {portal.title}. After saving, you will sign in again
              with your new password.
            </span>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 p-3 text-xs sm:text-sm leading-relaxed text-red-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              label="Current Temporary Password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={submitting}
              required
            />
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              label="New Password (min 8 characters)"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              disabled={submitting}
              required
            />
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              label="Confirm New Password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={submitting}
              required
            />

            <Button
              type="submit"
              disabled={submitting}
              className={cn('w-full', portal.accentButtonClass)}
              size="lg"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting ? 'Updating Password…' : 'Update Password & Continue'}
              </span>
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
