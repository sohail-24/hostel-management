import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FileEdit } from 'lucide-react';
import {
  AdmissionsApiError,
  createPublicAdmissionsApi,
  type PublicCorrectionChallengeDto,
} from '../../lib/admissions-api';

const FIELD_LABELS: Record<string, string> = {
  fullName: 'Full Name',
  dateOfBirth: 'Date of Birth (YYYY-MM-DD)',
  gender: 'Gender',
  mobile: 'Mobile Number',
  email: 'Email Address',
  residentialAddress: 'Residential Address',
  identityDocType: 'Identity Document Type',
  identityDocNumber: 'Identity Document Number (Last 4 Digits / Number)',
};

export function PublicCorrectionPage() {
  const { hostelSlug, token = '' } = useParams<{
    hostelSlug?: string;
    token: string;
  }>();
  const api = useMemo(
    () => createPublicAdmissionsApi(hostelSlug),
    [hostelSlug]
  );

  const [challenge, setChallenge] =
    useState<PublicCorrectionChallengeDto | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [doneRef, setDoneRef] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getCorrectionChallenge(token)
      .then((res) => {
        if (!active) return;
        setChallenge(res);
        setValues(res.currentValues);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof AdmissionsApiError || err instanceof Error
            ? err.message
            : 'Correction link is invalid or expired.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, token]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setSubmitting(true);
    setError(null);
    try {
      const updates: Record<string, string> = {};
      for (const field of challenge.requestedFields) {
        updates[field] = values[field] ?? '';
      }
      const res = await api.submitCorrection(token, updates);
      setDoneRef(res.applicationRef);
    } catch (err) {
      setError(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Failed to submit corrections.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm text-slate-600">Loading correction request...</p>
      </div>
    );
  }

  if (doneRef) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Corrections Submitted
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Application <strong>{doneRef}</strong> is back in Pending Review.
            This link has now expired and cannot be reused.
          </p>
        </div>
      </div>
    );
  }

  if (error || !challenge) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Correction Link Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {error ?? 'This single-use link is no longer valid.'}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            If your link expired, ask the Hostel Admin to reissue a fresh correction link.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-amber-800">
          <FileEdit className="h-5 w-5" />
          <h1 className="text-lg font-bold text-slate-900">
            Application Correction Request
          </h1>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {challenge.applicantName} · Ref:{' '}
          <strong>{challenge.applicationRef}</strong> · Expires{' '}
          {new Date(challenge.expiresAt).toLocaleString()}
        </p>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
          <p className="font-semibold">Warden Request Reason:</p>
          <p className="mt-1">{challenge.reason}</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          {challenge.requestedFields.map((field) => (
            <label
              key={field}
              className="block text-xs font-medium text-slate-700"
            >
              {FIELD_LABELS[field] ?? field} *
              {field === 'residentialAddress' ? (
                <textarea
                  required
                  rows={3}
                  value={values[field] ?? ''}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [field]: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              ) : (
                <input
                  required
                  type={field === 'dateOfBirth' ? 'date' : 'text'}
                  value={values[field] ?? ''}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [field]: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              )}
            </label>
          ))}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {submitting
              ? 'Resubmitting...'
              : 'Submit Corrected Details for Review'}
          </button>
        </form>
      </div>
    </div>
  );
}
