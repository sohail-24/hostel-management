import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Lock,
  Mail,
  MessageSquare,
  Palette,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import {
  HostelApiError,
  bootstrapInitialHostelAdmin,
  fetchDomainVerificationChallenge,
  fetchHostelDetails,
  fetchHostelIntegrations,
  fetchInitialHostelAdmin,
  migrateHostelDatabase,
  removeHostelIntegration,
  resetInitialHostelAdminPassword,
  saveRazorpayIntegration,
  saveResendIntegration,
  saveWhatsAppIntegration,
  testResendIntegration,
  updateCloudflareR2Policy,
  updateHostelRecord,
  verifyHostelDatabase,
  verifyHostelDomainOwnership,
  verifyRazorpayIntegration,
  type DatabaseDisplayStatus,
  type DomainVerificationChallenge,
  type HostelIntegrationsOverview,
  type HostelRegistrySummary,
  type TenantAdminSummary,
  type TenantDatabaseVerificationReport,
} from '@/lib/hostel-api';
import {
  DomainVerificationBadge,
  OnboardingStatusBadge,
  TenantDatabaseDisplayBadge,
} from './status-badge';

type EditTabId =
  | 'info'
  | 'branding'
  | 'domain'
  | 'database'
  | 'admin'
  | 'integrations';

const EDIT_TABS: ReadonlyArray<{ id: EditTabId; label: string }> = [
  { id: 'info', label: 'A. Info' },
  { id: 'branding', label: 'B. Branding' },
  { id: 'domain', label: 'C. Domain' },
  { id: 'database', label: 'D. Database' },
  { id: 'admin', label: 'E. Initial Admin' },
  { id: 'integrations', label: 'F. Integrations' },
];

export function HostelEditModal({
  initialHostel,
  initialTab = 'info',
  secretEncryptionConfigured,
  csrfToken,
  onClose,
  onUpdated,
}: {
  initialHostel: HostelRegistrySummary;
  initialTab?: EditTabId;
  secretEncryptionConfigured: boolean;
  csrfToken: string;
  onClose: () => void;
  onUpdated: (message?: string) => Promise<void>;
}) {
  const [hostel, setHostel] = useState<HostelRegistrySummary>(initialHostel);
  const [activeTab, setActiveTab] = useState<EditTabId>(initialTab);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Tab A: Info
  const [hostelName, setHostelName] = useState(initialHostel.hostelName);
  const [description, setDescription] = useState(
    initialHostel.description ?? ''
  );
  const [contactEmail, setContactEmail] = useState(
    initialHostel.contactEmail ?? ''
  );
  const [contactPhone, setContactPhone] = useState(
    initialHostel.contactPhone ?? ''
  );
  const [address, setAddress] = useState(initialHostel.address ?? '');

  // Tab B: Branding
  const [logoUrl, setLogoUrl] = useState(
    initialHostel.branding?.logoUrl ?? ''
  );
  const [primaryColor, setPrimaryColor] = useState(
    initialHostel.branding?.primaryColor ?? '#0f172a'
  );
  const [secondaryColor, setSecondaryColor] = useState(
    initialHostel.branding?.secondaryColor ?? '#d97706'
  );

  // Tab C: Domain
  const [customDomain, setCustomDomain] = useState(
    initialHostel.domain?.hostname ?? ''
  );
  const [domainChallenge, setDomainChallenge] =
    useState<DomainVerificationChallenge | null>(null);
  const [domainChallengeLoading, setDomainChallengeLoading] = useState(false);
  const [verifyingDomain, setVerifyingDomain] = useState(false);

  // Tab D: Database
  const [connectionUrl, setConnectionUrl] = useState('');
  const [showDbUrl, setShowDbUrl] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [isVerifyingDb, setIsVerifyingDb] = useState(false);
  const [dbReport, setDbReport] =
    useState<TenantDatabaseVerificationReport | null>(null);

  // Tab E: Initial Admin
  const [adminState, setAdminState] = useState<{
    readyForBootstrap: boolean;
    initialAdminCreated: boolean;
    admin: TenantAdminSummary | null;
  } | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showTempPassword, setShowTempPassword] = useState(false);

  // Tab F: Integrations
  const [integrations, setIntegrations] =
    useState<HostelIntegrationsOverview | null>(null);
  const [integrationsLoading, setIntegrationsLoading] = useState(false);
  const [resendApiKey, setResendApiKey] = useState('');
  const [resendSenderEmail, setResendSenderEmail] = useState('');
  const [resendSenderName, setResendSenderName] = useState('');
  const [resendTestRecipient, setResendTestRecipient] = useState(
    initialHostel.contactEmail ?? ''
  );

  const [razorpayModeTab, setRazorpayModeTab] = useState<'TEST' | 'LIVE'>(
    'TEST'
  );
  const [rzpKeyId, setRzpKeyId] = useState('');
  const [rzpKeySecret, setRzpKeySecret] = useState('');
  const [rzpWebhookSecret, setRzpWebhookSecret] = useState('');

  const [waPhoneNumberId, setWaPhoneNumberId] = useState('');
  const [waBusinessAccountId, setWaBusinessAccountId] = useState('');
  const [waAccessToken, setWaAccessToken] = useState('');
  const [r2QuotaMb, setR2QuotaMb] = useState(
    String(Math.round(initialHostel.r2QuotaBytes / (1024 * 1024)))
  );

  const [isSaving, setIsSaving] = useState(false);

  const refreshHostel = useCallback(async () => {
    const details = await fetchHostelDetails(hostel.hostelId);
    setHostel(details.hostel);
    return details.hostel;
  }, [hostel.hostelId]);

  const loadAdminStatus = useCallback(async () => {
    setAdminLoading(true);
    try {
      const data = await fetchInitialHostelAdmin(hostel.hostelId);
      setAdminState(data);
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to inspect initial admin status.'
      );
    } finally {
      setAdminLoading(false);
    }
  }, [hostel.hostelId]);

  const loadIntegrations = useCallback(async () => {
    setIntegrationsLoading(true);
    try {
      const data = await fetchHostelIntegrations(hostel.hostelId);
      setIntegrations(data);
      if (data.resend.senderEmail) setResendSenderEmail(data.resend.senderEmail);
      if (data.resend.senderName) setResendSenderName(data.resend.senderName);
      if (data.whatsapp.phoneNumberId) {
        setWaPhoneNumberId(data.whatsapp.phoneNumberId);
      }
      if (data.whatsapp.businessAccountId) {
        setWaBusinessAccountId(data.whatsapp.businessAccountId);
      }
      setR2QuotaMb(
        String(Math.round(data.cloudflareR2.quotaBytes / (1024 * 1024)))
      );
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to load integrations.'
      );
    } finally {
      setIntegrationsLoading(false);
    }
  }, [hostel.hostelId]);

  const loadDomainChallenge = useCallback(async () => {
    if (!hostel.domain) {
      setDomainChallenge(null);
      return;
    }
    setDomainChallengeLoading(true);
    try {
      const data = await fetchDomainVerificationChallenge(hostel.hostelId);
      setDomainChallenge(data.challenge);
    } catch {
      setDomainChallenge(null);
    } finally {
      setDomainChallengeLoading(false);
    }
  }, [hostel.hostelId, hostel.domain]);

  useEffect(() => {
    if (activeTab === 'domain') {
      void loadDomainChallenge();
    } else if (activeTab === 'admin') {
      void loadAdminStatus();
    } else if (activeTab === 'integrations') {
      void loadIntegrations();
    }
  }, [activeTab, loadDomainChallenge, loadAdminStatus, loadIntegrations]);

  const clearFeedback = () => {
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleSaveMetadata = async (
    event: FormEvent,
    payload: Parameters<typeof updateHostelRecord>[2],
    successText: string
  ) => {
    event.preventDefault();
    clearFeedback();
    setIsSaving(true);
    try {
      const res = await updateHostelRecord(csrfToken, hostel.hostelId, payload);
      setHostel(res.hostel);
      setConnectionUrl('');
      setStatusMsg(successText);
      await onUpdated(successText);
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to update hostel configuration.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerifyDb = async () => {
    clearFeedback();
    setIsVerifyingDb(true);
    try {
      const res = await verifyHostelDatabase(csrfToken, hostel.hostelId);
      setDbReport(res.verification);
      await refreshHostel();
      await onUpdated();
      setStatusMsg(
        `Verified Neon DB: ${res.verification.databaseDisplayStatus} (R/W: ${
          res.verification.readWriteVerified ? 'OK' : 'Unverified'
        }).`
      );
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Database verification failed.'
      );
    } finally {
      setIsVerifyingDb(false);
    }
  };

  const handleMigrateDb = async () => {
    clearFeedback();
    setIsMigrating(true);
    try {
      const res = await migrateHostelDatabase(csrfToken, hostel.hostelId);
      setDbReport(res.verification);
      await refreshHostel();
      await onUpdated(
        `Schema initialized (${res.migration.migrationVersion}) — ${res.verification.databaseDisplayStatus}.`
      );
      setStatusMsg(
        `Applied ${res.migration.appliedTags.length} migration(s). Database is ${res.verification.databaseDisplayStatus}.`
      );
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Schema migration failed.'
      );
    } finally {
      setIsMigrating(false);
    }
  };

  const handleBootstrapAdmin = async (event: FormEvent) => {
    event.preventDefault();
    clearFeedback();
    setIsSaving(true);
    try {
      const res = await bootstrapInitialHostelAdmin(
        csrfToken,
        hostel.hostelId,
        {
          fullName: adminFullName,
          email: adminEmail,
          temporaryPassword: tempPassword,
          confirmPassword,
        }
      );
      setTempPassword('');
      setConfirmPassword('');
      setAdminState({
        readyForBootstrap: true,
        initialAdminCreated: true,
        admin: res.admin,
      });
      await refreshHostel();
      await onUpdated(
        `Created initial Hostel Admin (${res.admin.email}) inside the hostel database.`
      );
      setStatusMsg(
        `Initial Hostel Admin (${res.admin.email}) created cleanly. Password reset will be required on first sign-in.`
      );
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to create initial Hostel Admin.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetAdminPassword = async (event: FormEvent) => {
    event.preventDefault();
    clearFeedback();
    setIsSaving(true);
    try {
      const res = await resetInitialHostelAdminPassword(
        csrfToken,
        hostel.hostelId,
        {
          temporaryPassword: tempPassword,
          confirmPassword,
        }
      );
      setTempPassword('');
      setConfirmPassword('');
      setAdminState((prev) =>
        prev ? { ...prev, admin: res.admin } : null
      );
      setStatusMsg(
        `Password updated for ${res.admin.email} and active tenant admin sessions were revoked.`
      );
    } catch (error) {
      setErrorMsg(
        error instanceof HostelApiError
          ? error.message
          : 'Failed to reset Hostel Admin password.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const currentDbDisplayStatus: DatabaseDisplayStatus = isMigrating
    ? 'MIGRATING'
    : dbReport?.databaseDisplayStatus ??
      hostel.database?.displayStatus ??
      'NOT_CONFIGURED';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${hostel.hostelName}`}
    >
      <div className="w-full max-w-3xl max-h-[94dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-semibold text-slate-950 truncate">
                {hostel.hostelName}
              </h2>
              <OnboardingStatusBadge status={hostel.onboardingStatus} />
            </div>
            <p className="mt-0.5 text-xs font-mono text-slate-500">
              {hostel.hostelSlug} · Isolated Neon Option B
            </p>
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

        {/* Section Tabs */}
        <nav
          aria-label="Edit hostel sections"
          className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-4 py-2 shrink-0"
        >
          {EDIT_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  clearFeedback();
                  setActiveTab(tab.id);
                }}
                className={cn(
                  'whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer',
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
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

          {statusMsg ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs sm:text-sm text-emerald-900"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{statusMsg}</span>
            </div>
          ) : null}

          {/* TAB A: INFO */}
          {activeTab === 'info' ? (
            <form
              onSubmit={(e) =>
                handleSaveMetadata(
                  e,
                  {
                    hostelName,
                    description: description.trim() || null,
                    contactEmail: contactEmail.trim() || null,
                    contactPhone: contactPhone.trim() || null,
                    address: address.trim() || null,
                  },
                  'Updated hostel information.'
                )
              }
              className="space-y-4"
            >
              <SectionHeading
                icon={<Building2 className="h-4 w-4 text-slate-600" />}
                title="A. Hostel Information"
                subtitle="Control-plane identity and contact metadata."
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  id="edit-hostel-name"
                  label="Hostel Name *"
                  value={hostelName}
                  onChange={(e) => setHostelName(e.target.value)}
                  disabled={isSaving}
                  required
                />
                <Input
                  id="edit-hostel-slug"
                  label="Unique Hostel ID"
                  value={hostel.hostelSlug}
                  hint="Immutable after initial registration."
                  disabled
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  id="edit-hostel-email"
                  type="email"
                  label="Contact Email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  disabled={isSaving}
                />
                <Input
                  id="edit-hostel-phone"
                  type="tel"
                  label="Contact Phone"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  disabled={isSaving}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-hostel-desc"
                  className="block text-sm font-medium text-slate-800"
                >
                  Description
                </label>
                <textarea
                  id="edit-hostel-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isSaving}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-hostel-address"
                  className="block text-sm font-medium text-slate-800"
                >
                  Address
                </label>
                <textarea
                  id="edit-hostel-address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  disabled={isSaving}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save Hostel Information'}
                </Button>
              </div>
            </form>
          ) : null}

          {/* TAB B: BRANDING */}
          {activeTab === 'branding' ? (
            <form
              onSubmit={(e) =>
                handleSaveMetadata(
                  e,
                  {
                    logoUrl: logoUrl.trim() || null,
                    primaryColor: primaryColor.trim() || null,
                    secondaryColor: secondaryColor.trim() || null,
                  },
                  'Updated hostel branding.'
                )
              }
              className="space-y-4"
            >
              <SectionHeading
                icon={<Palette className="h-4 w-4 text-slate-600" />}
                title="B. Branding"
                subtitle="Configure logo URL and primary/secondary tenant colors."
              />
              <Input
                id="edit-branding-logo"
                type="url"
                label="Hostel Logo URL (HTTPS, optional)"
                placeholder="https://cdn.example.com/logo.png"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                disabled={isSaving}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <ColorField
                  id="edit-primary-color"
                  label="Primary Theme Color"
                  value={primaryColor}
                  onChange={setPrimaryColor}
                  disabled={isSaving}
                />
                <ColorField
                  id="edit-secondary-color"
                  label="Secondary Theme Color"
                  value={secondaryColor}
                  onChange={setSecondaryColor}
                  disabled={isSaving}
                />
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Theme Preview
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-md px-3 py-1 text-xs font-semibold text-white"
                    style={{
                      backgroundColor: /^#[0-9a-fA-F]{6}$/.test(primaryColor)
                        ? primaryColor
                        : '#0f172a',
                    }}
                  >
                    Primary
                  </span>
                  <span
                    className="rounded-md px-3 py-1 text-xs font-semibold text-white"
                    style={{
                      backgroundColor: /^#[0-9a-fA-F]{6}$/.test(secondaryColor)
                        ? secondaryColor
                        : '#d97706',
                    }}
                  >
                    Accent
                  </span>
                </div>
              </div>
              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save Branding'}
                </Button>
              </div>
            </form>
          ) : null}

          {/* TAB C: DOMAIN */}
          {activeTab === 'domain' ? (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  await handleSaveMetadata(
                    e,
                    { customDomain: customDomain.trim() || null },
                    'Updated custom domain mapping.'
                  );
                  await loadDomainChallenge();
                }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <div className="flex items-center gap-2">
                    <Globe
                      className="h-4 w-4 text-slate-600"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                        C. Custom Domain &amp; Ownership Verification
                      </h3>
                      <p className="text-xs text-slate-500">
                        Tenant routing requires an ACTIVE, VERIFIED custom
                        domain proven via DNS TXT record.
                      </p>
                    </div>
                  </div>
                  {hostel.domain ? (
                    <DomainVerificationBadge
                      status={hostel.domain.verificationStatus}
                    />
                  ) : (
                    <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                      NOT CONFIGURED
                    </Badge>
                  )}
                </div>

                <Input
                  id="edit-custom-domain"
                  label="Custom Domain Hostname"
                  placeholder="e.g. portal.yourhostel.com"
                  hint="Changing a custom domain resets domain verification to PENDING and issues a new TXT challenge."
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  disabled={isSaving}
                />

                <div className="flex justify-end">
                  <Button type="submit" disabled={isSaving}>
                    {isSaving ? 'Saving...' : 'Save Custom Domain'}
                  </Button>
                </div>
              </form>

              {hostel.domain ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
                      Required DNS TXT Ownership Record
                    </h4>
                    <DomainVerificationBadge
                      status={
                        domainChallenge?.verificationStatus ??
                        hostel.domain.verificationStatus
                      }
                    />
                  </div>
                  {domainChallengeLoading || !domainChallenge ? (
                    <p className="text-xs text-slate-500">
                      Loading DNS verification challenge...
                    </p>
                  ) : (
                    <dl className="grid grid-cols-1 gap-2.5 text-xs">
                      <div>
                        <dt className="text-slate-500">Record Type &amp; Name</dt>
                        <dd className="mt-0.5 font-mono text-slate-900 break-all">
                          TXT · {domainChallenge.txtRecordName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Expected Value</dt>
                        <dd className="mt-0.5 rounded bg-white border border-slate-200 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 break-all">
                          {domainChallenge.txtRecordValue}
                        </dd>
                      </div>
                    </dl>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Routing CNAME alone does not verify ownership. Publish the
                    TXT record above, then verify.
                  </p>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={verifyingDomain || !domainChallenge}
                      onClick={async () => {
                        clearFeedback();
                        setVerifyingDomain(true);
                        try {
                          const res = await verifyHostelDomainOwnership(
                            csrfToken,
                            hostel.hostelId
                          );
                          setDomainChallenge(res.challenge);
                          await refreshHostel();
                          await onUpdated();
                          if (res.verified) setStatusMsg(res.message);
                          else setErrorMsg(res.message);
                        } catch (error) {
                          setErrorMsg(
                            error instanceof HostelApiError
                              ? error.message
                              : 'Domain verification check failed.'
                          );
                        } finally {
                          setVerifyingDomain(false);
                        }
                      }}
                    >
                      {verifyingDomain
                        ? 'Checking DNS TXT...'
                        : 'Verify Domain Ownership (TXT)'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB D: DATABASE */}
          {activeTab === 'database' ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <Database
                    className="h-4 w-4 text-slate-600"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                      D. Independent Neon Database &amp; Schema
                    </h3>
                    <p className="text-xs text-slate-500">
                      Verify live connectivity, inspect required tables, and run
                      Drizzle schema initialization.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {hostel.database &&
                  (hostel.database.healthStatus === 'CONNECTED' ||
                    hostel.database.healthStatus === 'DEGRADED') ? (
                    <Badge className="bg-sky-50 text-sky-800 border-sky-200">
                      CONNECTED
                    </Badge>
                  ) : null}
                  <TenantDatabaseDisplayBadge status={currentDbDisplayStatus} />
                </div>
              </div>

              {/* Current DB Telemetry Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Neon Project ID</dt>
                    <dd className="mt-0.5 font-mono text-slate-900">
                      {hostel.database?.neonProjectId ?? 'Not registered'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Database Identity</dt>
                    <dd className="mt-0.5 font-mono text-slate-900">
                      {dbReport?.databaseIdentity ??
                        hostel.database?.databaseName ??
                        '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">PostgreSQL Version</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {dbReport?.postgresVersion ??
                        hostel.database?.postgresVersion ??
                        'Unchecked'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Migration Version</dt>
                    <dd className="mt-0.5 font-mono text-slate-900">
                      {dbReport?.migrationVersion ??
                        hostel.database?.schemaVersion ??
                        'Not initialized'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Schema Compatibility</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {dbReport?.schemaCompatibility ??
                        hostel.database?.schemaCompatibility ??
                        'UNCHECKED'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Read / Write Probe</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {dbReport
                        ? dbReport.readWriteVerified
                          ? 'Verified'
                          : 'Failed / Unverified'
                        : 'Run verify test'}
                    </dd>
                  </div>
                </dl>

                {dbReport && dbReport.missingTables.length > 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <strong>
                      Missing Tenant Tables ({dbReport.missingTables.length}):
                    </strong>{' '}
                    <span className="font-mono">
                      {dbReport.missingTables.join(', ')}
                    </span>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void handleVerifyDb();
                    }}
                    disabled={!hostel.database || isVerifyingDb || isMigrating}
                  >
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {isVerifyingDb
                        ? 'Testing...'
                        : 'Database Connection Test'}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      void handleMigrateDb();
                    }}
                    disabled={
                      !hostel.database ||
                      isMigrating ||
                      isVerifyingDb ||
                      currentDbDisplayStatus === 'SCHEMA_COMPATIBLE'
                    }
                  >
                    <RefreshCw
                      className={cn('h-3.5 w-3.5', isMigrating && 'animate-spin')}
                      aria-hidden="true"
                    />
                    <span>
                      {isMigrating
                        ? 'Migrating...'
                        : currentDbDisplayStatus === 'SCHEMA_COMPATIBLE'
                          ? 'Schema Initialized'
                          : 'Initialize Schema & Migrate'}
                    </span>
                  </Button>
                </div>
              </div>

              {/* Rotate / Register Neon Connection URL */}
              <form
                onSubmit={(e) =>
                  handleSaveMetadata(
                    e,
                    { connectionUrl: connectionUrl.trim() },
                    'Encrypted Neon connection URL updated and verified.'
                  )
                }
                className="space-y-3 border-t border-slate-200 pt-4"
              >
                <div
                  role="note"
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600"
                >
                  <Lock
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-600"
                    aria-hidden="true"
                  />
                  <span>
                    Must be an independent <code>*.neon.tech</code> project (never
                    the Platform Control DB) with <code>sslmode=require</code>.
                    Encrypted with AES-256-GCM; never returned to the browser.
                  </span>
                </div>

                {!secretEncryptionConfigured ? (
                  <p className="text-xs text-amber-800">
                    Encryption KEK unavailable; URL registration disabled.
                  </p>
                ) : null}

                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-neon-url"
                    className="block text-sm font-medium text-slate-800"
                  >
                    {hostel.database
                      ? 'Update / Rotate Neon Connection URL'
                      : 'Register Neon Connection URL'}
                  </label>
                  <div className="relative">
                    <input
                      id="edit-neon-url"
                      type={showDbUrl ? 'text' : 'password'}
                      autoComplete="off"
                      value={connectionUrl}
                      onChange={(e) => setConnectionUrl(e.target.value)}
                      placeholder="Paste Neon URL (ep-xxxx.region.aws.neon.tech/neondb?sslmode=require)"
                      disabled={isSaving || !secretEncryptionConfigured}
                      required
                      className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-12 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDbUrl((prev) => !prev)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
                      aria-label={
                        showDbUrl ? 'Hide connection URL' : 'Show connection URL'
                      }
                    >
                      {showDbUrl ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={
                      isSaving ||
                      !connectionUrl.trim() ||
                      !secretEncryptionConfigured
                    }
                  >
                    {isSaving ? 'Saving...' : 'Save & Probe Neon URL'}
                  </Button>
                </div>
              </form>
            </div>
          ) : null}

          {/* TAB E: INITIAL HOSTEL ADMIN */}
          {activeTab === 'admin' ? (
            <div className="space-y-4">
              <SectionHeading
                icon={<UserPlus className="h-4 w-4 text-slate-600" />}
                title="E. Initial Hostel Admin Configuration"
                subtitle="Creates the first HOSTEL_ADMIN strictly inside this hostel's independent Neon database."
              />

              {adminLoading ? (
                <div className="h-24 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
              ) : !hostel.readiness.readyForAdminBootstrap &&
                !adminState?.readyForBootstrap ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 space-y-2">
                  <p className="font-semibold">
                    Database Schema Verification Required First
                  </p>
                  <p>
                    Initial Hostel Admin creation stays locked until this
                    hostel&apos;s independent Neon database is{' '}
                    <strong>CONNECTED</strong> and{' '}
                    <strong>SCHEMA_COMPATIBLE</strong>. Go to{' '}
                    <strong>D. Database</strong> to verify or initialize schema.
                  </p>
                </div>
              ) : adminState?.initialAdminCreated && adminState.admin ? (
                <div className="space-y-5">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        Initial HOSTEL_ADMIN Active in Tenant DB
                      </span>
                      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                        {adminState.admin.status}
                      </Badge>
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Admin Name</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {adminState.admin.fullName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Admin Email</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {adminState.admin.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Password Policy</dt>
                        <dd className="mt-0.5 text-slate-800">
                          {adminState.admin.mustResetPassword
                            ? 'Must change temporary password on sign-in'
                            : 'Password updated by admin'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Last Login</dt>
                        <dd className="mt-0.5 text-slate-800">
                          {adminState.admin.lastLoginAt
                            ? new Date(
                                adminState.admin.lastLoginAt
                              ).toLocaleString()
                            : 'Never signed in yet'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Secure Temporary Password Reset */}
                  <form
                    onSubmit={handleResetAdminPassword}
                    className="rounded-xl border border-slate-200 p-4 space-y-3.5"
                  >
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                      Secure Password Reset Workflow
                    </h4>
                    <p className="text-xs text-slate-500">
                      Sets a new PBKDF2-SHA512 temporary password, marks{' '}
                      <code>must_reset_password = true</code>, and revokes all
                      active sessions for this admin.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <PasswordInput
                        id="reset-admin-pw"
                        label="New Temporary Password *"
                        value={tempPassword}
                        onChange={setTempPassword}
                        show={showTempPassword}
                        onToggleShow={() => setShowTempPassword((p) => !p)}
                        disabled={isSaving}
                      />
                      <PasswordInput
                        id="reset-admin-pw-confirm"
                        label="Confirm Password *"
                        value={confirmPassword}
                        onChange={setConfirmPassword}
                        show={showTempPassword}
                        onToggleShow={() => setShowTempPassword((p) => !p)}
                        disabled={isSaving}
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" variant="outline" disabled={isSaving}>
                        {isSaving
                          ? 'Updating Password...'
                          : 'Reset Admin Password'}
                      </Button>
                    </div>
                  </form>
                </div>
              ) : (
                <form
                  onSubmit={handleBootstrapAdmin}
                  className="rounded-xl border border-slate-200 p-4 space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Input
                      id="bootstrap-admin-name"
                      label="Admin Full Name *"
                      placeholder="e.g. Chief Warden"
                      value={adminFullName}
                      onChange={(e) => setAdminFullName(e.target.value)}
                      disabled={isSaving}
                      required
                    />
                    <Input
                      id="bootstrap-admin-email"
                      type="email"
                      label="Admin Email *"
                      placeholder="warden@hostel.example"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      disabled={isSaving}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <PasswordInput
                      id="bootstrap-admin-pw"
                      label="Temporary Password *"
                      value={tempPassword}
                      onChange={setTempPassword}
                      show={showTempPassword}
                      onToggleShow={() => setShowTempPassword((p) => !p)}
                      disabled={isSaving}
                    />
                    <PasswordInput
                      id="bootstrap-admin-pw-confirm"
                      label="Confirm Password *"
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      show={showTempPassword}
                      onToggleShow={() => setShowTempPassword((p) => !p)}
                      disabled={isSaving}
                    />
                  </div>
                  <p className="text-xs text-slate-500">
                    Minimum 8 characters. Hashed via WebCrypto PBKDF2-SHA512;
                    never stored in plaintext or Control DB.
                  </p>
                  <div className="flex justify-end">
                    <Button type="submit" disabled={isSaving}>
                      {isSaving
                        ? 'Creating Initial Admin...'
                        : 'Create Initial Hostel Admin'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : null}

          {/* TAB F: INTEGRATIONS & SECRETS */}
          {activeTab === 'integrations' ? (
            <div className="space-y-5">
              <SectionHeading
                icon={<Lock className="h-4 w-4 text-slate-600" />}
                title="F. Hostel Integrations & Encrypted Secrets"
                subtitle="All API keys and webhook secrets use AES-256-GCM envelopes bound to this hostel ID and are never returned in plaintext."
              />

              {integrationsLoading || !integrations ? (
                <div className="h-40 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
              ) : (
                <div className="space-y-4">
                  {/* 1. Resend */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Mail
                          className="h-4 w-4 text-slate-700"
                          aria-hidden="true"
                        />
                        <h4 className="text-sm font-semibold text-slate-900">
                          1. Resend Email
                        </h4>
                      </div>
                      <Badge className="bg-slate-100 text-slate-700 border-slate-200">
                        {integrations.resend.status}
                        {integrations.resend.maskedApiKey
                          ? ` · ${integrations.resend.maskedApiKey}`
                          : ''}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Input
                        id="int-resend-key"
                        type="password"
                        label={
                          integrations.resend.configured
                            ? 'Rotate API Key (optional)'
                            : 'Resend API Key *'
                        }
                        placeholder={
                          integrations.resend.maskedApiKey ?? 're_••••••••'
                        }
                        value={resendApiKey}
                        onChange={(e) => setResendApiKey(e.target.value)}
                      />
                      <Input
                        id="int-resend-email"
                        type="email"
                        label="Sender Email *"
                        placeholder="noreply@hostel.example"
                        value={resendSenderEmail}
                        onChange={(e) => setResendSenderEmail(e.target.value)}
                      />
                      <Input
                        id="int-resend-name"
                        label="Sender Name *"
                        placeholder="Hostel Administration"
                        value={resendSenderName}
                        onChange={(e) => setResendSenderName(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="email"
                          aria-label="Test email recipient"
                          placeholder="test-recipient@example.com"
                          value={resendTestRecipient}
                          onChange={(e) =>
                            setResendTestRecipient(e.target.value)
                          }
                          className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs text-slate-900"
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!integrations.resend.configured || isSaving}
                          onClick={async () => {
                            clearFeedback();
                            setIsSaving(true);
                            try {
                              const r = await testResendIntegration(
                                csrfToken,
                                hostel.hostelId,
                                resendTestRecipient
                              );
                              await loadIntegrations();
                              if (r.ok) setStatusMsg(r.message);
                              else setErrorMsg(r.message);
                            } catch (error) {
                              setErrorMsg(
                                error instanceof HostelApiError
                                  ? error.message
                                  : 'Resend test failed.'
                              );
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                        >
                          Send Test Email
                        </Button>
                      </div>

                      <div className="flex items-center gap-2">
                        {integrations.resend.configured ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSaving}
                            onClick={async () => {
                              clearFeedback();
                              setIsSaving(true);
                              try {
                                await removeHostelIntegration(
                                  csrfToken,
                                  hostel.hostelId,
                                  'resend'
                                );
                                setResendApiKey('');
                                await loadIntegrations();
                                setStatusMsg('Removed Resend configuration.');
                              } finally {
                                setIsSaving(false);
                              }
                            }}
                            className="text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove</span>
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          disabled={isSaving}
                          onClick={async () => {
                            clearFeedback();
                            setIsSaving(true);
                            try {
                              await saveResendIntegration(
                                csrfToken,
                                hostel.hostelId,
                                {
                                  ...(resendApiKey.trim()
                                    ? { apiKey: resendApiKey.trim() }
                                    : {}),
                                  senderEmail: resendSenderEmail,
                                  senderName: resendSenderName,
                                }
                              );
                              setResendApiKey('');
                              await loadIntegrations();
                              setStatusMsg(
                                'Saved Resend integration securely.'
                              );
                            } catch (error) {
                              setErrorMsg(
                                error instanceof HostelApiError
                                  ? error.message
                                  : 'Failed to save Resend.'
                              );
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                        >
                          Save Resend
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* 2. Razorpay (Separate Test & Live Modes) */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CreditCard
                          className="h-4 w-4 text-slate-700"
                          aria-hidden="true"
                        />
                        <h4 className="text-sm font-semibold text-slate-900">
                          2. Razorpay Student Fees
                        </h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge className="bg-amber-50 text-amber-800 border-amber-200">
                          Active Mode: {integrations.razorpay.activeMode}
                        </Badge>
                        <Badge className="bg-slate-100 text-slate-700 border-slate-200">
                          {integrations.razorpay.status}
                        </Badge>
                      </div>
                    </div>

                    <p className="text-xs text-slate-500">
                      Test and Live credentials are encrypted separately. Live
                      payments are never activated automatically upon saving
                      Live keys.
                    </p>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRazorpayModeTab('TEST')}
                        className={cn(
                          'rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer border',
                          razorpayModeTab === 'TEST'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300'
                        )}
                      >
                        Test Mode{' '}
                        {integrations.razorpay.testConfigured ? '✓' : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRazorpayModeTab('LIVE')}
                        className={cn(
                          'rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer border',
                          razorpayModeTab === 'LIVE'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300'
                        )}
                      >
                        Live Mode{' '}
                        {integrations.razorpay.liveConfigured ? '✓' : ''}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Input
                        id="int-rzp-key-id"
                        label={`${razorpayModeTab} Key ID`}
                        placeholder={
                          razorpayModeTab === 'TEST'
                            ? integrations.razorpay.testKeyIdMasked ??
                              'rzp_test_...'
                            : integrations.razorpay.liveKeyIdMasked ??
                              'rzp_live_...'
                        }
                        value={rzpKeyId}
                        onChange={(e) => setRzpKeyId(e.target.value)}
                      />
                      <Input
                        id="int-rzp-key-secret"
                        type="password"
                        label={`${razorpayModeTab} Key Secret`}
                        placeholder="••••••••••••"
                        value={rzpKeySecret}
                        onChange={(e) => setRzpKeySecret(e.target.value)}
                      />
                      <Input
                        id="int-rzp-webhook"
                        type="password"
                        label={`${razorpayModeTab} Webhook Secret`}
                        placeholder="••••••••••••"
                        value={rzpWebhookSecret}
                        onChange={(e) => setRzpWebhookSecret(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={
                          isSaving ||
                          (razorpayModeTab === 'TEST'
                            ? !integrations.razorpay.testConfigured
                            : !integrations.razorpay.liveConfigured)
                        }
                        onClick={async () => {
                          clearFeedback();
                          setIsSaving(true);
                          try {
                            const r = await verifyRazorpayIntegration(
                              csrfToken,
                              hostel.hostelId,
                              razorpayModeTab
                            );
                            await loadIntegrations();
                            if (r.ok) setStatusMsg(r.message);
                            else setErrorMsg(r.message);
                          } catch (error) {
                            setErrorMsg(
                              error instanceof HostelApiError
                                ? error.message
                                : 'Razorpay check failed.'
                            );
                          } finally {
                            setIsSaving(false);
                          }
                        }}
                      >
                        Verify {razorpayModeTab} Credentials
                      </Button>

                      <div className="flex items-center gap-2">
                        {(razorpayModeTab === 'TEST'
                          ? integrations.razorpay.testConfigured
                          : integrations.razorpay.liveConfigured) ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSaving}
                            onClick={async () => {
                              clearFeedback();
                              setIsSaving(true);
                              try {
                                await removeHostelIntegration(
                                  csrfToken,
                                  hostel.hostelId,
                                  'razorpay',
                                  razorpayModeTab
                                );
                                await loadIntegrations();
                                setStatusMsg(
                                  `Removed Razorpay ${razorpayModeTab} credentials.`
                                );
                              } finally {
                                setIsSaving(false);
                              }
                            }}
                            className="text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove {razorpayModeTab}</span>
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          disabled={isSaving}
                          onClick={async () => {
                            clearFeedback();
                            setIsSaving(true);
                            try {
                              await saveRazorpayIntegration(
                                csrfToken,
                                hostel.hostelId,
                                {
                                  mode: razorpayModeTab,
                                  keyId: rzpKeyId.trim() || undefined,
                                  keySecret: rzpKeySecret.trim() || undefined,
                                  webhookSecret:
                                    rzpWebhookSecret.trim() || undefined,
                                }
                              );
                              setRzpKeyId('');
                              setRzpKeySecret('');
                              setRzpWebhookSecret('');
                              await loadIntegrations();
                              setStatusMsg(
                                `Saved Razorpay ${razorpayModeTab} credentials securely (Live payments inactive by default).`
                              );
                            } catch (error) {
                              setErrorMsg(
                                error instanceof HostelApiError
                                  ? error.message
                                  : 'Failed to save Razorpay.'
                              );
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                        >
                          Save {razorpayModeTab} Keys
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* 3. WhatsApp Business (Future Module) */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <MessageSquare
                          className="h-4 w-4 text-slate-700"
                          aria-hidden="true"
                        />
                        <h4 className="text-sm font-semibold text-slate-900">
                          3. WhatsApp Business (Future Module)
                        </h4>
                      </div>
                      <Badge className="bg-slate-100 text-slate-700 border-slate-200">
                        {integrations.whatsapp.status} · NOT OPERATIONAL
                      </Badge>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Input
                        id="int-wa-phone"
                        label="Phone Number ID"
                        placeholder="Optional future ID"
                        value={waPhoneNumberId}
                        onChange={(e) => setWaPhoneNumberId(e.target.value)}
                      />
                      <Input
                        id="int-wa-biz"
                        label="Business Account ID"
                        placeholder="Optional WABA ID"
                        value={waBusinessAccountId}
                        onChange={(e) => setWaBusinessAccountId(e.target.value)}
                      />
                      <Input
                        id="int-wa-token"
                        type="password"
                        label="Access Token (optional)"
                        placeholder={
                          integrations.whatsapp.maskedAccessToken ?? '••••••••'
                        }
                        value={waAccessToken}
                        onChange={(e) => setWaAccessToken(e.target.value)}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      {integrations.whatsapp.configured ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isSaving}
                          onClick={async () => {
                            clearFeedback();
                            setIsSaving(true);
                            try {
                              await removeHostelIntegration(
                                csrfToken,
                                hostel.hostelId,
                                'whatsapp'
                              );
                              setWaPhoneNumberId('');
                              setWaBusinessAccountId('');
                              setWaAccessToken('');
                              await loadIntegrations();
                              setStatusMsg('Removed WhatsApp configuration.');
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                          className="text-red-700 hover:bg-red-50"
                        >
                          Remove
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSaving}
                        onClick={async () => {
                          clearFeedback();
                          setIsSaving(true);
                          try {
                            await saveWhatsAppIntegration(
                              csrfToken,
                              hostel.hostelId,
                              {
                                phoneNumberId: waPhoneNumberId.trim() || null,
                                businessAccountId:
                                  waBusinessAccountId.trim() || null,
                                ...(waAccessToken.trim()
                                  ? { accessToken: waAccessToken.trim() }
                                  : {}),
                              }
                            );
                            setWaAccessToken('');
                            await loadIntegrations();
                            setStatusMsg(
                              'Saved WhatsApp module reference (Pending future verification).'
                            );
                          } catch (error) {
                            setErrorMsg(
                              error instanceof HostelApiError
                                ? error.message
                                : 'Failed to save WhatsApp.'
                            );
                          } finally {
                            setIsSaving(false);
                          }
                        }}
                      >
                        Save Future Config
                      </Button>
                    </div>
                  </div>

                  {/* 4. Cloudflare R2 (Shared Bucket Architecture) */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <HardDrive
                          className="h-4 w-4 text-slate-700"
                          aria-hidden="true"
                        />
                        <h4 className="text-sm font-semibold text-slate-900">
                          4. Cloudflare R2 Shared Storage Policy
                        </h4>
                      </div>
                      <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200">
                        Shared Bucket · Prefix Isolated
                      </Badge>
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Isolated Object Prefix</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {integrations.cloudflareR2.storagePrefix}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Storage Used</dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          {Math.round(
                            integrations.cloudflareR2.usedBytes / (1024 * 1024)
                          )}{' '}
                          MB
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Categories</dt>
                        <dd className="mt-0.5 font-mono text-slate-700">
                          {integrations.cloudflareR2.enabledCategories.join(
                            ', '
                          )}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="w-44">
                        <Input
                          id="int-r2-quota"
                          type="number"
                          label="Storage Quota (MB)"
                          value={r2QuotaMb}
                          onChange={(e) => setR2QuotaMb(e.target.value)}
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSaving}
                        onClick={async () => {
                          clearFeedback();
                          setIsSaving(true);
                          try {
                            await updateCloudflareR2Policy(
                              csrfToken,
                              hostel.hostelId,
                              Number(r2QuotaMb)
                            );
                            await loadIntegrations();
                            setStatusMsg('Updated Cloudflare R2 quota policy.');
                          } catch (error) {
                            setErrorMsg(
                              error instanceof HostelApiError
                                ? error.message
                                : 'Failed to update R2 policy.'
                            );
                          } finally {
                            setIsSaving(false);
                          }
                        }}
                      >
                        Update Quota Policy
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SectionHeading({
  icon,
  title,
  subtitle,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
      {icon}
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
          {title}
        </h3>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
    </div>
  );
}

function ColorField({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#0f172a'}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="h-11 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
        />
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
        />
      </div>
    </div>
  );
}

function PasswordInput({
  id,
  label,
  value,
  onChange,
  show,
  onToggleShow,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  show: boolean;
  onToggleShow: () => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required
          minLength={8}
          className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-12 py-2.5 text-base sm:text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60"
        />
        <button
          type="button"
          onClick={onToggleShow}
          className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
