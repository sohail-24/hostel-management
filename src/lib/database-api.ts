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
  | 'NOT_INITIALIZED'
  | 'MISSING_TABLES'
  | 'UNCHECKED';

export interface PlatformDatabaseSummary {
  readonly role: 'Platform Control';
  readonly provider: 'Neon PostgreSQL';
  readonly projectName: 'hostel-platform-control';
  readonly databaseName: string;
  readonly endpointHost: string;
  readonly regionLabel: string | null;
  readonly status: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastCheckedAt: string;
  readonly lastSuccessfulCheckAt: string | null;
  readonly errorCategory: string | null;
}

export interface HostelDatabaseSummary {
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
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly postgresVersion: string | null;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
  readonly lastLatencyMs: number | null;
  readonly lastSuccessfulCheckAt: string | null;
  readonly lastFailedCheckAt: string | null;
  readonly lastErrorCategory: string | null;
  readonly keyVersion: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface InfrastructureOverviewMetrics {
  readonly totalRegisteredHostels: number;
  readonly connectedDatabases: number;
  readonly disconnectedDatabases: number;
  readonly unconfiguredOrDisabledDatabases: number;
  readonly averageResponseMs: number | null;
}

export interface DatabaseActivityItem {
  readonly id: string;
  readonly actorPlatformUserId: string | null;
  readonly hostelId: string | null;
  readonly action: string;
  readonly targetEntity: string;
  readonly targetEntityId: string | null;
  readonly metadata: Record<string, unknown> | null;
  readonly createdAt: string;
}

export interface HealthCheckHistoryItem {
  readonly id: string;
  readonly targetKind: 'PLATFORM_CONTROL' | 'HOSTEL';
  readonly hostelId: string | null;
  readonly status: DatabaseHealthStatus;
  readonly latencyMs: number | null;
  readonly postgresVersion: string | null;
  readonly databaseIdentity: string | null;
  readonly schemaStatus: string | null;
  readonly errorCategory: string | null;
  readonly checkedAt: string;
}

export interface CombinedDatabaseOverview {
  readonly metrics: InfrastructureOverviewMetrics;
  readonly platformDatabase: PlatformDatabaseSummary;
  readonly hostels: HostelDatabaseSummary[];
  readonly recentActivity: DatabaseActivityItem[];
  readonly secretEncryptionConfigured: boolean;
}

export class DatabaseApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 500, code = 'DATABASE_API_ERROR') {
    super(message);
    this.name = 'DatabaseApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: 'include',
    });
  } catch {
    throw new DatabaseApiError(
      'Unable to reach the Cloudflare Worker API. Check that the backend is running.',
      503,
      'BACKEND_UNAVAILABLE'
    );
  }

  if (!res.ok) {
    try {
      const payload = (await res.json()) as {
        error?: { code?: string; message?: string };
      };
      throw new DatabaseApiError(
        payload.error?.message ?? 'Database management request failed.',
        res.status,
        payload.error?.code ?? 'DATABASE_API_ERROR'
      );
    } catch (error) {
      if (error instanceof DatabaseApiError) throw error;
      throw new DatabaseApiError(
        'Database management request failed.',
        res.status || 500
      );
    }
  }

  return (await res.json()) as T;
}

export function fetchDatabaseOverview(params: {
  search?: string;
  status?: string;
}): Promise<CombinedDatabaseOverview> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status && params.status !== 'ALL') {
    query.set('status', params.status);
  }
  const qs = query.toString();
  return requestJson<CombinedDatabaseOverview>(
    `/api/platform/databases/overview${qs ? `?${qs}` : ''}`
  );
}

export function testPlatformDatabaseConnection(
  csrfToken: string
): Promise<{ platformDatabase: PlatformDatabaseSummary }> {
  return requestJson('/api/platform/databases/platform/test', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}

export function fetchPlatformDatabaseHistory(): Promise<{
  checks: HealthCheckHistoryItem[];
  auditLogs: DatabaseActivityItem[];
}> {
  return requestJson('/api/platform/databases/platform/history');
}

export function registerHostelDatabase(
  csrfToken: string,
  input: {
    hostelName: string;
    hostelSlug: string;
    connectionUrl: string;
    description?: string;
    activateIfCompatible: boolean;
  }
): Promise<{
  hostel: HostelDatabaseSummary;
  missingTables: string[];
  activated: boolean;
}> {
  return requestJson('/api/platform/databases/hostels', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(input),
  });
}

export function fetchHostelDatabaseDetails(hostelId: string): Promise<{
  hostel: HostelDatabaseSummary;
  healthHistory: HealthCheckHistoryItem[];
  auditLogs: DatabaseActivityItem[];
}> {
  return requestJson(`/api/platform/databases/hostels/${hostelId}`);
}

export function testHostelDatabaseConnection(
  csrfToken: string,
  hostelId: string
): Promise<{
  hostel: HostelDatabaseSummary;
  missingTables: string[];
}> {
  return requestJson(`/api/platform/databases/hostels/${hostelId}/test`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}

export function updateHostelDatabaseConfig(
  csrfToken: string,
  hostelId: string,
  input: {
    hostelName?: string;
    description?: string | null;
    connectionUrl?: string;
  }
): Promise<{
  hostel: HostelDatabaseSummary;
  missingTables: string[];
}> {
  return requestJson(`/api/platform/databases/hostels/${hostelId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(input),
  });
}

export function disableHostelDatabase(
  csrfToken: string,
  hostelId: string
): Promise<{ hostel: HostelDatabaseSummary }> {
  return requestJson(`/api/platform/databases/hostels/${hostelId}/disable`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ confirm: true }),
  });
}

export function enableHostelDatabase(
  csrfToken: string,
  hostelId: string
): Promise<{ hostel: HostelDatabaseSummary }> {
  return requestJson(`/api/platform/databases/hostels/${hostelId}/enable`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}
