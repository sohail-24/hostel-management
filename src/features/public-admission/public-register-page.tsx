import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  AdmissionsApiError,
  createPublicAdmissionsApi,
  type PublicQrRegistrationMeta,
} from '../../lib/admissions-api';

const STEP_TITLES = [
  'Personal Details',
  'Contact & Address',
  'Identity Details',
  'Student Photograph',
  'Review & Submit',
];

export function PublicRegisterPage() {
  const { hostelSlug, token = '' } = useParams<{
    hostelSlug?: string;
    token: string;
  }>();
  const api = useMemo(
    () => createPublicAdmissionsApi(hostelSlug),
    [hostelSlug]
  );

  const [meta, setMeta] = useState<PublicQrRegistrationMeta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const draftStorageKey = `hm:reg-draft:${hostelSlug ?? 'domain'}:${token}`;
  const [step, setStep] = useState(0);

  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('MALE');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [residentialAddress, setResidentialAddress] = useState('');
  const [identityDocType, setIdentityDocType] = useState('PASSPORT');
  const [identityDocNumber, setIdentityDocNumber] = useState('');

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoDimensions, setPhotoDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [confirmAccurate, setConfirmAccurate] = useState(false);

  useEffect(() => {
    setPhotoDimensions(null);
    if (!photoFile || typeof URL === 'undefined' || !URL.createObjectURL) {
      setPhotoPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [photoFile]);

  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `reg-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    applicationRef: string;
    sourceType: string;
    campaignName: string | null;
    submittedAt: string;
  } | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        if (parsed.fullName) setFullName(parsed.fullName);
        if (parsed.dateOfBirth) setDateOfBirth(parsed.dateOfBirth);
        if (parsed.gender) setGender(parsed.gender);
        if (parsed.mobile) setMobile(parsed.mobile);
        if (parsed.email) setEmail(parsed.email);
        if (parsed.residentialAddress)
          setResidentialAddress(parsed.residentialAddress);
        if (parsed.identityDocType) setIdentityDocType(parsed.identityDocType);
      }
    } catch {
      // Ignore draft restore errors
    }
  }, [draftStorageKey]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          fullName,
          dateOfBirth,
          gender,
          mobile,
          email,
          residentialAddress,
          identityDocType,
        })
      );
    } catch {
      // Ignore draft save errors
    }
  }, [
    draftStorageKey,
    fullName,
    dateOfBirth,
    gender,
    mobile,
    email,
    residentialAddress,
    identityDocType,
  ]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    api
      .getRegistrationMeta(token)
      .then((res) => {
        if (!active) return;
        setMeta(res);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof AdmissionsApiError || err instanceof Error
            ? err.message
            : 'This registration QR link is invalid or no longer active.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, token]);

  const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

  const validateFile = (file: File | null, label: string): string | null => {
    if (!file) return `${label} is required.`;
    if (file.size === 0) return `${label} cannot be empty.`;
    const mime = (file.type || '').trim().toLowerCase();
    if (!ALLOWED_PHOTO_MIMES.has(mime)) {
      return `Unsupported file format for ${label}. Please upload a JPEG, PNG, or WebP photograph.`;
    }
    const maxBytes = meta?.maxDocumentBytes ?? 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      return `${label} exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`;
    }
    return null;
  };

  const canMoveNext = (): string | null => {
    if (step === 0) {
      if (fullName.trim().length < 2) return 'Please enter your full name.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth))
        return 'Please enter your date of birth.';
    } else if (step === 1) {
      if (mobile.trim().length < 8)
        return 'Please enter a valid mobile number.';
      if (!email.includes('@')) return 'Please enter a valid email address.';
      if (residentialAddress.trim().length < 5)
        return 'Please enter your residential address.';
    } else if (step === 2) {
      const digits = identityDocNumber.replace(/\D/g, '');
      if (identityDocType === 'MASKED_AADHAAR' && digits.length < 4) {
        return 'Enter at least the last 4 digits (we never store full 12-digit Aadhaar).';
      }
      if (identityDocNumber.trim().length < 4) {
        return 'Please enter at least the last 4 characters/digits of your identity document.';
      }
    } else if (step === 3) {
      return validateFile(photoFile, 'Student Photograph');
    }
    return null;
  };

  const handleNext = () => {
    const err = canMoveNext();
    if (err) {
      setSubmitError(err);
      return;
    }
    setSubmitError(null);
    setStep((s) => Math.min(STEP_TITLES.length - 1, s + 1));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmAccurate) {
      setSubmitError(
        'Please confirm that your submitted details are accurate.'
      );
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const form = new FormData();
      form.set('idempotencyKey', idempotencyKey);
      form.set('fullName', fullName.trim());
      form.set('dateOfBirth', dateOfBirth.trim());
      form.set('gender', gender);
      form.set('mobile', mobile.trim());
      form.set('email', email.trim());
      form.set('residentialAddress', residentialAddress.trim());
      form.set('identityDocType', identityDocType);
      form.set('identityDocNumber', identityDocNumber.trim());
      form.set('confirmAccurate', 'true');
      if (photoFile) form.set('photo', photoFile);

      const res = await api.submitApplication(token, form);
      sessionStorage.removeItem(draftStorageKey);
      setSubmittedResult(res);
    } catch (err) {
      setSubmitError(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Unable to submit registration.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm text-slate-600">
          Validating hostel registration link...
        </p>
      </div>
    );
  }

  if (loadError || !meta) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Registration Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {loadError ?? 'This registration link is expired or inactive.'}
          </p>
        </div>
      </div>
    );
  }

  if (submittedResult) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <div className="w-full max-w-md rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-7 w-7" />
            <h1 className="text-lg font-bold text-slate-900">
              Application Submitted
            </h1>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Your hostel admission application for{' '}
            <strong>{meta.hostelName}</strong> has been received and queued for
            Warden review.
          </p>
          <div className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm">
            <p className="text-xs font-semibold uppercase text-emerald-800">
              Application Reference Number
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-950">
              {submittedResult.applicationRef}
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              Source: {submittedResult.campaignName || submittedResult.sourceType}
            </p>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Please save this reference number. If corrections are needed or once
            your application is approved, we will notify you by email.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="border-b border-slate-100 pb-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
            {meta.campaignName}
          </p>
          <h1 className="mt-1 text-xl font-bold text-slate-900">
            {meta.hostelName}
          </h1>
          {meta.description && (
            <p className="mt-1 text-xs text-slate-600">{meta.description}</p>
          )}
        </div>

        {/* Step Indicator */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>
              Step {step + 1} of {STEP_TITLES.length}
            </span>
            <span className="font-semibold text-slate-900">
              {STEP_TITLES[step]}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {STEP_TITLES.map((title, idx) => (
              <div
                key={title}
                className={`h-1.5 rounded-full ${
                  idx <= step ? 'bg-indigo-600' : 'bg-slate-200'
                }`}
              />
            ))}
          </div>
        </div>

        {submitError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
            {submitError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {step === 0 && (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-700">
                Full Name *
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Date of Birth *
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Gender *
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                >
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="NON_BINARY">Non-Binary</option>
                  <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
                </select>
              </label>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-700">
                Mobile Number *
                <input
                  required
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+919876543210"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Email Address * (used for corrections &amp; account invite)
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Residential Address *
                <textarea
                  required
                  rows={3}
                  value={residentialAddress}
                  onChange={(e) => setResidentialAddress(e.target.value)}
                  placeholder="House/Flat No, Street, City, State, PIN"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Privacy Protection: Full 12-digit Aadhaar is never required or stored. Choose any accepted ID or enter only the last 4 digits of your Masked Aadhaar.
                </p>
              </div>
              <label className="block text-xs font-medium text-slate-700">
                Identity Document Type *
                <select
                  value={identityDocType}
                  onChange={(e) => setIdentityDocType(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                >
                  {meta.identityDocOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                {identityDocType === 'MASKED_AADHAAR'
                  ? 'Last 4 Digits Only (e.g. 4321) *'
                  : 'Document Reference Number *'}
                <input
                  required
                  value={identityDocNumber}
                  onChange={(e) => setIdentityDocNumber(e.target.value)}
                  maxLength={identityDocType === 'MASKED_AADHAAR' ? 4 : 32}
                  placeholder={
                    identityDocType === 'MASKED_AADHAAR'
                      ? 'Last 4 digits (e.g. 4321)'
                      : 'Document number'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
                <label className="flex cursor-pointer flex-col gap-1.5 font-medium text-slate-800">
                  <span className="flex items-center gap-1.5">
                    <Upload className="h-4 w-4 text-indigo-600" />
                    Student Photograph — Required (JPEG, PNG or WebP · Max{' '}
                    {((meta?.maxDocumentBytes ?? 5 * 1024 * 1024) / (1024 * 1024)).toFixed(0)}{' '}
                    MB)
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const chosen = e.target.files?.[0] ?? null;
                      if (!chosen) {
                        setPhotoFile(null);
                        setSubmitError(null);
                        return;
                      }
                      const err = validateFile(chosen, 'Student Photograph');
                      if (err) {
                        setPhotoFile(null);
                        setSubmitError(err);
                        e.target.value = '';
                        return;
                      }
                      setSubmitError(null);
                      setPhotoFile(chosen);
                    }}
                    className="text-xs text-slate-600"
                  />
                </label>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Your original photograph is uploaded without quality compression.
                </p>
                {photoFile && (
                  <div className="mt-3 space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                    {photoPreviewUrl && (
                      <div className="flex justify-center rounded-lg bg-white p-2 border border-slate-200">
                        <img
                          src={photoPreviewUrl}
                          alt="Selected student photograph preview"
                          onLoad={(e) =>
                            setPhotoDimensions({
                              width: e.currentTarget.naturalWidth,
                              height: e.currentTarget.naturalHeight,
                            })
                          }
                          className="max-h-56 max-w-full w-auto h-auto rounded-lg object-contain"
                        />
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 font-medium text-emerald-800 break-all">
                        <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {photoFile.name} (
                          {photoFile.size >= 1024 * 1024
                            ? `${(photoFile.size / (1024 * 1024)).toFixed(2)} MB`
                            : `${Math.max(1, Math.round(photoFile.size / 1024))} KB`}
                          {photoDimensions
                            ? ` · ${photoDimensions.width} × ${photoDimensions.height} px`
                            : ''}
                          )
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoFile(null);
                          setSubmitError(null);
                        }}
                        className="text-[11px] font-semibold text-slate-600 hover:text-rose-700 underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3 text-xs">
              <div className="space-y-2 rounded-xl bg-slate-50 p-4">
                <p>
                  <span className="text-slate-500">Full Name:</span>{' '}
                  <strong>{fullName}</strong>
                </p>
                <p>
                  <span className="text-slate-500">Date of Birth / Gender:</span>{' '}
                  <strong>
                    {dateOfBirth} · {gender}
                  </strong>
                </p>
                <p>
                  <span className="text-slate-500">Mobile / Email:</span>{' '}
                  <strong>
                    {mobile} · {email}
                  </strong>
                </p>
                <p>
                  <span className="text-slate-500">Address:</span>{' '}
                  <strong>{residentialAddress}</strong>
                </p>
                <p>
                  <span className="text-slate-500">Identity:</span>{' '}
                  <strong>
                    {identityDocType} ·{' '}
                    {identityDocType === 'MASKED_AADHAAR'
                      ? `XXXX-XXXX-${identityDocNumber.slice(-4)}`
                      : `***${identityDocNumber.slice(-4)}`}
                  </strong>
                </p>
                <div className="space-y-2 pt-1">
                  <p>
                    <span className="text-slate-500">Student Photograph:</span>{' '}
                    <strong>{photoFile?.name ?? 'None selected'}</strong>
                    {photoDimensions
                      ? ` (${photoDimensions.width} × ${photoDimensions.height} px)`
                      : ''}
                  </p>
                  {photoPreviewUrl && (
                    <img
                      src={photoPreviewUrl}
                      alt="Student photograph review"
                      className="max-h-36 max-w-full w-auto h-auto rounded-lg border border-slate-200 bg-white object-contain"
                    />
                  )}
                </div>
              </div>

              {submitting && (
                <p className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800">
                  Uploading original photograph &amp; submitting application...
                </p>
              )}

              <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3">
                <input
                  type="checkbox"
                  checked={confirmAccurate}
                  onChange={(e) => setConfirmAccurate(e.target.checked)}
                />
                <span>
                  I confirm that the above details and uploaded documents are accurate and consent to hostel admission review.
                </span>
              </label>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={step === 0 || submitting}
              onClick={() => {
                setSubmitError(null);
                setStep((s) => Math.max(0, s - 1));
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" /> Back
            </button>

            {step < STEP_TITLES.length - 1 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
              >
                Continue <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Application'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
