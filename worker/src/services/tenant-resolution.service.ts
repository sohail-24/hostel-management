import { normalizeHostname } from '@worker/modules/domains/normalizer';
import type { DomainRegistryRepository } from '@worker/modules/domains/repository';
import type { TenantContext } from '@worker/types/context';
import {
  AppError,
  DatabaseConfigurationError,
  TenantSuspendedError,
  UnknownDomainError,
  UnverifiedDomainError,
} from '@worker/types/errors';

const HOSTEL_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

/**
 * Resolves an incoming HTTP Host header (or explicitly enabled local-dev slug)
 * through the trusted Platform Control DB into an immutable TenantContext.
 */
export class TenantResolutionService {
  constructor(private readonly domainRegistry: DomainRegistryRepository) {}

  async resolveFromHostHeader(
    rawHostHeader: string | null | undefined,
    now: Date = new Date()
  ): Promise<TenantContext> {
    const canonicalDomain = normalizeHostname(rawHostHeader);
    const record = await this.domainRegistry.findByHostname(canonicalDomain);

    if (!record) {
      throw new UnknownDomainError();
    }

    if (
      record.domainStatus !== 'ACTIVE' ||
      record.verificationStatus !== 'VERIFIED'
    ) {
      throw new UnverifiedDomainError();
    }

    if (record.hostelStatus !== 'ACTIVE') {
      throw new TenantSuspendedError();
    }

    if (
      !record.databaseConfiguration ||
      record.databaseConfiguration.status !== 'ACTIVE'
    ) {
      throw new DatabaseConfigurationError();
    }

    const frozenDbRef = Object.freeze({
      ...record.databaseConfiguration,
    });

    return Object.freeze({
      tenantId: record.hostelId,
      tenantSlug: record.hostelSlug,
      displayName: record.displayName,
      canonicalDomain: record.hostname,
      originHost: canonicalDomain,
      resolutionMode: 'DOMAIN' as const,
      tenantStatus: record.hostelStatus,
      r2StoragePrefix: record.r2StoragePrefix,
      databaseConfigurationReference: frozenDbRef,
      resolvedAt: now.toISOString(),
    });
  }

  /**
   * Local-development-only resolver that looks up a registered hostel by slug
   * in the Control DB registry without requiring Cloudflare DNS verification.
   * Rejects unknown, suspended, archived, or database-disabled tenants.
   */
  async resolveFromDevSlug(
    rawSlug: string | null | undefined,
    localOriginHost: string,
    now: Date = new Date()
  ): Promise<TenantContext> {
    const canonicalSlug = (rawSlug ?? '').trim().toLowerCase();
    if (!canonicalSlug || !HOSTEL_SLUG_REGEX.test(canonicalSlug)) {
      throw new AppError(
        'INVALID_HOSTEL_SLUG',
        'Hostel slug is missing or malformed.',
        400
      );
    }

    if (!this.domainRegistry.findBySlug) {
      throw new UnknownDomainError(
        'Hostel slug resolution is unavailable in this registry.'
      );
    }

    const record = await this.domainRegistry.findBySlug(canonicalSlug);
    if (!record) {
      throw new UnknownDomainError('Tenant not found.');
    }

    if (
      record.hostelStatus === 'SUSPENDED' ||
      record.hostelStatus === 'ARCHIVED'
    ) {
      throw new TenantSuspendedError('Tenant suspended.');
    }

    if (!record.databaseConfiguration) {
      throw new DatabaseConfigurationError('Tenant configuration missing.');
    }

    if (record.databaseConfiguration.status === 'DISABLED') {
      throw new TenantSuspendedError('Hostel database unavailable.');
    }

    if (
      record.databaseConfiguration.status !== 'ACTIVE' ||
      record.databaseHealthStatus === 'DISCONNECTED' ||
      record.databaseHealthStatus === 'UNCONFIGURED'
    ) {
      throw new DatabaseConfigurationError('Hostel database unavailable.');
    }

    if (
      record.databaseSchemaCompatibility === 'NOT_INITIALIZED' ||
      record.databaseSchemaCompatibility === 'MISSING_TABLES'
    ) {
      throw new DatabaseConfigurationError('Schema not initialized.');
    }

    const frozenDbRef = Object.freeze({
      ...record.databaseConfiguration,
    });

    return Object.freeze({
      tenantId: record.hostelId,
      tenantSlug: record.hostelSlug,
      displayName: record.displayName,
      canonicalDomain: `dev:${record.hostelSlug}`,
      originHost: localOriginHost,
      resolutionMode: 'DEV_SLUG' as const,
      tenantStatus: record.hostelStatus,
      r2StoragePrefix: record.r2StoragePrefix,
      databaseConfigurationReference: frozenDbRef,
      resolvedAt: now.toISOString(),
    });
  }
}
