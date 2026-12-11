import { describe, expect, it } from 'vitest';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import { TenantResolutionService } from '@worker/services/tenant-resolution.service';
import {
  DatabaseConfigurationError,
  TenantSuspendedError,
  UnknownDomainError,
  UnverifiedDomainError,
} from '@worker/types/errors';

function makeRecord(
  overrides: Partial<DomainResolutionRecord> = {}
): DomainResolutionRecord {
  return {
    domainId: '11111111-1111-4111-8111-111111111111',
    hostname: 'www.hostela.com',
    domainStatus: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    hostelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    hostelSlug: 'hostel-a',
    displayName: 'Hostel A',
    hostelStatus: 'ACTIVE',
    r2StoragePrefix: 'hostel-a/',
    databaseConfiguration: {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      neonProjectId: 'neon-proj-hostel-a',
      neonBranchId: 'br-main-a',
      databaseName: 'hostel_a',
      secretReference: 'hostel/hostel-a/neon-url',
      keyVersion: 'v1',
      driverMode: 'NEON_HTTP',
      status: 'ACTIVE',
    },
    ...overrides,
  };
}

function createMockRegistry(
  records: DomainResolutionRecord[]
): DomainRegistryRepository {
  return {
    async findByHostname(hostname: string) {
      return records.find((item) => item.hostname === hostname) ?? null;
    },
  };
}

describe('TenantResolutionService', () => {
  it('resolves verified active custom domains to an immutable TenantContext', async () => {
    const service = new TenantResolutionService(
      createMockRegistry([makeRecord()])
    );

    const ctx = await service.resolveFromHostHeader('WWW.HostelA.COM:443');

    expect(ctx.tenantId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(ctx.tenantSlug).toBe('hostel-a');
    expect(ctx.canonicalDomain).toBe('www.hostela.com');
    expect(ctx.databaseConfigurationReference.neonProjectId).toBe(
      'neon-proj-hostel-a'
    );
    expect(Object.isFrozen(ctx)).toBe(true);
    expect(Object.isFrozen(ctx.databaseConfigurationReference)).toBe(true);
  });

  it('rejects unknown hostnames', async () => {
    const service = new TenantResolutionService(
      createMockRegistry([makeRecord()])
    );

    await expect(
      service.resolveFromHostHeader('www.unknown-hostel.com')
    ).rejects.toBeInstanceOf(UnknownDomainError);
  });

  it('rejects unverified or disabled domains', async () => {
    const service = new TenantResolutionService(
      createMockRegistry([
        makeRecord({
          hostname: 'www.pending.com',
          verificationStatus: 'PENDING',
        }),
        makeRecord({
          hostname: 'www.disabled.com',
          domainStatus: 'DISABLED',
        }),
      ])
    );

    await expect(
      service.resolveFromHostHeader('www.pending.com')
    ).rejects.toBeInstanceOf(UnverifiedDomainError);
    await expect(
      service.resolveFromHostHeader('www.disabled.com')
    ).rejects.toBeInstanceOf(UnverifiedDomainError);
  });

  it('rejects suspended, pending, or archived hostels', async () => {
    const service = new TenantResolutionService(
      createMockRegistry([
        makeRecord({
          hostname: 'www.suspended.com',
          hostelStatus: 'SUSPENDED',
        }),
        makeRecord({
          hostname: 'www.onboarding.com',
          hostelStatus: 'PENDING',
        }),
      ])
    );

    await expect(
      service.resolveFromHostHeader('www.suspended.com')
    ).rejects.toBeInstanceOf(TenantSuspendedError);
    await expect(
      service.resolveFromHostHeader('www.onboarding.com')
    ).rejects.toBeInstanceOf(TenantSuspendedError);
  });

  it('rejects active hostels missing an active database configuration', async () => {
    const service = new TenantResolutionService(
      createMockRegistry([
        makeRecord({
          hostname: 'www.nodb.com',
          databaseConfiguration: null,
        }),
      ])
    );

    await expect(
      service.resolveFromHostHeader('www.nodb.com')
    ).rejects.toBeInstanceOf(DatabaseConfigurationError);
  });
});
