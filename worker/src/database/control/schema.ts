import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * PLATFORM CONTROL DATABASE SCHEMA (Neon Control Project ONLY)
 * -------------------------------------------------------------------------
 * Strict Boundary Rule:
 * - Stores control-plane registry, domain mappings, secret references,
 *   integration references, subscription metadata, and platform audit logs.
 * - NEVER store hostel student PII, rooms, attendance, fees, or operational
 *   records in this database.
 * - NEVER combine this schema with `database/hostel/schema.ts`.
 */

export const platformUserRoleEnum = pgEnum('platform_user_role', [
  'SUPER_MASTER',
]);

export const platformUserStatusEnum = pgEnum('platform_user_status', [
  'INVITED',
  'ACTIVE',
  'SUSPENDED',
]);

export const hostelStatusEnum = pgEnum('hostel_status', [
  'PENDING',
  'ACTIVE',
  'SUSPENDED',
  'ARCHIVED',
]);

export const hostelOnboardingStatusEnum = pgEnum('hostel_onboarding_status', [
  'DRAFT',
  'DATABASE_PENDING',
  'DATABASE_CONNECTED',
  'DOMAIN_PENDING',
  'READY',
  'ACTIVE',
  'SUSPENDED',
]);

export const domainVerificationStatusEnum = pgEnum(
  'domain_verification_status',
  ['PENDING', 'VERIFIED', 'FAILED', 'REVOKED']
);

export const domainSslStatusEnum = pgEnum('domain_ssl_status', [
  'PENDING',
  'ACTIVE',
  'ERROR',
]);

export const domainStatusEnum = pgEnum('domain_status', [
  'ACTIVE',
  'DISABLED',
]);

export const dbDriverModeEnum = pgEnum('db_driver_mode', [
  'NEON_HTTP',
  'NEON_WEBSOCKET',
]);

export const dbConfigStatusEnum = pgEnum('db_config_status', [
  'PROVISIONING',
  'ACTIVE',
  'ROTATING',
  'DISABLED',
]);

export const databaseHealthStatusEnum = pgEnum('database_health_status', [
  'UNCONFIGURED',
  'CONNECTING',
  'CONNECTED',
  'DEGRADED',
  'DISCONNECTED',
  'DISABLED',
  'SCHEMA_MISMATCH',
]);

export const databaseTargetKindEnum = pgEnum('database_target_kind', [
  'PLATFORM_CONTROL',
  'HOSTEL',
]);

export const integrationScopeEnum = pgEnum('integration_scope', [
  'GLOBAL',
  'HOSTEL',
]);

export const integrationProviderEnum = pgEnum('integration_provider', [
  'RAZORPAY_STUDENT_FEES',
  'RAZORPAY_PLATFORM_BILLING',
  'RESEND',
  'GOOGLE_OAUTH',
  'WHATSAPP_BUSINESS',
  'CLOUDFLARE_R2',
  'GEMINI_AI',
]);

export const integrationStatusEnum = pgEnum('integration_status', [
  'PENDING',
  'ACTIVE',
  'DISABLED',
]);

export const billingCycleEnum = pgEnum('billing_cycle', [
  'MONTHLY',
  'ANNUAL',
]);

export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'GRACE_PERIOD',
  'SUSPENDED',
  'CANCELLED',
]);

export const auditActorTypeEnum = pgEnum('audit_actor_type', [
  'SUPER_MASTER',
  'SYSTEM',
  'WEBHOOK',
]);

export const subscriptionDurationUnitEnum = pgEnum(
  'subscription_duration_unit',
  ['DAYS', 'MONTHS', 'YEARS', 'CUSTOM']
);

export const subscriptionPlanLifecycleEnum = pgEnum(
  'subscription_plan_lifecycle',
  ['ACTIVE', 'INACTIVE', 'ARCHIVED']
);

export const subscriptionRestrictionModeEnum = pgEnum(
  'subscription_restriction_mode',
  ['NONE', 'GRACE_LOCK_NEW_CAPACITY', 'RESTRICTED', 'SUSPENDED']
);

export const subscriptionRequestTypeEnum = pgEnum(
  'subscription_request_type',
  ['INITIAL', 'UPGRADE', 'DOWNGRADE', 'RENEWAL']
);

export const subscriptionRequestStatusEnum = pgEnum(
  'subscription_request_status',
  [
    'PENDING',
    'APPROVED',
    'REJECTED',
    'PAYMENT_PENDING',
    'PAYMENT_VERIFIED',
    'ACTIVATED',
    'CANCELLED',
  ]
);

export const subscriptionPaymentStatusEnum = pgEnum(
  'subscription_payment_status',
  ['PENDING', 'VERIFIED', 'FAILED', 'REFUNDED']
);

export const subscriptionPaymentVerificationSourceEnum = pgEnum(
  'subscription_payment_verification_source',
  ['RAZORPAY_WEBHOOK', 'SUPER_MASTER_MANUAL']
);

export const subscriptionRenewalActionEnum = pgEnum(
  'subscription_renewal_action',
  [
    'ASSIGNED',
    'ACTIVATED',
    'RENEWED',
    'UPGRADED',
    'DOWNGRADED',
    'VERSION_MIGRATED',
    'EXPIRED',
    'GRACE_ENTERED',
    'RESTRICTED',
    'SUSPENDED',
    'RESTORED',
    'CANCELLED',
  ]
);

export const subscriptionAuditActorTypeEnum = pgEnum(
  'subscription_audit_actor_type',
  ['SUPER_MASTER', 'HOSTEL_ADMIN', 'WEBHOOK', 'SYSTEM']
);

export interface HostelBrandingMetadata {
  primaryColor?: string;
  secondaryColor?: string;
  logoUrl?: string;
  logoObjectKey?: string;
  supportEmail?: string;
}

/**
 * 1. platform_users
 * Exclusive platform-owner (Super Master) accounts for Control Plane access.
 */
export const platformUsers = pgTable(
  'platform_users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 320 }).notNull(),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    role: platformUserRoleEnum('role').notNull().default('SUPER_MASTER'),
    passwordHash: text('password_hash'),
    status: platformUserStatusEnum('status').notNull().default('INVITED'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('platform_users_email_uq').on(table.email),
    uniqueIndex('platform_users_single_super_master_uq')
      .on(table.role)
      .where(sql`${table.role} = 'SUPER_MASTER'`),
    index('platform_users_status_idx').on(table.status),
  ]
);

/**
 * 2. hostels
 * Canonical SaaS tenant registry. Each row maps to one independent Neon project.
 */
export const hostels = pgTable(
  'hostels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 64 }).notNull(),
    displayName: varchar('display_name', { length: 180 }).notNull(),
    legalName: varchar('legal_name', { length: 240 }),
    description: text('description'),
    contactEmail: varchar('contact_email', { length: 320 }),
    contactPhone: varchar('contact_phone', { length: 40 }),
    address: text('address'),
    status: hostelStatusEnum('status').notNull().default('PENDING'),
    onboardingStatus: hostelOnboardingStatusEnum('onboarding_status')
      .notNull()
      .default('DRAFT'),
    neonProjectRef: varchar('neon_project_ref', { length: 128 }),
    r2StoragePrefix: varchar('r2_storage_prefix', { length: 128 }).notNull(),
    r2QuotaBytes: bigint('r2_quota_bytes', { mode: 'number' })
      .notNull()
      .default(1073741824),
    r2UsedBytes: bigint('r2_used_bytes', { mode: 'number' })
      .notNull()
      .default(0),
    brandingConfig: jsonb('branding_config').$type<HostelBrandingMetadata>(),
    initialAdminCreated: boolean('initial_admin_created')
      .notNull()
      .default(false),
    initialAdminCreatedAt: timestamp('initial_admin_created_at', {
      withTimezone: true,
    }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    createdByPlatformUserId: uuid('created_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostels_slug_uq').on(table.slug),
    uniqueIndex('hostels_neon_project_ref_uq').on(table.neonProjectRef),
    uniqueIndex('hostels_r2_prefix_uq').on(table.r2StoragePrefix),
    index('hostels_status_idx').on(table.status),
    index('hostels_onboarding_status_idx').on(table.onboardingStatus),
    check('hostels_r2_quota_positive_chk', sql`${table.r2QuotaBytes} > 0`),
    check('hostels_r2_used_nonneg_chk', sql`${table.r2UsedBytes} >= 0`),
    check(
      'hostels_r2_used_within_quota_chk',
      sql`${table.r2UsedBytes} <= ${table.r2QuotaBytes}`
    ),
  ]
);

/**
 * 3. hostel_domains
 * Authoritative custom-domain registry (e.g., www.hostela.com -> Hostel A).
 * Only verified and active domains may resolve to a tenant context.
 */
export const hostelDomains = pgTable(
  'hostel_domains',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    hostname: varchar('hostname', { length: 253 }).notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    verificationStatus: domainVerificationStatusEnum('verification_status')
      .notNull()
      .default('PENDING'),
    verificationToken: varchar('verification_token', { length: 128 }),
    sslStatus: domainSslStatusEnum('ssl_status').notNull().default('PENDING'),
    status: domainStatusEnum('status').notNull().default('ACTIVE'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_domains_hostname_uq').on(table.hostname),
    uniqueIndex('hostel_domains_primary_uq')
      .on(table.hostelId)
      .where(sql`${table.isPrimary} = true`),
    index('hostel_domains_hostel_id_idx').on(table.hostelId),
    index('hostel_domains_resolution_idx').on(
      table.hostname,
      table.status,
      table.verificationStatus
    ),
  ]
);

/**
 * 4. database_configurations
 * Stores Neon project metadata and opaque secret references (NEVER plaintext URLs).
 */
export const databaseConfigurations = pgTable(
  'database_configurations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    neonProjectId: varchar('neon_project_id', { length: 128 }).notNull(),
    neonBranchId: varchar('neon_branch_id', { length: 128 }),
    databaseName: varchar('database_name', { length: 128 }).notNull(),
    secretReference: varchar('secret_reference', { length: 255 }).notNull(),
    encryptedEnvelope: text('encrypted_envelope'),
    keyVersion: varchar('key_version', { length: 64 }),
    driverMode: dbDriverModeEnum('driver_mode').notNull().default('NEON_HTTP'),
    schemaVersion: varchar('schema_version', { length: 64 }),
    endpointHost: varchar('endpoint_host', { length: 253 }),
    regionLabel: varchar('region_label', { length: 64 }),
    healthStatus: databaseHealthStatusEnum('health_status')
      .notNull()
      .default('UNCONFIGURED'),
    postgresVersion: varchar('postgres_version', { length: 120 }),
    schemaCompatibility: varchar('schema_compatibility', { length: 64 })
      .notNull()
      .default('UNCHECKED'),
    lastLatencyMs: integer('last_latency_ms'),
    lastSuccessfulCheckAt: timestamp('last_successful_check_at', {
      withTimezone: true,
    }),
    lastFailedCheckAt: timestamp('last_failed_check_at', {
      withTimezone: true,
    }),
    lastErrorCategory: varchar('last_error_category', { length: 64 }),
    status: dbConfigStatusEnum('status').notNull().default('PROVISIONING'),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('database_configurations_hostel_uq').on(table.hostelId),
    uniqueIndex('database_configurations_secret_ref_uq').on(
      table.secretReference
    ),
    index('database_configurations_status_idx').on(table.status),
  ]
);

/**
 * 5. integration_configurations
 * References global (Google OAuth, WhatsApp, R2) and per-hostel (Razorpay, Resend)
 * integration configs using opaque secret references rather than plaintext keys.
 */
export const integrationConfigurations = pgTable(
  'integration_configurations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scope: integrationScopeEnum('scope').notNull(),
    hostelId: uuid('hostel_id').references(() => hostels.id, {
      onDelete: 'cascade',
    }),
    provider: integrationProviderEnum('provider').notNull(),
    secretReference: varchar('secret_reference', { length: 255 }).notNull(),
    encryptedEnvelope: text('encrypted_envelope'),
    keyVersion: varchar('key_version', { length: 64 }),
    publicMetadata: jsonb('public_metadata').$type<Record<string, unknown>>(),
    status: integrationStatusEnum('status').notNull().default('PENDING'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('integration_configs_secret_ref_uq').on(table.secretReference),
    index('integration_configs_hostel_provider_idx').on(
      table.hostelId,
      table.provider
    ),
    uniqueIndex('integration_configs_hostel_provider_uq')
      .on(table.hostelId, table.provider)
      .where(sql`${table.scope} = 'HOSTEL'`),
    uniqueIndex('integration_configs_global_provider_uq')
      .on(table.provider)
      .where(sql`${table.scope} = 'GLOBAL'`),
    check(
      'integration_configs_scope_hostel_chk',
      sql`(${table.scope} = 'GLOBAL' AND ${table.hostelId} IS NULL) OR (${table.scope} = 'HOSTEL' AND ${table.hostelId} IS NOT NULL)`
    ),
  ]
);

/**
 * 6. subscription_plans
 * SaaS subscription plan catalog controlled by Super Master (logically separate from student fees).
 */
export const subscriptionPlans = pgTable(
  'subscription_plans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    subtitle: varchar('subtitle', { length: 180 }),
    description: text('description'),
    recommendedLabel: varchar('recommended_label', { length: 48 }),
    isRecommended: boolean('is_recommended').notNull().default(false),
    billingCycle: billingCycleEnum('billing_cycle')
      .notNull()
      .default('MONTHLY'),
    durationValue: integer('duration_value').notNull().default(1),
    durationUnit: subscriptionDurationUnitEnum('duration_unit')
      .notNull()
      .default('MONTHS'),
    pricePaise: integer('price_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    maxBuildings: integer('max_buildings').notNull().default(1),
    maxStudents: integer('max_students'),
    defaultGracePeriodDays: integer('default_grace_period_days')
      .notNull()
      .default(7),
    customStartPolicy: varchar('custom_start_policy', { length: 32 })
      .notNull()
      .default('IMMEDIATE'),
    renewalPolicy: varchar('renewal_policy', { length: 32 })
      .notNull()
      .default('AUTO_REMINDER'),
    upgradeEligible: boolean('upgrade_eligible').notNull().default(true),
    downgradeEligible: boolean('downgrade_eligible').notNull().default(true),
    acceptNewSubscriptions: boolean('accept_new_subscriptions')
      .notNull()
      .default(true),
    acceptUpgradeRequests: boolean('accept_upgrade_requests')
      .notNull()
      .default(true),
    storageQuotaBytes: bigint('storage_quota_bytes', { mode: 'number' }).notNull(),
    displayOrder: integer('display_order').notNull().default(100),
    lifecycleStatus: subscriptionPlanLifecycleEnum('lifecycle_status')
      .notNull()
      .default('ACTIVE'),
    currentVersionNumber: integer('current_version_number').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    createdByPlatformUserId: uuid('created_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('subscription_plans_code_uq').on(table.code),
    check('subscription_plans_price_nonneg_chk', sql`${table.pricePaise} >= 0`),
    check(
      'subscription_plans_storage_pos_chk',
      sql`${table.storageQuotaBytes} > 0`
    ),
    check(
      'subscription_plans_max_buildings_pos_chk',
      sql`${table.maxBuildings} > 0`
    ),
    check(
      'subscription_plans_grace_nonneg_chk',
      sql`${table.defaultGracePeriodDays} >= 0`
    ),
  ]
);

/**
 * 6b. subscription_plan_versions
 * Immutable versioned snapshots so plan edits never silently mutate existing hostel subscribers.
 */
export const subscriptionPlanVersions = pgTable(
  'subscription_plan_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    subtitle: varchar('subtitle', { length: 180 }),
    description: text('description'),
    recommendedLabel: varchar('recommended_label', { length: 48 }),
    pricePaise: integer('price_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    durationValue: integer('duration_value').notNull().default(1),
    durationUnit: subscriptionDurationUnitEnum('duration_unit')
      .notNull()
      .default('MONTHS'),
    maxBuildings: integer('max_buildings').notNull(),
    maxStudents: integer('max_students').notNull(),
    storageQuotaBytes: bigint('storage_quota_bytes', { mode: 'number' }).notNull(),
    gracePeriodDays: integer('grace_period_days').notNull().default(7),
    featureEntitlementsJson: jsonb('feature_entitlements_json')
      .$type<Record<string, boolean>>()
      .notNull(),
    featureLevelsJson: jsonb('feature_levels_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    policyConfigJson: jsonb('policy_config_json').$type<Record<string, unknown>>(),
    isPublished: boolean('is_published').notNull().default(true),
    createdByPlatformUserId: uuid('created_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('subscription_plan_versions_plan_ver_uq').on(
      table.planId,
      table.versionNumber
    ),
    index('subscription_plan_versions_plan_idx').on(table.planId),
    check(
      'subscription_plan_versions_price_nonneg_chk',
      sql`${table.pricePaise} >= 0`
    ),
    check(
      'subscription_plan_versions_max_buildings_pos_chk',
      sql`${table.maxBuildings} > 0`
    ),
    check(
      'subscription_plan_versions_max_students_nonneg_chk',
      sql`${table.maxStudents} >= 0`
    ),
  ]
);

/**
 * 6c. subscription_plan_entitlements
 * Normalized feature entitlement flags per immutable plan version.
 */
export const subscriptionPlanEntitlements = pgTable(
  'subscription_plan_entitlements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    planVersionId: uuid('plan_version_id')
      .notNull()
      .references(() => subscriptionPlanVersions.id, { onDelete: 'cascade' }),
    featureKey: varchar('feature_key', { length: 80 }).notNull(),
    enabled: boolean('enabled').notNull().default(false),
    featureLevel: varchar('feature_level', { length: 32 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('subscription_plan_entitlements_ver_feature_uq').on(
      table.planVersionId,
      table.featureKey
    ),
    index('subscription_plan_entitlements_feature_idx').on(table.featureKey),
  ]
);

/**
 * 7. hostel_subscriptions
 * Tracks B2B platform subscription state and snapped entitlements for each hostel tenant.
 */
export const hostelSubscriptions = pgTable(
  'hostel_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    planVersionId: uuid('plan_version_id').references(
      () => subscriptionPlanVersions.id,
      { onDelete: 'restrict' }
    ),
    planVersionNumber: integer('plan_version_number').notNull().default(1),
    status: subscriptionStatusEnum('status').notNull().default('TRIALING'),
    restrictionMode: subscriptionRestrictionModeEnum('restriction_mode')
      .notNull()
      .default('NONE'),
    agreedPricePaise: integer('agreed_price_paise').notNull().default(0),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    customDurationValue: integer('custom_duration_value'),
    customDurationUnit: subscriptionDurationUnitEnum('custom_duration_unit'),
    gracePeriodDays: integer('grace_period_days').notNull().default(7),
    maxBuildingsSnapshot: integer('max_buildings_snapshot').notNull().default(1),
    maxStudentsSnapshot: integer('max_students_snapshot').notNull().default(30),
    featureEntitlementsSnapshot: jsonb('feature_entitlements_snapshot').$type<
      Record<string, boolean>
    >(),
    featureLevelsSnapshot: jsonb('feature_levels_snapshot').$type<
      Record<string, string>
    >(),
    billingProvider: varchar('billing_provider', { length: 64 })
      .notNull()
      .default('RAZORPAY_PLATFORM_BILLING'),
    externalSubscriptionRef: varchar('external_subscription_ref', {
      length: 180,
    }),
    currentPeriodStart: timestamp('current_period_start', {
      withTimezone: true,
    }).notNull(),
    currentPeriodEnd: timestamp('current_period_end', {
      withTimezone: true,
    }).notNull(),
    graceUntil: timestamp('grace_until', { withTimezone: true }),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    activatedByPlatformUserId: uuid('activated_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    renewalCount: integer('renewal_count').notNull().default(0),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('hostel_subscriptions_hostel_id_idx').on(table.hostelId),
    index('hostel_subscriptions_status_idx').on(table.status),
    index('hostel_subscriptions_period_end_idx').on(table.currentPeriodEnd),
    uniqueIndex('hostel_subscriptions_active_uq')
      .on(table.hostelId)
      .where(
        sql`${table.status} IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD')`
      ),
  ]
);

/**
 * 7b. subscription_requests
 * Tracks Hostel Admin upgrade/plan-change requests and Super Master review/payment/activation lifecycle.
 */
export const subscriptionRequests = pgTable(
  'subscription_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    currentSubscriptionId: uuid('current_subscription_id').references(
      () => hostelSubscriptions.id,
      { onDelete: 'set null' }
    ),
    requestedPlanId: uuid('requested_plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    requestedPlanVersionId: uuid('requested_plan_version_id')
      .notNull()
      .references(() => subscriptionPlanVersions.id, { onDelete: 'restrict' }),
    requestedPlanCode: varchar('requested_plan_code', { length: 64 }).notNull(),
    requestedPlanName: varchar('requested_plan_name', { length: 120 }).notNull(),
    requestedVersionNumber: integer('requested_version_number').notNull(),
    requestedByHostelUserId: uuid('requested_by_hostel_user_id'),
    requestedByEmail: varchar('requested_by_email', { length: 320 }).notNull(),
    requestType: subscriptionRequestTypeEnum('request_type')
      .notNull()
      .default('UPGRADE'),
    status: subscriptionRequestStatusEnum('status')
      .notNull()
      .default('PENDING'),
    proposedPricePaise: integer('proposed_price_paise').notNull(),
    confirmedPricePaise: integer('confirmed_price_paise'),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    durationValue: integer('duration_value').notNull().default(1),
    durationUnit: subscriptionDurationUnitEnum('duration_unit')
      .notNull()
      .default('MONTHS'),
    customStartDate: timestamp('custom_start_date', { withTimezone: true }),
    customEndDate: timestamp('custom_end_date', { withTimezone: true }),
    requestNotes: text('request_notes'),
    reviewedByPlatformUserId: uuid('reviewed_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    rejectionReason: text('rejection_reason'),
    paymentVerifiedAt: timestamp('payment_verified_at', { withTimezone: true }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('subscription_requests_hostel_status_idx').on(
      table.hostelId,
      table.status
    ),
    index('subscription_requests_status_created_idx').on(
      table.status,
      table.createdAt
    ),
    uniqueIndex('subscription_requests_idempotency_uq')
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
  ]
);

/**
 * 7c. subscription_payments
 * B2B platform SaaS subscription payments (strictly separate from tenant student_payments).
 */
export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id').references(
      () => hostelSubscriptions.id,
      { onDelete: 'set null' }
    ),
    requestId: uuid('request_id').references(() => subscriptionRequests.id, {
      onDelete: 'set null',
    }),
    paymentReference: varchar('payment_reference', { length: 140 }).notNull(),
    gatewayOrderId: varchar('gateway_order_id', { length: 140 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 140 }),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    status: subscriptionPaymentStatusEnum('status')
      .notNull()
      .default('PENDING'),
    verificationSource: subscriptionPaymentVerificationSourceEnum(
      'verification_source'
    ),
    verifiedByPlatformUserId: uuid('verified_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    verifiedByReason: text('verified_by_reason'),
    webhookEventId: varchar('webhook_event_id', { length: 160 }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('subscription_payments_hostel_created_idx').on(
      table.hostelId,
      table.createdAt
    ),
    index('subscription_payments_status_idx').on(table.status),
    uniqueIndex('subscription_payments_gateway_pay_uq')
      .on(table.gatewayPaymentId)
      .where(sql`${table.gatewayPaymentId} IS NOT NULL`),
    uniqueIndex('subscription_payments_idempotency_uq')
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      'subscription_payments_amount_pos_chk',
      sql`${table.amountPaise} > 0`
    ),
  ]
);

/**
 * 7d. subscription_payment_webhooks
 * Replay deduplication store for platform subscription payment webhooks.
 */
export const subscriptionPaymentWebhooks = pgTable(
  'subscription_payment_webhooks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: varchar('provider', { length: 64 })
      .notNull()
      .default('RAZORPAY_PLATFORM_BILLING'),
    eventId: varchar('event_id', { length: 160 }).notNull(),
    eventType: varchar('event_type', { length: 80 }).notNull(),
    signatureVerified: boolean('signature_verified').notNull(),
    payloadSha256: varchar('payload_sha256', { length: 64 }).notNull(),
    resultStatus: varchar('result_status', { length: 64 }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('subscription_payment_webhooks_prov_evt_uq').on(
      table.provider,
      table.eventId
    ),
  ]
);

/**
 * 7e. subscription_renewals
 * Immutable ledger of every subscription assignment, renewal, upgrade, downgrade, expiry, and restoration.
 */
export const subscriptionRenewals = pgTable(
  'subscription_renewals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => hostelSubscriptions.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').references(() => subscriptionRequests.id, {
      onDelete: 'set null',
    }),
    paymentId: uuid('payment_id').references(() => subscriptionPayments.id, {
      onDelete: 'set null',
    }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    planVersionId: uuid('plan_version_id')
      .notNull()
      .references(() => subscriptionPlanVersions.id, { onDelete: 'restrict' }),
    planCode: varchar('plan_code', { length: 64 }).notNull(),
    planVersionNumber: integer('plan_version_number').notNull(),
    actionType: subscriptionRenewalActionEnum('action_type').notNull(),
    agreedPricePaise: integer('agreed_price_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    graceUntil: timestamp('grace_until', { withTimezone: true }),
    maxBuildingsSnapshot: integer('max_buildings_snapshot').notNull(),
    maxStudentsSnapshot: integer('max_students_snapshot').notNull(),
    actorPlatformUserId: uuid('actor_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('subscription_renewals_hostel_created_idx').on(
      table.hostelId,
      table.createdAt
    ),
    index('subscription_renewals_sub_created_idx').on(
      table.subscriptionId,
      table.createdAt
    ),
  ]
);

/**
 * 7f. subscription_audit_logs
 * Immutable compliance & commercial audit log for every plan, subscription, request, payment, and expiry event.
 */
export const subscriptionAuditLogs = pgTable(
  'subscription_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelId: uuid('hostel_id').references(() => hostels.id, {
      onDelete: 'set null',
    }),
    subscriptionId: uuid('subscription_id').references(
      () => hostelSubscriptions.id,
      { onDelete: 'set null' }
    ),
    requestId: uuid('request_id').references(() => subscriptionRequests.id, {
      onDelete: 'set null',
    }),
    paymentId: uuid('payment_id').references(() => subscriptionPayments.id, {
      onDelete: 'set null',
    }),
    actorPlatformUserId: uuid('actor_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    actorHostelUserId: uuid('actor_hostel_user_id'),
    actorType: subscriptionAuditActorTypeEnum('actor_type').notNull(),
    action: varchar('action', { length: 120 }).notNull(),
    previousStateJson: jsonb('previous_state_json').$type<
      Record<string, unknown>
    >(),
    newStateJson: jsonb('new_state_json').$type<Record<string, unknown>>(),
    reason: text('reason'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('subscription_audit_logs_hostel_created_idx').on(
      table.hostelId,
      table.createdAt
    ),
    index('subscription_audit_logs_action_created_idx').on(
      table.action,
      table.createdAt
    ),
  ]
);

/**
 * 8. platform_audit_logs
 * Append-only security & administrative audit log for Control Plane actions.
 */
export const platformAuditLogs = pgTable(
  'platform_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorPlatformUserId: uuid('actor_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    actorType: auditActorTypeEnum('actor_type').notNull(),
    hostelId: uuid('hostel_id').references(() => hostels.id, {
      onDelete: 'set null',
    }),
    action: varchar('action', { length: 120 }).notNull(),
    targetEntity: varchar('target_entity', { length: 80 }).notNull(),
    targetEntityId: varchar('target_entity_id', { length: 128 }),
    requestId: varchar('request_id', { length: 64 }),
    sourceIp: varchar('source_ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 512 }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('platform_audit_logs_hostel_created_idx').on(
      table.hostelId,
      table.createdAt
    ),
    index('platform_audit_logs_action_created_idx').on(
      table.action,
      table.createdAt
    ),
    index('platform_audit_logs_actor_created_idx').on(
      table.actorPlatformUserId,
      table.createdAt
    ),
  ]
);

/**
 * 9. platform_sessions
 * Server-side Super Master Control Plane sessions (strictly isolated from tenant sessions).
 * Stores SHA-256 hashes of opaque session and CSRF tokens, never raw tokens.
 */
export const platformSessions = pgTable(
  'platform_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    platformUserId: uuid('platform_user_id')
      .notNull()
      .references(() => platformUsers.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    csrfTokenHash: varchar('csrf_token_hash', { length: 128 }).notNull(),
    issuedHost: varchar('issued_host', { length: 253 }).notNull(),
    userAgent: varchar('user_agent', { length: 512 }),
    ipAddress: varchar('ip_address', { length: 64 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('platform_sessions_token_hash_uq').on(table.tokenHash),
    index('platform_sessions_user_idx').on(table.platformUserId),
    index('platform_sessions_expires_idx').on(table.expiresAt),
  ]
);

/**
 * 10. auth_rate_limits
 * Sliding-window failure counters and temporary non-permanent cooldowns for
 * brute-force protection without allowing permanent account-lockout DoS.
 */
export const authRateLimits = pgTable(
  'auth_rate_limits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bucketKey: varchar('bucket_key', { length: 255 }).notNull(),
    failureCount: integer('failure_count').notNull().default(0),
    firstFailedAt: timestamp('first_failed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastFailedAt: timestamp('last_failed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('auth_rate_limits_bucket_key_uq').on(table.bucketKey),
    index('auth_rate_limits_locked_until_idx').on(table.lockedUntil),
    check(
      'auth_rate_limits_failure_count_nonneg_chk',
      sql`${table.failureCount} >= 0`
    ),
  ]
);

/**
 * 11. database_health_checks
 * Real connection-check history for Platform Control and Individual Hostel Neon databases.
 * Never fabricates metrics and never stores connection URLs or credentials.
 */
export const databaseHealthChecks = pgTable(
  'database_health_checks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    targetKind: databaseTargetKindEnum('target_kind').notNull(),
    hostelId: uuid('hostel_id').references(() => hostels.id, {
      onDelete: 'cascade',
    }),
    databaseConfigId: uuid('database_config_id').references(
      () => databaseConfigurations.id,
      { onDelete: 'cascade' }
    ),
    status: databaseHealthStatusEnum('status').notNull(),
    latencyMs: integer('latency_ms'),
    postgresVersion: varchar('postgres_version', { length: 120 }),
    databaseIdentity: varchar('database_identity', { length: 160 }),
    schemaStatus: varchar('schema_status', { length: 64 }),
    errorCategory: varchar('error_category', { length: 64 }),
    checkedByPlatformUserId: uuid('checked_by_platform_user_id').references(
      () => platformUsers.id,
      { onDelete: 'set null' }
    ),
    checkedAt: timestamp('checked_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('database_health_checks_target_checked_idx').on(
      table.targetKind,
      table.checkedAt
    ),
    index('database_health_checks_hostel_checked_idx').on(
      table.hostelId,
      table.checkedAt
    ),
    check(
      'database_health_checks_target_hostel_chk',
      sql`(${table.targetKind} = 'PLATFORM_CONTROL' AND ${table.hostelId} IS NULL) OR (${table.targetKind} = 'HOSTEL' AND ${table.hostelId} IS NOT NULL)`
    ),
  ]
);
