import type {
  DatabaseActivityItem,
  DatabaseHealthStatus,
  HealthCheckHistoryItem,
  SchemaCompatibilityStatus,
} from './database-api';

export type HostelLifecycleStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'ARCHIVED';

export type HostelOnboardingStatus =
  | 'DRAFT'
  | 'DATABASE_PENDING'
  | 'DATABASE_CONNECTED'
  | 'DOMAIN_PENDING'
  | 'READY'
  | 'ACTIVE'
  | 'SUSPENDED';

export type DatabaseDisplayStatus =
  | 'NOT_CONFIGURED'
  | 'DATABASE_DISCONNECTED'
  | 'NOT_INITIALIZED'
  | 'MIGRATING'
  | 'CONNECTED'
  | 'SCHEMA_MISMATCH'
  | 'SCHEMA_COMPATIBLE';

export type DomainVerificationStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'REVOKED';

export interface HostelBrandingMetadata {
  readonly primaryColor?: string;
  readonly secondaryColor?: string;
  readonly logoUrl?: string;
  readonly logoObjectKey?: string;
  readonly supportEmail?: string;
}

export interface HostelRegistryDomainSummary {
  readonly domainId: string;
  readonly hostname: string;
  readonly verificationStatus: DomainVerificationStatus;
  readonly sslStatus: 'PENDING' | 'ACTIVE' | 'ERROR';
  readonly domainStatus: 'ACTIVE' | 'DISABLED';
  readonly verifiedAt: string | null;
}

export interface HostelRegistryDatabaseSummary {
  readonly databaseConfigId: string;
  readonly neonProjectId: string;
  readonly databaseName: string;
  readonly endpointHost: string | null;
  readonly regionLabel: string | null;
  readonly schemaVersion: string | null;
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly displayStatus: DatabaseDisplayStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastSuccessfulCheckAt: string | null;
  readonly lastFailedCheckAt: string | null;
  readonly lastErrorCategory: string | null;
  readonly keyVersion: string | null;
}

export interface HostelReadinessChecklist {
  readonly databaseConfigured: boolean;
  readonly databaseConnected: boolean;
  readonly schemaCompatible: boolean;
  readonly initialAdminCreated: boolean;
  readonly domainConfigured: boolean;
  readonly domainVerified: boolean;
  readonly readyForAdminBootstrap: boolean;
  readonly readyForActivation: boolean;
  readonly blockers: string[];
}

export interface HostelRegistrySummary {
  readonly hostelId: string;
  readonly hostelSlug: string;
  readonly hostelName: string;
  readonly description: string | null;
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly address: string | null;
  readonly branding: HostelBrandingMetadata | null;
  readonly hostelStatus: HostelLifecycleStatus;
  readonly onboardingStatus: HostelOnboardingStatus;
  readonly r2StoragePrefix: string;
  readonly r2QuotaBytes: number;
  readonly r2UsedBytes: number;
  readonly initialAdminCreated: boolean;
  readonly initialAdminCreatedAt: string | null;
  readonly domain: HostelRegistryDomainSummary | null;
  readonly database: HostelRegistryDatabaseSummary | null;
  readonly readiness: HostelReadinessChecklist;
  readonly activatedAt: string | null;
  readonly suspendedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface HostelRegistryOverview {
  readonly metrics: {
    readonly totalHostels: number;
    readonly activeHostels: number;
    readonly inactiveHostels: number;
    readonly databaseConnectedCount: number;
    readonly readyCount: number;
  };
  readonly hostels: HostelRegistrySummary[];
  readonly secretEncryptionConfigured: boolean;
}

export interface TenantDatabaseVerificationReport {
  readonly hostelId: string;
  readonly databaseDisplayStatus: DatabaseDisplayStatus;
  readonly healthStatus: DatabaseHealthStatus;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly migrationVersion: string | null;
  readonly appliedMigrations: readonly string[];
  readonly pendingMigrations: readonly string[];
  readonly missingTables: readonly string[];
  readonly readWriteVerified: boolean;
  readonly postgresVersion: string | null;
  readonly databaseIdentity: string | null;
  readonly latencyMs: number | null;
  readonly initialAdminCreated: boolean;
  readonly errorCategory: string | null;
}

export interface TenantAdminSummary {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  readonly mustResetPassword: boolean;
  readonly lastLoginAt: string | null;
  readonly createdAt: string;
}

export interface ResendIntegrationSummary {
  readonly configured: boolean;
  readonly status: 'UNCONFIGURED' | 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly senderEmail: string | null;
  readonly senderName: string | null;
  readonly maskedApiKey: string | null;
  readonly lastTestedAt: string | null;
  readonly lastTestStatus: 'VERIFIED' | 'FAILED' | null;
  readonly lastTestMessage: string | null;
  readonly updatedAt: string | null;
}

export interface RazorpayIntegrationSummary {
  readonly configured: boolean;
  readonly status: 'UNCONFIGURED' | 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly activeMode: 'TEST' | 'LIVE';
  readonly liveEnabled: boolean;
  readonly testConfigured: boolean;
  readonly testKeyIdMasked: string | null;
  readonly hasTestWebhookSecret: boolean;
  readonly liveConfigured: boolean;
  readonly liveKeyIdMasked: string | null;
  readonly hasLiveWebhookSecret: boolean;
  readonly lastVerifiedAt: string | null;
  readonly lastVerificationStatus: 'VERIFIED' | 'FAILED' | null;
  readonly lastVerificationMessage: string | null;
  readonly updatedAt: string | null;
}

export interface WhatsAppIntegrationSummary {
  readonly configured: boolean;
  readonly status: 'UNCONFIGURED' | 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly futureModule: true;
  readonly operational: false;
  readonly phoneNumberId: string | null;
  readonly businessAccountId: string | null;
  readonly hasAccessToken: boolean;
  readonly maskedAccessToken: string | null;
  readonly updatedAt: string | null;
}

export interface CloudflareR2IntegrationSummary {
  readonly sharedBucketArchitecture: true;
  readonly storagePrefix: string;
  readonly quotaBytes: number;
  readonly usedBytes: number;
  readonly enabledCategories: readonly string[];
}

export interface HostelIntegrationsOverview {
  readonly hostelId: string;
  readonly secretEncryptionConfigured: boolean;
  readonly resend: ResendIntegrationSummary;
  readonly razorpay: RazorpayIntegrationSummary;
  readonly whatsapp: WhatsAppIntegrationSummary;
  readonly cloudflareR2: CloudflareR2IntegrationSummary;
}

export interface CreateHostelPayload {
  hostelName: string;
  hostelSlug: string;
  description?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoUrl?: string | null;
  customDomain?: string | null;
  connectionUrl?: string | null;
}

export interface UpdateHostelPayload {
  hostelName?: string;
  description?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoUrl?: string | null;
  customDomain?: string | null;
  connectionUrl?: string | null;
}

export class HostelApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 500, code = 'HOSTEL_API_ERROR') {
    super(message);
    this.name = 'HostelApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: 'include',
    });
  } catch {
    throw new HostelApiError(
      'Unable to reach the Cloudflare Worker API. Check that the backend is running.',
      503,
      'BACKEND_UNAVAILABLE'
    );
  }

  if (!res.ok) {
    try {
      const payload = (await res.json()) as {
        error?: { code?: string; message?: string };
      };
      throw new HostelApiError(
        payload.error?.message ?? 'Hostel registry request failed.',
        res.status,
        payload.error?.code ?? 'HOSTEL_API_ERROR'
      );
    } catch (error) {
      if (error instanceof HostelApiError) throw error;
      throw new HostelApiError(
        'Hostel registry request failed.',
        res.status || 500
      );
    }
  }

  return (await res.json()) as T;
}

export function fetchHostelRegistry(params: {
  search?: string;
  status?: string;
}): Promise<HostelRegistryOverview> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status && params.status !== 'ALL') {
    query.set('status', params.status);
  }
  const qs = query.toString();
  return requestJson<HostelRegistryOverview>(
    `/api/platform/hostels${qs ? `?${qs}` : ''}`
  );
}

export function createHostelRecord(
  csrfToken: string,
  payload: CreateHostelPayload
): Promise<{
  hostel: HostelRegistrySummary;
  missingTables: string[];
}> {
  return requestJson('/api/platform/hostels', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(payload),
  });
}

export function fetchHostelDetails(hostelId: string): Promise<{
  hostel: HostelRegistrySummary;
  healthHistory: HealthCheckHistoryItem[];
  auditLogs: DatabaseActivityItem[];
}> {
  return requestJson(`/api/platform/hostels/${hostelId}`);
}

export function updateHostelRecord(
  csrfToken: string,
  hostelId: string,
  payload: UpdateHostelPayload
): Promise<{
  hostel: HostelRegistrySummary;
  missingTables: string[];
}> {
  return requestJson(`/api/platform/hostels/${hostelId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(payload),
  });
}

export function activateHostelRecord(
  csrfToken: string,
  hostelId: string
): Promise<{ hostel: HostelRegistrySummary }> {
  return requestJson(`/api/platform/hostels/${hostelId}/activate`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
    },
  });
}

export function deactivateHostelRecord(
  csrfToken: string,
  hostelId: string
): Promise<{ hostel: HostelRegistrySummary }> {
  return requestJson(`/api/platform/hostels/${hostelId}/deactivate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ confirm: true }),
  });
}

export function verifyHostelDatabase(
  csrfToken: string,
  hostelId: string
): Promise<{ verification: TenantDatabaseVerificationReport }> {
  return requestJson(`/api/platform/hostels/${hostelId}/database/verify`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
    },
  });
}

export function migrateHostelDatabase(
  csrfToken: string,
  hostelId: string
): Promise<{
  migration: {
    appliedTags: string[];
    skippedTags: string[];
    migrationVersion: string;
  };
  verification: TenantDatabaseVerificationReport;
}> {
  return requestJson(`/api/platform/hostels/${hostelId}/database/migrate`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
    },
  });
}

export function fetchInitialHostelAdmin(hostelId: string): Promise<{
  readyForBootstrap: boolean;
  initialAdminCreated: boolean;
  admin: TenantAdminSummary | null;
}> {
  return requestJson(`/api/platform/hostels/${hostelId}/admin`);
}

export function bootstrapInitialHostelAdmin(
  csrfToken: string,
  hostelId: string,
  payload: {
    fullName: string;
    email: string;
    temporaryPassword: string;
    confirmPassword: string;
  }
): Promise<{ admin: TenantAdminSummary; initialAdminCreated: true }> {
  return requestJson(`/api/platform/hostels/${hostelId}/admin/bootstrap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(payload),
  });
}

export function resetInitialHostelAdminPassword(
  csrfToken: string,
  hostelId: string,
  payload: {
    temporaryPassword: string;
    confirmPassword: string;
  }
): Promise<{ admin: TenantAdminSummary }> {
  return requestJson(`/api/platform/hostels/${hostelId}/admin/reset-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(payload),
  });
}

export function fetchHostelIntegrations(
  hostelId: string
): Promise<HostelIntegrationsOverview> {
  return requestJson(`/api/platform/hostels/${hostelId}/integrations`);
}

export function saveResendIntegration(
  csrfToken: string,
  hostelId: string,
  payload: { apiKey?: string; senderEmail: string; senderName: string }
): Promise<{ resend: ResendIntegrationSummary }> {
  return requestJson(`/api/platform/hostels/${hostelId}/integrations/resend`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(payload),
  });
}

export function testResendIntegration(
  csrfToken: string,
  hostelId: string,
  recipientEmail: string
): Promise<{ ok: boolean; message: string; resend: ResendIntegrationSummary }> {
  return requestJson(
    `/api/platform/hostels/${hostelId}/integrations/resend/test`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ recipientEmail }),
    }
  );
}

export function saveRazorpayIntegration(
  csrfToken: string,
  hostelId: string,
  payload: {
    mode: 'TEST' | 'LIVE';
    keyId?: string;
    keySecret?: string;
    webhookSecret?: string;
  }
): Promise<{ razorpay: RazorpayIntegrationSummary }> {
  return requestJson(
    `/api/platform/hostels/${hostelId}/integrations/razorpay`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify(payload),
    }
  );
}

export function verifyRazorpayIntegration(
  csrfToken: string,
  hostelId: string,
  mode: 'TEST' | 'LIVE'
): Promise<{
  ok: boolean;
  message: string;
  razorpay: RazorpayIntegrationSummary;
}> {
  return requestJson(
    `/api/platform/hostels/${hostelId}/integrations/razorpay/test`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ mode }),
    }
  );
}

export function saveWhatsAppIntegration(
  csrfToken: string,
  hostelId: string,
  payload: {
    phoneNumberId?: string | null;
    businessAccountId?: string | null;
    accessToken?: string;
  }
): Promise<{ whatsapp: WhatsAppIntegrationSummary }> {
  return requestJson(
    `/api/platform/hostels/${hostelId}/integrations/whatsapp`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify(payload),
    }
  );
}

export function updateCloudflareR2Policy(
  csrfToken: string,
  hostelId: string,
  quotaMb: number
): Promise<{ cloudflareR2: CloudflareR2IntegrationSummary }> {
  return requestJson(`/api/platform/hostels/${hostelId}/integrations/r2`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ quotaMb }),
  });
}

export interface DomainVerificationChallenge {
  readonly hostelId: string;
  readonly hostname: string;
  readonly verificationStatus: DomainVerificationStatus;
  readonly txtRecordName: string;
  readonly txtRecordValue: string;
  readonly verifiedAt: string | null;
}

export function fetchDomainVerificationChallenge(
  hostelId: string
): Promise<{ challenge: DomainVerificationChallenge }> {
  return requestJson(`/api/platform/hostels/${hostelId}/domain/verification`);
}

export function verifyHostelDomainOwnership(
  csrfToken: string,
  hostelId: string
): Promise<{
  verified: boolean;
  message: string;
  challenge: DomainVerificationChallenge;
}> {
  return requestJson(`/api/platform/hostels/${hostelId}/domain/verify`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
    },
  });
}

export function removeHostelIntegration(
  csrfToken: string,
  hostelId: string,
  provider: 'resend' | 'razorpay' | 'whatsapp',
  mode?: 'TEST' | 'LIVE'
): Promise<{ removed: boolean }> {
  const qs = mode ? `?mode=${mode}` : '';
  return requestJson(
    `/api/platform/hostels/${hostelId}/integrations/${provider}${qs}`,
    {
      method: 'DELETE',
      headers: {
        'X-CSRF-Token': csrfToken,
      },
    }
  );
}
