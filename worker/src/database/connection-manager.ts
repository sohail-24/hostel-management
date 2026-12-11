import type { SecretProvider } from '@worker/modules/secrets';
import { sanitizeSensitiveText } from '@worker/security/error-sanitizer';
import { assertTenantLifecycleAccessible } from '@worker/security/plane-guard';
import type { DbDriverMode, TenantContext } from '@worker/types/context';
import {
  AppError,
  DatabaseConfigurationError,
} from '@worker/types/errors';
import {
  createControlDatabaseClient,
  type ControlDatabase,
} from './control/client';
import {
  createHostelHttpClient,
  createHostelWebSocketClient,
  type HostelDatabase,
  type HostelDatabaseHandle,
} from './hostel/client';

export interface NeonConnectionAdapter {
  createControlClient(connectionUrl: string): ControlDatabase;
  createHostelClient(
    tenantId: string,
    connectionUrl: string,
    driverMode: DbDriverMode
  ): HostelDatabaseHandle;
}

export const defaultNeonConnectionAdapter: NeonConnectionAdapter = {
  createControlClient(connectionUrl: string): ControlDatabase {
    return createControlDatabaseClient(connectionUrl);
  },
  createHostelClient(
    tenantId: string,
    connectionUrl: string,
    driverMode: DbDriverMode
  ): HostelDatabaseHandle {
    return driverMode === 'NEON_WEBSOCKET'
      ? createHostelWebSocketClient(tenantId, connectionUrl)
      : createHostelHttpClient(tenantId, connectionUrl);
  },
};

function assertValidPostgresUrl(url: string): void {
  const trimmed = url.trim();
  if (
    !trimmed.startsWith('postgres://') &&
    !trimmed.startsWith('postgresql://')
  ) {
    throw new DatabaseConfigurationError(
      'Resolved database secret is not a valid PostgreSQL connection URL.'
    );
  }
}

function isSchemaOutdatedError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const rec = current as { code?: unknown; message?: unknown; cause?: unknown };
    const pgCode = typeof rec.code === 'string' ? rec.code : '';
    const msg = typeof rec.message === 'string' ? rec.message.toLowerCase() : '';
    if (
      pgCode === '42703' ||
      pgCode === '42P01' ||
      pgCode === '42704' ||
      (msg.includes('does not exist') &&
        (msg.includes('column') ||
          msg.includes('relation') ||
          msg.includes('type')))
    ) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

/**
 * Secure Database Connection Manager (Option B Isolation)
 * -------------------------------------------------------------------------
 * Security Invariants:
 * 1. Never accepts database connection URLs from client requests.
 * 2. Always resolves secrets via SecretProvider using trusted server references.
 * 3. Never caches or reuses a tenant's database connection across tenants.
 * 4. Always disposes request-scoped handles via `withHostelDatabase`.
 * 5. Sanitizes any downstream driver error before propagating.
 */
export class DatabaseConnectionManager {
  constructor(
    private readonly secretProvider: SecretProvider,
    private readonly adapter: NeonConnectionAdapter = defaultNeonConnectionAdapter,
    private readonly controlDbSecretRef: string = 'global/platform-control-db-url'
  ) {}

  async getControlDatabase(): Promise<ControlDatabase> {
    const secret = await this.secretProvider.getGlobalSecret({
      scope: 'GLOBAL',
      kind: 'PLATFORM_CONTROL_DB_URL',
      referenceKey: this.controlDbSecretRef,
    });

    assertValidPostgresUrl(secret.connectionUrl);
    return this.adapter.createControlClient(secret.connectionUrl);
  }

  async openHostelDatabase(
    tenantContext: TenantContext
  ): Promise<HostelDatabaseHandle> {
    assertTenantLifecycleAccessible(tenantContext);

    const dbConfig = tenantContext.databaseConfigurationReference;
    if (dbConfig.status !== 'ACTIVE') {
      throw new DatabaseConfigurationError(
        dbConfig.status === 'DISABLED'
          ? 'Hostel database unavailable. Database is disabled.'
          : 'Hostel database unavailable.'
      );
    }

    const secret = await this.secretProvider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: tenantContext.tenantId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: dbConfig.secretReference,
      encryptedEnvelope: dbConfig.encryptedEnvelope,
      keyVersion: dbConfig.keyVersion,
    });

    assertValidPostgresUrl(secret.connectionUrl);

    return this.adapter.createHostelClient(
      tenantContext.tenantId,
      secret.connectionUrl,
      dbConfig.driverMode
    );
  }

  async withHostelDatabase<T>(
    tenantContext: TenantContext,
    operation: (db: HostelDatabase, handle: HostelDatabaseHandle) => Promise<T>
  ): Promise<T> {
    const handle = await this.openHostelDatabase(tenantContext);
    try {
      return await operation(handle.db, handle);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (isSchemaOutdatedError(error)) {
        throw new AppError(
          'TENANT_SCHEMA_OUTDATED',
          'Tenant database schema is outdated and requires pending migrations. Ask Super Master to verify and migrate this hostel database.',
          503
        );
      }
      if (error instanceof Error) {
        throw new Error(sanitizeSensitiveText(error.message));
      }
      throw error;
    } finally {
      await handle.close();
    }
  }
}
