import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Palette,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  DatabaseActivityItem,
  HealthCheckHistoryItem,
} from '@/lib/database-api';
import {
  HostelApiError,
  createHostelRecord,
  deactivateHostelRecord,
  updateHostelRecord,
  type HostelRegistrySummary,
} from '@/lib/hostel-api';
import {
  DatabaseStatusBadge,
  DomainVerificationBadge,
  OnboardingStatusBadge,
  TenantDatabaseDisplayBadge,
} from './status-badge';
import { OpenAdminPortalAction } from './open-admin-portal-action';

function suggestSlugFromName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function ModalFrame({
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-slate-950">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function HostelFormModal({
  mode,
  existingHostel,
  secretEncryptionConfigured,
  csrfToken,
  onClose,
  onCompleted,
}: {
  mode: 'create' | 'edit';
  existingHostel?: HostelRegistrySummary;
  secretEncryptionConfigured: boolean;
  csrfToken: string;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}) {
  const [hostelName, setHostelName] = useState(
    existingHostel?.hostelName ?? ''
  );
  const [hostelSlug, setHostelSlug] = useState(
    existingHostel?.hostelSlug ?? ''
  );
  const [slugTouched, setSlugTouched] = useState(mode === 'edit');
  const [description, setDescription] = useState(
    existingHostel?.description ?? ''
  );
  const [contactEmail, setContactEmail] = useState(
    existingHostel?.contactEmail ?? ''
  );
  const [contactPhone, setContactPhone] = useState(
    existingHostel?.contactPhone ?? ''
  );
  const [address, setAddress] = useState(existingHostel?.address ?? '');

  const [logoUrl, setLogoUrl] = useState(
    existingHostel?.branding?.logoUrl ?? ''
  );
  const [primaryColor, setPrimaryColor] = useState(
    existingHostel?.branding?.primaryColor ?? '#0f172a'
  );
  const [secondaryColor, setSecondaryColor] = useState(
    existingHostel?.branding?.secondaryColor ?? '#d97706'
  );

  const [customDomain, setCustomDomain] = useState(
    existingHostel?.domain?.hostname ?? ''
  );
  const [connectionUrl, setConnectionUrl] = useState('');
  const [showUrl, setShowUrl] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleNameChange = (value: string) => {
    setHostelName(value);
    if (mode === 'create' && !slugTouched) {
      setHostelSlug(suggestSlugFromName(value));
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      if (mode === 'create') {
        const res = await createHostelRecord(csrfToken, {
          hostelName,
          hostelSlug,
          description: description.trim() || null,
          contactEmail: contactEmail.trim() || null,
          contactPhone: contactPhone.trim() || null,
          address: address.trim() || null,
          primaryColor: primaryColor.trim() || null,
          secondaryColor: secondaryColor.trim() || null,
          logoUrl: logoUrl.trim() || null,
          customDomain: customDomain.trim() || null,
          connectionUrl: connectionUrl.trim() || null,
        });

        await onCompleted(
          `Registered "${res.hostel.hostelName}" (${res.hostel.hostelSlug}) — status: ${res.hostel.onboardingStatus.replace(/_/g, ' ')}.`
        );
      } else if (existingHostel) {
        const res = await updateHostelRecord(
          csrfToken,
          existingHostel.hostelId,
          {
            hostelName,
            description: description.trim() || null,
            contactEmail: contactEmail.trim() || null,
            contactPhone: contactPhone.trim() || null,
            address: address.trim() || null,
            primaryColor: primaryColor.trim() || null,
            secondaryColor: secondaryColor.trim() || null,
            logoUrl: logoUrl.trim() || null,
            customDomain: customDomain.trim() || null,
            ...(connectionUrl.trim()
              ? { connectionUrl: connectionUrl.trim() }
              : {}),
          }
        );

        await onCompleted(
          `Updated "${res.hostel.hostelName}" — status: ${res.hostel.onboardingStatus.replace(/_/g, ' ')}.`
        );
      }
      onClose();
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to save hostel registration.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalFrame
      title={
        mode === 'create'
          ? 'Add New Hostel'
          : `Edit ${existingHostel?.hostelName ?? 'Hostel'}`
      }
      subtitle="Register tenant metadata, branding, custom domain, and optional independent Neon PostgreSQL credentials."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {/* A. Hostel Information */}
        <section className="space-y-3.5">
          <div className="border-b border-slate-200 pb-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
              A. Hostel Information
            </h3>
            <p className="text-xs text-slate-500">
              Core identity and contact details stored in the Platform Control
              Registry.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              id="hostel-reg-name"
              label="Official Hostel Name *"
              placeholder="e.g. Sunrise Scholars Residency"
              value={hostelName}
              onChange={(e) => handleNameChange(e.target.value)}
              disabled={isSubmitting}
              required
            />
            <Input
              id="hostel-reg-slug"
              label="Unique Hostel ID / Slug *"
              placeholder="e.g. sunrise-scholars-residency"
              hint={
                mode === 'create'
                  ? 'Suggested from name; lowercase letters, digits, hyphens only.'
                  : 'Unique Hostel ID cannot be changed after registration.'
              }
              value={hostelSlug}
              onChange={(e) => {
                setSlugTouched(true);
                setHostelSlug(e.target.value.toLowerCase());
              }}
              disabled={mode === 'edit' || isSubmitting}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="hostel-reg-description"
              className="block text-sm font-medium text-slate-800"
            >
              Hostel Description (optional)
            </label>
            <textarea
              id="hostel-reg-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isSubmitting}
              placeholder="Student accommodation overview, wings, or operator notes"
              className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              id="hostel-reg-email"
              type="email"
              label="Contact Email"
              placeholder="admin@hostel.example"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              disabled={isSubmitting}
            />
            <Input
              id="hostel-reg-phone"
              type="tel"
              label="Contact Phone"
              placeholder="+91 98765 43210"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="hostel-reg-address"
              className="block text-sm font-medium text-slate-800"
            >
              Hostel Address
            </label>
            <textarea
              id="hostel-reg-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={isSubmitting}
              placeholder="Street address, city, state, postal code"
              className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
            />
          </div>
        </section>

        {/* B. Branding */}
        <section className="space-y-3.5">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
            <Palette className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                B. Branding
              </h3>
              <p className="text-xs text-slate-500">
                Tenant theme colors and optional logo URL (R2 media upload arrives
                later).
              </p>
            </div>
          </div>

          <Input
            id="hostel-reg-logo"
            type="url"
            label="Hostel Logo URL (optional)"
            placeholder="https://cdn.example.com/hostel-logo.png"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            disabled={isSubmitting}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="hostel-reg-primary-color"
                className="block text-sm font-medium text-slate-800"
              >
                Primary Theme Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Primary color picker"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(primaryColor)
                      ? primaryColor
                      : '#0f172a'
                  }
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  disabled={isSubmitting}
                  className="h-11 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
                />
                <input
                  id="hostel-reg-primary-color"
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="#0f172a"
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="hostel-reg-secondary-color"
                className="block text-sm font-medium text-slate-800"
              >
                Secondary Theme Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Secondary color picker"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(secondaryColor)
                      ? secondaryColor
                      : '#d97706'
                  }
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  disabled={isSubmitting}
                  className="h-11 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
                />
                <input
                  id="hostel-reg-secondary-color"
                  type="text"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="#d97706"
                  className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>

        {/* C. Domain */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                  C. Domain
                </h3>
                <p className="text-xs text-slate-500">
                  Leave blank to save an incomplete draft before domain binding.
                </p>
              </div>
            </div>
            {existingHostel?.domain ? (
              <DomainVerificationBadge
                status={existingHostel.domain.verificationStatus}
              />
            ) : (
              <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                Not Configured
              </Badge>
            )}
          </div>

          <Input
            id="hostel-reg-domain"
            label="Custom Domain (optional for draft)"
            placeholder="e.g. portal.sunrisehostel.example"
            hint={
              customDomain.trim()
                ? 'New or changed custom domains always enter PENDING verification until verified.'
                : 'Domain status remains unconfigured until a custom domain is added and verified.'
            }
            value={customDomain}
            onChange={(e) => setCustomDomain(e.target.value)}
            disabled={isSubmitting}
          />
        </section>

        {/* D. Database */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                  D. Database (Independent Neon Project)
                </h3>
                <p className="text-xs text-slate-500">
                  Optional for incomplete onboarding. Leave blank if Neon project
                  is still pending.
                </p>
              </div>
            </div>
            {existingHostel?.database ? (
              <DatabaseStatusBadge
                status={existingHostel.database.healthStatus}
              />
            ) : (
              <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                Not Registered
              </Badge>
            )}
          </div>

          <div
            role="note"
            className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600"
          >
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-slate-600"
              aria-hidden="true"
            />
            <span>
              When supplied, the Neon URL is checked against SSRF/TLS rules (
              <code>*.neon.tech</code> + <code>sslmode=require</code>), encrypted
              with AES-256-GCM before storage, probed read-only, and never
              returned to the frontend.
            </span>
          </div>

          {!secretEncryptionConfigured ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
            >
              <strong>Encryption Key Unconfigured:</strong> You can save hostel
              metadata/domain as a draft, but registering a database URL fails
              closed until <code>SECRET_MASTER_KEK_B64</code> is configured.
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="hostel-reg-db-url"
              className="block text-sm font-medium text-slate-800"
            >
              {existingHostel?.database
                ? 'Rotate Neon PostgreSQL Connection URL (optional)'
                : 'Neon PostgreSQL Connection URL (optional for draft)'}
            </label>
            <div className="relative">
              <input
                id="hostel-reg-db-url"
                type={showUrl ? 'text' : 'password'}
                autoComplete="off"
                placeholder={
                  existingHostel?.database
                    ? 'Leave blank to keep existing encrypted Neon URL'
                    : 'Paste Neon URL (ep-xxxx.region.aws.neon.tech/neondb?sslmode=require)'
                }
                value={connectionUrl}
                onChange={(e) => setConnectionUrl(e.target.value)}
                disabled={isSubmitting}
                className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-12 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowUrl((prev) => !prev)}
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label={showUrl ? 'Hide connection URL' : 'Show connection URL'}
              >
                {showUrl ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </section>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-slate-200">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="w-full sm:w-auto"
          >
            {isSubmitting
              ? 'Saving...'
              : mode === 'create'
                ? connectionUrl.trim()
                  ? 'Register Hostel & Verify DB'
                  : 'Save Hostel Onboarding Record'
                : 'Save Hostel Changes'}
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function HostelDetailsModal({
  hostel,
  healthHistory,
  auditLogs,
  onClose,
  isDevelopment,
}: {
  hostel: HostelRegistrySummary;
  healthHistory: HealthCheckHistoryItem[];
  auditLogs: DatabaseActivityItem[];
  onClose: () => void;
  isDevelopment?: boolean;
}) {
  return (
    <ModalFrame
      title={hostel.hostelName}
      subtitle={`Hostel ID: ${hostel.hostelSlug} · R2 Prefix: ${hostel.r2StoragePrefix}`}
      onClose={onClose}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <OnboardingStatusBadge status={hostel.onboardingStatus} />
            <Badge className="bg-slate-100 text-slate-700 border-slate-200">
              Lifecycle: {hostel.hostelStatus}
            </Badge>
            {hostel.database ? (
              <DatabaseStatusBadge status={hostel.database.healthStatus} />
            ) : (
              <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                DB Not Registered
              </Badge>
            )}
          </div>
          <OpenAdminPortalAction
            hostel={hostel}
            isDevelopment={isDevelopment}
            showDisabledReason
          />
        </div>

        {/* Readiness Checklist (including Stage 03C.2 Admin Bootstrap readiness) */}
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
            Onboarding &amp; Activation Readiness
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <ReadinessRow
              ok={hostel.readiness.databaseConfigured}
              label="Independent Neon URL Registered"
            />
            <ReadinessRow
              ok={
                hostel.readiness.databaseConnected &&
                hostel.readiness.schemaCompatible
              }
              label="Database Connected & Schema Compatible"
            />
            <ReadinessRow
              ok={hostel.readiness.domainConfigured}
              label="Primary Custom Domain Configured"
            />
            <ReadinessRow
              ok={hostel.readiness.domainVerified}
              label="Custom Domain Verified & Active"
            />
            <ReadinessRow
              ok={hostel.readiness.readyForAdminBootstrap}
              label="Ready for Initial Admin Bootstrap"
            />
            <ReadinessRow
              ok={hostel.readiness.initialAdminCreated}
              label="Initial HOSTEL_ADMIN Created"
            />
            <ReadinessRow
              ok={hostel.readiness.readyForActivation}
              label="Ready for Tenant Activation"
            />
          </div>

          {hostel.readiness.blockers.length > 0 ? (
            <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-xs text-amber-900">
              {hostel.readiness.blockers.map((blocker) => (
                <li key={blocker}>• {blocker}</li>
              ))}
            </ul>
          ) : null}
        </section>

        {/* Contact & Branding Summary */}
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 p-4 text-xs">
          <div>
            <dt className="text-slate-500">Contact Email</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {hostel.contactEmail ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Contact Phone</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {hostel.contactPhone ?? '—'}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Address</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {hostel.address ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Primary Custom Domain</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-slate-900">
              <span>{hostel.domain?.hostname ?? 'Not configured'}</span>
              {hostel.domain ? (
                <DomainVerificationBadge
                  status={hostel.domain.verificationStatus}
                />
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Theme Palette</dt>
            <dd className="mt-1 flex items-center gap-2">
              {hostel.branding?.primaryColor ? (
                <span className="inline-flex items-center gap-1 font-mono text-slate-800">
                  <span
                    className="h-3.5 w-3.5 rounded border border-slate-300"
                    style={{ backgroundColor: hostel.branding.primaryColor }}
                  />
                  {hostel.branding.primaryColor}
                </span>
              ) : (
                <span className="text-slate-400">Default</span>
              )}
              {hostel.branding?.secondaryColor ? (
                <span className="inline-flex items-center gap-1 font-mono text-slate-800">
                  <span
                    className="h-3.5 w-3.5 rounded border border-slate-300"
                    style={{ backgroundColor: hostel.branding.secondaryColor }}
                  />
                  {hostel.branding.secondaryColor}
                </span>
              ) : null}
            </dd>
          </div>
        </dl>

        {/* Non-secret Database Metadata */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
            Neon Database Summary (Credentials Hidden)
          </h3>
          {hostel.database ? (
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 p-4 text-xs">
              <div>
                <dt className="text-slate-500">Database Status</dt>
                <dd className="mt-0.5">
                  <TenantDatabaseDisplayBadge
                    status={hostel.database.displayStatus}
                  />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Neon Project ID</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {hostel.database.neonProjectId}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Database Name</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {hostel.database.databaseName}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Schema Compatibility</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {hostel.database.schemaCompatibility}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Migration Version</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {hostel.database.schemaVersion ?? 'Not initialized'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Endpoint Host</dt>
                <dd className="mt-0.5 font-mono text-slate-900 break-all">
                  {hostel.database.endpointHost ?? '—'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              No independent Neon database URL has been registered for this
              hostel yet.
            </p>
          )}
        </section>

        {/* Health History */}
        {healthHistory.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
              Recent Database Health Checks
            </h3>
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {healthHistory.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <DatabaseStatusBadge status={item.status} />
                    <span className="font-mono text-slate-600">
                      {item.schemaStatus ?? 'UNCHECKED'}
                    </span>
                  </div>
                  <span className="text-slate-500">
                    {new Date(item.checkedAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Platform Audit Trail */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
            Platform Audit Events
          </h3>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No audit events recorded.</p>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {auditLogs.slice(0, 8).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-900">
                    {log.action}
                  </span>
                  <span className="text-slate-500">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </ModalFrame>
  );
}

function ReadinessRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      {ok ? (
        <CheckCircle2
          className="h-4 w-4 shrink-0 text-emerald-600"
          aria-hidden="true"
        />
      ) : (
        <Clock
          className="h-4 w-4 shrink-0 text-slate-400"
          aria-hidden="true"
        />
      )}
      <span className={ok ? 'font-medium text-slate-900' : 'text-slate-600'}>
        {label}
      </span>
    </div>
  );
}

export function SuspendHostelModal({
  hostel,
  csrfToken,
  onClose,
  onCompleted,
}: {
  hostel: HostelRegistrySummary;
  csrfToken: string;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirm = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await deactivateHostelRecord(csrfToken, hostel.hostelId);
      await onCompleted(
        `Suspended "${hostel.hostelName}" (${hostel.hostelSlug}). All database and domain records are preserved.`
      );
      onClose();
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to suspend hostel.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalFrame
      title={`Suspend ${hostel.hostelName}?`}
      subtitle="Suspending blocks tenant domain traffic while preserving all Neon data and configuration."
      maxWidthClass="max-w-lg"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-900">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
            aria-hidden="true"
          />
          <span>
            Requests to <strong>{hostel.hostelSlug}</strong>&apos;s custom
            domain will be rejected while suspended. You can reactivate once
            prerequisites are verified.
          </span>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isSubmitting}
            className="bg-red-700 text-white hover:bg-red-800"
          >
            {isSubmitting ? 'Suspending...' : 'Confirm Suspend'}
          </Button>
        </div>
      </div>
    </ModalFrame>
  );
}
