import {
  buildEnvelopeAad,
  encryptSecretEnvelope,
  type SecretProvider,
} from '@worker/modules/secrets';
import { validateNeonConnectionUrl } from '@worker/security/neon-url-validator';
import type { WorkerEnv } from '@worker/types/context';
import { AppError, SecretUnavailableError } from '@worker/types/errors';
import {
  DatabaseHealthService,
  type DatabaseHealthStatus,
  type SchemaCompatibilityStatus,
} from './health.service';
import type {
  DatabaseAuditLogRecord,
  DatabaseHealthCheckRecord,
  DatabaseRegistryRepository,
  RegisteredHostelDatabaseRecord,
} from './registry.repository';

const HOSTEL_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export interface PlatformDatabaseSummary {
  readonly role: 'Platform Control';
  readonly provider: 'Neon PostgreSQL';
  readonly projectName: 'hostel-platform-control';
  readonly databaseName: string;
  readonly endpointHost: string;
  readonly regionLabel: string | null;
  readonly status: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastCheckedAt: string;
  readonly lastSuccessfulCheckAt: string | null;
  readonly errorCategory: string | null;
}

export interface HostelDatabaseSummary {
  readonly hostelId: string;
  readonly hostelSlug: string;
  readonly hostelName: string;
  readonly description: string | null;
  readonly hostelStatus: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  readonly databaseConfigId: string;
  readonly neonProjectId: string;
  readonly databaseName: string;
  readonly endpointHost: string | null;
  readonly regionLabel: string | null;
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastSuccessfulCheckAt: string | null;
  readonly lastFailedCheckAt: string | null;
  readonly lastErrorCategory: string | null;
  readonly keyVersion: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface InfrastructureOverviewMetrics {
  readonly totalRegisteredHostels: number;
  readonly connectedDatabases: number;
  readonly disconnectedDatabases: number;
  readonly unconfiguredOrDisabledDatabases: number;
  readonly averageResponseMs: number | null;
}

export interface CombinedDatabaseOverview {
  readonly metrics: InfrastructureOverviewMetrics;
  readonly platformDatabase: PlatformDatabaseSummary;
  readonly hostels: HostelDatabaseSummary[];
  readonly recentActivity: Array<{
    readonly id: string;
    readonly actorPlatformUserId: string | null;
    readonly hostelId: string | null;
    readonly action: string;
    readonly targetEntity: string;
    readonly targetEntityId: string | null;
    readonly metadata: Record<string, unknown> | null;
    readonly createdAt: string;
  }>;
  readonly secretEncryptionConfigured: boolean;
}

function toHostelSummary(
  record: RegisteredHostelDatabaseRecord
): HostelDatabaseSummary {
  return {
    hostelId: record.hostelId,
    hostelSlug: record.hostelSlug,
    hostelName: record.hostelName,
    description: record.description,
    hostelStatus: record.hostelStatus,
    databaseConfigId: record.databaseConfigId,
    neonProjectId: record.neonProjectId,
    databaseName: record.databaseName,
    endpointHost: record.endpointHost,
    regionLabel: record.regionLabel,
    configStatus: record.configStatus,
    healthStatus:
      record.configStatus === 'DISABLED' ? 'DISABLED' : record.healthStatus,
    postgresVersion: record.postgresVersion,
    schemaCompatibility: record.schemaCompatibility,
    lastLatencyMs: record.lastLatencyMs,
    lastSuccessfulCheckAt: record.lastSuccessfulCheckAt?.toISOString() ?? null,
    lastFailedCheckAt: record.lastFailedCheckAt?.toISOString() ?? null,
    lastErrorCategory: record.lastErrorCategory,
    keyVersion: record.keyVersion,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function formatHealthHistoryItem(item: DatabaseHealthCheckRecord) {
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

function formatAuditItem(item: DatabaseAuditLogRecord) {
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

function extractSafeControlUrlMetadata(controlUrl: string): {
  endpointHost: string;
  databaseName: string;
  regionLabel: string | null;
} {
  try {
    const parsed = new URL(controlUrl.trim());
    const endpointHost = parsed.hostname.toLowerCase();
    const databaseName = parsed.pathname.replace(/^\/+/, '') || 'neondb';
    const labels = endpointHost.split('.');
    const regionLabel =
      labels.find((l) =>
        /^(?:us|eu|ap|sa)-(?:east|west|central|southeast|south|north)-\d+$/.test(
          l
        )
      ) ?? null;
    return { endpointHost, databaseName, regionLabel };
  } catch {
    return { endpointHost: 'neon-control', databaseName: 'unknown', regionLabel: null };
  }
}

/**
 * Coordinates Super Master Combined Database Management:
 * - Real Control DB health monitoring and history
 * - Secure SSRF-validated, AES-256-GCM-encrypted hostel Neon DB registration
 * - Independent per-hostel read-only health verification
 * - Sanitized audit logging (never stores/returns credentials or raw URLs)
 */
export class HostelDatabaseRegistryService {
  constructor(
    private readonly repo: DatabaseRegistryRepository,
    private readonly healthService: DatabaseHealthService,
    private readonly secretProvider: SecretProvider,
    private readonly env: Pick<
      WorkerEnv,
      'CONTROL_DATABASE_URL' | 'SECRET_MASTER_KEK_B64' | 'SECRET_KEY_VERSION'
    >
  ) {}

  private async getControlConnectionUrl(): Promise<string> {
    const secret = await this.secretProvider.getGlobalSecret({
      scope: 'GLOBAL',
      kind: 'PLATFORM_CONTROL_DB_URL',
      referenceKey: 'global/platform-control-db-url',
    });
    return secret.connectionUrl;
  }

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
        'Master encryption key (SECRET_MASTER_KEK_B64) is missing; hostel database registration is unavailable.'
      );
    }

    return { masterKeyB64, keyVersion };
  }

  async checkAndRecordPlatformHealth(input: {
    actorUserId: string | null;
    recordAudit: boolean;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<PlatformDatabaseSummary> {
    const controlUrl = await this.getControlConnectionUrl();
    const meta = extractSafeControlUrlMetadata(controlUrl);
    const probe = await this.healthService.checkTarget(
      controlUrl,
      'PLATFORM_CONTROL'
    );
    const now = new Date();

    await this.repo.recordHealthCheck({
      targetKind: 'PLATFORM_CONTROL',
      hostelId: null,
      databaseConfigId: null,
      status: probe.status,
      latencyMs: probe.latencyMs,
      postgresVersion: probe.postgresVersion,
      databaseIdentity: probe.databaseIdentity ?? meta.databaseName,
      schemaStatus: probe.schemaCompatibility,
      errorCategory: probe.errorCategory,
      checkedByPlatformUserId: input.actorUserId,
      checkedAt: now,
    });

    if (input.recordAudit) {
      await this.repo.recordAuditEvent({
        actorPlatformUserId: input.actorUserId,
        hostelId: null,
        action:
          probe.status === 'CONNECTED' || probe.status === 'DEGRADED'
            ? 'PLATFORM_DATABASE_HEALTH_CHECKED'
            : 'PLATFORM_DATABASE_HEALTH_FAILED',
        targetEntity: 'platform_control_db',
        targetEntityId: 'hostel-platform-control',
        requestId: input.requestId ?? null,
        sourceIp: input.sourceIp ?? null,
        metadata: {
          status: probe.status,
          latencyMs: probe.latencyMs,
          schemaCompatibility: probe.schemaCompatibility,
          errorCategory: probe.errorCategory,
        },
      });
    }

    const history = await this.repo.listPlatformHealthHistory(10);
    const lastSuccess = history.find(
      (h) => h.status === 'CONNECTED' || h.status === 'DEGRADED'
    );

    return {
      role: 'Platform Control',
      provider: 'Neon PostgreSQL',
      projectName: 'hostel-platform-control',
      databaseName: probe.databaseIdentity ?? meta.databaseName,
      endpointHost: meta.endpointHost,
      regionLabel: meta.regionLabel,
      status: probe.status,
      postgresVersion: probe.postgresVersion,
      schemaCompatibility: probe.schemaCompatibility,
      lastLatencyMs: probe.latencyMs,
      lastCheckedAt: now.toISOString(),
      lastSuccessfulCheckAt:
        lastSuccess?.checkedAt.toISOString() ??
        (probe.status === 'CONNECTED' ? now.toISOString() : null),
      errorCategory: probe.errorCategory,
    };
  }

  async getCombinedOverview(input: {
    actorUserId: string;
    search?: string;
    statusFilter?: string;
  }): Promise<CombinedDatabaseOverview> {
    const platformDatabase = await this.checkAndRecordPlatformHealth({
      actorUserId: input.actorUserId,
      recordAudit: false,
    });

    const allRecords = await this.repo.listHostelDatabases();
    const summaries = allRecords.map(toHostelSummary);

    // Overview metrics always reflect the real full registry (unfiltered).
    const latencies = summaries
      .map((s) => s.lastLatencyMs)
      .filter((v): v is number => typeof v === 'number' && v >= 0);

    const averageResponseMs =
      latencies.length > 0
        ? Math.round(
            latencies.reduce((acc, v) => acc + v, 0) / latencies.length
          )
        : null;

    const metrics: InfrastructureOverviewMetrics = {
      totalRegisteredHostels: summaries.length,
      connectedDatabases: summaries.filter(
        (s) => s.healthStatus === 'CONNECTED'
      ).length,
      disconnectedDatabases: summaries.filter(
        (s) =>
          s.healthStatus === 'DISCONNECTED' ||
          s.healthStatus === 'DEGRADED' ||
          s.healthStatus === 'SCHEMA_MISMATCH'
      ).length,
      unconfiguredOrDisabledDatabases: summaries.filter(
        (s) =>
          s.healthStatus === 'UNCONFIGURED' || s.healthStatus === 'DISABLED'
      ).length,
      averageResponseMs,
    };

    const searchTerm = input.search?.trim().toLowerCase() ?? '';
    const statusFilter = input.statusFilter?.trim().toUpperCase() ?? '';

    const filteredHostels = summaries.filter((item) => {
      if (statusFilter && statusFilter !== 'ALL') {
        if (item.healthStatus !== statusFilter) {
          return false;
        }
      }
      if (searchTerm) {
        const matchesName = item.hostelName.toLowerCase().includes(searchTerm);
        const matchesSlug = item.hostelSlug.toLowerCase().includes(searchTerm);
        const matchesDb = item.databaseName.toLowerCase().includes(searchTerm);
        const matchesHost = (item.endpointHost ?? '')
          .toLowerCase()
          .includes(searchTerm);
        return matchesName || matchesSlug || matchesDb || matchesHost;
      }
      return true;
    });

    const audits = await this.repo.listDatabaseAuditLogs(null, 20);

    return {
      metrics,
      platformDatabase,
      hostels: filteredHostels,
      recentActivity: audits.map(formatAuditItem),
      secretEncryptionConfigured: this.secretProvider.isConfigured(),
    };
  }

  async getPlatformHistory() {
    const [checks, audits] = await Promise.all([
      this.repo.listPlatformHealthHistory(25),
      this.repo.listDatabaseAuditLogs(null, 25),
    ]);
    return {
      checks: checks.map(formatHealthHistoryItem),
      auditLogs: audits
        .filter(
          (a) =>
            a.targetEntity === 'platform_control_db' ||
            a.action.startsWith('PLATFORM_DATABASE')
        )
        .map(formatAuditItem),
    };
  }

  async registerHostelDatabase(input: {
    actorUserId: string;
    hostelName: string;
    hostelSlug: string;
    connectionUrl: string;
    description?: string;
    activateIfCompatible?: boolean;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    hostel: HostelDatabaseSummary;
    missingTables: readonly string[];
    activated: boolean;
  }> {
    const hostelName = input.hostelName.trim();
    const hostelSlug = input.hostelSlug.trim().toLowerCase();
    const description = input.description?.trim() || null;

    if (hostelName.length < 2 || hostelName.length > 180) {
      throw new AppError(
        'INVALID_INPUT',
        'Hostel name must be between 2 and 180 characters.',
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

    if (description && description.length > 1000) {
      throw new AppError(
        'INVALID_INPUT',
        'Description must not exceed 1000 characters.',
        400
      );
    }

    // Fail closed if master encryption key is not configured before accepting secrets.
    const { masterKeyB64, keyVersion } = this.requireMasterEncryptionConfig();

    // Strict SSRF + TLS + Neon host validation.
    const parsedUrl = validateNeonConnectionUrl(input.connectionUrl);

    const duplicate = await this.repo.findHostelBySlug(hostelSlug);
    if (duplicate) {
      throw new AppError(
        'DUPLICATE_HOSTEL_ID',
        `A hostel with ID "${hostelSlug}" is already registered.`,
        409
      );
    }

    const hostelId = crypto.randomUUID();
    const databaseConfigId = crypto.randomUUID();
    const secretReference = `hostel/${hostelSlug}/neon-database-url`;
    const aad = buildEnvelopeAad(
      'HOSTEL',
      hostelId,
      'NEON_DATABASE_URL',
      keyVersion
    );

    const encryptedEnvelope = await encryptSecretEnvelope({
      plaintextJson: JSON.stringify({ connectionUrl: parsedUrl.normalizedUrl }),
      masterKeyB64,
      keyVersion,
      aad,
    });

    // Perform safe read-only verification before activation.
    const probe = await this.healthService.checkTarget(
      parsedUrl.normalizedUrl,
      'HOSTEL'
    );
    const now = new Date();
    const isConnected =
      probe.status === 'CONNECTED' || probe.status === 'DEGRADED';
    const canActivate =
      isConnected &&
      probe.schemaCompatibility === 'COMPATIBLE' &&
      input.activateIfCompatible !== false;

    await this.repo.createHostelDatabase({
      hostelId,
      slug: hostelSlug,
      displayName: hostelName,
      description,
      hostelStatus: canActivate ? 'ACTIVE' : 'PENDING',
      onboardingStatus: canActivate ? 'ACTIVE' : 'DATABASE_PENDING',
      neonProjectRef: `${parsedUrl.neonProjectId}-${hostelSlug}`,
      r2StoragePrefix: `${hostelSlug}/`,
      createdByPlatformUserId: input.actorUserId,
      databaseConfigId,
      neonProjectId: parsedUrl.neonProjectId,
      databaseName: probe.databaseIdentity ?? parsedUrl.databaseName,
      endpointHost: parsedUrl.endpointHost,
      regionLabel: parsedUrl.regionLabel,
      secretReference,
      encryptedEnvelope,
      keyVersion,
      configStatus: canActivate ? 'ACTIVE' : 'PROVISIONING',
      healthStatus: probe.status,
      postgresVersion: probe.postgresVersion,
      schemaCompatibility: probe.schemaCompatibility,
      lastLatencyMs: probe.latencyMs,
      lastSuccessfulCheckAt: isConnected ? now : null,
      lastFailedCheckAt: isConnected ? null : now,
      lastErrorCategory: probe.errorCategory,
    });

    await this.repo.recordHealthCheck({
      targetKind: 'HOSTEL',
      hostelId,
      databaseConfigId,
      status: probe.status,
      latencyMs: probe.latencyMs,
      postgresVersion: probe.postgresVersion,
      databaseIdentity: probe.databaseIdentity ?? parsedUrl.databaseName,
      schemaStatus: probe.schemaCompatibility,
      errorCategory: probe.errorCategory,
      checkedByPlatformUserId: input.actorUserId,
      checkedAt: now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId,
      action: 'HOSTEL_DATABASE_REGISTERED',
      targetEntity: 'database_configurations',
      targetEntityId: databaseConfigId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug,
        endpointHost: parsedUrl.endpointHost,
        databaseName: parsedUrl.databaseName,
        keyVersion,
        resultStatus: probe.status,
        schemaCompatibility: probe.schemaCompatibility,
        activated: canActivate,
      },
    });

    const createdRecord = await this.repo.findHostelDatabaseById(hostelId);
    if (!createdRecord) {
      throw new AppError(
        'DATABASE_CONFIGURATION_ERROR',
        'Registered hostel database could not be reloaded.',
        500
      );
    }

    return {
      hostel: toHostelSummary(createdRecord),
      missingTables: probe.missingTables,
      activated: canActivate,
    };
  }

  async getHostelDetails(hostelId: string) {
    const record = await this.repo.findHostelDatabaseById(hostelId);
    if (!record) {
      throw new AppError(
        'NOT_FOUND',
        'Hostel database configuration not found.',
        404
      );
    }

    const [checks, auditLogs] = await Promise.all([
      this.repo.listHostelHealthHistory(hostelId, 25),
      this.repo.listDatabaseAuditLogs(hostelId, 25),
    ]);

    return {
      hostel: toHostelSummary(record),
      healthHistory: checks.map(formatHealthHistoryItem),
      auditLogs: auditLogs.map(formatAuditItem),
    };
  }

  async testHostelConnection(input: {
    actorUserId: string;
    hostelId: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    hostel: HostelDatabaseSummary;
    missingTables: readonly string[];
  }> {
    const record = await this.repo.findHostelDatabaseById(input.hostelId);
    if (!record) {
      throw new AppError(
        'NOT_FOUND',
        'Hostel database configuration not found.',
        404
      );
    }

    const secret = await this.secretProvider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: record.hostelId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: record.secretReference,
      encryptedEnvelope: record.encryptedEnvelope,
      keyVersion: record.keyVersion,
    });

    const probe = await this.healthService.checkTarget(
      secret.connectionUrl,
      'HOSTEL'
    );
    const now = new Date();
    const isConnected =
      probe.status === 'CONNECTED' || probe.status === 'DEGRADED';

    await this.repo.updateDatabaseConfiguration(record.databaseConfigId, {
      healthStatus:
        record.configStatus === 'DISABLED' ? 'DISABLED' : probe.status,
      postgresVersion: probe.postgresVersion ?? record.postgresVersion,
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
      now,
    });

    await this.repo.recordHealthCheck({
      targetKind: 'HOSTEL',
      hostelId: record.hostelId,
      databaseConfigId: record.databaseConfigId,
      status: probe.status,
      latencyMs: probe.latencyMs,
      postgresVersion: probe.postgresVersion,
      databaseIdentity: probe.databaseIdentity ?? record.databaseName,
      schemaStatus: probe.schemaCompatibility,
      errorCategory: probe.errorCategory,
      checkedByPlatformUserId: input.actorUserId,
      checkedAt: now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: isConnected
        ? 'HOSTEL_DATABASE_CONNECTION_TESTED'
        : 'HOSTEL_DATABASE_CONNECTION_FAILED',
      targetEntity: 'database_configurations',
      targetEntityId: record.databaseConfigId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        status: probe.status,
        latencyMs: probe.latencyMs,
        schemaCompatibility: probe.schemaCompatibility,
        errorCategory: probe.errorCategory,
      },
    });

    const updated = await this.repo.findHostelDatabaseById(record.hostelId);
    return {
      hostel: toHostelSummary(updated!),
      missingTables: probe.missingTables,
    };
  }

  async updateHostelDatabase(input: {
    actorUserId: string;
    hostelId: string;
    hostelName?: string;
    description?: string | null;
    connectionUrl?: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    hostel: HostelDatabaseSummary;
    missingTables: readonly string[];
  }> {
    const record = await this.repo.findHostelDatabaseById(input.hostelId);
    if (!record) {
      throw new AppError(
        'NOT_FOUND',
        'Hostel database configuration not found.',
        404
      );
    }

    const now = new Date();
    const nextName =
      input.hostelName !== undefined
        ? input.hostelName.trim()
        : record.hostelName;
    if (nextName.length < 2 || nextName.length > 180) {
      throw new AppError(
        'INVALID_INPUT',
        'Hostel name must be between 2 and 180 characters.',
        400
      );
    }

    const nextDesc =
      input.description !== undefined
        ? input.description?.trim() || null
        : record.description;

    await this.repo.updateHostelMetadata(record.hostelId, {
      displayName: nextName,
      description: nextDesc,
      now,
    });

    let missingTables: readonly string[] = [];

    if (input.connectionUrl && input.connectionUrl.trim()) {
      const { masterKeyB64, keyVersion } = this.requireMasterEncryptionConfig();
      const parsedUrl = validateNeonConnectionUrl(input.connectionUrl);
      const aad = buildEnvelopeAad(
        'HOSTEL',
        record.hostelId,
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

      await this.repo.updateDatabaseConfiguration(record.databaseConfigId, {
        neonProjectId: parsedUrl.neonProjectId,
        databaseName: probe.databaseIdentity ?? parsedUrl.databaseName,
        endpointHost: parsedUrl.endpointHost,
        regionLabel: parsedUrl.regionLabel,
        encryptedEnvelope,
        keyVersion,
        healthStatus:
          record.configStatus === 'DISABLED' ? 'DISABLED' : probe.status,
        postgresVersion: probe.postgresVersion,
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
        now,
      });

      await this.repo.recordHealthCheck({
        targetKind: 'HOSTEL',
        hostelId: record.hostelId,
        databaseConfigId: record.databaseConfigId,
        status: probe.status,
        latencyMs: probe.latencyMs,
        postgresVersion: probe.postgresVersion,
        databaseIdentity: probe.databaseIdentity ?? parsedUrl.databaseName,
        schemaStatus: probe.schemaCompatibility,
        errorCategory: probe.errorCategory,
        checkedByPlatformUserId: input.actorUserId,
        checkedAt: now,
      });
    }

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: 'HOSTEL_DATABASE_UPDATED',
      targetEntity: 'database_configurations',
      targetEntityId: record.databaseConfigId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        updatedConnectionUrl: Boolean(input.connectionUrl?.trim()),
      },
    });

    const updated = await this.repo.findHostelDatabaseById(record.hostelId);
    return {
      hostel: toHostelSummary(updated!),
      missingTables,
    };
  }

  async disableHostelDatabase(input: {
    actorUserId: string;
    hostelId: string;
    confirm: boolean;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<HostelDatabaseSummary> {
    if (!input.confirm) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Explicit confirmation is required before disabling a hostel database.',
        400
      );
    }

    const record = await this.repo.findHostelDatabaseById(input.hostelId);
    if (!record) {
      throw new AppError(
        'NOT_FOUND',
        'Hostel database configuration not found.',
        404
      );
    }

    const now = new Date();
    await this.repo.updateDatabaseConfiguration(record.databaseConfigId, {
      configStatus: 'DISABLED',
      healthStatus: 'DISABLED',
      now,
    });
    await this.repo.updateHostelMetadata(record.hostelId, {
      hostelStatus: 'SUSPENDED',
      onboardingStatus: 'SUSPENDED',
      suspendedAt: now,
      now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: 'HOSTEL_DATABASE_DISABLED',
      targetEntity: 'database_configurations',
      targetEntityId: record.databaseConfigId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        previousStatus: record.configStatus,
        dataPreserved: true,
      },
    });

    const updated = await this.repo.findHostelDatabaseById(record.hostelId);
    return toHostelSummary(updated!);
  }

  async enableHostelDatabase(input: {
    actorUserId: string;
    hostelId: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<HostelDatabaseSummary> {
    const record = await this.repo.findHostelDatabaseById(input.hostelId);
    if (!record) {
      throw new AppError(
        'NOT_FOUND',
        'Hostel database configuration not found.',
        404
      );
    }

    const secret = await this.secretProvider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: record.hostelId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: record.secretReference,
      encryptedEnvelope: record.encryptedEnvelope,
      keyVersion: record.keyVersion,
    });

    const probe = await this.healthService.checkTarget(
      secret.connectionUrl,
      'HOSTEL'
    );
    const now = new Date();
    const isConnected =
      probe.status === 'CONNECTED' || probe.status === 'DEGRADED';

    await this.repo.recordHealthCheck({
      targetKind: 'HOSTEL',
      hostelId: record.hostelId,
      databaseConfigId: record.databaseConfigId,
      status: probe.status,
      latencyMs: probe.latencyMs,
      postgresVersion: probe.postgresVersion,
      databaseIdentity: probe.databaseIdentity ?? record.databaseName,
      schemaStatus: probe.schemaCompatibility,
      errorCategory: probe.errorCategory,
      checkedByPlatformUserId: input.actorUserId,
      checkedAt: now,
    });

    if (!isConnected || probe.schemaCompatibility !== 'COMPATIBLE') {
      await this.repo.updateDatabaseConfiguration(record.databaseConfigId, {
        healthStatus: probe.status,
        schemaCompatibility: probe.schemaCompatibility,
        lastLatencyMs: probe.latencyMs,
        ...(isConnected
          ? { lastSuccessfulCheckAt: now, lastErrorCategory: null }
          : {
              lastFailedCheckAt: now,
              lastErrorCategory: probe.errorCategory,
            }),
        now,
      });

      throw new AppError(
        'ACTIVATION_VALIDATION_FAILED',
        `Cannot activate hostel database: status is ${probe.status} (${probe.schemaCompatibility}).`,
        409
      );
    }

    await this.repo.updateDatabaseConfiguration(record.databaseConfigId, {
      configStatus: 'ACTIVE',
      healthStatus: probe.status,
      postgresVersion: probe.postgresVersion,
      schemaCompatibility: probe.schemaCompatibility,
      lastLatencyMs: probe.latencyMs,
      lastSuccessfulCheckAt: now,
      lastVerifiedAt: now,
      lastErrorCategory: null,
      now,
    });

    await this.repo.updateHostelMetadata(record.hostelId, {
      hostelStatus: 'ACTIVE',
      onboardingStatus: 'ACTIVE',
      activatedAt: now,
      suspendedAt: null,
      now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: 'HOSTEL_DATABASE_ACTIVATED',
      targetEntity: 'database_configurations',
      targetEntityId: record.databaseConfigId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        status: probe.status,
        latencyMs: probe.latencyMs,
      },
    });

    const updated = await this.repo.findHostelDatabaseById(record.hostelId);
    return toHostelSummary(updated!);
  }
}
