import type { HostelBrandingMetadata } from '@worker/database/control/schema';
import {
  DatabaseHealthService,
  type DatabaseHealthStatus,
  type SchemaCompatibilityStatus,
} from '@worker/modules/databases/health.service';
import type {
  DatabaseAuditLogRecord,
  DatabaseHealthCheckRecord,
} from '@worker/modules/databases/registry.repository';
import { normalizeHostname } from '@worker/modules/domains/normalizer';
import {
  buildEnvelopeAad,
  encryptSecretEnvelope,
  type SecretProvider,
} from '@worker/modules/secrets';
import { validateNeonConnectionUrl } from '@worker/security/neon-url-validator';
import type {
  DomainSslStatus,
  DomainStatus,
  DomainVerificationStatus,
  HostelLifecycleStatus,
  WorkerEnv,
} from '@worker/types/context';
import { AppError, SecretUnavailableError } from '@worker/types/errors';
import { assertHostelNotControlDatabase } from './database.service';
import {
  computeDatabaseDisplayStatus,
  computeHostelOnboardingStatus,
  computeHostelReadiness,
  HOSTEL_ONBOARDING_STATUSES,
  type DatabaseDisplayStatus,
  type HostelOnboardingStatus,
  type HostelReadinessChecklist,
} from './onboarding';
import type {
  HostelDomainMutationInput,
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from './registry.repository';

const HOSTEL_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+()\-\s]{5,40}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export interface HostelRegistryDomainSummary {
  readonly domainId: string;
  readonly hostname: string;
  readonly verificationStatus: DomainVerificationStatus;
  readonly sslStatus: DomainSslStatus;
  readonly domainStatus: DomainStatus;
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

export interface CreateHostelInput {
  readonly actorUserId: string;
  readonly hostelName: string;
  readonly hostelSlug: string;
  readonly description?: string | null;
  readonly contactEmail?: string | null;
  readonly contactPhone?: string | null;
  readonly address?: string | null;
  readonly primaryColor?: string | null;
  readonly secondaryColor?: string | null;
  readonly logoUrl?: string | null;
  readonly customDomain?: string | null;
  readonly connectionUrl?: string | null;
  readonly requestId?: string | null;
  readonly sourceIp?: string | null;
}

export interface UpdateHostelInput {
  readonly actorUserId: string;
  readonly hostelId: string;
  readonly hostelName?: string;
  readonly hostelSlug?: string;
  readonly description?: string | null;
  readonly contactEmail?: string | null;
  readonly contactPhone?: string | null;
  readonly address?: string | null;
  readonly primaryColor?: string | null;
  readonly secondaryColor?: string | null;
  readonly logoUrl?: string | null;
  readonly customDomain?: string | null;
  readonly connectionUrl?: string | null;
  readonly requestId?: string | null;
  readonly sourceIp?: string | null;
}

function assertValidUuid(id: string): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError('INVALID_HOSTEL_ID', 'Invalid hostel ID format.', 400);
  }
}

function normalizeOptionalEmail(
  raw: string | null | undefined
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.length > 320 || !EMAIL_REGEX.test(trimmed)) {
    throw new AppError(
      'INVALID_INPUT',
      'Contact email must be a valid email address.',
      400
    );
  }
  return trimmed;
}

function normalizeOptionalPhone(
  raw: string | null | undefined
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!PHONE_REGEX.test(trimmed)) {
    throw new AppError(
      'INVALID_INPUT',
      'Contact phone must be 5–40 valid phone characters.',
      400
    );
  }
  return trimmed;
}

function normalizeOptionalText(
  raw: string | null | undefined,
  maxLength: number,
  label: string
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new AppError(
      'INVALID_INPUT',
      `${label} must not exceed ${maxLength} characters.`,
      400
    );
  }
  return trimmed;
}

function normalizeOptionalHexColor(
  raw: string | null | undefined,
  label: string
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!HEX_COLOR_REGEX.test(trimmed)) {
    throw new AppError(
      'INVALID_INPUT',
      `${label} must be a 6-digit hex color (e.g. #0f172a).`,
      400
    );
  }
  return trimmed.toLowerCase();
}

function normalizeOptionalLogoUrl(
  raw: string | null | undefined
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 500 || /\s/.test(trimmed)) {
    throw new AppError(
      'INVALID_INPUT',
      'Hostel logo URL must be a valid HTTPS URL under 500 characters.',
      400
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(
      'INVALID_INPUT',
      'Hostel logo URL must be a valid HTTPS URL.',
      400
    );
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new AppError(
      'INVALID_INPUT',
      'Hostel logo URL must use HTTPS and must not contain embedded credentials.',
      400
    );
  }
  return trimmed;
}

function buildBrandingConfig(
  existing: HostelBrandingMetadata | null,
  patch: {
    primaryColor?: string | null;
    secondaryColor?: string | null;
    logoUrl?: string | null;
  }
): HostelBrandingMetadata | null {
  const next: HostelBrandingMetadata = {
    ...(existing ?? {}),
  };

  if (patch.primaryColor !== undefined) {
    if (patch.primaryColor === null) delete next.primaryColor;
    else next.primaryColor = patch.primaryColor;
  }
  if (patch.secondaryColor !== undefined) {
    if (patch.secondaryColor === null) delete next.secondaryColor;
    else next.secondaryColor = patch.secondaryColor;
  }
  if (patch.logoUrl !== undefined) {
    if (patch.logoUrl === null) delete next.logoUrl;
    else next.logoUrl = patch.logoUrl;
  }

  return Object.keys(next).length > 0 ? next : null;
}

function toHostelRegistrySummary(
  record: RegisteredHostelRecord
): HostelRegistrySummary {
  const effectiveHealthStatus: DatabaseHealthStatus | null = record.database
    ? record.database.configStatus === 'DISABLED'
      ? 'DISABLED'
      : record.database.healthStatus
    : null;

  const readiness = computeHostelReadiness({
    database: record.database
      ? {
          configStatus: record.database.configStatus,
          healthStatus: effectiveHealthStatus!,
          schemaCompatibility: record.database.schemaCompatibility,
        }
      : null,
    domain: record.primaryDomain
      ? {
          hostname: record.primaryDomain.hostname,
          domainStatus: record.primaryDomain.domainStatus,
          verificationStatus: record.primaryDomain.verificationStatus,
          sslStatus: record.primaryDomain.sslStatus,
        }
      : null,
    initialAdminCreated: record.initialAdminCreated,
  });

  const onboardingStatus = computeHostelOnboardingStatus({
    hostelStatus: record.hostelStatus,
    database: record.database
      ? {
          configStatus: record.database.configStatus,
          healthStatus: effectiveHealthStatus!,
          schemaCompatibility: record.database.schemaCompatibility,
        }
      : null,
    domain: record.primaryDomain
      ? {
          hostname: record.primaryDomain.hostname,
          domainStatus: record.primaryDomain.domainStatus,
          verificationStatus: record.primaryDomain.verificationStatus,
          sslStatus: record.primaryDomain.sslStatus,
        }
      : null,
    initialAdminCreated: record.initialAdminCreated,
  });

  return {
    hostelId: record.hostelId,
    hostelSlug: record.hostelSlug,
    hostelName: record.hostelName,
    description: record.description,
    contactEmail: record.contactEmail,
    contactPhone: record.contactPhone,
    address: record.address,
    branding: record.brandingConfig,
    hostelStatus: record.hostelStatus,
    onboardingStatus,
    r2StoragePrefix: record.r2StoragePrefix,
    r2QuotaBytes: record.r2QuotaBytes,
    r2UsedBytes: record.r2UsedBytes,
    initialAdminCreated: record.initialAdminCreated,
    initialAdminCreatedAt:
      record.initialAdminCreatedAt?.toISOString() ?? null,
    domain: record.primaryDomain
      ? {
          domainId: record.primaryDomain.domainId,
          hostname: record.primaryDomain.hostname,
          verificationStatus: record.primaryDomain.verificationStatus,
          sslStatus: record.primaryDomain.sslStatus,
          domainStatus: record.primaryDomain.domainStatus,
          verifiedAt: record.primaryDomain.verifiedAt?.toISOString() ?? null,
        }
      : null,
    database: record.database
      ? {
          databaseConfigId: record.database.databaseConfigId,
          neonProjectId: record.database.neonProjectId,
          databaseName: record.database.databaseName,
          endpointHost: record.database.endpointHost,
          regionLabel: record.database.regionLabel,
          schemaVersion: record.database.schemaVersion,
          configStatus: record.database.configStatus,
          healthStatus: effectiveHealthStatus!,
          displayStatus: computeDatabaseDisplayStatus({
            configStatus: record.database.configStatus,
            healthStatus: effectiveHealthStatus!,
            schemaCompatibility: record.database.schemaCompatibility,
          }),
          postgresVersion: record.database.postgresVersion,
          schemaCompatibility: record.database.schemaCompatibility,
          lastLatencyMs: record.database.lastLatencyMs,
          lastSuccessfulCheckAt:
            record.database.lastSuccessfulCheckAt?.toISOString() ?? null,
          lastFailedCheckAt:
            record.database.lastFailedCheckAt?.toISOString() ?? null,
          lastErrorCategory: record.database.lastErrorCategory,
          keyVersion: record.database.keyVersion,
        }
      : null,
    readiness,
    activatedAt: record.activatedAt?.toISOString() ?? null,
    suspendedAt: record.suspendedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function formatHealthHistory(item: DatabaseHealthCheckRecord) {
  return {
    id: item.id,
    targetKind: item.targetKind,
    hostelId: item.hostelId,
    status: item.status,
    latencyMs: item.latencyMs,
    postgresVersion: item.postgresVersion,
    databaseIdentity: item.databaseIdentity,
    schemaStatus: item.schemaStatus,
    errorCategory: item.errorCategory,
    checkedAt: item.checkedAt.toISOString(),
  };
}

function formatAuditLog(item: DatabaseAuditLogRecord) {
  return {
    id: item.id,
    actorPlatformUserId: item.actorPlatformUserId,
    hostelId: item.hostelId,
    action: item.action,
    targetEntity: item.targetEntity,
    targetEntityId: item.targetEntityId,
    metadata: item.metadata,
    createdAt: item.createdAt.toISOString(),
  };
}

/**
 * Super Master Hostel Registry & Onboarding Service (Stage 03C.1).
 *
 * Security & Architecture Guarantees:
 * - Strictly Control Plane only; never touches hostel operational tables.
 * - Optional Neon URLs during incomplete onboarding are encrypted with AES-256-GCM
 *   and SSRF-validated whenever provided; fails closed if KEK is unavailable.
 * - Never returns plaintext URLs, encrypted envelopes, or credentials.
 * - Never marks a hostel READY or ACTIVE unless real DB health/schema AND verified
 *   custom domain rules are satisfied.
 */
export class HostelRegistryService {
  constructor(
    private readonly repo: HostelRegistryRepository,
    private readonly healthService: DatabaseHealthService,
    private readonly secretProvider: SecretProvider,
    private readonly env: Pick<
      WorkerEnv,
      'SECRET_MASTER_KEK_B64' | 'SECRET_KEY_VERSION' | 'CONTROL_DATABASE_URL'
    >
  ) {}

  private requireMasterEncryptionConfig(): {
    masterKeyB64: string;
    keyVersion: string;
  } {
    if (!this.secretProvider.isConfigured()) {
      throw new SecretUnavailableError(
        'Envelope secret encryption is not configured (verify SECRET_MASTER_KEK_B64 and SECRET_KEY_VERSION).'
      );
    }

    const masterKeyB64 = this.env.SECRET_MASTER_KEK_B64?.trim();
    const keyVersion = this.env.SECRET_KEY_VERSION?.trim() || 'v1';

    if (!masterKeyB64) {
      throw new SecretUnavailableError(
        'Master encryption key (SECRET_MASTER_KEK_B64) is missing; database credentials cannot be encrypted.'
      );
    }

    return { masterKeyB64, keyVersion };
  }

  async listHostels(input: {
    search?: string;
    statusFilter?: string;
  }): Promise<HostelRegistryOverview> {
    const records = await this.repo.listHostels();
    const allSummaries = records.map(toHostelRegistrySummary);

    const metrics = {
      totalHostels: allSummaries.length,
      activeHostels: allSummaries.filter((h) => h.hostelStatus === 'ACTIVE')
        .length,
      inactiveHostels: allSummaries.filter((h) => h.hostelStatus !== 'ACTIVE')
        .length,
      databaseConnectedCount: allSummaries.filter(
        (h) => h.readiness.databaseConnected && h.readiness.schemaCompatible
      ).length,
      readyCount: allSummaries.filter((h) => h.onboardingStatus === 'READY')
        .length,
    };

    const searchTerm = input.search?.trim().toLowerCase() ?? '';
    const filterValue = input.statusFilter?.trim().toUpperCase() ?? 'ALL';

    const validOnboardingSet = new Set<string>(HOSTEL_ONBOARDING_STATUSES);

    const filtered = allSummaries.filter((item) => {
      if (filterValue && filterValue !== 'ALL') {
        if (filterValue === 'INACTIVE') {
          if (item.hostelStatus === 'ACTIVE') return false;
        } else if (validOnboardingSet.has(filterValue)) {
          if (item.onboardingStatus !== filterValue) return false;
        } else if (filterValue === 'PENDING' || filterValue === 'ARCHIVED') {
          if (item.hostelStatus !== filterValue) return false;
        }
      }

      if (searchTerm) {
        const matchesName = item.hostelName.toLowerCase().includes(searchTerm);
        const matchesSlug = item.hostelSlug.toLowerCase().includes(searchTerm);
        const matchesDomain = (item.domain?.hostname ?? '')
          .toLowerCase()
          .includes(searchTerm);
        const matchesEmail = (item.contactEmail ?? '')
          .toLowerCase()
          .includes(searchTerm);
        return matchesName || matchesSlug || matchesDomain || matchesEmail;
      }

      return true;
    });

    return {
      metrics,
      hostels: filtered,
      secretEncryptionConfigured: this.secretProvider.isConfigured(),
    };
  }

  async createHostel(input: CreateHostelInput): Promise<{
    hostel: HostelRegistrySummary;
    missingTables: readonly string[];
  }> {
    const hostelName = input.hostelName.trim();
    const hostelSlug = input.hostelSlug.trim().toLowerCase();

    if (hostelName.length < 2 || hostelName.length > 180) {
      throw new AppError(
        'INVALID_INPUT',
        'Official Hostel Name must be between 2 and 180 characters.',
        400
      );
    }

    if (!HOSTEL_SLUG_REGEX.test(hostelSlug)) {
      throw new AppError(
        'INVALID_INPUT',
        'Unique Hostel ID must be 3–64 lowercase letters, digits, or hyphens.',
        400
      );
    }

    const description =
      normalizeOptionalText(input.description, 1000, 'Description') ?? null;
    const contactEmail = normalizeOptionalEmail(input.contactEmail) ?? null;
    const contactPhone = normalizeOptionalPhone(input.contactPhone) ?? null;
    const address = normalizeOptionalText(input.address, 500, 'Address') ?? null;
    const primaryColor =
      normalizeOptionalHexColor(input.primaryColor, 'Primary Theme Color') ??
      null;
    const secondaryColor =
      normalizeOptionalHexColor(
        input.secondaryColor,
        'Secondary Theme Color'
      ) ?? null;
    const logoUrl = normalizeOptionalLogoUrl(input.logoUrl) ?? null;

    const brandingConfig = buildBrandingConfig(null, {
      primaryColor,
      secondaryColor,
      logoUrl,
    });

    const rawDomain = input.customDomain?.trim() ?? '';
    const canonicalDomain = rawDomain
      ? normalizeHostname(rawDomain, { allowSingleLabel: false })
      : null;

    const rawConnectionUrl = input.connectionUrl?.trim() ?? '';

    // Check encryption availability BEFORE doing DB writes if URL is provided.
    let encryptedDbDraft:
      | {
          databaseConfigId: string;
          neonProjectId: string;
          databaseName: string;
          endpointHost: string;
          regionLabel: string | null;
          secretReference: string;
          encryptedEnvelope: string;
          keyVersion: string;
          normalizedUrl: string;
        }
      | null = null;

    const hostelId = crypto.randomUUID();

    if (rawConnectionUrl) {
      const { masterKeyB64, keyVersion } = this.requireMasterEncryptionConfig();
      const parsedUrl = validateNeonConnectionUrl(rawConnectionUrl);
      assertHostelNotControlDatabase(
        parsedUrl.normalizedUrl,
        this.env.CONTROL_DATABASE_URL
      );
      const databaseConfigId = crypto.randomUUID();
      const secretReference = `hostel/${hostelSlug}/neon-database-url`;
      const aad = buildEnvelopeAad(
        'HOSTEL',
        hostelId,
        'NEON_DATABASE_URL',
        keyVersion
      );
      const encryptedEnvelope = await encryptSecretEnvelope({
        plaintextJson: JSON.stringify({
          connectionUrl: parsedUrl.normalizedUrl,
        }),
        masterKeyB64,
        keyVersion,
        aad,
      });

      encryptedDbDraft = {
        databaseConfigId,
        neonProjectId: parsedUrl.neonProjectId,
        databaseName: parsedUrl.databaseName,
        endpointHost: parsedUrl.endpointHost,
        regionLabel: parsedUrl.regionLabel,
        secretReference,
        encryptedEnvelope,
        keyVersion,
        normalizedUrl: parsedUrl.normalizedUrl,
      };
    }

    const existingSlug = await this.repo.findHostelBySlug(hostelSlug);
    if (existingSlug) {
      throw new AppError(
        'DUPLICATE_HOSTEL_ID',
        `A hostel with Unique ID "${hostelSlug}" already exists.`,
        409
      );
    }

    if (canonicalDomain) {
      const existingDomain =
        await this.repo.findDomainByHostname(canonicalDomain);
      if (existingDomain) {
        throw new AppError(
          'DUPLICATE_DOMAIN',
          `Custom domain "${canonicalDomain}" is already assigned to another hostel.`,
          409
        );
      }
    }

    let missingTables: readonly string[] = [];
    let databaseInput:
      | {
          databaseConfigId: string;
          neonProjectId: string;
          databaseName: string;
          endpointHost: string;
          regionLabel: string | null;
          secretReference: string;
          encryptedEnvelope: string;
          keyVersion: string;
          configStatus: 'PROVISIONING' | 'ACTIVE';
          healthStatus: DatabaseHealthStatus;
          postgresVersion: string | null;
          schemaCompatibility: SchemaCompatibilityStatus;
          lastLatencyMs: number | null;
          lastSuccessfulCheckAt: Date | null;
          lastFailedCheckAt: Date | null;
          lastErrorCategory: string | null;
        }
      | undefined;

    const now = new Date();

    if (encryptedDbDraft) {
      const probe = await this.healthService.checkTarget(
        encryptedDbDraft.normalizedUrl,
        'HOSTEL'
      );
      missingTables = probe.missingTables;
      const isConnected =
        probe.status === 'CONNECTED' || probe.status === 'DEGRADED';
      const isCompatible =
        isConnected && probe.schemaCompatibility === 'COMPATIBLE';

      databaseInput = {
        databaseConfigId: encryptedDbDraft.databaseConfigId,
        neonProjectId: encryptedDbDraft.neonProjectId,
        databaseName: probe.databaseIdentity ?? encryptedDbDraft.databaseName,
        endpointHost: encryptedDbDraft.endpointHost,
        regionLabel: encryptedDbDraft.regionLabel,
        secretReference: encryptedDbDraft.secretReference,
        encryptedEnvelope: encryptedDbDraft.encryptedEnvelope,
        keyVersion: encryptedDbDraft.keyVersion,
        configStatus: isCompatible ? 'ACTIVE' : 'PROVISIONING',
        healthStatus: probe.status,
        postgresVersion: probe.postgresVersion,
        schemaCompatibility: probe.schemaCompatibility,
        lastLatencyMs: probe.latencyMs,
        lastSuccessfulCheckAt: isConnected ? now : null,
        lastFailedCheckAt: isConnected ? null : now,
        lastErrorCategory: probe.errorCategory,
      };
    }

    // Newly registered hostels never bypass domain verification or activation rules.
    const onboardingStatus = computeHostelOnboardingStatus({
      hostelStatus: 'PENDING',
      database: databaseInput
        ? {
            configStatus: databaseInput.configStatus,
            healthStatus: databaseInput.healthStatus,
            schemaCompatibility: databaseInput.schemaCompatibility,
          }
        : null,
      domain: canonicalDomain
        ? {
            hostname: canonicalDomain,
            domainStatus: 'ACTIVE',
            verificationStatus: 'PENDING',
            sslStatus: 'PENDING',
          }
        : null,
      initialAdminCreated: false,
    });

    const domainId = canonicalDomain ? crypto.randomUUID() : null;

    await this.repo.createHostel({
      hostelId,
      slug: hostelSlug,
      displayName: hostelName,
      description,
      contactEmail,
      contactPhone,
      address,
      brandingConfig,
      hostelStatus: 'PENDING',
      onboardingStatus,
      neonProjectRef: encryptedDbDraft
        ? `${encryptedDbDraft.neonProjectId}-${hostelSlug}`
        : null,
      r2StoragePrefix: `${hostelSlug}/`,
      createdByPlatformUserId: input.actorUserId,
      activatedAt: null,
      now,
      ...(canonicalDomain && domainId
        ? {
            domain: {
              domainId,
              hostname: canonicalDomain,
            },
          }
        : {}),
      ...(databaseInput ? { database: databaseInput } : {}),
    });

    if (databaseInput) {
      await this.repo.recordHealthCheck({
        targetKind: 'HOSTEL',
        hostelId,
        databaseConfigId: databaseInput.databaseConfigId,
        status: databaseInput.healthStatus,
        latencyMs: databaseInput.lastLatencyMs,
        postgresVersion: databaseInput.postgresVersion,
        databaseIdentity: databaseInput.databaseName,
        schemaStatus: databaseInput.schemaCompatibility,
        errorCategory: databaseInput.lastErrorCategory,
        checkedByPlatformUserId: input.actorUserId,
        checkedAt: now,
      });
    }

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId,
      action: 'HOSTEL_CREATED',
      targetEntity: 'hostels',
      targetEntityId: hostelId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug,
        onboardingStatus,
        hasCustomDomain: Boolean(canonicalDomain),
        domainHostname: canonicalDomain,
        hasDatabaseConfig: Boolean(databaseInput),
        databaseHealthStatus: databaseInput?.healthStatus ?? 'UNCONFIGURED',
        schemaCompatibility: databaseInput?.schemaCompatibility ?? 'UNCHECKED',
      },
    });

    const created = await this.repo.findHostelById(hostelId);
    if (!created) {
      throw new AppError(
        'INTERNAL_ERROR',
        'Newly created hostel record could not be loaded.',
        500
      );
    }

    return {
      hostel: toHostelRegistrySummary(created),
      missingTables,
    };
  }

  async getHostelDetails(hostelId: string): Promise<{
    hostel: HostelRegistrySummary;
    healthHistory: ReturnType<typeof formatHealthHistory>[];
    auditLogs: ReturnType<typeof formatAuditLog>[];
  }> {
    assertValidUuid(hostelId);

    const record = await this.repo.findHostelById(hostelId);
    if (!record) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const [checks, audits] = await Promise.all([
      this.repo.listHostelHealthHistory(hostelId, 20),
      this.repo.listHostelAuditLogs(hostelId, 25),
    ]);

    return {
      hostel: toHostelRegistrySummary(record),
      healthHistory: checks.map(formatHealthHistory),
      auditLogs: audits.map(formatAuditLog),
    };
  }

  async updateHostel(input: UpdateHostelInput): Promise<{
    hostel: HostelRegistrySummary;
    missingTables: readonly string[];
  }> {
    assertValidUuid(input.hostelId);

    const existing = await this.repo.findHostelById(input.hostelId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    if (
      input.hostelSlug !== undefined &&
      input.hostelSlug.trim().toLowerCase() !== existing.hostelSlug
    ) {
      throw new AppError(
        'IMMUTABLE_HOSTEL_SLUG',
        'Unique Hostel ID cannot be modified after registration.',
        400
      );
    }

    const nextName =
      input.hostelName !== undefined
        ? input.hostelName.trim()
        : existing.hostelName;
    if (nextName.length < 2 || nextName.length > 180) {
      throw new AppError(
        'INVALID_INPUT',
        'Official Hostel Name must be between 2 and 180 characters.',
        400
      );
    }

    const nextDescription =
      input.description !== undefined
        ? (normalizeOptionalText(input.description, 1000, 'Description') ??
          null)
        : existing.description;
    const nextContactEmail =
      input.contactEmail !== undefined
        ? (normalizeOptionalEmail(input.contactEmail) ?? null)
        : existing.contactEmail;
    const nextContactPhone =
      input.contactPhone !== undefined
        ? (normalizeOptionalPhone(input.contactPhone) ?? null)
        : existing.contactPhone;
    const nextAddress =
      input.address !== undefined
        ? (normalizeOptionalText(input.address, 500, 'Address') ?? null)
        : existing.address;

    const primaryColor = normalizeOptionalHexColor(
      input.primaryColor,
      'Primary Theme Color'
    );
    const secondaryColor = normalizeOptionalHexColor(
      input.secondaryColor,
      'Secondary Theme Color'
    );
    const logoUrl = normalizeOptionalLogoUrl(input.logoUrl);

    const nextBranding = buildBrandingConfig(existing.brandingConfig, {
      primaryColor,
      secondaryColor,
      logoUrl,
    });

    // Domain mutation handling
    let domainMutation: HostelDomainMutationInput | undefined;
    let nextDomainInput: {
      hostname: string;
      domainStatus: DomainStatus;
      verificationStatus: DomainVerificationStatus;
      sslStatus: DomainSslStatus;
    } | null = existing.primaryDomain
      ? {
          hostname: existing.primaryDomain.hostname,
          domainStatus: existing.primaryDomain.domainStatus,
          verificationStatus: existing.primaryDomain.verificationStatus,
          sslStatus: existing.primaryDomain.sslStatus,
        }
      : null;

    if (input.customDomain !== undefined) {
      const trimmedDomain = (input.customDomain ?? '').trim();
      if (!trimmedDomain) {
        if (existing.hostelStatus === 'ACTIVE' && existing.primaryDomain) {
          throw new AppError(
            'HOSTEL_ACTIVE_DOMAIN_LOCKED',
            'Cannot remove the primary custom domain while the hostel is ACTIVE. Suspend the hostel first.',
            409
          );
        }
        if (existing.primaryDomain) {
          domainMutation = {
            action: 'DELETE',
            domainId: existing.primaryDomain.domainId,
          };
        }
        nextDomainInput = null;
      } else {
        const canonicalDomain = normalizeHostname(trimmedDomain, {
          allowSingleLabel: false,
        });
        const owner = await this.repo.findDomainByHostname(canonicalDomain);
        if (owner && owner.hostelId !== existing.hostelId) {
          throw new AppError(
            'DUPLICATE_DOMAIN',
            `Custom domain "${canonicalDomain}" is already assigned to another hostel.`,
            409
          );
        }

        if (!existing.primaryDomain) {
          domainMutation = {
            action: 'INSERT',
            domainId: crypto.randomUUID(),
            hostname: canonicalDomain,
          };
          nextDomainInput = {
            hostname: canonicalDomain,
            domainStatus: 'ACTIVE',
            verificationStatus: 'PENDING',
            sslStatus: 'PENDING',
          };
        } else if (existing.primaryDomain.hostname !== canonicalDomain) {
          if (existing.hostelStatus === 'ACTIVE') {
            throw new AppError(
              'HOSTEL_ACTIVE_DOMAIN_LOCKED',
              'Cannot replace the primary custom domain while the hostel is ACTIVE. Suspend the hostel first.',
              409
            );
          }
          domainMutation = {
            action: 'UPDATE',
            domainId: existing.primaryDomain.domainId,
            hostname: canonicalDomain,
          };
          nextDomainInput = {
            hostname: canonicalDomain,
            domainStatus: 'ACTIVE',
            verificationStatus: 'PENDING',
            sslStatus: 'PENDING',
          };
        }
      }
    }

    // Optional Database URL mutation handling
    const now = new Date();
    let missingTables: readonly string[] = [];
    let databaseMutation:
      | {
          action: 'INSERT' | 'UPDATE';
          databaseConfigId: string;
          neonProjectId: string;
          databaseName: string;
          endpointHost: string;
          regionLabel: string | null;
          secretReference: string;
          encryptedEnvelope: string;
          keyVersion: string;
          configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
          healthStatus: DatabaseHealthStatus;
          postgresVersion: string | null;
          schemaCompatibility: SchemaCompatibilityStatus;
          lastLatencyMs: number | null;
          lastSuccessfulCheckAt: Date | null;
          lastFailedCheckAt: Date | null;
          lastErrorCategory: string | null;
        }
      | undefined;

    let nextNeonProjectRef = existing.neonProjectRef;
    let nextDbOnboardingInput = existing.database
      ? {
          configStatus: existing.database.configStatus,
          healthStatus: existing.database.healthStatus,
          schemaCompatibility: existing.database.schemaCompatibility,
        }
      : null;

    const rawConnectionUrl = input.connectionUrl?.trim() ?? '';
    if (rawConnectionUrl) {
      const { masterKeyB64, keyVersion } = this.requireMasterEncryptionConfig();
      const parsedUrl = validateNeonConnectionUrl(rawConnectionUrl);
      assertHostelNotControlDatabase(
        parsedUrl.normalizedUrl,
        this.env.CONTROL_DATABASE_URL
      );
      const databaseConfigId =
        existing.database?.databaseConfigId ?? crypto.randomUUID();
      const secretReference =
        existing.database?.secretReference ??
        `hostel/${existing.hostelSlug}/neon-database-url`;
      const aad = buildEnvelopeAad(
        'HOSTEL',
        existing.hostelId,
        'NEON_DATABASE_URL',
        keyVersion
      );
      const encryptedEnvelope = await encryptSecretEnvelope({
        plaintextJson: JSON.stringify({
          connectionUrl: parsedUrl.normalizedUrl,
        }),
        masterKeyB64,
        keyVersion,
        aad,
      });

      const probe = await this.healthService.checkTarget(
        parsedUrl.normalizedUrl,
        'HOSTEL'
      );
      missingTables = probe.missingTables;
      const isConnected =
        probe.status === 'CONNECTED' || probe.status === 'DEGRADED';
      const isCompatible =
        isConnected && probe.schemaCompatibility === 'COMPATIBLE';
      const configStatus: 'PROVISIONING' | 'ACTIVE' | 'DISABLED' =
        existing.database?.configStatus === 'DISABLED'
          ? 'DISABLED'
          : isCompatible
            ? 'ACTIVE'
            : 'PROVISIONING';

      databaseMutation = {
        action: existing.database ? 'UPDATE' : 'INSERT',
        databaseConfigId,
        neonProjectId: parsedUrl.neonProjectId,
        databaseName: probe.databaseIdentity ?? parsedUrl.databaseName,
        endpointHost: parsedUrl.endpointHost,
        regionLabel: parsedUrl.regionLabel,
        secretReference,
        encryptedEnvelope,
        keyVersion,
        configStatus,
        healthStatus: configStatus === 'DISABLED' ? 'DISABLED' : probe.status,
        postgresVersion: probe.postgresVersion,
        schemaCompatibility: probe.schemaCompatibility,
        lastLatencyMs: probe.latencyMs,
        lastSuccessfulCheckAt: isConnected ? now : null,
        lastFailedCheckAt: isConnected ? null : now,
        lastErrorCategory: probe.errorCategory,
      };

      nextNeonProjectRef = `${parsedUrl.neonProjectId}-${existing.hostelSlug}`;
      nextDbOnboardingInput = {
        configStatus,
        healthStatus: databaseMutation.healthStatus,
        schemaCompatibility: probe.schemaCompatibility,
      };
    }

    const nextOnboardingStatus = computeHostelOnboardingStatus({
      hostelStatus: existing.hostelStatus,
      database: nextDbOnboardingInput,
      domain: nextDomainInput,
      initialAdminCreated: existing.initialAdminCreated,
    });

    await this.repo.updateHostel({
      hostelId: existing.hostelId,
      displayName: nextName,
      description: nextDescription,
      contactEmail: nextContactEmail,
      contactPhone: nextContactPhone,
      address: nextAddress,
      brandingConfig: nextBranding,
      neonProjectRef: nextNeonProjectRef,
      onboardingStatus: nextOnboardingStatus,
      now,
      domainMutation,
      databaseMutation,
    });

    if (databaseMutation) {
      await this.repo.recordHealthCheck({
        targetKind: 'HOSTEL',
        hostelId: existing.hostelId,
        databaseConfigId: databaseMutation.databaseConfigId,
        status: databaseMutation.healthStatus,
        latencyMs: databaseMutation.lastLatencyMs,
        postgresVersion: databaseMutation.postgresVersion,
        databaseIdentity: databaseMutation.databaseName,
        schemaStatus: databaseMutation.schemaCompatibility,
        errorCategory: databaseMutation.lastErrorCategory,
        checkedByPlatformUserId: input.actorUserId,
        checkedAt: now,
      });
    }

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: existing.hostelId,
      action: 'HOSTEL_UPDATED',
      targetEntity: 'hostels',
      targetEntityId: existing.hostelId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug: existing.hostelSlug,
        onboardingStatus: nextOnboardingStatus,
        domainChanged: Boolean(domainMutation),
        databaseUpdated: Boolean(databaseMutation),
      },
    });

    const updated = await this.repo.findHostelById(existing.hostelId);
    return {
      hostel: toHostelRegistrySummary(updated!),
      missingTables,
    };
  }

  async activateHostel(input: {
    actorUserId: string;
    hostelId: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<HostelRegistrySummary> {
    assertValidUuid(input.hostelId);

    const existing = await this.repo.findHostelById(input.hostelId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    if (existing.hostelStatus === 'ARCHIVED') {
      throw new AppError(
        'ACTIVATION_PREREQUISITES_NOT_MET',
        'Archived hostels cannot be activated.',
        409
      );
    }

    const now = new Date();
    let latestDbState = existing.database
      ? {
          configStatus: existing.database.configStatus,
          healthStatus: existing.database.healthStatus,
          schemaCompatibility: existing.database.schemaCompatibility,
        }
      : null;
    let databaseHealthPatch:
      | {
          databaseConfigId: string;
          healthStatus: DatabaseHealthStatus;
          postgresVersion: string | null;
          schemaCompatibility: SchemaCompatibilityStatus;
          lastLatencyMs: number | null;
          lastSuccessfulCheckAt?: Date | null;
          lastFailedCheckAt?: Date | null;
          lastErrorCategory: string | null;
          lastVerifiedAt?: Date | null;
        }
      | undefined;

    // Live-verify database health before permitting activation.
    if (existing.database && existing.database.configStatus !== 'DISABLED') {
      const secret = await this.secretProvider.getHostelSecret({
        scope: 'HOSTEL',
        hostelId: existing.hostelId,
        kind: 'NEON_DATABASE_URL',
        referenceKey: existing.database.secretReference,
        encryptedEnvelope: existing.database.encryptedEnvelope,
        keyVersion: existing.database.keyVersion,
      });

      const probe = await this.healthService.checkTarget(
        secret.connectionUrl,
        'HOSTEL'
      );
      const isConnected =
        probe.status === 'CONNECTED' || probe.status === 'DEGRADED';

      await this.repo.recordHealthCheck({
        targetKind: 'HOSTEL',
        hostelId: existing.hostelId,
        databaseConfigId: existing.database.databaseConfigId,
        status: probe.status,
        latencyMs: probe.latencyMs,
        postgresVersion: probe.postgresVersion,
        databaseIdentity: probe.databaseIdentity ?? existing.database.databaseName,
        schemaStatus: probe.schemaCompatibility,
        errorCategory: probe.errorCategory,
        checkedByPlatformUserId: input.actorUserId,
        checkedAt: now,
      });

      latestDbState = {
        configStatus: existing.database.configStatus,
        healthStatus: probe.status,
        schemaCompatibility: probe.schemaCompatibility,
      };

      databaseHealthPatch = {
        databaseConfigId: existing.database.databaseConfigId,
        healthStatus: probe.status,
        postgresVersion: probe.postgresVersion ?? existing.database.postgresVersion,
        schemaCompatibility: probe.schemaCompatibility,
        lastLatencyMs: probe.latencyMs,
        ...(isConnected
          ? {
              lastSuccessfulCheckAt: now,
              lastVerifiedAt: now,
              lastErrorCategory: null,
            }
          : {
              lastFailedCheckAt: now,
              lastErrorCategory: probe.errorCategory,
            }),
      };
    }

    const readiness = computeHostelReadiness({
      database: latestDbState,
      domain: existing.primaryDomain
        ? {
            hostname: existing.primaryDomain.hostname,
            domainStatus: existing.primaryDomain.domainStatus,
            verificationStatus: existing.primaryDomain.verificationStatus,
            sslStatus: existing.primaryDomain.sslStatus,
          }
        : null,
      initialAdminCreated: existing.initialAdminCreated,
    });

    if (!readiness.readyForActivation) {
      if (databaseHealthPatch) {
        await this.repo.updateHostel({
          hostelId: existing.hostelId,
          onboardingStatus: computeHostelOnboardingStatus({
            hostelStatus: existing.hostelStatus,
            database: latestDbState,
            domain: existing.primaryDomain
              ? {
                  hostname: existing.primaryDomain.hostname,
                  domainStatus: existing.primaryDomain.domainStatus,
                  verificationStatus: existing.primaryDomain.verificationStatus,
                  sslStatus: existing.primaryDomain.sslStatus,
                }
              : null,
            initialAdminCreated: existing.initialAdminCreated,
          }),
          now,
          databaseHealthPatch,
        });
      }

      throw new AppError(
        'ACTIVATION_PREREQUISITES_NOT_MET',
        `Cannot activate hostel yet: ${readiness.blockers.join(' ')}`,
        409
      );
    }

    await this.repo.updateHostel({
      hostelId: existing.hostelId,
      hostelStatus: 'ACTIVE',
      onboardingStatus: 'ACTIVE',
      activatedAt: now,
      suspendedAt: null,
      now,
      databaseHealthPatch,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: existing.hostelId,
      action: 'HOSTEL_ACTIVATED',
      targetEntity: 'hostels',
      targetEntityId: existing.hostelId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug: existing.hostelSlug,
        domainHostname: existing.primaryDomain?.hostname ?? null,
      },
    });

    const updated = await this.repo.findHostelById(existing.hostelId);
    return toHostelRegistrySummary(updated!);
  }

  async deactivateHostel(input: {
    actorUserId: string;
    hostelId: string;
    confirm: boolean;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<HostelRegistrySummary> {
    assertValidUuid(input.hostelId);

    if (!input.confirm) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Explicit confirmation is required before suspending a hostel.',
        400
      );
    }

    const existing = await this.repo.findHostelById(input.hostelId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const now = new Date();

    await this.repo.updateHostel({
      hostelId: existing.hostelId,
      hostelStatus: 'SUSPENDED',
      onboardingStatus: 'SUSPENDED',
      suspendedAt: now,
      now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: existing.hostelId,
      action: 'HOSTEL_SUSPENDED',
      targetEntity: 'hostels',
      targetEntityId: existing.hostelId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug: existing.hostelSlug,
        previousStatus: existing.hostelStatus,
        previousOnboardingStatus: existing.onboardingStatus,
      },
    });

    const updated = await this.repo.findHostelById(existing.hostelId);
    return toHostelRegistrySummary(updated!);
  }
}
