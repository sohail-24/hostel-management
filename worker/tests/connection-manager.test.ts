import { describe, expect, it } from 'vitest';
import {
  DatabaseConnectionManager,
  type NeonConnectionAdapter,
} from '@worker/database/connection-manager';
import type { ControlDatabase } from '@worker/database/control/client';
import type { HostelDatabase } from '@worker/database/hostel/client';
import type { SecretProvider } from '@worker/modules/secrets';
import type { DbDriverMode, TenantContext } from '@worker/types/context';
import {
  DatabaseConfigurationError,
  InvalidCredentialsError,
  TenantSuspendedError,
} from '@worker/types/errors';
import type {
  GlobalSecretKind,
  GlobalSecretRef,
  GlobalSecretValueMap,
  HostelSecretKind,
  HostelSecretRef,
  HostelSecretValueMap,
} from '@worker/types/secrets';

function makeTenantContext(
  tenantId: string,
  secretReference: string,
  overrides: Partial<TenantContext> = {}
): TenantContext {
  return Object.freeze({
    tenantId,
    tenantSlug: tenantId,
    displayName: `Hostel ${tenantId}`,
    canonicalDomain: `www.${tenantId}.com`,
    tenantStatus: 'ACTIVE',
    r2StoragePrefix: `${tenantId}/`,
    databaseConfigurationReference: Object.freeze({
      id: `cfg-${tenantId}`,
      neonProjectId: `proj-${tenantId}`,
      neonBranchId: null,
      databaseName: `db_${tenantId}`,
      secretReference,
      keyVersion: 'v1',
      driverMode: 'NEON_HTTP',
      status: 'ACTIVE',
    }),
    resolvedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  });
}

describe('DatabaseConnectionManager', () => {
  it('routes each tenant to its own independent Neon URL and never reuses connections across tenants', async () => {
    const resolvedConnections: Array<{
      tenantId: string;
      url: string;
      mode: DbDriverMode;
      closed: boolean;
    }> = [];

    const mockSecretProvider: SecretProvider = {
      modeName: 'mock-test',
      isConfigured: () => true,
      async getGlobalSecret<K extends GlobalSecretKind>(
        _ref: GlobalSecretRef<K>
      ): Promise<GlobalSecretValueMap[K]> {
        return {
          connectionUrl: 'postgresql://control_user:test@control.neon.tech/ctrl',
        } as GlobalSecretValueMap[K];
      },
      async getHostelSecret<K extends HostelSecretKind>(
        ref: HostelSecretRef<K>
      ): Promise<HostelSecretValueMap[K]> {
        return {
          connectionUrl: `postgresql://tenant_${ref.hostelId}:test@${ref.hostelId}.neon.tech/${ref.referenceKey}`,
        } as HostelSecretValueMap[K];
      },
    };

    const mockAdapter: NeonConnectionAdapter = {
      createControlClient: () => ({} as ControlDatabase),
      createHostelClient(tenantId, connectionUrl, driverMode) {
        const entry = {
          tenantId,
          url: connectionUrl,
          mode: driverMode,
          closed: false,
        };
        resolvedConnections.push(entry);
        return {
          tenantId,
          db: {} as HostelDatabase,
          async close() {
            entry.closed = true;
          },
        };
      },
    };

    const manager = new DatabaseConnectionManager(
      mockSecretProvider,
      mockAdapter
    );

    const tenantA = makeTenantContext('hostel-a', 'ref-a');
    const tenantB = makeTenantContext('hostel-b', 'ref-b', {
      databaseConfigurationReference: Object.freeze({
        id: 'cfg-b',
        neonProjectId: 'proj-b',
        neonBranchId: null,
        databaseName: 'db_b',
        secretReference: 'ref-b',
        keyVersion: 'v1',
        driverMode: 'NEON_WEBSOCKET',
        status: 'ACTIVE',
      }),
    });

    await manager.withHostelDatabase(tenantA, async (_db, handle) => {
      expect(handle.tenantId).toBe('hostel-a');
    });

    await manager.withHostelDatabase(tenantB, async (_db, handle) => {
      expect(handle.tenantId).toBe('hostel-b');
    });

    expect(resolvedConnections).toHaveLength(2);
    expect(resolvedConnections[0]).toMatchObject({
      tenantId: 'hostel-a',
      url: 'postgresql://tenant_hostel-a:test@hostel-a.neon.tech/ref-a',
      mode: 'NEON_HTTP',
      closed: true,
    });
    expect(resolvedConnections[1]).toMatchObject({
      tenantId: 'hostel-b',
      url: 'postgresql://tenant_hostel-b:test@hostel-b.neon.tech/ref-b',
      mode: 'NEON_WEBSOCKET',
      closed: true,
    });
  });

  it('closes connections and redacts leaked connection strings when an operation fails', async () => {
    let wasClosed = false;

    const mockSecretProvider: SecretProvider = {
      modeName: 'mock-test',
      isConfigured: () => true,
      async getGlobalSecret() {
        throw new Error('Unused');
      },
      async getHostelSecret<K extends HostelSecretKind>() {
        return {
          connectionUrl: 'postgresql://user:supersecret@ep-1.neon.tech/hostel_a',
        } as HostelSecretValueMap[K];
      },
    };

    const mockAdapter: NeonConnectionAdapter = {
      createControlClient: () => ({} as ControlDatabase),
      createHostelClient(tenantId) {
        return {
          tenantId,
          db: {} as HostelDatabase,
          async close() {
            wasClosed = true;
          },
        };
      },
    };

    const manager = new DatabaseConnectionManager(
      mockSecretProvider,
      mockAdapter
    );

    await expect(
      manager.withHostelDatabase(
        makeTenantContext('hostel-a', 'ref-a'),
        async () => {
          throw new Error(
            'Query failed on postgresql://user:supersecret@ep-1.neon.tech/hostel_a'
          );
        }
      )
    ).rejects.toThrow('Query failed on [REDACTED]');

    expect(wasClosed).toBe(true);
  });

  it('refuses connection resolution for suspended hostels or inactive DB configs', async () => {
    const manager = new DatabaseConnectionManager({
      modeName: 'mock-test',
      isConfigured: () => true,
      async getGlobalSecret() {
        throw new Error('Should not be called');
      },
      async getHostelSecret() {
        throw new Error('Should not be called');
      },
    });

    await expect(
      manager.openHostelDatabase(
        makeTenantContext('hostel-s', 'ref-s', { tenantStatus: 'SUSPENDED' })
      )
    ).rejects.toBeInstanceOf(TenantSuspendedError);

    // Production domain mode still refuses PENDING tenants
    await expect(
      manager.openHostelDatabase(
        makeTenantContext('hostel-p', 'ref-p', {
          tenantStatus: 'PENDING',
          resolutionMode: 'DOMAIN',
        })
      )
    ).rejects.toBeInstanceOf(TenantSuspendedError);

    await expect(
      manager.openHostelDatabase(
        makeTenantContext('hostel-d', 'ref-d', {
          databaseConfigurationReference: Object.freeze({
            id: 'cfg-d',
            neonProjectId: 'proj-d',
            neonBranchId: null,
            databaseName: 'db_d',
            secretReference: 'ref-d',
            keyVersion: null,
            driverMode: 'NEON_HTTP',
            status: 'DISABLED',
          }),
        })
      )
    ).rejects.toBeInstanceOf(DatabaseConfigurationError);
  });

  it('permits PENDING tenants in DEV_SLUG mode and preserves AppError errors thrown inside withHostelDatabase', async () => {
    const mockSecretProvider: SecretProvider = {
      modeName: 'mock-test',
      isConfigured: () => true,
      async getGlobalSecret() {
        throw new Error('Unused');
      },
      async getHostelSecret<K extends HostelSecretKind>() {
        return {
          connectionUrl: 'postgresql://user:pass@ep-dev.neon.tech/hostel_a',
        } as HostelSecretValueMap[K];
      },
    };

    let closed = false;
    const manager = new DatabaseConnectionManager(mockSecretProvider, {
      createControlClient: () => ({} as ControlDatabase),
      createHostelClient: (tenantId) => ({
        tenantId,
        db: {} as HostelDatabase,
        async close() {
          closed = true;
        },
      }),
    });

    const devPendingTenant = makeTenantContext('hostel-dev-pending', 'ref-dev', {
      tenantStatus: 'PENDING',
      resolutionMode: 'DEV_SLUG',
    });

    await expect(
      manager.withHostelDatabase(devPendingTenant, async () => {
        throw new InvalidCredentialsError();
      })
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(closed).toBe(true);
  });
});
