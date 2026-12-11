import type {
  DatabaseHealthStatus,
  SchemaCompatibilityStatus,
} from '@worker/modules/databases/health.service';
import type {
  DomainSslStatus,
  DomainStatus,
  DomainVerificationStatus,
  HostelLifecycleStatus,
} from '@worker/types/context';

export const HOSTEL_ONBOARDING_STATUSES = [
  'DRAFT',
  'DATABASE_PENDING',
  'DATABASE_CONNECTED',
  'DOMAIN_PENDING',
  'READY',
  'ACTIVE',
  'SUSPENDED',
] as const;

export type HostelOnboardingStatus =
  (typeof HOSTEL_ONBOARDING_STATUSES)[number];

export type DatabaseDisplayStatus =
  | 'NOT_CONFIGURED'
  | 'DATABASE_DISCONNECTED'
  | 'NOT_INITIALIZED'
  | 'CONNECTED'
  | 'SCHEMA_MISMATCH'
  | 'SCHEMA_COMPATIBLE';

export interface OnboardingDatabaseInput {
  readonly configStatus: 'PROVISIONING' | 'ACTIVE' | 'ROTATING' | 'DISABLED';
  readonly healthStatus: DatabaseHealthStatus;
  readonly schemaCompatibility: SchemaCompatibilityStatus;
}

export interface OnboardingDomainInput {
  readonly hostname: string;
  readonly domainStatus: DomainStatus;
  readonly verificationStatus: DomainVerificationStatus;
  readonly sslStatus: DomainSslStatus;
}

export interface HostelReadinessChecklist {
  readonly databaseConfigured: boolean;
  readonly databaseConnected: boolean;
  readonly schemaCompatible: boolean;
  readonly initialAdminCreated: boolean;
  readonly domainConfigured: boolean;
  readonly domainVerified: boolean;
  readonly readyForAdminBootstrap: boolean;
  readonly readyForActivation: boolean;
  readonly blockers: string[];
}

export function computeDatabaseDisplayStatus(
  database: OnboardingDatabaseInput | null
): DatabaseDisplayStatus {
  if (!database || database.healthStatus === 'UNCONFIGURED') {
    return 'NOT_CONFIGURED';
  }
  if (
    database.configStatus === 'DISABLED' ||
    database.healthStatus === 'DISCONNECTED'
  ) {
    return 'DATABASE_DISCONNECTED';
  }
  if (database.schemaCompatibility === 'NOT_INITIALIZED') {
    return 'NOT_INITIALIZED';
  }
  if (
    database.schemaCompatibility === 'MISSING_TABLES' ||
    database.healthStatus === 'SCHEMA_MISMATCH'
  ) {
    return 'SCHEMA_MISMATCH';
  }
  if (
    (database.healthStatus === 'CONNECTED' ||
      database.healthStatus === 'DEGRADED') &&
    database.schemaCompatibility === 'COMPATIBLE'
  ) {
    return 'SCHEMA_COMPATIBLE';
  }
  if (
    database.healthStatus === 'CONNECTED' ||
    database.healthStatus === 'DEGRADED'
  ) {
    return 'CONNECTED';
  }
  return 'NOT_INITIALIZED';
}

export function computeHostelReadiness(input: {
  database: OnboardingDatabaseInput | null;
  domain: OnboardingDomainInput | null;
  initialAdminCreated: boolean;
}): HostelReadinessChecklist {
  const db = input.database;
  const domain = input.domain;
  const databaseConfigured = db !== null;
  const databaseEnabled = db !== null && db.configStatus !== 'DISABLED';
  const databaseConnected =
    db !== null &&
    databaseEnabled &&
    (db.healthStatus === 'CONNECTED' || db.healthStatus === 'DEGRADED');
  const schemaCompatible =
    db !== null &&
    databaseEnabled &&
    db.schemaCompatibility === 'COMPATIBLE';

  const domainConfigured = domain !== null;
  const domainVerified =
    domain !== null &&
    domain.domainStatus === 'ACTIVE' &&
    domain.verificationStatus === 'VERIFIED';

  const initialAdminCreated =
    databaseConnected && schemaCompatible && input.initialAdminCreated;

  const blockers: string[] = [];

  if (!db) {
    blockers.push('Neon PostgreSQL connection URL has not been registered.');
  } else if (!databaseEnabled) {
    blockers.push('Hostel database configuration is currently disabled.');
  } else {
    if (!databaseConnected) {
      blockers.push(
        `Database connection is not healthy (${db.healthStatus}).`
      );
    }
    if (!schemaCompatible) {
      blockers.push(
        `Hostel database schema is not compatible (${db.schemaCompatibility}).`
      );
    }
  }

  if (!initialAdminCreated) {
    blockers.push('Initial HOSTEL_ADMIN account has not been created.');
  }

  if (!domain) {
    blockers.push('Primary custom domain has not been configured.');
  } else if (domain.domainStatus !== 'ACTIVE') {
    blockers.push('Primary custom domain is currently disabled.');
  } else if (domain.verificationStatus !== 'VERIFIED') {
    blockers.push(
      `Custom domain verification is ${domain.verificationStatus} (must be VERIFIED before activation).`
    );
  }

  const readyForAdminBootstrap = databaseConnected && schemaCompatible;
  const readyForActivation =
    readyForAdminBootstrap && initialAdminCreated && domainVerified;

  return {
    databaseConfigured,
    databaseConnected,
    schemaCompatible,
    initialAdminCreated,
    domainConfigured,
    domainVerified,
    readyForAdminBootstrap,
    readyForActivation,
    blockers,
  };
}

/**
 * Computes the truthful backend onboarding status from persisted lifecycle,
 * database health/schema state, initial admin presence, and domain verification state.
 * Never marks a hostel READY or ACTIVE unless all required prerequisites are met.
 */
export function computeHostelOnboardingStatus(input: {
  hostelStatus: HostelLifecycleStatus;
  database: OnboardingDatabaseInput | null;
  domain: OnboardingDomainInput | null;
  initialAdminCreated: boolean;
}): HostelOnboardingStatus {
  if (input.hostelStatus === 'SUSPENDED') {
    return 'SUSPENDED';
  }
  if (input.hostelStatus === 'ACTIVE') {
    return 'ACTIVE';
  }

  const readiness = computeHostelReadiness({
    database: input.database,
    domain: input.domain,
    initialAdminCreated: input.initialAdminCreated,
  });

  if (!input.database && !input.domain) {
    return 'DRAFT';
  }
  if (!readiness.readyForAdminBootstrap) {
    return 'DATABASE_PENDING';
  }
  if (!input.domain) {
    return 'DATABASE_CONNECTED';
  }
  if (!readiness.domainVerified) {
    return 'DOMAIN_PENDING';
  }
  if (!readiness.initialAdminCreated) {
    return 'DATABASE_CONNECTED';
  }
  return 'READY';
}
