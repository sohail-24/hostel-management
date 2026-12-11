import { Pool } from '@neondatabase/serverless';
import {
  getHostelMigrationHashes,
  LATEST_HOSTEL_MIGRATION_TAG,
} from '@worker/database/hostel/migrations';
import {
  classifyDatabaseErrorCategory,
  EXPECTED_HOSTEL_COLUMNS,
  EXPECTED_HOSTEL_ENUMS,
  EXPECTED_HOSTEL_TABLES,
  type DatabaseHealthStatus,
  type SchemaCompatibilityStatus,
} from '@worker/modules/databases/health.service';
import type { SecretProvider } from '@worker/modules/secrets';
import { validateNeonConnectionUrl } from '@worker/security/neon-url-validator';
import { sanitizeSensitiveText } from '@worker/security/error-sanitizer';
import type { WorkerEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';
import {
  computeDatabaseDisplayStatus,
  computeHostelOnboardingStatus,
  type DatabaseDisplayStatus,
} from './onboarding';
import type {
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from './registry.repository';

export interface TenantDatabaseInspectionResult {
  readonly connected: boolean;
  readonly latencyMs: number;
  readonly postgresVersion: string | null;
  readonly databaseIdentity: string | null;
  readonly publicTables: readonly string[];
  readonly publicColumns?: ReadonlyArray<{ tableName: string; columnName: string }>;
  readonly enumTypes?: readonly string[];
  readonly appliedMigrationHashes: readonly string[];
  readonly readWriteVerified: boolean;
  readonly hasInitialAdmin: boolean | null;
  readonly errorCategory: string | null;
}

export interface TenantMigrationExecutionResult {
  readonly appliedTags: readonly string[];
  readonly skippedTags: readonly string[];
  readonly migrationVersion: string;
}

export interface TenantDatabaseOperationAdapter {
  inspectTenantDatabase(
    connectionUrl: string,
    timeoutMs: number
  ): Promise<TenantDatabaseInspectionResult>;
  runTenantMigrations(
    connectionUrl: string,
    timeoutMs: number
  ): Promise<TenantMigrationExecutionResult>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEGRADED_LATENCY_MS = 2_500;

function extractShortPgVersion(raw: string): string {
  const match = raw.match(/PostgreSQL\s+([0-9]+(?:\.[0-9]+)?)/i);
  return match ? `PostgreSQL ${match[1]}` : raw.slice(0, 60);
}

/**
 * Prevents reusing the Super Master Platform Control Database project or endpoint
 * for an individual hostel tenant. Enforces Option B database isolation.
 */
export function assertHostelNotControlDatabase(
  hostelUrl: string,
  controlUrl: string | undefined
): void {
  if (!controlUrl?.trim()) return;

  let parsedHostel: URL;
  let parsedControl: URL;
  try {
    parsedHostel = new URL(hostelUrl.trim());
    parsedControl = new URL(controlUrl.trim());
  } catch {
    return;
  }

  const hostelHost = parsedHostel.hostname.toLowerCase();
  const controlHost = parsedControl.hostname.toLowerCase();
  const hostelProj = (hostelHost.split('.')[0] ?? '').replace(/-pooler$/, '');
  const controlProj = (controlHost.split('.')[0] ?? '').replace(/-pooler$/, '');

  const hostelDb = parsedHostel.pathname.replace(/^\/+/, '');
  const controlDb = parsedControl.pathname.replace(/^\/+/, '');

  if (
    (hostelHost === controlHost && hostelDb === controlDb) ||
    (hostelProj && controlProj && hostelProj === controlProj)
  ) {
    throw new AppError(
      'CONTROL_DB_REUSE_FORBIDDEN',
      'A hostel must use its own independent Neon PostgreSQL project, never the Super Master Platform Control Database.',
      400
    );
  }
}

export const defaultTenantDatabaseOperationAdapter: TenantDatabaseOperationAdapter =
  {
    async inspectTenantDatabase(
      connectionUrl: string,
      timeoutMs: number
    ): Promise<TenantDatabaseInspectionResult> {
      const started = performance.now();
      const pool = new Pool({ connectionString: connectionUrl });
      let timer: ReturnType<typeof setTimeout> | undefined;

      const work = async (): Promise<TenantDatabaseInspectionResult> => {
        const infoRes = await pool.query<{
          pg_version: string;
          db_name: string;
        }>(
          'SELECT version() AS pg_version, current_database() AS db_name'
        );

        const tablesRes = await pool.query<{ tablename: string }>(
          "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
        );
        const publicTables = tablesRes.rows
          .map((r) => r.tablename)
          .filter(Boolean);

        const colsRes = await pool.query<{
          table_name: string;
          column_name: string;
        }>(
          "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'"
        );
        const publicColumns = colsRes.rows
          .filter((r) => r.table_name && r.column_name)
          .map((r) => ({
            tableName: r.table_name,
            columnName: r.column_name,
          }));

        const enumsRes = await pool.query<{ typname: string }>(
          "SELECT DISTINCT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e'"
        );
        const enumTypes = enumsRes.rows.map((r) => r.typname).filter(Boolean);

        // Safe non-destructive read/write probe using transaction-scoped TEMP table.
        let readWriteVerified = false;
        await pool.query('BEGIN');
        try {
          await pool.query(
            'CREATE TEMP TABLE _hm_rw_probe (probe_val integer NOT NULL) ON COMMIT DROP'
          );
          await pool.query('INSERT INTO _hm_rw_probe (probe_val) VALUES (1)');
          const rwCheck = await pool.query<{ cnt: number }>(
            'SELECT count(*)::int AS cnt FROM _hm_rw_probe'
          );
          readWriteVerified = rwCheck.rows[0]?.cnt === 1;
          await pool.query('ROLLBACK');
        } catch {
          await pool.query('ROLLBACK').catch(() => {});
          readWriteVerified = false;
        }

        // Read Drizzle migrations table if initialized.
        let appliedMigrationHashes: string[] = [];
        try {
          const migRes = await pool.query<{ hash: string }>(
            'SELECT hash FROM "drizzle"."__drizzle_migrations" ORDER BY id ASC'
          );
          appliedMigrationHashes = migRes.rows
            .map((r) => r.hash)
            .filter(Boolean);
        } catch {
          appliedMigrationHashes = [];
        }

        // Check if initial HOSTEL_ADMIN exists when hostel_users is present.
        let hasInitialAdmin: boolean | null = null;
        if (publicTables.includes('hostel_users')) {
          try {
            const adminRes = await pool.query<{ cnt: number }>(
              "SELECT count(*)::int AS cnt FROM \"hostel_users\" WHERE role = 'HOSTEL_ADMIN' AND status = 'ACTIVE'"
            );
            hasInitialAdmin = (adminRes.rows[0]?.cnt ?? 0) > 0;
          } catch {
            hasInitialAdmin = null;
          }
        }

        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        return {
          connected: true,
          latencyMs,
          postgresVersion: extractShortPgVersion(
            infoRes.rows[0]?.pg_version ?? 'PostgreSQL'
          ),
          databaseIdentity: infoRes.rows[0]?.db_name ?? null,
          publicTables,
          publicColumns,
          enumTypes,
          appliedMigrationHashes,
          readWriteVerified,
          hasInitialAdmin,
          errorCategory: null,
        };
      };

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Tenant database verification timeout.'));
        }, timeoutMs);
      });

      try {
        return await Promise.race([work(), timeoutPromise]);
      } catch (error) {
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        return {
          connected: false,
          latencyMs,
          postgresVersion: null,
          databaseIdentity: null,
          publicTables: [],
          appliedMigrationHashes: [],
          readWriteVerified: false,
          hasInitialAdmin: null,
          errorCategory: classifyDatabaseErrorCategory(error),
        };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        await pool.end().catch(() => {});
      }
    },

    async runTenantMigrations(
      connectionUrl: string,
      timeoutMs: number
    ): Promise<TenantMigrationExecutionResult> {
      const migrations = await getHostelMigrationHashes();
      const pool = new Pool({ connectionString: connectionUrl });
      let timer: ReturnType<typeof setTimeout> | undefined;

      const work = async (): Promise<TenantMigrationExecutionResult> => {
        await pool.query('CREATE SCHEMA IF NOT EXISTS "drizzle"');
        await pool.query(`
          CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
            "id" SERIAL PRIMARY KEY,
            "hash" text NOT NULL,
            "created_at" bigint
          )
        `);

        const appliedRes = await pool.query<{ hash: string }>(
          'SELECT hash FROM "drizzle"."__drizzle_migrations"'
        );
        const appliedHashSet = new Set(appliedRes.rows.map((r) => r.hash));

        const tablesRes = await pool.query<{ tablename: string }>(
          "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
        );
        const existingSet = new Set(tablesRes.rows.map((r) => r.tablename));

        const appliedTags: string[] = [];
        const skippedTags: string[] = [];

        // If DB already has all 14 tables from manual drizzle-kit push without migration tracking,
        // backfill migration hashes cleanly instead of re-executing conflicting CREATE TABLE DDL.
        const allTablesAlreadyExist = EXPECTED_HOSTEL_TABLES.every((t) =>
          existingSet.has(t)
        );
        if (appliedHashSet.size === 0 && allTablesAlreadyExist) {
          await pool.query('BEGIN');
          try {
            for (const mig of migrations) {
              await pool.query(
                'INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)',
                [mig.hash, mig.when]
              );
              appliedTags.push(mig.tag);
            }
            await pool.query('COMMIT');
          } catch (err) {
            await pool.query('ROLLBACK').catch(() => {});
            throw err;
          }
          return {
            appliedTags,
            skippedTags,
            migrationVersion: LATEST_HOSTEL_MIGRATION_TAG,
          };
        }

        if (appliedHashSet.size === 0 && existingSet.size > 0) {
          throw new AppError(
            'SCHEMA_MISMATCH',
            'Target database already contains partial public tables without Drizzle migration tracking. Resolve schema drift manually before migrating.',
            409
          );
        }

        for (const mig of migrations) {
          if (appliedHashSet.has(mig.hash)) {
            skippedTags.push(mig.tag);
            continue;
          }

          await pool.query('BEGIN');
          try {
            for (const stmt of mig.statements) {
              await pool.query(stmt);
            }
            await pool.query(
              'INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)',
              [mig.hash, mig.when]
            );
            await pool.query('COMMIT');
            appliedTags.push(mig.tag);
          } catch (err) {
            await pool.query('ROLLBACK').catch(() => {});
            throw err;
          }
        }

        return {
          appliedTags,
          skippedTags,
          migrationVersion: LATEST_HOSTEL_MIGRATION_TAG,
        };
      };

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Tenant schema migration timeout.'));
        }, timeoutMs);
      });

      try {
        return await Promise.race([work(), timeoutPromise]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        await pool.end().catch(() => {});
      }
    },
  };

export interface TenantDatabaseVerificationReport {
  readonly hostelId: string;
  readonly databaseDisplayStatus: DatabaseDisplayStatus;
  readonly healthStatus: DatabaseHealthStatus;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly migrationVersion: string | null;
  readonly appliedMigrations: readonly string[];
  readonly pendingMigrations: readonly string[];
  readonly missingTables: readonly string[];
  readonly readWriteVerified: boolean;
  readonly postgresVersion: string | null;
  readonly databaseIdentity: string | null;
  readonly latencyMs: number | null;
  readonly initialAdminCreated: boolean;
  readonly errorCategory: string | null;
}

/**
 * Coordinates verification and schema initialization on a hostel's independent
 * Neon PostgreSQL project. Never operates on the Control Database.
 */
export class HostelTenantDatabaseService {
  constructor(
    private readonly repo: HostelRegistryRepository,
    private readonly secretProvider: SecretProvider,
    private readonly env: Pick<WorkerEnv, 'CONTROL_DATABASE_URL'>,
    private readonly adapter: TenantDatabaseOperationAdapter = defaultTenantDatabaseOperationAdapter,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS
  ) {}

  private async resolveHostelDatabaseUrl(
    record: RegisteredHostelRecord
  ): Promise<string> {
    if (!record.database) {
      throw new AppError(
        'DATABASE_NOT_CONFIGURED',
        'Register a Neon PostgreSQL connection URL before verifying or initializing schema.',
        409
      );
    }

    if (record.database.configStatus === 'DISABLED') {
      throw new AppError(
        'DATABASE_DISABLED',
        'Hostel database configuration is currently disabled.',
        409
      );
    }

    const secret = await this.secretProvider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: record.hostelId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: record.database.secretReference,
      encryptedEnvelope: record.database.encryptedEnvelope,
      keyVersion: record.database.keyVersion,
    });

    validateNeonConnectionUrl(secret.connectionUrl);
    assertHostelNotControlDatabase(
      secret.connectionUrl,
      this.env.CONTROL_DATABASE_URL
    );

    return secret.connectionUrl;
  }

  async verifyHostelDatabase(input: {
    actorUserId: string;
    hostelId: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<TenantDatabaseVerificationReport> {
    const record = await this.repo.findHostelById(input.hostelId);
    if (!record) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    if (!record.database) {
      return {
        hostelId: record.hostelId,
        databaseDisplayStatus: 'NOT_CONFIGURED',
        healthStatus: 'UNCONFIGURED',
        schemaCompatibility: 'UNCHECKED',
        migrationVersion: null,
        appliedMigrations: [],
        pendingMigrations: [],
        missingTables: [...EXPECTED_HOSTEL_TABLES],
        readWriteVerified: false,
        postgresVersion: null,
        databaseIdentity: null,
        latencyMs: null,
        initialAdminCreated: record.initialAdminCreated,
        errorCategory: null,
      };
    }

    const connectionUrl = await this.resolveHostelDatabaseUrl(record);
    const probe = await this.adapter.inspectTenantDatabase(
      connectionUrl,
      this.timeoutMs
    );

    const migrations = await getHostelMigrationHashes();
    const appliedSet = new Set(probe.appliedMigrationHashes);
    const appliedMigrations = migrations
      .filter((m) => appliedSet.has(m.hash))
      .map((m) => m.tag);
    const pendingMigrations = migrations
      .filter((m) => !appliedSet.has(m.hash))
      .map((m) => m.tag);

    const presentSet = new Set(probe.publicTables);
    const missingTables = probe.connected
      ? EXPECTED_HOSTEL_TABLES.filter((t) => !presentSet.has(t))
      : [...EXPECTED_HOSTEL_TABLES];

    let missingColumns: string[] = [];
    let missingEnums: string[] = [];
    if (probe.connected && probe.publicTables.length > 0) {
      if (probe.publicColumns) {
        const colSet = new Set(
          probe.publicColumns.map((c) => `${c.tableName}.${c.columnName}`)
        );
        missingColumns = EXPECTED_HOSTEL_COLUMNS.filter(
          (c) => !colSet.has(`${c.table}.${c.column}`)
        ).map((c) => `${c.table}.${c.column}`);
      }
      if (probe.enumTypes) {
        const enumSet = new Set(probe.enumTypes);
        missingEnums = EXPECTED_HOSTEL_ENUMS.filter((e) => !enumSet.has(e));
      }
    }

    const expectedHashSet = new Set(migrations.map((m) => m.hash));
    const hasHashMismatch = probe.appliedMigrationHashes.some(
      (h) => !expectedHashSet.has(h)
    );

    let schemaCompatibility: SchemaCompatibilityStatus = 'UNCHECKED';
    let healthStatus: DatabaseHealthStatus = 'DISCONNECTED';

    if (!probe.connected) {
      healthStatus = 'DISCONNECTED';
      schemaCompatibility = 'UNCHECKED';
    } else if (probe.publicTables.length === 0) {
      healthStatus = 'SCHEMA_MISMATCH';
      schemaCompatibility = 'NOT_INITIALIZED';
    } else if (missingTables.length > 0) {
      healthStatus = 'SCHEMA_MISMATCH';
      schemaCompatibility = 'MISSING_TABLES';
    } else if (hasHashMismatch) {
      healthStatus = 'SCHEMA_MISMATCH';
      schemaCompatibility = 'SCHEMA_INCOMPATIBLE';
    } else if (pendingMigrations.length > 0) {
      healthStatus = 'SCHEMA_MISMATCH';
      schemaCompatibility = 'PENDING_MIGRATIONS';
    } else if (missingColumns.length > 0 || missingEnums.length > 0) {
      healthStatus = 'SCHEMA_MISMATCH';
      schemaCompatibility = 'SCHEMA_INCOMPATIBLE';
    } else {
      schemaCompatibility = 'COMPATIBLE';
      healthStatus =
        probe.latencyMs > DEGRADED_LATENCY_MS ? 'DEGRADED' : 'CONNECTED';
    }

    const migrationVersion =
      appliedMigrations[appliedMigrations.length - 1] ??
      (schemaCompatibility === 'COMPATIBLE'
        ? LATEST_HOSTEL_MIGRATION_TAG
        : null);

    const nextInitialAdminCreated =
      probe.hasInitialAdmin !== null
        ? probe.hasInitialAdmin
        : record.initialAdminCreated;

    const now = new Date();
    const isConnected =
      healthStatus === 'CONNECTED' ||
      healthStatus === 'DEGRADED' ||
      healthStatus === 'SCHEMA_MISMATCH';
    const nextConfigStatus: 'PROVISIONING' | 'ACTIVE' | 'DISABLED' =
      record.database.configStatus === 'DISABLED'
        ? 'DISABLED'
        : probe.connected && schemaCompatibility === 'COMPATIBLE'
          ? 'ACTIVE'
          : record.database.configStatus === 'ACTIVE' &&
              schemaCompatibility === 'PENDING_MIGRATIONS'
            ? 'ACTIVE'
            : 'PROVISIONING';

    const nextOnboardingStatus = computeHostelOnboardingStatus({
      hostelStatus: record.hostelStatus,
      database: {
        configStatus: nextConfigStatus,
        healthStatus,
        schemaCompatibility,
      },
      domain: record.primaryDomain
        ? {
            hostname: record.primaryDomain.hostname,
            domainStatus: record.primaryDomain.domainStatus,
            verificationStatus: record.primaryDomain.verificationStatus,
            sslStatus: record.primaryDomain.sslStatus,
          }
        : null,
      initialAdminCreated: nextInitialAdminCreated,
    });

    await this.repo.updateHostel({
      hostelId: record.hostelId,
      onboardingStatus: nextOnboardingStatus,
      ...(probe.hasInitialAdmin !== null
        ? {
            initialAdminCreated: probe.hasInitialAdmin,
            initialAdminCreatedAt: probe.hasInitialAdmin
              ? (record.initialAdminCreatedAt ?? now)
              : null,
          }
        : {}),
      now,
      databaseHealthPatch: {
        databaseConfigId: record.database.databaseConfigId,
        configStatus: nextConfigStatus,
        schemaVersion: migrationVersion,
        healthStatus,
        postgresVersion: probe.postgresVersion ?? record.database.postgresVersion,
        schemaCompatibility,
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
        lastErrorCategory: isConnected ? null : probe.errorCategory,
      },
    });

    await this.repo.recordHealthCheck({
      targetKind: 'HOSTEL',
      hostelId: record.hostelId,
      databaseConfigId: record.database.databaseConfigId,
      status: healthStatus,
      latencyMs: probe.latencyMs,
      postgresVersion: probe.postgresVersion,
      databaseIdentity: probe.databaseIdentity ?? record.database.databaseName,
      schemaStatus: schemaCompatibility,
      errorCategory: probe.errorCategory,
      checkedByPlatformUserId: input.actorUserId,
      checkedAt: now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: 'HOSTEL_DATABASE_VERIFIED',
      targetEntity: 'database_configurations',
      targetEntityId: record.database.databaseConfigId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        healthStatus,
        schemaCompatibility,
        migrationVersion,
        readWriteVerified: probe.readWriteVerified,
        missingTableCount: missingTables.length,
        errorCategory: probe.errorCategory,
      },
    });

    return {
      hostelId: record.hostelId,
      databaseDisplayStatus: computeDatabaseDisplayStatus({
        configStatus: nextConfigStatus,
        healthStatus,
        schemaCompatibility,
      }),
      healthStatus,
      schemaCompatibility,
      migrationVersion,
      appliedMigrations,
      pendingMigrations,
      missingTables,
      readWriteVerified: probe.readWriteVerified,
      postgresVersion: probe.postgresVersion,
      databaseIdentity: probe.databaseIdentity,
      latencyMs: probe.latencyMs,
      initialAdminCreated: nextInitialAdminCreated,
      errorCategory: probe.errorCategory,
    };
  }

  async migrateHostelDatabase(input: {
    actorUserId: string;
    hostelId: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    migration: TenantMigrationExecutionResult;
    verification: TenantDatabaseVerificationReport;
  }> {
    const record = await this.repo.findHostelById(input.hostelId);
    if (!record) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const connectionUrl = await this.resolveHostelDatabaseUrl(record);

    try {
      const migration = await this.adapter.runTenantMigrations(
        connectionUrl,
        this.timeoutMs
      );

      await this.repo.recordAuditEvent({
        actorPlatformUserId: input.actorUserId,
        hostelId: record.hostelId,
        action: 'HOSTEL_SCHEMA_MIGRATED',
        targetEntity: 'database_configurations',
        targetEntityId: record.database!.databaseConfigId,
        requestId: input.requestId ?? null,
        sourceIp: input.sourceIp ?? null,
        metadata: {
          appliedTags: migration.appliedTags,
          skippedTags: migration.skippedTags,
          migrationVersion: migration.migrationVersion,
        },
      });

      const verification = await this.verifyHostelDatabase(input);
      return { migration, verification };
    } catch (error) {
      const safeErrorMsg =
        error instanceof Error
          ? sanitizeSensitiveText(error.message)
          : 'Schema migration failed.';

      await this.repo.recordAuditEvent({
        actorPlatformUserId: input.actorUserId,
        hostelId: record.hostelId,
        action: 'HOSTEL_SCHEMA_MIGRATION_FAILED',
        targetEntity: 'database_configurations',
        targetEntityId: record.database?.databaseConfigId ?? null,
        requestId: input.requestId ?? null,
        sourceIp: input.sourceIp ?? null,
        metadata: {
          errorCategory: classifyDatabaseErrorCategory(error),
          reason: safeErrorMsg.slice(0, 200),
        },
      });

      if (error instanceof AppError) {
        throw error;
      }

      throw new AppError(
        'TENANT_MIGRATION_FAILED',
        `Hostel database schema migration failed: ${safeErrorMsg}`,
        500
      );
    }
  }
}
