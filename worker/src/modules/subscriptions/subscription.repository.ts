import { and, desc, eq, inArray } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import {
  hostels,
  hostelSubscriptions,
  integrationConfigurations,
  subscriptionAuditLogs,
  subscriptionPayments,
  subscriptionPaymentWebhooks,
  subscriptionPlanEntitlements,
  subscriptionPlans,
  subscriptionPlanVersions,
  subscriptionRenewals,
  subscriptionRequests,
} from '@worker/database/control/schema';
import {
  buildFeatureEntitlementMap,
  type CustomStartPolicy,
  type DurationUnit,
  type FeatureEntitlementMap,
  type FeatureLevelMap,
  type PlanLifecycleStatus,
  type PlanPolicyConfig,
  type RenewalPolicy,
  type SubscriptionPaymentStatus,
  type SubscriptionPaymentVerificationSource,
  type SubscriptionRenewalAction,
  type SubscriptionRequestStatus,
  type SubscriptionRequestType,
  type SubscriptionRestrictionMode,
  type SubscriptionStatus,
} from './entitlements';

export interface SubscriptionPlanRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly recommendedLabel: string | null;
  readonly isRecommended: boolean;
  readonly billingCycle: 'MONTHLY' | 'ANNUAL';
  readonly durationValue: number;
  readonly durationUnit: DurationUnit;
  readonly pricePaise: number;
  readonly currency: string;
  readonly maxBuildings: number;
  readonly maxStudents: number | null;
  readonly defaultGracePeriodDays: number;
  readonly customStartPolicy: CustomStartPolicy;
  readonly renewalPolicy: RenewalPolicy;
  readonly upgradeEligible: boolean;
  readonly downgradeEligible: boolean;
  readonly acceptNewSubscriptions: boolean;
  readonly acceptUpgradeRequests: boolean;
  readonly storageQuotaBytes: number;
  readonly displayOrder: number;
  readonly lifecycleStatus: PlanLifecycleStatus;
  readonly currentVersionNumber: number;
  readonly isActive: boolean;
  readonly createdByPlatformUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SubscriptionPlanVersionRecord {
  readonly id: string;
  readonly planId: string;
  readonly versionNumber: number;
  readonly name: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly recommendedLabel: string | null;
  readonly pricePaise: number;
  readonly currency: string;
  readonly durationValue: number;
  readonly durationUnit: DurationUnit;
  readonly maxBuildings: number;
  readonly maxStudents: number;
  readonly storageQuotaBytes: number;
  readonly gracePeriodDays: number;
  readonly featureEntitlementsJson: Record<string, boolean>;
  readonly featureLevelsJson: Record<string, string>;
  readonly policyConfigJson: Record<string, unknown> | null;
  readonly isPublished: boolean;
  readonly createdByPlatformUserId: string | null;
  readonly createdAt: Date;
}

export interface HostelSubscriptionRecord {
  readonly id: string;
  readonly hostelId: string;
  readonly hostelSlug?: string;
  readonly hostelName?: string;
  readonly planId: string;
  readonly planCode?: string;
  readonly planName?: string;
  readonly planVersionId: string | null;
  readonly planVersionNumber: number;
  readonly status: SubscriptionStatus;
  readonly restrictionMode: SubscriptionRestrictionMode;
  readonly agreedPricePaise: number;
  readonly currency: string;
  readonly customDurationValue: number | null;
  readonly customDurationUnit: DurationUnit | null;
  readonly gracePeriodDays: number;
  readonly maxBuildingsSnapshot: number;
  readonly maxStudentsSnapshot: number;
  readonly featureEntitlementsSnapshot: FeatureEntitlementMap | null;
  readonly featureLevelsSnapshot: FeatureLevelMap | null;
  readonly billingProvider: string;
  readonly externalSubscriptionRef: string | null;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly graceUntil: Date | null;
  readonly expiredAt: Date | null;
  readonly suspendedAt: Date | null;
  readonly activatedByPlatformUserId: string | null;
  readonly activatedAt: Date | null;
  readonly renewalCount: number;
  readonly notes: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SubscriptionRequestRecord {
  readonly id: string;
  readonly hostelId: string;
  readonly hostelSlug?: string;
  readonly hostelName?: string;
  readonly currentSubscriptionId: string | null;
  readonly requestedPlanId: string;
  readonly requestedPlanVersionId: string;
  readonly requestedPlanCode: string;
  readonly requestedPlanName: string;
  readonly requestedVersionNumber: number;
  readonly requestedByHostelUserId: string | null;
  readonly requestedByEmail: string;
  readonly requestType: SubscriptionRequestType;
  readonly status: SubscriptionRequestStatus;
  readonly proposedPricePaise: number;
  readonly confirmedPricePaise: number | null;
  readonly currency: string;
  readonly durationValue: number;
  readonly durationUnit: DurationUnit;
  readonly customStartDate: Date | null;
  readonly customEndDate: Date | null;
  readonly requestNotes: string | null;
  readonly reviewedByPlatformUserId: string | null;
  readonly reviewedAt: Date | null;
  readonly reviewNotes: string | null;
  readonly rejectionReason: string | null;
  readonly paymentVerifiedAt: Date | null;
  readonly activatedAt: Date | null;
  readonly idempotencyKey: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SubscriptionPaymentRecord {
  readonly id: string;
  readonly hostelId: string;
  readonly hostelSlug?: string;
  readonly hostelName?: string;
  readonly subscriptionId: string | null;
  readonly requestId: string | null;
  readonly paymentReference: string;
  readonly gatewayOrderId: string | null;
  readonly gatewayPaymentId: string | null;
  readonly amountPaise: number;
  readonly currency: string;
  readonly status: SubscriptionPaymentStatus;
  readonly verificationSource: SubscriptionPaymentVerificationSource | null;
  readonly verifiedByPlatformUserId: string | null;
  readonly verifiedByReason: string | null;
  readonly webhookEventId: string | null;
  readonly paidAt: Date | null;
  readonly verifiedAt: Date | null;
  readonly idempotencyKey: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SubscriptionRenewalRecord {
  readonly id: string;
  readonly hostelId: string;
  readonly hostelSlug?: string;
  readonly hostelName?: string;
  readonly subscriptionId: string;
  readonly requestId: string | null;
  readonly paymentId: string | null;
  readonly planId: string;
  readonly planVersionId: string;
  readonly planCode: string;
  readonly planVersionNumber: number;
  readonly actionType: SubscriptionRenewalAction;
  readonly agreedPricePaise: number;
  readonly currency: string;
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly graceUntil: Date | null;
  readonly maxBuildingsSnapshot: number;
  readonly maxStudentsSnapshot: number;
  readonly actorPlatformUserId: string | null;
  readonly reason: string | null;
  readonly createdAt: Date;
}

export interface SubscriptionAuditRecord {
  readonly id: string;
  readonly hostelId: string | null;
  readonly subscriptionId: string | null;
  readonly requestId: string | null;
  readonly paymentId: string | null;
  readonly actorPlatformUserId: string | null;
  readonly actorHostelUserId: string | null;
  readonly actorType: 'SUPER_MASTER' | 'HOSTEL_ADMIN' | 'WEBHOOK' | 'SYSTEM';
  readonly action: string;
  readonly previousStateJson: Record<string, unknown> | null;
  readonly newStateJson: Record<string, unknown> | null;
  readonly reason: string | null;
  readonly metadataJson: Record<string, unknown> | null;
  readonly createdAt: Date;
}

export interface PlatformBillingGatewayRecord {
  readonly id: string;
  readonly encryptedEnvelope: string | null;
  readonly keyVersion: string | null;
  readonly publicMetadata: Record<string, unknown> | null;
  readonly status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly updatedAt: Date;
}

export interface SubscriptionStore {
  listHostelsBasic(): Promise<
    Array<{ hostelId: string; hostelSlug: string; hostelName: string; status: string }>
  >;
  findHostelBasic(
    hostelId: string
  ): Promise<{ hostelId: string; hostelSlug: string; hostelName: string; status: string } | null>;

  listPlans(): Promise<
    Array<SubscriptionPlanRecord & { versions: SubscriptionPlanVersionRecord[] }>
  >;
  findPlanById(id: string): Promise<SubscriptionPlanRecord | null>;
  findPlanByCode(code: string): Promise<SubscriptionPlanRecord | null>;
  findPlanVersionById(
    versionId: string
  ): Promise<SubscriptionPlanVersionRecord | null>;
  findLatestPlanVersion(
    planId: string
  ): Promise<SubscriptionPlanVersionRecord | null>;
  createPlanWithVersion(input: {
    code: string;
    name: string;
    subtitle?: string | null;
    description: string | null;
    recommendedLabel?: string | null;
    isRecommended?: boolean;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    durationValue: number;
    durationUnit: DurationUnit;
    pricePaise: number;
    currency: string;
    maxBuildings: number;
    maxStudents: number;
    defaultGracePeriodDays: number;
    policy?: Partial<PlanPolicyConfig>;
    storageQuotaBytes: number;
    displayOrder: number;
    featureEntitlements: FeatureEntitlementMap;
    featureLevels?: FeatureLevelMap;
    actorUserId: string | null;
    now: Date;
  }): Promise<{
    plan: SubscriptionPlanRecord;
    version: SubscriptionPlanVersionRecord;
  }>;
  createNewPlanVersion(input: {
    planId: string;
    versionNumber: number;
    name: string;
    subtitle?: string | null;
    description: string | null;
    recommendedLabel?: string | null;
    isRecommended?: boolean;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    durationValue: number;
    durationUnit: DurationUnit;
    pricePaise: number;
    currency: string;
    maxBuildings: number;
    maxStudents: number;
    defaultGracePeriodDays: number;
    policy?: Partial<PlanPolicyConfig>;
    storageQuotaBytes: number;
    displayOrder: number;
    featureEntitlements: FeatureEntitlementMap;
    featureLevels?: FeatureLevelMap;
    actorUserId: string;
    now: Date;
  }): Promise<{
    plan: SubscriptionPlanRecord;
    version: SubscriptionPlanVersionRecord;
  }>;
  updatePlanLifecycle(input: {
    planId: string;
    lifecycleStatus: PlanLifecycleStatus;
    now: Date;
  }): Promise<SubscriptionPlanRecord>;

  listSubscriptions(): Promise<HostelSubscriptionRecord[]>;
  findSubscriptionById(id: string): Promise<HostelSubscriptionRecord | null>;
  findCurrentSubscriptionForHostel(
    hostelId: string
  ): Promise<HostelSubscriptionRecord | null>;
  findLatestSubscriptionForHostel(
    hostelId: string
  ): Promise<HostelSubscriptionRecord | null>;
  createSubscription(input: {
    hostelId: string;
    planId: string;
    planVersionId: string;
    planVersionNumber: number;
    status: SubscriptionStatus;
    restrictionMode: SubscriptionRestrictionMode;
    agreedPricePaise: number;
    currency: string;
    customDurationValue: number | null;
    customDurationUnit: DurationUnit | null;
    gracePeriodDays: number;
    maxBuildingsSnapshot: number;
    maxStudentsSnapshot: number;
    featureEntitlementsSnapshot: FeatureEntitlementMap;
    featureLevelsSnapshot?: FeatureLevelMap | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    graceUntil: Date | null;
    activatedByPlatformUserId: string | null;
    activatedAt: Date | null;
    notes: string | null;
  }): Promise<HostelSubscriptionRecord>;
  updateSubscription(
    id: string,
    patch: Partial<{
      planId: string;
      planVersionId: string;
      planVersionNumber: number;
      status: SubscriptionStatus;
      restrictionMode: SubscriptionRestrictionMode;
      agreedPricePaise: number;
      currency: string;
      customDurationValue: number | null;
      customDurationUnit: DurationUnit | null;
      gracePeriodDays: number;
      maxBuildingsSnapshot: number;
      maxStudentsSnapshot: number;
      featureEntitlementsSnapshot: FeatureEntitlementMap;
      featureLevelsSnapshot: FeatureLevelMap | null;
      currentPeriodStart: Date;
      currentPeriodEnd: Date;
      graceUntil: Date | null;
      expiredAt: Date | null;
      suspendedAt: Date | null;
      activatedByPlatformUserId: string | null;
      activatedAt: Date | null;
      renewalCount: number;
      notes: string | null;
      updatedAt: Date;
    }>
  ): Promise<HostelSubscriptionRecord>;

  listRequests(hostelId?: string): Promise<SubscriptionRequestRecord[]>;
  findRequestById(id: string): Promise<SubscriptionRequestRecord | null>;
  findRequestByIdempotencyKey(
    key: string
  ): Promise<SubscriptionRequestRecord | null>;
  createRequest(input: {
    hostelId: string;
    currentSubscriptionId: string | null;
    requestedPlanId: string;
    requestedPlanVersionId: string;
    requestedPlanCode: string;
    requestedPlanName: string;
    requestedVersionNumber: number;
    requestedByHostelUserId: string | null;
    requestedByEmail: string;
    requestType: SubscriptionRequestType;
    status: SubscriptionRequestStatus;
    proposedPricePaise: number;
    currency: string;
    durationValue: number;
    durationUnit: DurationUnit;
    customStartDate: Date | null;
    customEndDate: Date | null;
    requestNotes: string | null;
    idempotencyKey: string | null;
  }): Promise<SubscriptionRequestRecord>;
  updateRequest(
    id: string,
    patch: Partial<{
      status: SubscriptionRequestStatus;
      confirmedPricePaise: number | null;
      durationValue: number;
      durationUnit: DurationUnit;
      customStartDate: Date | null;
      customEndDate: Date | null;
      reviewedByPlatformUserId: string | null;
      reviewedAt: Date | null;
      reviewNotes: string | null;
      rejectionReason: string | null;
      paymentVerifiedAt: Date | null;
      activatedAt: Date | null;
      updatedAt: Date;
    }>
  ): Promise<SubscriptionRequestRecord>;

  listPayments(hostelId?: string): Promise<SubscriptionPaymentRecord[]>;
  findPaymentById(id: string): Promise<SubscriptionPaymentRecord | null>;
  findPaymentByRequestId(
    requestId: string
  ): Promise<SubscriptionPaymentRecord | null>;
  findPaymentByGatewayOrderId(
    gatewayOrderId: string
  ): Promise<SubscriptionPaymentRecord | null>;
  findPaymentByGatewayPaymentId(
    gatewayPaymentId: string
  ): Promise<SubscriptionPaymentRecord | null>;
  findPaymentByIdempotencyKey(
    key: string
  ): Promise<SubscriptionPaymentRecord | null>;
  createPayment(input: {
    hostelId: string;
    subscriptionId: string | null;
    requestId: string | null;
    paymentReference: string;
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    amountPaise: number;
    currency: string;
    status: SubscriptionPaymentStatus;
    verificationSource: SubscriptionPaymentVerificationSource | null;
    verifiedByPlatformUserId: string | null;
    verifiedByReason: string | null;
    webhookEventId: string | null;
    paidAt: Date | null;
    verifiedAt: Date | null;
    idempotencyKey: string | null;
  }): Promise<SubscriptionPaymentRecord>;
  updatePayment(
    id: string,
    patch: Partial<{
      subscriptionId: string | null;
      gatewayPaymentId: string | null;
      status: SubscriptionPaymentStatus;
      verificationSource: SubscriptionPaymentVerificationSource | null;
      verifiedByPlatformUserId: string | null;
      verifiedByReason: string | null;
      webhookEventId: string | null;
      paidAt: Date | null;
      verifiedAt: Date | null;
      updatedAt: Date;
    }>
  ): Promise<SubscriptionPaymentRecord>;

  findWebhookEvent(
    provider: string,
    eventId: string
  ): Promise<{ id: string; resultStatus: string } | null>;
  recordWebhookEvent(input: {
    provider: string;
    eventId: string;
    eventType: string;
    signatureVerified: boolean;
    payloadSha256: string;
    resultStatus: string;
  }): Promise<void>;

  listRenewals(hostelId?: string): Promise<SubscriptionRenewalRecord[]>;
  findRenewalByReasonKey(
    subscriptionId: string,
    actionType: SubscriptionRenewalAction,
    periodEnd: Date
  ): Promise<SubscriptionRenewalRecord | null>;
  insertRenewal(input: {
    hostelId: string;
    subscriptionId: string;
    requestId: string | null;
    paymentId: string | null;
    planId: string;
    planVersionId: string;
    planCode: string;
    planVersionNumber: number;
    actionType: SubscriptionRenewalAction;
    agreedPricePaise: number;
    currency: string;
    periodStart: Date;
    periodEnd: Date;
    graceUntil: Date | null;
    maxBuildingsSnapshot: number;
    maxStudentsSnapshot: number;
    actorPlatformUserId: string | null;
    reason: string | null;
  }): Promise<SubscriptionRenewalRecord>;

  listAuditLogs(hostelId?: string, limit?: number): Promise<SubscriptionAuditRecord[]>;
  insertAuditLog(input: {
    hostelId?: string | null;
    subscriptionId?: string | null;
    requestId?: string | null;
    paymentId?: string | null;
    actorPlatformUserId?: string | null;
    actorHostelUserId?: string | null;
    actorType: 'SUPER_MASTER' | 'HOSTEL_ADMIN' | 'WEBHOOK' | 'SYSTEM';
    action: string;
    previousStateJson?: Record<string, unknown>;
    newStateJson?: Record<string, unknown>;
    reason?: string | null;
    metadataJson?: Record<string, unknown>;
  }): Promise<void>;

  findPlatformBillingGatewayConfig(): Promise<PlatformBillingGatewayRecord | null>;
  upsertPlatformBillingGatewayConfig(input: {
    secretReference: string;
    encryptedEnvelope: string | null;
    keyVersion: string | null;
    publicMetadata: Record<string, unknown> | null;
    status: 'PENDING' | 'ACTIVE' | 'DISABLED';
    now: Date;
  }): Promise<PlatformBillingGatewayRecord>;
}

/**
 * Isolated Control Plane Drizzle repository managing SaaS plans, versions,
 * hostel subscriptions, upgrade requests, B2B platform payments, and audits.
 */
export class DrizzleSubscriptionRepository implements SubscriptionStore {
  constructor(private readonly db: ControlDatabase) {}

  async listHostelsBasic() {
    const rows = await this.db
      .select({
        hostelId: hostels.id,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        status: hostels.status,
      })
      .from(hostels)
      .orderBy(hostels.displayName);
    return rows;
  }

  async findHostelBasic(hostelId: string) {
    const rows = await this.db
      .select({
        hostelId: hostels.id,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        status: hostels.status,
      })
      .from(hostels)
      .where(eq(hostels.id, hostelId))
      .limit(1);
    return rows[0] ?? null;
  }

  private mapPlanRow(
    row: typeof subscriptionPlans.$inferSelect
  ): SubscriptionPlanRecord {
    return {
      ...row,
      customStartPolicy:
        row.customStartPolicy === 'ALLOW_CUSTOM_START'
          ? 'ALLOW_CUSTOM_START'
          : 'IMMEDIATE',
      renewalPolicy:
        row.renewalPolicy === 'MANUAL' || row.renewalPolicy === 'AUTO_INVOICE'
          ? row.renewalPolicy
          : 'AUTO_REMINDER',
    };
  }

  private mapPlanVersionRow(
    row: typeof subscriptionPlanVersions.$inferSelect
  ): SubscriptionPlanVersionRecord {
    return {
      ...row,
      featureLevelsJson: (row.featureLevelsJson ?? {}) as Record<string, string>,
      policyConfigJson:
        (row.policyConfigJson as Record<string, unknown> | null) ?? null,
    };
  }

  async listPlans() {
    const [planRows, versionRows] = await Promise.all([
      this.db
        .select()
        .from(subscriptionPlans)
        .orderBy(subscriptionPlans.displayOrder, subscriptionPlans.createdAt),
      this.db
        .select()
        .from(subscriptionPlanVersions)
        .orderBy(desc(subscriptionPlanVersions.versionNumber)),
    ]);

    const versionsByPlan = new Map<string, SubscriptionPlanVersionRecord[]>();
    for (const v of versionRows) {
      const list = versionsByPlan.get(v.planId) ?? [];
      list.push(this.mapPlanVersionRow(v));
      versionsByPlan.set(v.planId, list);
    }

    return planRows.map((p) => ({
      ...this.mapPlanRow(p),
      versions: versionsByPlan.get(p.id) ?? [],
    }));
  }

  async findPlanById(id: string): Promise<SubscriptionPlanRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.id, id))
      .limit(1);
    return rows[0] ? this.mapPlanRow(rows[0]) : null;
  }

  async findPlanByCode(code: string): Promise<SubscriptionPlanRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.code, code))
      .limit(1);
    return rows[0] ? this.mapPlanRow(rows[0]) : null;
  }

  async findPlanVersionById(
    versionId: string
  ): Promise<SubscriptionPlanVersionRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlanVersions)
      .where(eq(subscriptionPlanVersions.id, versionId))
      .limit(1);
    return rows[0] ? this.mapPlanVersionRow(rows[0]) : null;
  }

  async findLatestPlanVersion(
    planId: string
  ): Promise<SubscriptionPlanVersionRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlanVersions)
      .where(eq(subscriptionPlanVersions.planId, planId))
      .orderBy(desc(subscriptionPlanVersions.versionNumber))
      .limit(1);
    return rows[0] ? this.mapPlanVersionRow(rows[0]) : null;
  }

  private async insertVersionEntitlements(
    planVersionId: string,
    featureEntitlements: FeatureEntitlementMap,
    featureLevels?: FeatureLevelMap
  ): Promise<void> {
    const entries = Object.entries(featureEntitlements).map(
      ([featureKey, enabled]) => ({
        planVersionId,
        featureKey,
        enabled,
        featureLevel:
          enabled && featureLevels
            ? (featureLevels[featureKey as keyof FeatureLevelMap] ?? null)
            : null,
      })
    );
    if (entries.length > 0) {
      await this.db.insert(subscriptionPlanEntitlements).values(entries);
    }
  }

  async createPlanWithVersion(input: {
    code: string;
    name: string;
    subtitle?: string | null;
    description: string | null;
    recommendedLabel?: string | null;
    isRecommended?: boolean;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    durationValue: number;
    durationUnit: DurationUnit;
    pricePaise: number;
    currency: string;
    maxBuildings: number;
    maxStudents: number;
    defaultGracePeriodDays: number;
    policy?: Partial<PlanPolicyConfig>;
    storageQuotaBytes: number;
    displayOrder: number;
    featureEntitlements: FeatureEntitlementMap;
    featureLevels?: FeatureLevelMap;
    actorUserId: string | null;
    now: Date;
  }) {
    const policy = input.policy ?? {};
    const featureLevels = (input.featureLevels ?? {}) as Record<string, string>;
    const [plan] = await this.db
      .insert(subscriptionPlans)
      .values({
        code: input.code,
        name: input.name,
        subtitle: input.subtitle ?? null,
        description: input.description,
        recommendedLabel: input.recommendedLabel ?? null,
        isRecommended: Boolean(input.isRecommended),
        billingCycle: input.billingCycle,
        durationValue: input.durationValue,
        durationUnit: input.durationUnit,
        pricePaise: input.pricePaise,
        currency: input.currency,
        maxBuildings: input.maxBuildings,
        maxStudents: input.maxStudents,
        defaultGracePeriodDays: input.defaultGracePeriodDays,
        customStartPolicy: policy.customStartPolicy ?? 'IMMEDIATE',
        renewalPolicy: policy.renewalPolicy ?? 'AUTO_REMINDER',
        upgradeEligible: policy.upgradeEligible ?? true,
        downgradeEligible: policy.downgradeEligible ?? true,
        acceptNewSubscriptions: policy.acceptNewSubscriptions ?? true,
        acceptUpgradeRequests: policy.acceptUpgradeRequests ?? true,
        storageQuotaBytes: input.storageQuotaBytes,
        displayOrder: input.displayOrder,
        lifecycleStatus: 'ACTIVE',
        currentVersionNumber: 1,
        isActive: true,
        createdByPlatformUserId: input.actorUserId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();

    const [version] = await this.db
      .insert(subscriptionPlanVersions)
      .values({
        planId: plan!.id,
        versionNumber: 1,
        name: input.name,
        subtitle: input.subtitle ?? null,
        description: input.description,
        recommendedLabel: input.recommendedLabel ?? null,
        pricePaise: input.pricePaise,
        currency: input.currency,
        durationValue: input.durationValue,
        durationUnit: input.durationUnit,
        maxBuildings: input.maxBuildings,
        maxStudents: input.maxStudents,
        storageQuotaBytes: input.storageQuotaBytes,
        gracePeriodDays: input.defaultGracePeriodDays,
        featureEntitlementsJson: input.featureEntitlements,
        featureLevelsJson: featureLevels,
        policyConfigJson: policy as Record<string, unknown>,
        isPublished: true,
        createdByPlatformUserId: input.actorUserId,
        createdAt: input.now,
      })
      .returning();

    await this.insertVersionEntitlements(
      version!.id,
      input.featureEntitlements,
      input.featureLevels
    );

    return {
      plan: this.mapPlanRow(plan!),
      version: this.mapPlanVersionRow(version!),
    };
  }

  async createNewPlanVersion(input: {
    planId: string;
    versionNumber: number;
    name: string;
    subtitle?: string | null;
    description: string | null;
    recommendedLabel?: string | null;
    isRecommended?: boolean;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    durationValue: number;
    durationUnit: DurationUnit;
    pricePaise: number;
    currency: string;
    maxBuildings: number;
    maxStudents: number;
    defaultGracePeriodDays: number;
    policy?: Partial<PlanPolicyConfig>;
    storageQuotaBytes: number;
    displayOrder: number;
    featureEntitlements: FeatureEntitlementMap;
    featureLevels?: FeatureLevelMap;
    actorUserId: string;
    now: Date;
  }) {
    const policy = input.policy ?? {};
    const featureLevels = (input.featureLevels ?? {}) as Record<string, string>;
    const [plan] = await this.db
      .update(subscriptionPlans)
      .set({
        name: input.name,
        ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
        description: input.description,
        ...(input.recommendedLabel !== undefined
          ? { recommendedLabel: input.recommendedLabel }
          : {}),
        ...(input.isRecommended !== undefined
          ? { isRecommended: input.isRecommended }
          : {}),
        ...(policy.customStartPolicy !== undefined
          ? { customStartPolicy: policy.customStartPolicy }
          : {}),
        ...(policy.renewalPolicy !== undefined
          ? { renewalPolicy: policy.renewalPolicy }
          : {}),
        ...(policy.upgradeEligible !== undefined
          ? { upgradeEligible: policy.upgradeEligible }
          : {}),
        ...(policy.downgradeEligible !== undefined
          ? { downgradeEligible: policy.downgradeEligible }
          : {}),
        ...(policy.acceptNewSubscriptions !== undefined
          ? { acceptNewSubscriptions: policy.acceptNewSubscriptions }
          : {}),
        ...(policy.acceptUpgradeRequests !== undefined
          ? { acceptUpgradeRequests: policy.acceptUpgradeRequests }
          : {}),
        billingCycle: input.billingCycle,
        durationValue: input.durationValue,
        durationUnit: input.durationUnit,
        pricePaise: input.pricePaise,
        currency: input.currency,
        maxBuildings: input.maxBuildings,
        maxStudents: input.maxStudents,
        defaultGracePeriodDays: input.defaultGracePeriodDays,
        storageQuotaBytes: input.storageQuotaBytes,
        displayOrder: input.displayOrder,
        currentVersionNumber: input.versionNumber,
        updatedAt: input.now,
      })
      .where(eq(subscriptionPlans.id, input.planId))
      .returning();

    const [version] = await this.db
      .insert(subscriptionPlanVersions)
      .values({
        planId: input.planId,
        versionNumber: input.versionNumber,
        name: input.name,
        subtitle: input.subtitle ?? null,
        description: input.description,
        recommendedLabel: input.recommendedLabel ?? null,
        pricePaise: input.pricePaise,
        currency: input.currency,
        durationValue: input.durationValue,
        durationUnit: input.durationUnit,
        maxBuildings: input.maxBuildings,
        maxStudents: input.maxStudents,
        storageQuotaBytes: input.storageQuotaBytes,
        gracePeriodDays: input.defaultGracePeriodDays,
        featureEntitlementsJson: input.featureEntitlements,
        featureLevelsJson: featureLevels,
        policyConfigJson: policy as Record<string, unknown>,
        isPublished: true,
        createdByPlatformUserId: input.actorUserId,
        createdAt: input.now,
      })
      .returning();

    await this.insertVersionEntitlements(
      version!.id,
      input.featureEntitlements,
      input.featureLevels
    );

    return {
      plan: this.mapPlanRow(plan!),
      version: this.mapPlanVersionRow(version!),
    };
  }

  async updatePlanLifecycle(input: {
    planId: string;
    lifecycleStatus: PlanLifecycleStatus;
    now: Date;
  }): Promise<SubscriptionPlanRecord> {
    const [row] = await this.db
      .update(subscriptionPlans)
      .set({
        lifecycleStatus: input.lifecycleStatus,
        isActive: input.lifecycleStatus === 'ACTIVE',
        updatedAt: input.now,
      })
      .where(eq(subscriptionPlans.id, input.planId))
      .returning();
    return this.mapPlanRow(row!);
  }

  private mapSubscriptionRow(
    row: typeof hostelSubscriptions.$inferSelect,
    extra?: { hostelSlug?: string; hostelName?: string; planCode?: string; planName?: string }
  ): HostelSubscriptionRecord {
    return {
      ...row,
      featureEntitlementsSnapshot: row.featureEntitlementsSnapshot
        ? buildFeatureEntitlementMap(row.featureEntitlementsSnapshot)
        : null,
      featureLevelsSnapshot: (row.featureLevelsSnapshot ?? null) as FeatureLevelMap | null,
      hostelSlug: extra?.hostelSlug,
      hostelName: extra?.hostelName,
      planCode: extra?.planCode,
      planName: extra?.planName,
    };
  }

  async listSubscriptions(): Promise<HostelSubscriptionRecord[]> {
    const rows = await this.db
      .select({
        sub: hostelSubscriptions,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
      })
      .from(hostelSubscriptions)
      .innerJoin(hostels, eq(hostelSubscriptions.hostelId, hostels.id))
      .innerJoin(
        subscriptionPlans,
        eq(hostelSubscriptions.planId, subscriptionPlans.id)
      )
      .orderBy(desc(hostelSubscriptions.updatedAt));

    return rows.map((r) =>
      this.mapSubscriptionRow(r.sub, {
        hostelSlug: r.hostelSlug,
        hostelName: r.hostelName,
        planCode: r.planCode,
        planName: r.planName,
      })
    );
  }

  async findSubscriptionById(
    id: string
  ): Promise<HostelSubscriptionRecord | null> {
    const rows = await this.db
      .select({
        sub: hostelSubscriptions,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
      })
      .from(hostelSubscriptions)
      .innerJoin(hostels, eq(hostelSubscriptions.hostelId, hostels.id))
      .innerJoin(
        subscriptionPlans,
        eq(hostelSubscriptions.planId, subscriptionPlans.id)
      )
      .where(eq(hostelSubscriptions.id, id))
      .limit(1);
    const r = rows[0];
    return r
      ? this.mapSubscriptionRow(r.sub, {
          hostelSlug: r.hostelSlug,
          hostelName: r.hostelName,
          planCode: r.planCode,
          planName: r.planName,
        })
      : null;
  }

  async findCurrentSubscriptionForHostel(
    hostelId: string
  ): Promise<HostelSubscriptionRecord | null> {
    const rows = await this.db
      .select({
        sub: hostelSubscriptions,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
      })
      .from(hostelSubscriptions)
      .innerJoin(hostels, eq(hostelSubscriptions.hostelId, hostels.id))
      .innerJoin(
        subscriptionPlans,
        eq(hostelSubscriptions.planId, subscriptionPlans.id)
      )
      .where(
        and(
          eq(hostelSubscriptions.hostelId, hostelId),
          inArray(hostelSubscriptions.status, [
            'TRIALING',
            'ACTIVE',
            'PAST_DUE',
            'GRACE_PERIOD',
          ])
        )
      )
      .limit(1);
    const r = rows[0];
    return r
      ? this.mapSubscriptionRow(r.sub, {
          hostelSlug: r.hostelSlug,
          hostelName: r.hostelName,
          planCode: r.planCode,
          planName: r.planName,
        })
      : null;
  }

  async findLatestSubscriptionForHostel(
    hostelId: string
  ): Promise<HostelSubscriptionRecord | null> {
    const rows = await this.db
      .select({
        sub: hostelSubscriptions,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
      })
      .from(hostelSubscriptions)
      .innerJoin(hostels, eq(hostelSubscriptions.hostelId, hostels.id))
      .innerJoin(
        subscriptionPlans,
        eq(hostelSubscriptions.planId, subscriptionPlans.id)
      )
      .where(eq(hostelSubscriptions.hostelId, hostelId))
      .orderBy(desc(hostelSubscriptions.createdAt))
      .limit(1);
    const r = rows[0];
    return r
      ? this.mapSubscriptionRow(r.sub, {
          hostelSlug: r.hostelSlug,
          hostelName: r.hostelName,
          planCode: r.planCode,
          planName: r.planName,
        })
      : null;
  }

  async createSubscription(input: {
    hostelId: string;
    planId: string;
    planVersionId: string;
    planVersionNumber: number;
    status: SubscriptionStatus;
    restrictionMode: SubscriptionRestrictionMode;
    agreedPricePaise: number;
    currency: string;
    customDurationValue: number | null;
    customDurationUnit: DurationUnit | null;
    gracePeriodDays: number;
    maxBuildingsSnapshot: number;
    maxStudentsSnapshot: number;
    featureEntitlementsSnapshot: FeatureEntitlementMap;
    featureLevelsSnapshot?: FeatureLevelMap | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    graceUntil: Date | null;
    activatedByPlatformUserId: string | null;
    activatedAt: Date | null;
    notes: string | null;
  }): Promise<HostelSubscriptionRecord> {
    const [row] = await this.db
      .insert(hostelSubscriptions)
      .values({
        hostelId: input.hostelId,
        planId: input.planId,
        planVersionId: input.planVersionId,
        planVersionNumber: input.planVersionNumber,
        status: input.status,
        restrictionMode: input.restrictionMode,
        agreedPricePaise: input.agreedPricePaise,
        currency: input.currency,
        customDurationValue: input.customDurationValue,
        customDurationUnit: input.customDurationUnit,
        gracePeriodDays: input.gracePeriodDays,
        maxBuildingsSnapshot: input.maxBuildingsSnapshot,
        maxStudentsSnapshot: input.maxStudentsSnapshot,
        featureEntitlementsSnapshot: input.featureEntitlementsSnapshot,
        featureLevelsSnapshot: input.featureLevelsSnapshot ?? null,
        currentPeriodStart: input.currentPeriodStart,
        currentPeriodEnd: input.currentPeriodEnd,
        graceUntil: input.graceUntil,
        activatedByPlatformUserId: input.activatedByPlatformUserId,
        activatedAt: input.activatedAt,
        notes: input.notes,
      })
      .returning();
    return (await this.findSubscriptionById(row!.id))!;
  }

  async updateSubscription(
    id: string,
    patch: Parameters<SubscriptionStore['updateSubscription']>[1]
  ): Promise<HostelSubscriptionRecord> {
    await this.db
      .update(hostelSubscriptions)
      .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
      .where(eq(hostelSubscriptions.id, id));
    return (await this.findSubscriptionById(id))!;
  }

  async listRequests(hostelId?: string): Promise<SubscriptionRequestRecord[]> {
    const query = this.db
      .select({
        req: subscriptionRequests,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
      })
      .from(subscriptionRequests)
      .innerJoin(hostels, eq(subscriptionRequests.hostelId, hostels.id));

    const rows = hostelId
      ? await query
          .where(eq(subscriptionRequests.hostelId, hostelId))
          .orderBy(desc(subscriptionRequests.createdAt))
      : await query.orderBy(desc(subscriptionRequests.createdAt));

    return rows.map((r) => ({
      ...r.req,
      hostelSlug: r.hostelSlug,
      hostelName: r.hostelName,
    }));
  }

  async findRequestById(
    id: string
  ): Promise<SubscriptionRequestRecord | null> {
    const rows = await this.db
      .select({
        req: subscriptionRequests,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
      })
      .from(subscriptionRequests)
      .innerJoin(hostels, eq(subscriptionRequests.hostelId, hostels.id))
      .where(eq(subscriptionRequests.id, id))
      .limit(1);
    const r = rows[0];
    return r
      ? { ...r.req, hostelSlug: r.hostelSlug, hostelName: r.hostelName }
      : null;
  }

  async findRequestByIdempotencyKey(
    key: string
  ): Promise<SubscriptionRequestRecord | null> {
    const rows = await this.db
      .select({
        req: subscriptionRequests,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
      })
      .from(subscriptionRequests)
      .innerJoin(hostels, eq(subscriptionRequests.hostelId, hostels.id))
      .where(eq(subscriptionRequests.idempotencyKey, key))
      .limit(1);
    const r = rows[0];
    return r
      ? { ...r.req, hostelSlug: r.hostelSlug, hostelName: r.hostelName }
      : null;
  }

  async createRequest(
    input: Parameters<SubscriptionStore['createRequest']>[0]
  ): Promise<SubscriptionRequestRecord> {
    const [row] = await this.db
      .insert(subscriptionRequests)
      .values(input)
      .returning();
    return (await this.findRequestById(row!.id))!;
  }

  async updateRequest(
    id: string,
    patch: Parameters<SubscriptionStore['updateRequest']>[1]
  ): Promise<SubscriptionRequestRecord> {
    await this.db
      .update(subscriptionRequests)
      .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
      .where(eq(subscriptionRequests.id, id));
    return (await this.findRequestById(id))!;
  }

  async listPayments(hostelId?: string): Promise<SubscriptionPaymentRecord[]> {
    const query = this.db
      .select({
        pay: subscriptionPayments,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
      })
      .from(subscriptionPayments)
      .innerJoin(hostels, eq(subscriptionPayments.hostelId, hostels.id));
    const rows = hostelId
      ? await query
          .where(eq(subscriptionPayments.hostelId, hostelId))
          .orderBy(desc(subscriptionPayments.createdAt))
      : await query.orderBy(desc(subscriptionPayments.createdAt));
    return rows.map((r) => ({
      ...r.pay,
      hostelSlug: r.hostelSlug,
      hostelName: r.hostelName,
    }));
  }

  async findPaymentById(id: string): Promise<SubscriptionPaymentRecord | null> {
    const rows = await this.db
      .select({
        pay: subscriptionPayments,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
      })
      .from(subscriptionPayments)
      .innerJoin(hostels, eq(subscriptionPayments.hostelId, hostels.id))
      .where(eq(subscriptionPayments.id, id))
      .limit(1);
    const r = rows[0];
    return r
      ? { ...r.pay, hostelSlug: r.hostelSlug, hostelName: r.hostelName }
      : null;
  }

  async findPaymentByRequestId(
    requestId: string
  ): Promise<SubscriptionPaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.requestId, requestId))
      .orderBy(desc(subscriptionPayments.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async findPaymentByGatewayOrderId(
    gatewayOrderId: string
  ): Promise<SubscriptionPaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.gatewayOrderId, gatewayOrderId))
      .limit(1);
    return rows[0] ?? null;
  }

  async findPaymentByGatewayPaymentId(
    gatewayPaymentId: string
  ): Promise<SubscriptionPaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.gatewayPaymentId, gatewayPaymentId))
      .limit(1);
    return rows[0] ?? null;
  }

  async findPaymentByIdempotencyKey(
    key: string
  ): Promise<SubscriptionPaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.idempotencyKey, key))
      .limit(1);
    return rows[0] ?? null;
  }

  async createPayment(
    input: Parameters<SubscriptionStore['createPayment']>[0]
  ): Promise<SubscriptionPaymentRecord> {
    const [row] = await this.db
      .insert(subscriptionPayments)
      .values(input)
      .returning();
    return (await this.findPaymentById(row!.id))!;
  }

  async updatePayment(
    id: string,
    patch: Parameters<SubscriptionStore['updatePayment']>[1]
  ): Promise<SubscriptionPaymentRecord> {
    await this.db
      .update(subscriptionPayments)
      .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
      .where(eq(subscriptionPayments.id, id));
    return (await this.findPaymentById(id))!;
  }

  async findWebhookEvent(provider: string, eventId: string) {
    const rows = await this.db
      .select({
        id: subscriptionPaymentWebhooks.id,
        resultStatus: subscriptionPaymentWebhooks.resultStatus,
      })
      .from(subscriptionPaymentWebhooks)
      .where(
        and(
          eq(subscriptionPaymentWebhooks.provider, provider),
          eq(subscriptionPaymentWebhooks.eventId, eventId)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async recordWebhookEvent(
    input: Parameters<SubscriptionStore['recordWebhookEvent']>[0]
  ) {
    await this.db.insert(subscriptionPaymentWebhooks).values(input);
  }

  async listRenewals(hostelId?: string): Promise<SubscriptionRenewalRecord[]> {
    const query = this.db
      .select({
        ren: subscriptionRenewals,
        hostelSlug: hostels.slug,
        hostelName: hostels.displayName,
      })
      .from(subscriptionRenewals)
      .innerJoin(hostels, eq(subscriptionRenewals.hostelId, hostels.id));
    const rows = hostelId
      ? await query
          .where(eq(subscriptionRenewals.hostelId, hostelId))
          .orderBy(desc(subscriptionRenewals.createdAt))
      : await query.orderBy(desc(subscriptionRenewals.createdAt));
    return rows.map((r) => ({
      ...r.ren,
      hostelSlug: r.hostelSlug,
      hostelName: r.hostelName,
    }));
  }

  async findRenewalByReasonKey(
    subscriptionId: string,
    actionType: SubscriptionRenewalAction,
    periodEnd: Date
  ): Promise<SubscriptionRenewalRecord | null> {
    const rows = await this.db
      .select()
      .from(subscriptionRenewals)
      .where(
        and(
          eq(subscriptionRenewals.subscriptionId, subscriptionId),
          eq(subscriptionRenewals.actionType, actionType),
          eq(subscriptionRenewals.periodEnd, periodEnd)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async insertRenewal(
    input: Parameters<SubscriptionStore['insertRenewal']>[0]
  ): Promise<SubscriptionRenewalRecord> {
    const [row] = await this.db
      .insert(subscriptionRenewals)
      .values(input)
      .returning();
    return row!;
  }

  async listAuditLogs(
    hostelId?: string,
    limit = 100
  ): Promise<SubscriptionAuditRecord[]> {
    const query = this.db.select().from(subscriptionAuditLogs);
    return hostelId
      ? query
          .where(eq(subscriptionAuditLogs.hostelId, hostelId))
          .orderBy(desc(subscriptionAuditLogs.createdAt))
          .limit(limit)
      : query
          .orderBy(desc(subscriptionAuditLogs.createdAt))
          .limit(limit);
  }

  async insertAuditLog(
    input: Parameters<SubscriptionStore['insertAuditLog']>[0]
  ) {
    await this.db.insert(subscriptionAuditLogs).values({
      hostelId: input.hostelId ?? null,
      subscriptionId: input.subscriptionId ?? null,
      requestId: input.requestId ?? null,
      paymentId: input.paymentId ?? null,
      actorPlatformUserId: input.actorPlatformUserId ?? null,
      actorHostelUserId: input.actorHostelUserId ?? null,
      actorType: input.actorType,
      action: input.action,
      previousStateJson: input.previousStateJson ?? null,
      newStateJson: input.newStateJson ?? null,
      reason: input.reason ?? null,
      metadataJson: input.metadataJson ?? null,
    });
  }

  async findPlatformBillingGatewayConfig(): Promise<PlatformBillingGatewayRecord | null> {
    const rows = await this.db
      .select()
      .from(integrationConfigurations)
      .where(
        and(
          eq(integrationConfigurations.scope, 'GLOBAL'),
          eq(integrationConfigurations.provider, 'RAZORPAY_PLATFORM_BILLING')
        )
      )
      .limit(1);
    const r = rows[0];
    return r
      ? {
          id: r.id,
          encryptedEnvelope: r.encryptedEnvelope,
          keyVersion: r.keyVersion,
          publicMetadata: r.publicMetadata,
          status: r.status,
          updatedAt: r.updatedAt,
        }
      : null;
  }

  async upsertPlatformBillingGatewayConfig(input: {
    secretReference: string;
    encryptedEnvelope: string | null;
    keyVersion: string | null;
    publicMetadata: Record<string, unknown> | null;
    status: 'PENDING' | 'ACTIVE' | 'DISABLED';
    now: Date;
  }): Promise<PlatformBillingGatewayRecord> {
    const existing = await this.findPlatformBillingGatewayConfig();
    if (existing) {
      const [row] = await this.db
        .update(integrationConfigurations)
        .set({
          encryptedEnvelope: input.encryptedEnvelope,
          keyVersion: input.keyVersion,
          publicMetadata: input.publicMetadata,
          status: input.status,
          updatedAt: input.now,
        })
        .where(eq(integrationConfigurations.id, existing.id))
        .returning();
      return {
        id: row!.id,
        encryptedEnvelope: row!.encryptedEnvelope,
        keyVersion: row!.keyVersion,
        publicMetadata: row!.publicMetadata,
        status: row!.status,
        updatedAt: row!.updatedAt,
      };
    }

    const [row] = await this.db
      .insert(integrationConfigurations)
      .values({
        scope: 'GLOBAL',
        hostelId: null,
        provider: 'RAZORPAY_PLATFORM_BILLING',
        secretReference: input.secretReference,
        encryptedEnvelope: input.encryptedEnvelope,
        keyVersion: input.keyVersion,
        publicMetadata: input.publicMetadata,
        status: input.status,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();
    return {
      id: row!.id,
      encryptedEnvelope: row!.encryptedEnvelope,
      keyVersion: row!.keyVersion,
      publicMetadata: row!.publicMetadata,
      status: row!.status,
      updatedAt: row!.updatedAt,
    };
  }
}
