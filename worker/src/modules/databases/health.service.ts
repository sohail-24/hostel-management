import { neon } from '@neondatabase/serverless';
import { getHostelMigrationHashes } from '@worker/database/hostel/migrations';
import { sanitizeSensitiveText } from '@worker/security/error-sanitizer';

export type DatabaseHealthStatus =
  | 'UNCONFIGURED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DEGRADED'
  | 'DISCONNECTED'
  | 'DISABLED'
  | 'SCHEMA_MISMATCH';

export type SchemaCompatibilityStatus =
  | 'COMPATIBLE'
  | 'PENDING_MIGRATIONS'
  | 'SCHEMA_INCOMPATIBLE'
  | 'NOT_INITIALIZED'
  | 'MISSING_TABLES'
  | 'UNCHECKED';

export interface DatabaseProbeResult {
  readonly status: DatabaseHealthStatus;
  readonly latencyMs: number | null;
  readonly postgresVersion: string | null;
  readonly databaseIdentity: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly missingTables: readonly string[];
  readonly missingColumns?: readonly string[];
  readonly missingEnums?: readonly string[];
  readonly pendingMigrations?: readonly string[];
  readonly errorCategory: string | null;
}

export interface NeonProbeQueryAdapter {
  inspectDatabase(
    connectionUrl: string,
    timeoutMs: number
  ): Promise<{
    postgresVersion: string;
    databaseIdentity: string;
    publicTables: string[];
    publicColumns?: Array<{ tableName: string; columnName: string }>;
    enumTypes?: string[];
    appliedMigrationHashes?: string[];
  }>;
}

export const EXPECTED_CONTROL_TABLES = [
  'auth_rate_limits',
  'database_configurations',
  'database_health_checks',
  'hostel_domains',
  'hostel_subscriptions',
  'hostels',
  'integration_configurations',
  'platform_audit_logs',
  'platform_sessions',
  'platform_users',
  'subscription_audit_logs',
  'subscription_payment_webhooks',
  'subscription_payments',
  'subscription_plan_entitlements',
  'subscription_plan_versions',
  'subscription_plans',
  'subscription_renewals',
  'subscription_requests',
] as const;

export const EXPECTED_HOSTEL_TABLES = [
  'accommodation_pricing_rules',
  'account_transactions',
  'admission_qr_tokens',
  'application_advance_payments',
  'application_correction_requests',
  'application_documents',
  'application_history',
  'attendance_records',
  'bed_reservations',
  'beds',
  'billing_adjustments',
  'buildings',
  'complaints',
  'expense_attachments',
  'expense_categories',
  'expense_payments',
  'fee_plans',
  'fee_structures',
  'financial_accounts',
  'financial_audit_logs',
  'hostel_admin_notifications',
  'hostel_auth_rate_limits',
  'hostel_expenses',
  'hostel_notification_logs',
  'hostel_notification_templates',
  'hostel_payment_gateways',
  'hostel_sessions',
  'hostel_settings',
  'hostel_users',
  'invoice_line_items',
  'notices',
  'payment_attempts',
  'payment_refunds',
  'payment_webhook_events',
  'pro_rata_calculations',
  'recurring_expense_occurrences',
  'recurring_expense_schedules',
  'rooms',
  'student_admissions',
  'student_applications',
  'student_bed_allocations',
  'student_fee_assignments',
  'student_fee_overrides',
  'student_fee_records',
  'student_invitations',
  'student_payments',
  'student_profiles',
] as const;

export const EXPECTED_HOSTEL_COLUMNS: ReadonlyArray<{
  readonly table: string;
  readonly column: string;
}> = [
  { table: 'buildings', column: 'total_floors' },
  { table: 'rooms', column: 'building_id' },
  { table: 'rooms', column: 'pricing_basis' },
  { table: 'accommodation_pricing_rules', column: 'scope' },
] as const;

export const EXPECTED_HOSTEL_ENUMS = [
  'pricing_basis',
  'billing_cycle',
  'pricing_scope',
] as const;

const DEFAULT_PROBE_TIMEOUT_MS = 8_000;
const DEGRADED_LATENCY_THRESHOLD_MS = 2_500;

function extractShortPostgresVersion(rawVersion: string): string {
  const match = rawVersion.match(/PostgreSQL\s+([0-9]+(?:\.[0-9]+)?)/i);
  return match ? `PostgreSQL ${match[1]}` : rawVersion.slice(0, 60);
}

export function classifyDatabaseErrorCategory(error: unknown): string {
  const raw =
    error instanceof Error
      ? sanitizeSensitiveText(error.message).toLowerCase()
      : '';

  if (raw.includes('timeout') || raw.includes('timed out')) {
    return 'CONNECTION_TIMEOUT';
  }
  if (
    raw.includes('password authentication failed') ||
    raw.includes('28p01') ||
    raw.includes('authentication')
  ) {
    return 'AUTHENTICATION_FAILED';
  }
  if (raw.includes('does not exist') && raw.includes('database')) {
    return 'DATABASE_NOT_FOUND';
  }
  if (raw.includes('ssl') || raw.includes('tls')) {
    return 'TLS_REQUIRED';
  }
  if (
    raw.includes('enotfound') ||
    raw.includes('econnrefused') ||
    raw.includes('fetch failed') ||
    raw.includes('network')
  ) {
    return 'HOST_UNREACHABLE';
  }
  return 'CONNECTION_ERROR';
}

export const defaultNeonProbeAdapter: NeonProbeQueryAdapter = {
  async inspectDatabase(connectionUrl: string, timeoutMs: number) {
    const sql = neon(connectionUrl);
    let timer: ReturnType<typeof setTimeout> | undefined;

    const queryPromise = (async () => {
      const infoRows = (await sql`
        SELECT version() AS pg_version, current_database() AS db_name
      `) as Array<{ pg_version?: string; db_name?: string }>;

      const tableRows = (await sql`
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
      `) as Array<{ tablename?: string }>;

      const columnRows = (await sql`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
      `) as Array<{ table_name?: string; column_name?: string }>;

      const enumRows = (await sql`
        SELECT DISTINCT t.typname
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typtype = 'e'
      `) as Array<{ typname?: string }>;

      let appliedMigrationHashes: string[] = [];
      try {
        const migRows = (await sql`
          SELECT hash
          FROM "drizzle"."__drizzle_migrations"
          ORDER BY id ASC
        `) as Array<{ hash?: string }>;
        appliedMigrationHashes = migRows
          .map((row) => row.hash ?? '')
          .filter(Boolean);
      } catch {
        appliedMigrationHashes = [];
      }

      return {
        postgresVersion: infoRows[0]?.pg_version ?? 'PostgreSQL',
        databaseIdentity: infoRows[0]?.db_name ?? 'unknown',
        publicTables: tableRows
          .map((row) => row.tablename ?? '')
          .filter(Boolean),
        publicColumns: columnRows
          .filter((row) => row.table_name && row.column_name)
          .map((row) => ({
            tableName: row.table_name!,
            columnName: row.column_name!,
          })),
        enumTypes: enumRows.map((row) => row.typname ?? '').filter(Boolean),
        appliedMigrationHashes,
      };
    })();

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Database connection probe timeout.'));
      }, timeoutMs);
    });

    try {
      return await Promise.race([queryPromise, timeoutPromise]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  },
};

/**
 * Executes safe, bounded read-only Neon PostgreSQL health & schema compatibility checks.
 * Never returns connection strings, credentials, or raw driver errors.
 */
export class DatabaseHealthService {
  constructor(
    private readonly adapter: NeonProbeQueryAdapter = defaultNeonProbeAdapter,
    private readonly timeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS
  ) {}

  async checkTarget(
    connectionUrl: string,
    targetKind: 'PLATFORM_CONTROL' | 'HOSTEL'
  ): Promise<DatabaseProbeResult> {
    const started = performance.now();

    try {
      const result = await this.adapter.inspectDatabase(
        connectionUrl,
        this.timeoutMs
      );
      const latencyMs = Math.max(1, Math.round(performance.now() - started));

      const expectedTables =
        targetKind === 'PLATFORM_CONTROL'
          ? EXPECTED_CONTROL_TABLES
          : EXPECTED_HOSTEL_TABLES;

      const presentSet = new Set(result.publicTables);
      const missingTables = expectedTables.filter(
        (name) => !presentSet.has(name)
      );

      let missingColumns: string[] = [];
      let missingEnums: string[] = [];
      let pendingMigrations: string[] = [];
      let hasHashMismatch = false;

      if (targetKind === 'HOSTEL' && result.publicTables.length > 0) {
        if (result.publicColumns) {
          const colSet = new Set(
            result.publicColumns.map((c) => `${c.tableName}.${c.columnName}`)
          );
          missingColumns = EXPECTED_HOSTEL_COLUMNS.filter(
            (c) => !colSet.has(`${c.table}.${c.column}`)
          ).map((c) => `${c.table}.${c.column}`);
        }
        if (result.enumTypes) {
          const enumSet = new Set(result.enumTypes);
          missingEnums = EXPECTED_HOSTEL_ENUMS.filter(
            (e) => !enumSet.has(e)
          );
        }
        if (result.appliedMigrationHashes) {
          const expectedMigs = await getHostelMigrationHashes();
          const appliedHashSet = new Set(result.appliedMigrationHashes);
          pendingMigrations = expectedMigs
            .filter((m) => !appliedHashSet.has(m.hash))
            .map((m) => m.tag);
          const expectedHashSet = new Set(expectedMigs.map((m) => m.hash));
          hasHashMismatch = result.appliedMigrationHashes.some(
            (h) => !expectedHashSet.has(h)
          );
        }
      }

      let schemaCompatibility: SchemaCompatibilityStatus = 'COMPATIBLE';
      let status: DatabaseHealthStatus =
        latencyMs > DEGRADED_LATENCY_THRESHOLD_MS ? 'DEGRADED' : 'CONNECTED';

      if (result.publicTables.length === 0) {
        schemaCompatibility = 'NOT_INITIALIZED';
        status = 'SCHEMA_MISMATCH';
      } else if (missingTables.length > 0) {
        schemaCompatibility = 'MISSING_TABLES';
        status = 'SCHEMA_MISMATCH';
      } else if (hasHashMismatch) {
        schemaCompatibility = 'SCHEMA_INCOMPATIBLE';
        status = 'SCHEMA_MISMATCH';
      } else if (pendingMigrations.length > 0) {
        schemaCompatibility = 'PENDING_MIGRATIONS';
        status = 'SCHEMA_MISMATCH';
      } else if (missingColumns.length > 0 || missingEnums.length > 0) {
        schemaCompatibility = 'SCHEMA_INCOMPATIBLE';
        status = 'SCHEMA_MISMATCH';
      }

      return {
        status,
        latencyMs,
        postgresVersion: extractShortPostgresVersion(result.postgresVersion),
        databaseIdentity: result.databaseIdentity,
        schemaCompatibility,
        missingTables,
        missingColumns,
        missingEnums,
        pendingMigrations,
        errorCategory: null,
      };
    } catch (error) {
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      return {
        status: 'DISCONNECTED',
        latencyMs,
        postgresVersion: null,
        databaseIdentity: null,
        schemaCompatibility: 'UNCHECKED',
        missingTables: [],
        errorCategory: classifyDatabaseErrorCategory(error),
      };
    }
  }
}
