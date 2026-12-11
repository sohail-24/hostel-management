import { desc, eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import {
  databaseConfigurations,
  databaseHealthChecks,
  hostels,
  platformAuditLogs,
} from '@worker/database/control/schema';
import type {
  DatabaseHealthStatus,
  SchemaCompatibilityStatus,
} from './health.service';
import type { HostelOnboardingStatus } from '@worker/modules/hostels/onboarding';

export interface RegisteredHostelDatabaseRecord {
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
  readonly secretReference: string;
  readonly encryptedEnvelope: string | null;
  readonly keyVersion: string | null;
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastSuccessfulCheckAt: Date | null;
  readonly lastFailedCheckAt: Date | null;
  readonly lastErrorCategory: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DatabaseHealthCheckRecord {
  readonly id: string;
  readonly targetKind: 'PLATFORM_CONTROL' | 'HOSTEL';
  readonly hostelId: string | null;
  readonly databaseConfigId: string | null;
  readonly status: DatabaseHealthStatus;
  readonly latencyMs: number | null;
  readonly postgresVersion: string | null;
  readonly databaseIdentity: string | null;
  readonly schemaStatus: string | null;
  readonly errorCategory: string | null;
  readonly checkedByPlatformUserId: string | null;
  readonly checkedAt: Date;
}

export interface DatabaseAuditLogRecord {
  readonly id: string;
  readonly actorPlatformUserId: string | null;
  readonly actorType: 'SUPER_MASTER' | 'SYSTEM' | 'WEBHOOK';
  readonly hostelId: string | null;
  readonly action: string;
  readonly targetEntity: string;
  readonly targetEntityId: string | null;
  readonly metadata: Record<string, unknown> | null;
  readonly createdAt: Date;
}

export interface DatabaseRegistryRepository {
  listHostelDatabases(): Promise<RegisteredHostelDatabaseRecord[]>;
  findHostelDatabaseById(
    hostelId: string
  ): Promise<RegisteredHostelDatabaseRecord | null>;
  findHostelBySlug(slug: string): Promise<{ id: string; slug: string } | null>;
  createHostelDatabase(input: {
    hostelId: string;
    slug: string;
    displayName: string;
    description: string | null;
    hostelStatus: 'PENDING' | 'ACTIVE';
    onboardingStatus?: HostelOnboardingStatus;
    neonProjectRef: string;
    r2StoragePrefix: string;
    createdByPlatformUserId: string;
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
  }): Promise<void>;
  updateHostelMetadata(
    hostelId: string,
    input: {
      displayName?: string;
      description?: string | null;
      hostelStatus?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
      onboardingStatus?: HostelOnboardingStatus;
      suspendedAt?: Date | null;
      activatedAt?: Date | null;
      now: Date;
    }
  ): Promise<void>;
  updateDatabaseConfiguration(
    databaseConfigId: string,
    input: {
      neonProjectId?: string;
      databaseName?: string;
      endpointHost?: string;
      regionLabel?: string | null;
      encryptedEnvelope?: string;
      keyVersion?: string;
      configStatus?: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
      healthStatus?: DatabaseHealthStatus;
      postgresVersion?: string | null;
      schemaCompatibility?: SchemaCompatibilityStatus;
      lastLatencyMs?: number | null;
      lastSuccessfulCheckAt?: Date | null;
      lastFailedCheckAt?: Date | null;
      lastErrorCategory?: string | null;
      lastVerifiedAt?: Date | null;
      now: Date;
    }
  ): Promise<void>;
  recordHealthCheck(input: {
    targetKind: 'PLATFORM_CONTROL' | 'HOSTEL';
    hostelId: string | null;
    databaseConfigId: string | null;
    status: DatabaseHealthStatus;
    latencyMs: number | null;
    postgresVersion: string | null;
    databaseIdentity: string | null;
    schemaStatus: string | null;
    errorCategory: string | null;
    checkedByPlatformUserId: string | null;
    checkedAt: Date;
  }): Promise<DatabaseHealthCheckRecord>;
  listPlatformHealthHistory(limit: number): Promise<DatabaseHealthCheckRecord[]>;
  listHostelHealthHistory(
    hostelId: string,
    limit: number
  ): Promise<DatabaseHealthCheckRecord[]>;
  listDatabaseAuditLogs(
    hostelId: string | null,
    limit: number
  ): Promise<DatabaseAuditLogRecord[]>;
  recordAuditEvent(input: {
    actorPlatformUserId: string | null;
    hostelId: string | null;
    action: string;
    targetEntity: string;
    targetEntityId: string | null;
    requestId: string | null;
    sourceIp: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

export class DrizzleDatabaseRegistryRepository
  implements DatabaseRegistryRepository
{
  constructor(private readonly controlDb: ControlDatabase) {}

  async listHostelDatabases(): Promise<RegisteredHostelDatabaseRecord[]> {
    const rows = await this.controlDb
      .select({
        hostelId: hostels.id,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        description: hostels.description,
        hostelStatus: hostels.status,
        databaseConfigId: databaseConfigurations.id,
        neonProjectId: databaseConfigurations.neonProjectId,
        databaseName: databaseConfigurations.databaseName,
        endpointHost: databaseConfigurations.endpointHost,
        regionLabel: databaseConfigurations.regionLabel,
        secretReference: databaseConfigurations.secretReference,
        encryptedEnvelope: databaseConfigurations.encryptedEnvelope,
        keyVersion: databaseConfigurations.keyVersion,
        configStatus: databaseConfigurations.status,
        healthStatus: databaseConfigurations.healthStatus,
        postgresVersion: databaseConfigurations.postgresVersion,
        schemaCompatibility: databaseConfigurations.schemaCompatibility,
        lastLatencyMs: databaseConfigurations.lastLatencyMs,
        lastSuccessfulCheckAt: databaseConfigurations.lastSuccessfulCheckAt,
        lastFailedCheckAt: databaseConfigurations.lastFailedCheckAt,
        lastErrorCategory: databaseConfigurations.lastErrorCategory,
        createdAt: databaseConfigurations.createdAt,
        updatedAt: databaseConfigurations.updatedAt,
      })
      .from(databaseConfigurations)
      .innerJoin(hostels, eq(databaseConfigurations.hostelId, hostels.id))
      .orderBy(desc(databaseConfigurations.createdAt));

    return rows.map((row) => ({
      ...row,
      schemaCompatibility:
        row.schemaCompatibility as SchemaCompatibilityStatus,
    }));
  }

  async findHostelDatabaseById(
    hostelId: string
  ): Promise<RegisteredHostelDatabaseRecord | null> {
    const rows = await this.controlDb
      .select({
        hostelId: hostels.id,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        description: hostels.description,
        hostelStatus: hostels.status,
        databaseConfigId: databaseConfigurations.id,
        neonProjectId: databaseConfigurations.neonProjectId,
        databaseName: databaseConfigurations.databaseName,
        endpointHost: databaseConfigurations.endpointHost,
        regionLabel: databaseConfigurations.regionLabel,
        secretReference: databaseConfigurations.secretReference,
        encryptedEnvelope: databaseConfigurations.encryptedEnvelope,
        keyVersion: databaseConfigurations.keyVersion,
        configStatus: databaseConfigurations.status,
        healthStatus: databaseConfigurations.healthStatus,
        postgresVersion: databaseConfigurations.postgresVersion,
        schemaCompatibility: databaseConfigurations.schemaCompatibility,
        lastLatencyMs: databaseConfigurations.lastLatencyMs,
        lastSuccessfulCheckAt: databaseConfigurations.lastSuccessfulCheckAt,
        lastFailedCheckAt: databaseConfigurations.lastFailedCheckAt,
        lastErrorCategory: databaseConfigurations.lastErrorCategory,
        createdAt: databaseConfigurations.createdAt,
        updatedAt: databaseConfigurations.updatedAt,
      })
      .from(databaseConfigurations)
      .innerJoin(hostels, eq(databaseConfigurations.hostelId, hostels.id))
      .where(eq(hostels.id, hostelId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return {
      ...row,
      schemaCompatibility:
        row.schemaCompatibility as SchemaCompatibilityStatus,
    };
  }

  async findHostelBySlug(
    slug: string
  ): Promise<{ id: string; slug: string } | null> {
    const rows = await this.controlDb
      .select({ id: hostels.id, slug: hostels.slug })
      .from(hostels)
      .where(eq(hostels.slug, slug))
      .limit(1);
    return rows[0] ?? null;
  }

  async createHostelDatabase(input: {
    hostelId: string;
    slug: string;
    displayName: string;
    description: string | null;
    hostelStatus: 'PENDING' | 'ACTIVE';
    onboardingStatus?: HostelOnboardingStatus;
    neonProjectRef: string;
    r2StoragePrefix: string;
    createdByPlatformUserId: string;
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
  }): Promise<void> {
    const now = new Date();
    await this.controlDb.insert(hostels).values({
      id: input.hostelId,
      slug: input.slug,
      displayName: input.displayName,
      description: input.description,
      status: input.hostelStatus,
      ...(input.onboardingStatus
        ? { onboardingStatus: input.onboardingStatus }
        : {}),
      neonProjectRef: input.neonProjectRef,
      r2StoragePrefix: input.r2StoragePrefix,
      createdByPlatformUserId: input.createdByPlatformUserId,
      activatedAt: input.hostelStatus === 'ACTIVE' ? now : null,
    });

    try {
      await this.controlDb.insert(databaseConfigurations).values({
        id: input.databaseConfigId,
        hostelId: input.hostelId,
        neonProjectId: input.neonProjectId,
        databaseName: input.databaseName,
        endpointHost: input.endpointHost,
        regionLabel: input.regionLabel,
        secretReference: input.secretReference,
        encryptedEnvelope: input.encryptedEnvelope,
        keyVersion: input.keyVersion,
        driverMode: 'NEON_HTTP',
        status: input.configStatus,
        healthStatus: input.healthStatus,
        postgresVersion: input.postgresVersion,
        schemaCompatibility: input.schemaCompatibility,
        lastLatencyMs: input.lastLatencyMs,
        lastSuccessfulCheckAt: input.lastSuccessfulCheckAt,
        lastFailedCheckAt: input.lastFailedCheckAt,
        lastErrorCategory: input.lastErrorCategory,
        lastVerifiedAt: input.lastSuccessfulCheckAt,
      });
    } catch (error) {
      // Roll back parent hostel row if database_configurations insert fails (stateless HTTP mode).
      await this.controlDb.delete(hostels).where(eq(hostels.id, input.hostelId));
      throw error;
    }
  }

  async updateHostelMetadata(
    hostelId: string,
    input: {
      displayName?: string;
      description?: string | null;
      hostelStatus?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
      onboardingStatus?: HostelOnboardingStatus;
      suspendedAt?: Date | null;
      activatedAt?: Date | null;
      now: Date;
    }
  ): Promise<void> {
    await this.controlDb
      .update(hostels)
      .set({
        ...(input.displayName !== undefined
          ? { displayName: input.displayName }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.hostelStatus !== undefined
          ? { status: input.hostelStatus }
          : {}),
        ...(input.onboardingStatus !== undefined
          ? { onboardingStatus: input.onboardingStatus }
          : {}),
        ...(input.suspendedAt !== undefined
          ? { suspendedAt: input.suspendedAt }
          : {}),
        ...(input.activatedAt !== undefined
          ? { activatedAt: input.activatedAt }
          : {}),
        updatedAt: input.now,
      })
      .where(eq(hostels.id, hostelId));
  }

  async updateDatabaseConfiguration(
    databaseConfigId: string,
    input: {
      neonProjectId?: string;
      databaseName?: string;
      endpointHost?: string;
      regionLabel?: string | null;
      encryptedEnvelope?: string;
      keyVersion?: string;
      configStatus?: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
      healthStatus?: DatabaseHealthStatus;
      postgresVersion?: string | null;
      schemaCompatibility?: SchemaCompatibilityStatus;
      lastLatencyMs?: number | null;
      lastSuccessfulCheckAt?: Date | null;
      lastFailedCheckAt?: Date | null;
      lastErrorCategory?: string | null;
      lastVerifiedAt?: Date | null;
      now: Date;
    }
  ): Promise<void> {
    await this.controlDb
      .update(databaseConfigurations)
      .set({
        ...(input.neonProjectId !== undefined
          ? { neonProjectId: input.neonProjectId }
          : {}),
        ...(input.databaseName !== undefined
          ? { databaseName: input.databaseName }
          : {}),
        ...(input.endpointHost !== undefined
          ? { endpointHost: input.endpointHost }
          : {}),
        ...(input.regionLabel !== undefined
          ? { regionLabel: input.regionLabel }
          : {}),
        ...(input.encryptedEnvelope !== undefined
          ? { encryptedEnvelope: input.encryptedEnvelope }
          : {}),
        ...(input.keyVersion !== undefined
          ? { keyVersion: input.keyVersion }
          : {}),
        ...(input.configStatus !== undefined
          ? { status: input.configStatus }
          : {}),
        ...(input.healthStatus !== undefined
          ? { healthStatus: input.healthStatus }
          : {}),
        ...(input.postgresVersion !== undefined
          ? { postgresVersion: input.postgresVersion }
          : {}),
        ...(input.schemaCompatibility !== undefined
          ? { schemaCompatibility: input.schemaCompatibility }
          : {}),
        ...(input.lastLatencyMs !== undefined
          ? { lastLatencyMs: input.lastLatencyMs }
          : {}),
        ...(input.lastSuccessfulCheckAt !== undefined
          ? { lastSuccessfulCheckAt: input.lastSuccessfulCheckAt }
          : {}),
        ...(input.lastFailedCheckAt !== undefined
          ? { lastFailedCheckAt: input.lastFailedCheckAt }
          : {}),
        ...(input.lastErrorCategory !== undefined
          ? { lastErrorCategory: input.lastErrorCategory }
          : {}),
        ...(input.lastVerifiedAt !== undefined
          ? { lastVerifiedAt: input.lastVerifiedAt }
          : {}),
        updatedAt: input.now,
      })
      .where(eq(databaseConfigurations.id, databaseConfigId));
  }

  async recordHealthCheck(input: {
    targetKind: 'PLATFORM_CONTROL' | 'HOSTEL';
    hostelId: string | null;
    databaseConfigId: string | null;
    status: DatabaseHealthStatus;
    latencyMs: number | null;
    postgresVersion: string | null;
    databaseIdentity: string | null;
    schemaStatus: string | null;
    errorCategory: string | null;
    checkedByPlatformUserId: string | null;
    checkedAt: Date;
  }): Promise<DatabaseHealthCheckRecord> {
    const rows = await this.controlDb
      .insert(databaseHealthChecks)
      .values(input)
      .returning();

    return rows[0]!;
  }

  async listPlatformHealthHistory(
    limit: number
  ): Promise<DatabaseHealthCheckRecord[]> {
    return this.controlDb
      .select()
      .from(databaseHealthChecks)
      .where(eq(databaseHealthChecks.targetKind, 'PLATFORM_CONTROL'))
      .orderBy(desc(databaseHealthChecks.checkedAt))
      .limit(limit);
  }

  async listHostelHealthHistory(
    hostelId: string,
    limit: number
  ): Promise<DatabaseHealthCheckRecord[]> {
    return this.controlDb
      .select()
      .from(databaseHealthChecks)
      .where(eq(databaseHealthChecks.hostelId, hostelId))
      .orderBy(desc(databaseHealthChecks.checkedAt))
      .limit(limit);
  }

  async listDatabaseAuditLogs(
    hostelId: string | null,
    limit: number
  ): Promise<DatabaseAuditLogRecord[]> {
    const query = this.controlDb
      .select({
        id: platformAuditLogs.id,
        actorPlatformUserId: platformAuditLogs.actorPlatformUserId,
        actorType: platformAuditLogs.actorType,
        hostelId: platformAuditLogs.hostelId,
        action: platformAuditLogs.action,
        targetEntity: platformAuditLogs.targetEntity,
        targetEntityId: platformAuditLogs.targetEntityId,
        metadata: platformAuditLogs.metadata,
        createdAt: platformAuditLogs.createdAt,
      })
      .from(platformAuditLogs);

    if (hostelId) {
      return query
        .where(eq(platformAuditLogs.hostelId, hostelId))
        .orderBy(desc(platformAuditLogs.createdAt))
        .limit(limit);
    }

    return query.orderBy(desc(platformAuditLogs.createdAt)).limit(limit);
  }

  async recordAuditEvent(input: {
    actorPlatformUserId: string | null;
    hostelId: string | null;
    action: string;
    targetEntity: string;
    targetEntityId: string | null;
    requestId: string | null;
    sourceIp: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await this.controlDb.insert(platformAuditLogs).values({
      actorPlatformUserId: input.actorPlatformUserId,
      actorType: 'SUPER_MASTER',
      hostelId: input.hostelId,
      action: input.action,
      targetEntity: input.targetEntity,
      targetEntityId: input.targetEntityId,
      requestId: input.requestId,
      sourceIp: input.sourceIp,
      metadata: input.metadata,
    });
  }
}
