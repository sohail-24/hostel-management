import { describe, expect, it } from 'vitest';
import { DatabaseConnectionManager } from '@worker/database/connection-manager';
import {
  getHostelMigrationHashes,
  HOSTEL_MIGRATIONS,
  LATEST_HOSTEL_MIGRATION_TAG,
} from '@worker/database/hostel/migrations';
import {
  DatabaseHealthService,
  EXPECTED_HOSTEL_ENUMS,
  EXPECTED_HOSTEL_TABLES,
} from '@worker/modules/databases/health.service';
import {
  assertHostelNotControlDatabase,
  HostelTenantDatabaseService,
} from '@worker/modules/hostels/database.service';
import type { HostelRegistryRepository } from '@worker/modules/hostels/registry.repository';
import type { SecretProvider } from '@worker/modules/secrets';
import { AppError } from '@worker/types/errors';

function fullHostelColumns() {
  return [
    { tableName: 'buildings', columnName: 'total_floors' },
    { tableName: 'rooms', columnName: 'building_id' },
    { tableName: 'rooms', columnName: 'pricing_basis' },
    { tableName: 'accommodation_pricing_rules', columnName: 'scope' },
  ];
}

describe('Migration 0005, Schema Compatibility & Safe Diagnostics (07)', () => {
  it('1 & 2. Detects missing pricing_basis column and pending migration 0005', async () => {
    const allMigs = await getHostelMigrationHashes();
    const hashes0To4 = allMigs.slice(0, 5).map((m) => m.hash);

    // 1. Missing pricing_basis column even if migrations claim complete -> SCHEMA_INCOMPATIBLE
    const missingColSvc = new DatabaseHealthService({
      async inspectDatabase() {
        return {
          postgresVersion: 'PostgreSQL 16.2',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_HOSTEL_TABLES],
          publicColumns: fullHostelColumns().filter(
            (c) => !(c.tableName === 'rooms' && c.columnName === 'pricing_basis')
          ),
          enumTypes: [...EXPECTED_HOSTEL_ENUMS],
          appliedMigrationHashes: allMigs.map((m) => m.hash),
        };
      },
    });
    const missingColRes = await missingColSvc.checkTarget(
      'postgresql://user:pass@ep-test.neon.tech/neondb',
      'HOSTEL'
    );
    expect(missingColRes.status).toBe('SCHEMA_MISMATCH');
    expect(missingColRes.schemaCompatibility).toBe('SCHEMA_INCOMPATIBLE');
    expect(missingColRes.missingColumns).toContain('rooms.pricing_basis');

    // 1b. Missing pricing_basis enum -> SCHEMA_INCOMPATIBLE
    const missingEnumSvc = new DatabaseHealthService({
      async inspectDatabase() {
        return {
          postgresVersion: 'PostgreSQL 16.2',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_HOSTEL_TABLES],
          publicColumns: fullHostelColumns(),
          enumTypes: ['billing_cycle', 'pricing_scope'],
          appliedMigrationHashes: allMigs.map((m) => m.hash),
        };
      },
    });
    const missingEnumRes = await missingEnumSvc.checkTarget(
      'postgresql://user:pass@ep-test.neon.tech/neondb',
      'HOSTEL'
    );
    expect(missingEnumRes.status).toBe('SCHEMA_MISMATCH');
    expect(missingEnumRes.schemaCompatibility).toBe('SCHEMA_INCOMPATIBLE');
    expect(missingEnumRes.missingEnums).toContain('pricing_basis');

    // 2. Missing migration 0005 -> PENDING_MIGRATIONS
    const pendingSvc = new DatabaseHealthService({
      async inspectDatabase() {
        return {
          postgresVersion: 'PostgreSQL 16.2',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_HOSTEL_TABLES],
          publicColumns: fullHostelColumns().filter(
            (c) => !(c.tableName === 'rooms' && c.columnName === 'pricing_basis')
          ),
          enumTypes: ['billing_cycle', 'pricing_scope'],
          appliedMigrationHashes: hashes0To4,
        };
      },
    });
    const pendingRes = await pendingSvc.checkTarget(
      'postgresql://user:pass@ep-test.neon.tech/neondb',
      'HOSTEL'
    );
    expect(pendingRes.status).toBe('SCHEMA_MISMATCH');
    expect(pendingRes.schemaCompatibility).toBe('PENDING_MIGRATIONS');
    expect(pendingRes.pendingMigrations).toEqual([
      '0005_room_pricing_basis',
      '0006_application_soft_delete',
      '0007_multi_bed_and_direct_fee_assignment',
      '0008_hostel_finance_business_management',
      '0009_expense_categories_and_recurring_confirmations',
      '0010_admission_advance_payments',
      '0011_student_cash_payment_requests',
    ]);
  });

  it('3 & 5. Reports CONNECTED + COMPATIBLE when all migrations and hashes match, and flags hash inconsistency', async () => {
    const allMigs = await getHostelMigrationHashes();
    expect(LATEST_HOSTEL_MIGRATION_TAG).toBe(
      '0011_student_cash_payment_requests'
    );

    const okSvc = new DatabaseHealthService({
      async inspectDatabase() {
        return {
          postgresVersion: 'PostgreSQL 16.2',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_HOSTEL_TABLES],
          publicColumns: fullHostelColumns(),
          enumTypes: [...EXPECTED_HOSTEL_ENUMS],
          appliedMigrationHashes: allMigs.map((m) => m.hash),
        };
      },
    });
    const okRes = await okSvc.checkTarget(
      'postgresql://user:pass@ep-test.neon.tech/neondb',
      'HOSTEL'
    );
    expect(okRes.status).toBe('CONNECTED');
    expect(okRes.schemaCompatibility).toBe('COMPATIBLE');
    expect(okRes.pendingMigrations).toEqual([]);

    // Hash mismatch detection
    const badHashSvc = new DatabaseHealthService({
      async inspectDatabase() {
        return {
          postgresVersion: 'PostgreSQL 16.2',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_HOSTEL_TABLES],
          publicColumns: fullHostelColumns(),
          enumTypes: [...EXPECTED_HOSTEL_ENUMS],
          appliedMigrationHashes: ['corrupted-hash-value'],
        };
      },
    });
    const badHashRes = await badHashSvc.checkTarget(
      'postgresql://user:pass@ep-test.neon.tech/neondb',
      'HOSTEL'
    );
    expect(badHashRes.status).toBe('SCHEMA_MISMATCH');
    expect(badHashRes.schemaCompatibility).toBe('SCHEMA_INCOMPATIBLE');
  });

  it('4 & 9. Migration 0005 defaults existing rooms to PER_BED with non-destructive SQL', () => {
    const mig0005 = HOSTEL_MIGRATIONS.find(
      (m) => m.tag === '0005_room_pricing_basis'
    );
    expect(mig0005).toBeDefined();
    expect(mig0005!.rawSql).toContain("DEFAULT 'PER_BED' NOT NULL");
    expect(mig0005!.rawSql.toUpperCase()).not.toContain('DROP ');
    expect(mig0005!.rawSql.toUpperCase()).not.toContain('TRUNCATE ');
    expect(mig0005!.rawSql.toUpperCase()).not.toContain('DELETE ');
  });

  it('6 & 7. Verifies tenant isolation during migration & pending-migration health reporting', async () => {
    const allMigs = await getHostelMigrationHashes();
    const hashes0To4 = allMigs.slice(0, 5).map((m) => m.hash);

    expect(() =>
      assertHostelNotControlDatabase(
        'postgresql://u:p@ep-ctrl.neon.tech/neondb',
        'postgresql://u:p@ep-ctrl.neon.tech/neondb'
      )
    ).toThrow(AppError);

    let updatedPatch: Record<string, unknown> | null = null;
    const fakeRepo = {
      async findHostelById(id: string) {
        if (id !== 'hostel-a') return null;
        return {
          hostelId: 'hostel-a',
          hostelSlug: 'sohail-student-residency',
          hostelName: 'Hostel A',
          hostelStatus: 'ACTIVE',
          initialAdminCreated: true,
          initialAdminCreatedAt: new Date(),
          primaryDomain: null,
          database: {
            databaseConfigId: 'db-a',
            neonProjectId: 'ep-hostel-a',
            databaseName: 'neondb',
            secretReference: 'hostel/a/db',
            encryptedEnvelope: 'env-a',
            keyVersion: 'v1',
            configStatus: 'ACTIVE',
            postgresVersion: 'PostgreSQL 16.2',
          },
        };
      },
      async updateHostel(patch: Record<string, unknown>) {
        updatedPatch = patch;
      },
      async recordHealthCheck() {},
      async recordAuditEvent() {},
    } as unknown as HostelRegistryRepository;

    const fakeSecrets = {
      modeName: 'envelope',
      isConfigured: () => true,
      async getGlobalSecret() {
        throw new Error('unused');
      },
      async getHostelSecret(ref) {
        expect(ref.hostelId).toBe('hostel-a');
        return {
          connectionUrl:
            'postgresql://user:pass@ep-hostel-a-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
        };
      },
    } as SecretProvider;

    const svc = new HostelTenantDatabaseService(
      fakeRepo,
      fakeSecrets,
      { CONTROL_DATABASE_URL: 'postgresql://u:p@ep-ctrl.neon.tech/neondb' },
      {
        async inspectTenantDatabase() {
          return {
            connected: true,
            latencyMs: 25,
            postgresVersion: 'PostgreSQL 16.2',
            databaseIdentity: 'neondb',
            publicTables: [...EXPECTED_HOSTEL_TABLES],
            publicColumns: fullHostelColumns().filter(
              (c) =>
                !(c.tableName === 'rooms' && c.columnName === 'pricing_basis')
            ),
            enumTypes: ['billing_cycle', 'pricing_scope'],
            appliedMigrationHashes: hashes0To4,
            readWriteVerified: true,
            hasInitialAdmin: true,
            errorCategory: null,
          };
        },
        async runTenantMigrations() {
          return {
            appliedTags: ['0005_room_pricing_basis'],
            skippedTags: allMigs.slice(0, 5).map((m) => m.tag),
            migrationVersion: '0005_room_pricing_basis',
          };
        },
      }
    );

    const report = await svc.verifyHostelDatabase({
      actorUserId: 'sm-1',
      hostelId: 'hostel-a',
    });
    expect(report.healthStatus).toBe('SCHEMA_MISMATCH');
    expect(report.schemaCompatibility).toBe('PENDING_MIGRATIONS');
    expect(report.pendingMigrations).toEqual([
      '0005_room_pricing_basis',
      '0006_application_soft_delete',
      '0007_multi_bed_and_direct_fee_assignment',
      '0008_hostel_finance_business_management',
      '0009_expense_categories_and_recurring_confirmations',
      '0010_admission_advance_payments',
      '0011_student_cash_payment_requests',
    ]);
    expect(
      (updatedPatch as unknown as { databaseHealthPatch: { configStatus: string } })
        .databaseHealthPatch.configStatus
    ).toBe('ACTIVE');
  });

  it('8. Reports DISCONNECTED on connection failure and maps missing-column errors to safe TENANT_SCHEMA_OUTDATED', async () => {
    const downSvc = new DatabaseHealthService({
      async inspectDatabase() {
        throw new Error('fetch failed: ECONNREFUSED');
      },
    });
    const downRes = await downSvc.checkTarget(
      'postgresql://user:pass@ep-down.neon.tech/neondb',
      'HOSTEL'
    );
    expect(downRes.status).toBe('DISCONNECTED');
    expect(downRes.schemaCompatibility).toBe('UNCHECKED');
    expect(downRes.errorCategory).toBe('HOST_UNREACHABLE');

    const mgr = new DatabaseConnectionManager(
      {
        modeName: 'envelope',
        isConfigured: () => true,
        async getGlobalSecret() {
          throw new Error('unused');
        },
        async getHostelSecret() {
          return {
            connectionUrl: 'postgresql://user:pass@ep-a.neon.tech/neondb',
          } as never;
        },
      },
      {
        createControlClient() {
          throw new Error('unused');
        },
        createHostelClient(tenantId) {
          return {
            tenantId,
            db: {} as never,
            async close() {},
          };
        },
      }
    );

    await expect(
      mgr.withHostelDatabase(
        {
          tenantId: 'hostel-a',
          tenantSlug: 'sohail-student-residency',
          displayName: 'Hostel A',
          canonicalDomain: 'dev:sohail-student-residency',
          originHost: 'localhost',
          resolutionMode: 'DEV_SLUG',
          tenantStatus: 'ACTIVE',
          r2StoragePrefix: 'hostels/sohail-student-residency/',
          databaseConfigurationReference: {
            id: 'db-a',
            neonProjectId: 'ep-a',
            neonBranchId: null,
            databaseName: 'neondb',
            secretReference: 'hostel/a/db',
            encryptedEnvelope: 'env',
            keyVersion: 'v1',
            driverMode: 'NEON_HTTP',
            status: 'ACTIVE',
          },
          resolvedAt: new Date().toISOString(),
        },
        async () => {
          const pgErr = new Error('column "pricing_basis" does not exist');
          (pgErr as unknown as { code: string }).code = '42703';
          throw new Error('Failed query: select "id", "pricing_basis" from "rooms"', {
            cause: pgErr,
          });
        }
      )
    ).rejects.toMatchObject({
      code: 'TENANT_SCHEMA_OUTDATED',
      statusCode: 503,
    });
  });
});
