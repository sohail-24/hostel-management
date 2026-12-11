export type HostelLifecycleStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'ARCHIVED';

export type DomainVerificationStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'REVOKED';

export type DomainSslStatus = 'PENDING' | 'ACTIVE' | 'ERROR';

export type DomainStatus = 'ACTIVE' | 'DISABLED';

export type DbDriverMode = 'NEON_HTTP' | 'NEON_WEBSOCKET';

export type DbConfigStatus =
  | 'PROVISIONING'
  | 'ACTIVE'
  | 'ROTATING'
  | 'DISABLED';

export type RequestPlane = 'CONTROL_PLANE' | 'TENANT_PLANE';

export type TenantResolutionMode = 'DOMAIN' | 'DEV_SLUG';

export interface DatabaseConfigurationReference {
  readonly id: string;
  readonly neonProjectId: string;
  readonly neonBranchId: string | null;
  readonly databaseName: string;
  readonly secretReference: string;
  readonly encryptedEnvelope?: string | null;
  readonly keyVersion: string | null;
  readonly driverMode: DbDriverMode;
  readonly status: DbConfigStatus;
}

/**
 * Immutable server-resolved tenant identity attached to Hono request context.
 * Never populated from client headers, query params, or JSON bodies.
 */
export interface TenantContext {
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly displayName: string;
  readonly canonicalDomain: string;
  readonly originHost?: string;
  readonly resolutionMode?: TenantResolutionMode;
  readonly tenantStatus: HostelLifecycleStatus;
  readonly r2StoragePrefix: string;
  readonly databaseConfigurationReference: DatabaseConfigurationReference;
  readonly resolvedAt: string;
}

export interface PlatformContext {
  readonly requestPlane: 'CONTROL_PLANE';
  readonly canonicalHost: string;
}

export interface AuthenticatedPlatformSession {
  readonly sessionId: string;
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: 'SUPER_MASTER';
  readonly issuedHost: string;
  readonly csrfTokenHash: string;
  readonly expiresAt: string;
}

export interface AuthenticatedTenantSession {
  readonly sessionId: string;
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: 'HOSTEL_ADMIN' | 'STUDENT';
  readonly tenantId: string;
  readonly boundDomain: string;
  readonly studentCode?: string;
  readonly mustResetPassword?: boolean;
  readonly csrfTokenHash: string;
  readonly expiresAt: string;
}

export interface WorkerEnv {
  readonly APP_ENV?: string;
  readonly ENABLE_DEV_TENANT_PATH_ROUTING?: string;
  readonly PLATFORM_CONTROL_HOSTS?: string;
  readonly SECRET_PROVIDER_MODE?: string;
  readonly NEON_DRIVER_MODE?: string;
  readonly CONTROL_DB_SECRET_REF?: string;
  /** Local development secret populated via `worker/.dev.vars` ONLY. Never expose to frontend. */
  readonly CONTROL_DATABASE_URL?: string;
  /** Super Master initial bootstrap credentials (local/bootstrap ONLY; never used as login bypass). */
  readonly SUPER_MASTER_EMAIL?: string;
  readonly SUPER_MASTER_PASSWORD?: string;
  /** Optional 256-bit base64 Master KEK for AES-256-GCM envelope encryption (never committed). */
  readonly SECRET_MASTER_KEK_B64?: string;
  readonly SECRET_KEY_VERSION?: string;
  /** Centralized Cloudflare R2 bucket binding (`HOSTEL_STORAGE`). */
  readonly HOSTEL_STORAGE?: R2Bucket;
}

export interface AppVariables {
  requestId: string;
  requestPlane: RequestPlane;
  tenantContext?: TenantContext;
  platformContext?: PlatformContext;
  platformSession?: AuthenticatedPlatformSession;
  tenantSession?: AuthenticatedTenantSession;
}

export interface AppEnv {
  Bindings: WorkerEnv;
  Variables: AppVariables;
}
