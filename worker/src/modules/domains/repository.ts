import { and, eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import {
  databaseConfigurations,
  hostelDomains,
  hostels,
} from '@worker/database/control/schema';
import type {
  DatabaseConfigurationReference,
  DomainStatus,
  DomainVerificationStatus,
  HostelLifecycleStatus,
} from '@worker/types/context';

export interface DomainResolutionRecord {
  readonly domainId: string;
  readonly hostname: string;
  readonly domainStatus: DomainStatus;
  readonly verificationStatus: DomainVerificationStatus;
  readonly hostelId: string;
  readonly hostelSlug: string;
  readonly displayName: string;
  readonly hostelStatus: HostelLifecycleStatus;
  readonly r2StoragePrefix: string;
  readonly databaseHealthStatus?: string | null;
  readonly databaseSchemaCompatibility?: string | null;
  readonly databaseConfiguration: DatabaseConfigurationReference | null;
}

export interface DomainRegistryRepository {
  findByHostname(
    canonicalHostname: string
  ): Promise<DomainResolutionRecord | null>;
  findBySlug?(canonicalSlug: string): Promise<DomainResolutionRecord | null>;
}

/**
 * Trusted Platform Control DB repository for resolving normalized custom hostnames
 * to hostel registry records and database secret references.
 */
export class DrizzleDomainRegistryRepository
  implements DomainRegistryRepository
{
  constructor(private readonly controlDb: ControlDatabase) {}

  private readonly resolutionSelect = {
    domainId: hostelDomains.id,
    hostname: hostelDomains.hostname,
    domainStatus: hostelDomains.status,
    verificationStatus: hostelDomains.verificationStatus,
    hostelId: hostels.id,
    hostelSlug: hostels.slug,
    displayName: hostels.displayName,
    hostelStatus: hostels.status,
    r2StoragePrefix: hostels.r2StoragePrefix,
    dbConfigId: databaseConfigurations.id,
    neonProjectId: databaseConfigurations.neonProjectId,
    neonBranchId: databaseConfigurations.neonBranchId,
    databaseName: databaseConfigurations.databaseName,
    secretReference: databaseConfigurations.secretReference,
    encryptedEnvelope: databaseConfigurations.encryptedEnvelope,
    keyVersion: databaseConfigurations.keyVersion,
    driverMode: databaseConfigurations.driverMode,
    dbConfigStatus: databaseConfigurations.status,
    dbHealthStatus: databaseConfigurations.healthStatus,
    dbSchemaCompatibility: databaseConfigurations.schemaCompatibility,
  };

  private mapRow(row: {
    domainId: string | null;
    hostname: string | null;
    domainStatus: DomainStatus | null;
    verificationStatus: DomainVerificationStatus | null;
    hostelId: string;
    hostelSlug: string;
    displayName: string;
    hostelStatus: HostelLifecycleStatus;
    r2StoragePrefix: string;
    dbConfigId: string | null;
    neonProjectId: string | null;
    neonBranchId: string | null;
    databaseName: string | null;
    secretReference: string | null;
    encryptedEnvelope: string | null;
    keyVersion: string | null;
    driverMode: DatabaseConfigurationReference['driverMode'] | null;
    dbConfigStatus: DatabaseConfigurationReference['status'] | null;
    dbHealthStatus: string | null;
    dbSchemaCompatibility: string | null;
  }): DomainResolutionRecord {
    const databaseConfiguration: DatabaseConfigurationReference | null =
      row.dbConfigId &&
      row.neonProjectId &&
      row.databaseName &&
      row.secretReference &&
      row.driverMode &&
      row.dbConfigStatus
        ? {
            id: row.dbConfigId,
            neonProjectId: row.neonProjectId,
            neonBranchId: row.neonBranchId ?? null,
            databaseName: row.databaseName,
            secretReference: row.secretReference,
            encryptedEnvelope: row.encryptedEnvelope,
            keyVersion: row.keyVersion ?? null,
            driverMode: row.driverMode,
            status: row.dbConfigStatus,
          }
        : null;

    return {
      domainId: row.domainId ?? `dev-slug:${row.hostelId}`,
      hostname: row.hostname ?? `dev.${row.hostelSlug}.local`,
      domainStatus: row.domainStatus ?? 'ACTIVE',
      verificationStatus: row.verificationStatus ?? 'PENDING',
      hostelId: row.hostelId,
      hostelSlug: row.hostelSlug,
      displayName: row.displayName,
      hostelStatus: row.hostelStatus,
      r2StoragePrefix: row.r2StoragePrefix,
      databaseHealthStatus: row.dbHealthStatus,
      databaseSchemaCompatibility: row.dbSchemaCompatibility,
      databaseConfiguration,
    };
  }

  async findByHostname(
    canonicalHostname: string
  ): Promise<DomainResolutionRecord | null> {
    const rows = await this.controlDb
      .select(this.resolutionSelect)
      .from(hostelDomains)
      .innerJoin(hostels, eq(hostelDomains.hostelId, hostels.id))
      .leftJoin(
        databaseConfigurations,
        and(eq(databaseConfigurations.hostelId, hostels.id))
      )
      .where(eq(hostelDomains.hostname, canonicalHostname))
      .limit(1);

    return rows[0] ? this.mapRow(rows[0]) : null;
  }

  async findBySlug(
    canonicalSlug: string
  ): Promise<DomainResolutionRecord | null> {
    const rows = await this.controlDb
      .select(this.resolutionSelect)
      .from(hostels)
      .leftJoin(
        databaseConfigurations,
        eq(databaseConfigurations.hostelId, hostels.id)
      )
      .leftJoin(
        hostelDomains,
        and(
          eq(hostelDomains.hostelId, hostels.id),
          eq(hostelDomains.isPrimary, true)
        )
      )
      .where(eq(hostels.slug, canonicalSlug))
      .limit(1);

    return rows[0] ? this.mapRow(rows[0]) : null;
  }
}
