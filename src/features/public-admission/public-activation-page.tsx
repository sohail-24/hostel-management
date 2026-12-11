import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import {
  AdmissionsApiError,
  createPublicAdmissionsApi,
  type PublicInvitationInfoDto,
} from '../../lib/admissions-api';

export function PublicActivationPage() {
  const { hostelSlug, token = '' } = useParams<{
    hostelSlug?: string;
    token: string;
  }>();
  const api = useMemo(
    () => createPublicAdmissionsApi(hostelSlug),
    [hostelSlug]
  );

  const [info, setInfo] = useState<PublicInvitationInfoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activated, setActivated] = useState<{
    studentCode: string;
    residencyStatus: string;
  } | null>(null);

  const loginPath = hostelSlug
    ? `/hostel/${encodeURIComponent(hostelSlug)}/student/login`
    : '/student/login';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    api
      .getInvitationInfo(token)
      .then((res) => {
        if (!active) return;
        setInfo(res);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof AdmissionsApiError || err instanceof Error
            ? err.message
            : 'Activation link is invalid, expired, or already used.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, token]);

  const handleActivate = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setSubmitError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await api.activateStudentAccount(token, {
        email: email.trim(),
        dateOfBirth: dateOfBirth.trim() || undefined,
        password,
      });
      setActivated(res);
    } catch (err) {
      setSubmitError(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Unable to activate student account.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm text-slate-600">
          Verifying Student Portal invitation...
        </p>
      </div>
    );
  }

  if (loadError || !info) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Invitation Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {loadError ?? 'This invitation link is no longer valid.'}
          </p>
        </div>
      </div>
    );
  }

  if (activated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Student Account Activated
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Welcome to <strong>{info.hostelName}</strong>! Your Student Code is{' '}
            <strong className="font-mono">{activated.studentCode}</strong>.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Status: Approved — Awaiting Bed Allocation. You can sign in to view
            your onboarding status and hostel notices right away.
          </p>
          <Link
            to={loginPath}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Go to Student Portal Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-emerald-700">
          <KeyRound className="h-5 w-5" />
          <h1 className="text-lg font-bold text-slate-900">
            Activate Student Account
          </h1>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {info.hostelName} · Invited account: <strong>{info.emailHint}</strong>{' '}
          · Expires {new Date(info.expiresAt).toLocaleString()}
        </p>

        {submitError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {submitError}
          </div>
        )}

        <form onSubmit={handleActivate} className="mt-5 space-y-3.5">
          <label className="block text-xs font-medium text-slate-700">
            Registered Email *
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Confirm your email address"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Date of Birth Verification (optional)
            <input
              type="date"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Set Portal Password * (minimum 8 characters)
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Confirm Password *
            <input
              required
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {submitting ? 'Activating Account...' : 'Activate Student Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
