import { and, desc, eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import {
  databaseConfigurations,
  databaseHealthChecks,
  hostelDomains,
  hostels,
  platformAuditLogs,
  type HostelBrandingMetadata,
} from '@worker/database/control/schema';
import type {
  DatabaseHealthStatus,
  SchemaCompatibilityStatus,
} from '@worker/modules/databases/health.service';
import type {
  DatabaseAuditLogRecord,
  DatabaseHealthCheckRecord,
} from '@worker/modules/databases/registry.repository';
import type {
  DomainSslStatus,
  DomainStatus,
  DomainVerificationStatus,
  HostelLifecycleStatus,
} from '@worker/types/context';
import { generateOpaqueToken } from '@worker/security/session';
import type { HostelOnboardingStatus } from './onboarding';

export interface RegisteredHostelDomainRecord {
  readonly domainId: string;
  readonly hostname: string;
  readonly isPrimary: boolean;
  readonly verificationStatus: DomainVerificationStatus;
  readonly verificationToken: string | null;
  readonly sslStatus: DomainSslStatus;
  readonly domainStatus: DomainStatus;
  readonly verifiedAt: Date | null;
  readonly updatedAt: Date;
}

export interface RegisteredHostelDbStateRecord {
  readonly databaseConfigId: string;
  readonly neonProjectId: string;
  readonly databaseName: string;
  readonly endpointHost: string | null;
  readonly regionLabel: string | null;
  readonly secretReference: string;
  readonly encryptedEnvelope: string | null;
  readonly keyVersion: string | null;
  readonly schemaVersion: string | null;
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastSuccessfulCheckAt: Date | null;
  readonly lastFailedCheckAt: Date | null;
  readonly lastErrorCategory: string | null;
  readonly updatedAt: Date;
}

export interface RegisteredHostelRecord {
  readonly hostelId: string;
  readonly hostelSlug: string;
  readonly hostelName: string;
  readonly description: string | null;
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly address: string | null;
  readonly brandingConfig: HostelBrandingMetadata | null;
  readonly hostelStatus: HostelLifecycleStatus;
  readonly onboardingStatus: HostelOnboardingStatus;
  readonly neonProjectRef: string | null;
  readonly r2StoragePrefix: string;
  readonly r2QuotaBytes: number;
  readonly r2UsedBytes: number;
  readonly initialAdminCreated: boolean;
  readonly initialAdminCreatedAt: Date | null;
  readonly activatedAt: Date | null;
  readonly suspendedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly primaryDomain: RegisteredHostelDomainRecord | null;
  readonly database: RegisteredHostelDbStateRecord | null;
}

export interface HostelDomainMutationInput {
  readonly action: 'INSERT' | 'UPDATE' | 'DELETE';
  readonly domainId?: string;
  readonly hostname?: string;
}

export interface HostelDbMutationInput {
  readonly action: 'INSERT' | 'UPDATE';
  readonly databaseConfigId: string;
  readonly neonProjectId: string;
  readonly databaseName: string;
  readonly endpointHost: string;
  readonly regionLabel: string | null;
  readonly secretReference: string;
  readonly encryptedEnvelope: string;
  readonly keyVersion: string;
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastSuccessfulCheckAt: Date | null;
  readonly lastFailedCheckAt: Date | null;
  readonly lastErrorCategory: string | null;
}

export interface HostelRegistryRepository {
  listHostels(): Promise<RegisteredHostelRecord[]>;
  findHostelById(hostelId: string): Promise<RegisteredHostelRecord | null>;
  findHostelBySlug(slug: string): Promise<{ id: string; slug: string } | null>;
  findDomainByHostname(
    hostname: string
  ): Promise<{ id: string; hostelId: string; hostname: string } | null>;
  createHostel(input: {
    hostelId: string;
    slug: string;
    displayName: string;
    description: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    address: string | null;
    brandingConfig: HostelBrandingMetadata | null;
    hostelStatus: HostelLifecycleStatus;
    onboardingStatus: HostelOnboardingStatus;
    neonProjectRef: string | null;
    r2StoragePrefix: string;
    createdByPlatformUserId: string;
    activatedAt: Date | null;
    now: Date;
    domain?: {
      domainId: string;
      hostname: string;
    };
    database?: Omit<HostelDbMutationInput, 'action'>;
  }): Promise<void>;
  updateHostel(input: {
    hostelId: string;
    displayName?: string;
    description?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    address?: string | null;
    brandingConfig?: HostelBrandingMetadata | null;
    hostelStatus?: HostelLifecycleStatus;
    onboardingStatus?: HostelOnboardingStatus;
    neonProjectRef?: string | null;
    r2QuotaBytes?: number;
    initialAdminCreated?: boolean;
    initialAdminCreatedAt?: Date | null;
    activatedAt?: Date | null;
    suspendedAt?: Date | null;
    now: Date;
    domainMutation?: HostelDomainMutationInput;
    domainVerificationPatch?: {
      domainId: string;
      verificationToken?: string;
      verificationStatus?: DomainVerificationStatus;
      verifiedAt?: Date | null;
    };
    databaseMutation?: HostelDbMutationInput;
    databaseHealthPatch?: {
      databaseConfigId: string;
      configStatus?: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
      schemaVersion?: string | null;
      healthStatus: DatabaseHealthStatus;
      postgresVersion: string | null;
      schemaCompatibility: SchemaCompatibilityStatus;
      lastLatencyMs: number | null;
      lastSuccessfulCheckAt?: Date | null;
      lastFailedCheckAt?: Date | null;
      lastErrorCategory: string | null;
      lastVerifiedAt?: Date | null;
    };
  }): Promise<void>;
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
  listHostelHealthHistory(
    hostelId: string,
    limit: number
  ): Promise<DatabaseHealthCheckRecord[]>;
  listHostelAuditLogs(
    hostelId: string,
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

function mapJoinedRowToRecord(row: {
  hostelId: string;
  hostelSlug: string;
  hostelName: string;
  description: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  brandingConfig: HostelBrandingMetadata | null;
  hostelStatus: HostelLifecycleStatus;
  onboardingStatus: HostelOnboardingStatus;
  neonProjectRef: string | null;
  r2StoragePrefix: string;
  r2QuotaBytes: number;
  r2UsedBytes: number;
  initialAdminCreated: boolean;
  initialAdminCreatedAt: Date | null;
  activatedAt: Date | null;
  suspendedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  domainId: string | null;
  domainHostname: string | null;
  domainIsPrimary: boolean | null;
  domainVerificationStatus: DomainVerificationStatus | null;
  domainVerificationToken: string | null;
  domainSslStatus: DomainSslStatus | null;
  domainStatus: DomainStatus | null;
  domainVerifiedAt: Date | null;
  domainUpdatedAt: Date | null;
  databaseConfigId: string | null;
  neonProjectId: string | null;
  databaseName: string | null;
  endpointHost: string | null;
  regionLabel: string | null;
  secretReference: string | null;
  encryptedEnvelope: string | null;
  keyVersion: string | null;
  schemaVersion: string | null;
  configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED' | null;
  healthStatus: DatabaseHealthStatus | null;
  postgresVersion: string | null;
  schemaCompatibility: string | null;
  lastLatencyMs: number | null;
  lastSuccessfulCheckAt: Date | null;
  lastFailedCheckAt: Date | null;
  lastErrorCategory: string | null;
  dbUpdatedAt: Date | null;
}): RegisteredHostelRecord {
  const primaryDomain: RegisteredHostelDomainRecord | null =
    row.domainId &&
    row.domainHostname &&
    row.domainVerificationStatus &&
    row.domainSslStatus &&
    row.domainStatus
      ? {
          domainId: row.domainId,
          hostname: row.domainHostname,
          isPrimary: Boolean(row.domainIsPrimary),
          verificationStatus: row.domainVerificationStatus,
          verificationToken: row.domainVerificationToken,
          sslStatus: row.domainSslStatus,
          domainStatus: row.domainStatus,
          verifiedAt: row.domainVerifiedAt,
          updatedAt: row.domainUpdatedAt ?? row.updatedAt,
        }
      : null;

  const database: RegisteredHostelDbStateRecord | null =
    row.databaseConfigId &&
    row.neonProjectId &&
    row.databaseName &&
    row.secretReference &&
    row.configStatus &&
    row.healthStatus
      ? {
          databaseConfigId: row.databaseConfigId,
          neonProjectId: row.neonProjectId,
          databaseName: row.databaseName,
          endpointHost: row.endpointHost,
          regionLabel: row.regionLabel,
          secretReference: row.secretReference,
          encryptedEnvelope: row.encryptedEnvelope,
          keyVersion: row.keyVersion,
          schemaVersion: row.schemaVersion,
          configStatus: row.configStatus,
          healthStatus: row.healthStatus,
          postgresVersion: row.postgresVersion,
          schemaCompatibility: (row.schemaCompatibility ??
            'UNCHECKED') as SchemaCompatibilityStatus,
          lastLatencyMs: row.lastLatencyMs,
          lastSuccessfulCheckAt: row.lastSuccessfulCheckAt,
          lastFailedCheckAt: row.lastFailedCheckAt,
          lastErrorCategory: row.lastErrorCategory,
          updatedAt: row.dbUpdatedAt ?? row.updatedAt,
        }
      : null;

  return {
    hostelId: row.hostelId,
    hostelSlug: row.hostelSlug,
    hostelName: row.hostelName,
    description: row.description,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    address: row.address,
    brandingConfig: row.brandingConfig,
    hostelStatus: row.hostelStatus,
    onboardingStatus: row.onboardingStatus,
    neonProjectRef: row.neonProjectRef,
    r2StoragePrefix: row.r2StoragePrefix,
    r2QuotaBytes: row.r2QuotaBytes,
    r2UsedBytes: row.r2UsedBytes,
    initialAdminCreated: row.initialAdminCreated,
    initialAdminCreatedAt: row.initialAdminCreatedAt,
    activatedAt: row.activatedAt,
    suspendedAt: row.suspendedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    primaryDomain,
    database,
  };
}

export class DrizzleHostelRegistryRepository
  implements HostelRegistryRepository
{
  constructor(private readonly controlDb: ControlDatabase) {}

  private baseSelect() {
    return this.controlDb
      .select({
        hostelId: hostels.id,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        description: hostels.description,
        contactEmail: hostels.contactEmail,
        contactPhone: hostels.contactPhone,
        address: hostels.address,
        brandingConfig: hostels.brandingConfig,
        hostelStatus: hostels.status,
        onboardingStatus: hostels.onboardingStatus,
        neonProjectRef: hostels.neonProjectRef,
        r2StoragePrefix: hostels.r2StoragePrefix,
        r2QuotaBytes: hostels.r2QuotaBytes,
        r2UsedBytes: hostels.r2UsedBytes,
        initialAdminCreated: hostels.initialAdminCreated,
        initialAdminCreatedAt: hostels.initialAdminCreatedAt,
        activatedAt: hostels.activatedAt,
        suspendedAt: hostels.suspendedAt,
        createdAt: hostels.createdAt,
        updatedAt: hostels.updatedAt,
        domainId: hostelDomains.id,
        domainHostname: hostelDomains.hostname,
        domainIsPrimary: hostelDomains.isPrimary,
        domainVerificationStatus: hostelDomains.verificationStatus,
        domainVerificationToken: hostelDomains.verificationToken,
        domainSslStatus: hostelDomains.sslStatus,
        domainStatus: hostelDomains.status,
        domainVerifiedAt: hostelDomains.verifiedAt,
        domainUpdatedAt: hostelDomains.updatedAt,
        databaseConfigId: databaseConfigurations.id,
        neonProjectId: databaseConfigurations.neonProjectId,
        databaseName: databaseConfigurations.databaseName,
        endpointHost: databaseConfigurations.endpointHost,
        regionLabel: databaseConfigurations.regionLabel,
        secretReference: databaseConfigurations.secretReference,
        encryptedEnvelope: databaseConfigurations.encryptedEnvelope,
        keyVersion: databaseConfigurations.keyVersion,
        schemaVersion: databaseConfigurations.schemaVersion,
        configStatus: databaseConfigurations.status,
        healthStatus: databaseConfigurations.healthStatus,
        postgresVersion: databaseConfigurations.postgresVersion,
        schemaCompatibility: databaseConfigurations.schemaCompatibility,
        lastLatencyMs: databaseConfigurations.lastLatencyMs,
        lastSuccessfulCheckAt: databaseConfigurations.lastSuccessfulCheckAt,
        lastFailedCheckAt: databaseConfigurations.lastFailedCheckAt,
        lastErrorCategory: databaseConfigurations.lastErrorCategory,
        dbUpdatedAt: databaseConfigurations.updatedAt,
      })
      .from(hostels)
      .leftJoin(
        hostelDomains,
        and(
          eq(hostelDomains.hostelId, hostels.id),
          eq(hostelDomains.isPrimary, true)
        )
      )
      .leftJoin(
        databaseConfigurations,
        eq(databaseConfigurations.hostelId, hostels.id)
      );
  }

  async listHostels(): Promise<RegisteredHostelRecord[]> {
    const rows = await this.baseSelect().orderBy(desc(hostels.createdAt));
    return rows.map(mapJoinedRowToRecord);
  }

  async findHostelById(
    hostelId: string
  ): Promise<RegisteredHostelRecord | null> {
    const rows = await this.baseSelect()
      .where(eq(hostels.id, hostelId))
      .limit(1);
    const row = rows[0];
    return row ? mapJoinedRowToRecord(row) : null;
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

  async findDomainByHostname(
    hostname: string
  ): Promise<{ id: string; hostelId: string; hostname: string } | null> {
    const rows = await this.controlDb
      .select({
        id: hostelDomains.id,
        hostelId: hostelDomains.hostelId,
        hostname: hostelDomains.hostname,
      })
      .from(hostelDomains)
      .where(eq(hostelDomains.hostname, hostname))
      .limit(1);
    return rows[0] ?? null;
  }

  async createHostel(input: {
    hostelId: string;
    slug: string;
    displayName: string;
    description: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    address: string | null;
    brandingConfig: HostelBrandingMetadata | null;
    hostelStatus: HostelLifecycleStatus;
    onboardingStatus: HostelOnboardingStatus;
    neonProjectRef: string | null;
    r2StoragePrefix: string;
    createdByPlatformUserId: string;
    activatedAt: Date | null;
    now: Date;
    domain?: {
      domainId: string;
      hostname: string;
    };
    database?: Omit<HostelDbMutationInput, 'action'>;
  }): Promise<void> {
    const insertHostelStmt = this.controlDb.insert(hostels).values({
      id: input.hostelId,
      slug: input.slug,
      displayName: input.displayName,
      description: input.description,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      address: input.address,
      brandingConfig: input.brandingConfig,
      status: input.hostelStatus,
      onboardingStatus: input.onboardingStatus,
      neonProjectRef: input.neonProjectRef,
      r2StoragePrefix: input.r2StoragePrefix,
      createdByPlatformUserId: input.createdByPlatformUserId,
      activatedAt: input.activatedAt,
      createdAt: input.now,
      updatedAt: input.now,
    });

    const insertDomainStmt = input.domain
      ? this.controlDb.insert(hostelDomains).values({
          id: input.domain.domainId,
          hostelId: input.hostelId,
          hostname: input.domain.hostname,
          isPrimary: true,
          verificationStatus: 'PENDING',
          verificationToken: generateOpaqueToken(24),
          sslStatus: 'PENDING',
          status: 'ACTIVE',
          createdAt: input.now,
          updatedAt: input.now,
        })
      : null;

    const insertDbStmt = input.database
      ? this.controlDb.insert(databaseConfigurations).values({
          id: input.database.databaseConfigId,
          hostelId: input.hostelId,
          neonProjectId: input.database.neonProjectId,
          databaseName: input.database.databaseName,
          endpointHost: input.database.endpointHost,
          regionLabel: input.database.regionLabel,
          secretReference: input.database.secretReference,
          encryptedEnvelope: input.database.encryptedEnvelope,
          keyVersion: input.database.keyVersion,
          driverMode: 'NEON_HTTP',
          status: input.database.configStatus,
          healthStatus: input.database.healthStatus,
          postgresVersion: input.database.postgresVersion,
          schemaCompatibility: input.database.schemaCompatibility,
          lastLatencyMs: input.database.lastLatencyMs,
          lastSuccessfulCheckAt: input.database.lastSuccessfulCheckAt,
          lastFailedCheckAt: input.database.lastFailedCheckAt,
          lastErrorCategory: input.database.lastErrorCategory,
          lastVerifiedAt: input.database.lastSuccessfulCheckAt,
          createdAt: input.now,
          updatedAt: input.now,
        })
      : null;

    if (insertDomainStmt && insertDbStmt) {
      await this.controlDb.batch([
        insertHostelStmt,
        insertDomainStmt,
        insertDbStmt,
      ]);
    } else if (insertDomainStmt) {
      await this.controlDb.batch([insertHostelStmt, insertDomainStmt]);
    } else if (insertDbStmt) {
      await this.controlDb.batch([insertHostelStmt, insertDbStmt]);
    } else {
      await insertHostelStmt;
    }
  }

  async updateHostel(input: {
    hostelId: string;
    displayName?: string;
    description?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    address?: string | null;
    brandingConfig?: HostelBrandingMetadata | null;
    hostelStatus?: HostelLifecycleStatus;
    onboardingStatus?: HostelOnboardingStatus;
    neonProjectRef?: string | null;
    r2QuotaBytes?: number;
    initialAdminCreated?: boolean;
    initialAdminCreatedAt?: Date | null;
    activatedAt?: Date | null;
    suspendedAt?: Date | null;
    now: Date;
    domainMutation?: HostelDomainMutationInput;
    domainVerificationPatch?: {
      domainId: string;
      verificationToken?: string;
      verificationStatus?: DomainVerificationStatus;
      verifiedAt?: Date | null;
    };
    databaseMutation?: HostelDbMutationInput;
    databaseHealthPatch?: {
      databaseConfigId: string;
      configStatus?: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
      schemaVersion?: string | null;
      healthStatus: DatabaseHealthStatus;
      postgresVersion: string | null;
      schemaCompatibility: SchemaCompatibilityStatus;
      lastLatencyMs: number | null;
      lastSuccessfulCheckAt?: Date | null;
      lastFailedCheckAt?: Date | null;
      lastErrorCategory: string | null;
      lastVerifiedAt?: Date | null;
    };
  }): Promise<void> {
    const updateHostelStmt = this.controlDb
      .update(hostels)
      .set({
        ...(input.displayName !== undefined
          ? { displayName: input.displayName }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.contactEmail !== undefined
          ? { contactEmail: input.contactEmail }
          : {}),
        ...(input.contactPhone !== undefined
          ? { contactPhone: input.contactPhone }
          : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.brandingConfig !== undefined
          ? { brandingConfig: input.brandingConfig }
          : {}),
        ...(input.hostelStatus !== undefined
          ? { status: input.hostelStatus }
          : {}),
        ...(input.onboardingStatus !== undefined
          ? { onboardingStatus: input.onboardingStatus }
          : {}),
        ...(input.neonProjectRef !== undefined
          ? { neonProjectRef: input.neonProjectRef }
          : {}),
        ...(input.r2QuotaBytes !== undefined
          ? { r2QuotaBytes: input.r2QuotaBytes }
          : {}),
        ...(input.initialAdminCreated !== undefined
          ? { initialAdminCreated: input.initialAdminCreated }
          : {}),
        ...(input.initialAdminCreatedAt !== undefined
          ? { initialAdminCreatedAt: input.initialAdminCreatedAt }
          : {}),
        ...(input.activatedAt !== undefined
          ? { activatedAt: input.activatedAt }
          : {}),
        ...(input.suspendedAt !== undefined
          ? { suspendedAt: input.suspendedAt }
          : {}),
        updatedAt: input.now,
      })
      .where(eq(hostels.id, input.hostelId));

    const extraStmts = [];

    if (input.domainMutation) {
      const dm = input.domainMutation;
      if (dm.action === 'INSERT' && dm.domainId && dm.hostname) {
        extraStmts.push(
          this.controlDb.insert(hostelDomains).values({
            id: dm.domainId,
            hostelId: input.hostelId,
            hostname: dm.hostname,
            isPrimary: true,
            verificationStatus: 'PENDING',
            verificationToken: generateOpaqueToken(24),
            sslStatus: 'PENDING',
            status: 'ACTIVE',
            createdAt: input.now,
            updatedAt: input.now,
          })
        );
      } else if (dm.action === 'UPDATE' && dm.domainId && dm.hostname) {
        extraStmts.push(
          this.controlDb
            .update(hostelDomains)
            .set({
              hostname: dm.hostname,
              verificationStatus: 'PENDING',
              verificationToken: generateOpaqueToken(24),
              sslStatus: 'PENDING',
              status: 'ACTIVE',
              verifiedAt: null,
              updatedAt: input.now,
            })
            .where(eq(hostelDomains.id, dm.domainId))
        );
      } else if (dm.action === 'DELETE' && dm.domainId) {
        extraStmts.push(
          this.controlDb
            .delete(hostelDomains)
            .where(eq(hostelDomains.id, dm.domainId))
        );
      }
    }

    if (input.domainVerificationPatch) {
      const vp = input.domainVerificationPatch;
      extraStmts.push(
        this.controlDb
          .update(hostelDomains)
          .set({
            ...(vp.verificationToken !== undefined
              ? { verificationToken: vp.verificationToken }
              : {}),
            ...(vp.verificationStatus !== undefined
              ? { verificationStatus: vp.verificationStatus }
              : {}),
            ...(vp.verifiedAt !== undefined
              ? { verifiedAt: vp.verifiedAt }
              : {}),
            updatedAt: input.now,
          })
          .where(eq(hostelDomains.id, vp.domainId))
      );
    }

    if (input.databaseMutation) {
      const dbm = input.databaseMutation;
      if (dbm.action === 'INSERT') {
        extraStmts.push(
          this.controlDb.insert(databaseConfigurations).values({
            id: dbm.databaseConfigId,
            hostelId: input.hostelId,
            neonProjectId: dbm.neonProjectId,
            databaseName: dbm.databaseName,
            endpointHost: dbm.endpointHost,
            regionLabel: dbm.regionLabel,
            secretReference: dbm.secretReference,
            encryptedEnvelope: dbm.encryptedEnvelope,
            keyVersion: dbm.keyVersion,
            driverMode: 'NEON_HTTP',
            status: dbm.configStatus,
            healthStatus: dbm.healthStatus,
            postgresVersion: dbm.postgresVersion,
            schemaCompatibility: dbm.schemaCompatibility,
            lastLatencyMs: dbm.lastLatencyMs,
            lastSuccessfulCheckAt: dbm.lastSuccessfulCheckAt,
            lastFailedCheckAt: dbm.lastFailedCheckAt,
            lastErrorCategory: dbm.lastErrorCategory,
            lastVerifiedAt: dbm.lastSuccessfulCheckAt,
            createdAt: input.now,
            updatedAt: input.now,
          })
        );
      } else {
        extraStmts.push(
          this.controlDb
            .update(databaseConfigurations)
            .set({
              neonProjectId: dbm.neonProjectId,
              databaseName: dbm.databaseName,
              endpointHost: dbm.endpointHost,
              regionLabel: dbm.regionLabel,
              encryptedEnvelope: dbm.encryptedEnvelope,
              keyVersion: dbm.keyVersion,
              status: dbm.configStatus,
              healthStatus: dbm.healthStatus,
              postgresVersion: dbm.postgresVersion,
              schemaCompatibility: dbm.schemaCompatibility,
              lastLatencyMs: dbm.lastLatencyMs,
              lastSuccessfulCheckAt: dbm.lastSuccessfulCheckAt,
              lastFailedCheckAt: dbm.lastFailedCheckAt,
              lastErrorCategory: dbm.lastErrorCategory,
              lastVerifiedAt: dbm.lastSuccessfulCheckAt,
              updatedAt: input.now,
            })
            .where(eq(databaseConfigurations.id, dbm.databaseConfigId))
        );
      }
    } else if (input.databaseHealthPatch) {
      const hp = input.databaseHealthPatch;
      extraStmts.push(
        this.controlDb
          .update(databaseConfigurations)
          .set({
            ...(hp.configStatus !== undefined
              ? { status: hp.configStatus }
              : {}),
            ...(hp.schemaVersion !== undefined
              ? { schemaVersion: hp.schemaVersion }
              : {}),
            healthStatus: hp.healthStatus,
            postgresVersion: hp.postgresVersion,
            schemaCompatibility: hp.schemaCompatibility,
            lastLatencyMs: hp.lastLatencyMs,
            ...(hp.lastSuccessfulCheckAt !== undefined
              ? { lastSuccessfulCheckAt: hp.lastSuccessfulCheckAt }
              : {}),
            ...(hp.lastFailedCheckAt !== undefined
              ? { lastFailedCheckAt: hp.lastFailedCheckAt }
              : {}),
            lastErrorCategory: hp.lastErrorCategory,
            ...(hp.lastVerifiedAt !== undefined
              ? { lastVerifiedAt: hp.lastVerifiedAt }
              : {}),
            updatedAt: input.now,
          })
          .where(eq(databaseConfigurations.id, hp.databaseConfigId))
      );
    }

    if (extraStmts.length === 0) {
      await updateHostelStmt;
      return;
    }

    await this.controlDb.batch([updateHostelStmt, ...extraStmts]);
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

  async listHostelAuditLogs(
    hostelId: string,
    limit: number
  ): Promise<DatabaseAuditLogRecord[]> {
    return this.controlDb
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
      .from(platformAuditLogs)
      .where(eq(platformAuditLogs.hostelId, hostelId))
      .orderBy(desc(platformAuditLogs.createdAt))
      .limit(limit);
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
