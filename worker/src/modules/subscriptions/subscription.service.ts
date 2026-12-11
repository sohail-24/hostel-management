import {
  computeHmacSha256Hex,
} from '@worker/modules/billing/payment-gateway.service';
import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
  encryptSecretEnvelope,
} from '@worker/modules/secrets/envelope-crypto';
import { constantTimeEqualStrings } from '@worker/security/password';
import { sha256Hex } from '@worker/security/session';
import { AppError } from '@worker/types/errors';
import {
  ADVANCED_PLAN_DEFAULT_FEATURES,
  ADVANCED_PLAN_DEFAULT_LEVELS,
  BASIC_PLAN_DEFAULT_FEATURES,
  BASIC_PLAN_DEFAULT_LEVELS,
  buildFeatureEntitlementMap,
  DEFAULT_PLAN_POLICY,
  FEATURE_ENTITLEMENTS,
  FEATURE_LEVEL_RANK,
  findFeatureDependencyViolations,
  normalizeIncomingFeatureLevels,
  normalizeIncomingFeatureMap,
  type DurationUnit,
  type FeatureKey,
  type FeatureLevel,
  type FeatureLevelMap,
  type PlanLifecycleStatus,
  type PlanPolicyConfig,
  type TenantEntitlementSnapshot,
} from './entitlements';
import type {
  HostelSubscriptionRecord,
  SubscriptionAuditRecord,
  SubscriptionPaymentRecord,
  SubscriptionPlanRecord,
  SubscriptionPlanVersionRecord,
  SubscriptionRenewalRecord,
  SubscriptionRequestRecord,
  SubscriptionStore,
} from './subscription.repository';

const capacityLocks = new Map<string, Promise<unknown>>();

/**
 * Serializes capacity-consuming operations (`BUILDINGS` / `ACTIVE_STUDENTS`) per hostel
 * so simultaneous API calls cannot race past entitlement quotas.
 */
export async function runWithTenantCapacityLock<T>(
  hostelId: string,
  resource: 'BUILDINGS' | 'ACTIVE_STUDENTS',
  fn: () => Promise<T>
): Promise<T> {
  const key = `${hostelId}:${resource}`;
  const prev = capacityLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  capacityLocks.set(key, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (capacityLocks.get(key) === chained) {
      capacityLocks.delete(key);
    }
  }
}

export interface TenantEntitlementEnforcer {
  getTenantEntitlementSnapshot(
    hostelId: string
  ): Promise<TenantEntitlementSnapshot>;
  assertFeatureAllowed(hostelId: string, featureKey: FeatureKey): Promise<void>;
  assertFeatureLevelAtLeast(
    hostelId: string,
    featureKey: FeatureKey,
    minimumLevel: FeatureLevel
  ): Promise<FeatureLevel>;
  assertCanCreateBuilding(
    hostelId: string,
    currentBuildingCount: number
  ): Promise<TenantEntitlementSnapshot>;
  assertCanActivateStudentAccount(
    hostelId: string,
    currentActiveStudentCount: number
  ): Promise<TenantEntitlementSnapshot>;
}

const VALID_REQUEST_TRANSITIONS: Record<string, readonly string[]> = {
  PENDING: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['PAYMENT_PENDING', 'PAYMENT_VERIFIED', 'REJECTED', 'CANCELLED'],
  PAYMENT_PENDING: ['PAYMENT_VERIFIED', 'REJECTED', 'CANCELLED'],
  PAYMENT_VERIFIED: ['ACTIVATED', 'CANCELLED'],
  REJECTED: [],
  ACTIVATED: [],
  CANCELLED: [],
};

function assertValidRequestTransition(fromStatus: string, toStatus: string): void {
  const allowed = VALID_REQUEST_TRANSITIONS[fromStatus] ?? [];
  if (!allowed.includes(toStatus)) {
    throw new AppError(
      'INVALID_REQUEST_TRANSITION',
      `Cannot transition subscription request from ${fromStatus} to ${toStatus}.`,
      409
    );
  }
}

export function computeSubscriptionPeriodEnd(input: {
  startDate: Date;
  durationValue: number;
  durationUnit: DurationUnit;
  customEndDate?: Date | null;
}): Date {
  if (input.durationUnit === 'CUSTOM') {
    if (!input.customEndDate || input.customEndDate <= input.startDate) {
      throw new AppError(
        'INVALID_INPUT',
        'Custom subscription end date must be after start date.',
        400
      );
    }
    return input.customEndDate;
  }
  if (!Number.isInteger(input.durationValue) || input.durationValue <= 0) {
    throw new AppError(
      'INVALID_INPUT',
      'Subscription duration value must be a positive integer.',
      400
    );
  }
  const end = new Date(input.startDate.getTime());
  if (input.durationUnit === 'DAYS') {
    end.setUTCDate(end.getUTCDate() + input.durationValue);
  } else if (input.durationUnit === 'MONTHS') {
    end.setUTCMonth(end.getUTCMonth() + input.durationValue);
  } else {
    end.setUTCFullYear(end.getUTCFullYear() + input.durationValue);
  }
  return end;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + Math.max(0, days));
  return copy;
}

function maskKeyId(rawKeyId: string): string {
  const t = rawKeyId.trim();
  if (t.length <= 6) return '******';
  return `${t.slice(0, 6)}...${t.slice(-4)}`;
}

interface PlatformGatewayCredentialsPayload {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  mode: 'TEST' | 'LIVE';
}

export class PlatformSubscriptionService implements TenantEntitlementEnforcer {
  constructor(
    private readonly store: SubscriptionStore,
    private readonly masterKeyB64: string | undefined,
    private readonly keyVersion = 'v1'
  ) {}

  /**
   * Ensures initial sample catalog entries (`BASIC` v1, `ADVANCED` v1) exist
   * when the catalog is empty; never hardcodes plan names in enforcement.
   */
  async seedInitialPlansIfEmpty(actorUserId: string | null = null): Promise<void> {
    const existing = await this.store.listPlans();
    if (existing.length > 0) return;

    const now = new Date();
    await this.store.createPlanWithVersion({
      code: 'BASIC',
      name: 'Basic',
      subtitle: 'Single-building operations',
      description:
        'Essential single-building hostel management plan with up to 30 active student accounts.',
      recommendedLabel: null,
      isRecommended: false,
      billingCycle: 'MONTHLY',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 149_900,
      currency: 'INR',
      maxBuildings: 1,
      maxStudents: 30,
      defaultGracePeriodDays: 7,
      policy: DEFAULT_PLAN_POLICY,
      storageQuotaBytes: 1_073_741_824,
      displayOrder: 10,
      featureEntitlements: BASIC_PLAN_DEFAULT_FEATURES,
      featureLevels: BASIC_PLAN_DEFAULT_LEVELS,
      actorUserId,
      now,
    });

    await this.store.createPlanWithVersion({
      code: 'ADVANCED',
      name: 'Advanced',
      subtitle: 'Multi-building & growth analytics',
      description:
        'Multi-building growth plan supporting up to 2 buildings, 60 active students, and analytics.',
      recommendedLabel: 'Most Popular',
      isRecommended: true,
      billingCycle: 'MONTHLY',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 299_900,
      currency: 'INR',
      maxBuildings: 2,
      maxStudents: 60,
      defaultGracePeriodDays: 7,
      policy: DEFAULT_PLAN_POLICY,
      storageQuotaBytes: 5_368_709_120,
      displayOrder: 20,
      featureEntitlements: ADVANCED_PLAN_DEFAULT_FEATURES,
      featureLevels: ADVANCED_PLAN_DEFAULT_LEVELS,
      actorUserId,
      now,
    });
  }

  async listPlans(seedIfEmpty = true) {
    if (seedIfEmpty) {
      await this.seedInitialPlansIfEmpty();
    }
    return this.store.listPlans();
  }

  async getPlanDetails(planId: string) {
    const plans = await this.store.listPlans();
    const match = plans.find((p) => p.id === planId);
    if (!match) {
      throw new AppError('NOT_FOUND', 'Subscription plan not found.', 404);
    }
    const subscriptions = await this.store.listSubscriptions();
    const assignedHostelsCount = subscriptions.filter(
      (s) => s.planId === match.id && s.status !== 'CANCELLED'
    ).length;
    return {
      plan: match,
      assignedHostelsCount,
    };
  }

  async createPlan(input: {
    actorUserId: string;
    code: string;
    name: string;
    subtitle?: string | null;
    description?: string | null;
    recommendedLabel?: string | null;
    isRecommended?: boolean;
    durationValue: number;
    durationUnit: DurationUnit;
    pricePaise: number;
    currency?: string;
    maxBuildings: number;
    maxStudents: number;
    defaultGracePeriodDays: number;
    policy?: Partial<PlanPolicyConfig>;
    storageQuotaBytes?: number;
    displayOrder?: number;
    features?: Record<string, unknown>;
    featureLevels?: Record<string, unknown>;
  }): Promise<{
    plan: SubscriptionPlanRecord;
    version: SubscriptionPlanVersionRecord;
  }> {
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!/^[A-Z0-9_-]{2,48}$/.test(code)) {
      throw new AppError(
        'INVALID_INPUT',
        'Plan code must be 2-48 uppercase alphanumeric characters, hyphens, or underscores.',
        400
      );
    }
    if (name.length < 2 || name.length > 120) {
      throw new AppError(
        'INVALID_INPUT',
        'Plan name must be between 2 and 120 characters.',
        400
      );
    }
    if (!Number.isInteger(input.pricePaise) || input.pricePaise < 0) {
      throw new AppError('INVALID_INPUT', 'Price must be non-negative paise.', 400);
    }
    if (!Number.isInteger(input.maxBuildings) || input.maxBuildings <= 0) {
      throw new AppError(
        'INVALID_INPUT',
        'Building limit must be a positive integer.',
        400
      );
    }
    if (!Number.isInteger(input.maxStudents) || input.maxStudents < 0) {
      throw new AppError(
        'INVALID_INPUT',
        'Active student account limit must be a non-negative integer.',
        400
      );
    }
    if (
      !Number.isInteger(input.defaultGracePeriodDays) ||
      input.defaultGracePeriodDays < 0
    ) {
      throw new AppError(
        'INVALID_INPUT',
        'Default grace period days must be a non-negative integer.',
        400
      );
    }
    if (input.durationUnit !== 'CUSTOM' && (!Number.isInteger(input.durationValue) || input.durationValue <= 0)) {
      throw new AppError(
        'INVALID_INPUT',
        'Plan duration value must be a positive integer.',
        400
      );
    }

    const dup = await this.store.findPlanByCode(code);
    if (dup) {
      throw new AppError(
        'DUPLICATE_PLAN_CODE',
        `A subscription plan with code ${code} already exists.`,
        409
      );
    }

    const featureEntitlements = normalizeIncomingFeatureMap(
      input.features,
      BASIC_PLAN_DEFAULT_FEATURES
    );
    const violations = findFeatureDependencyViolations(
      featureEntitlements,
      input.featureLevels
    );
    if (violations.length > 0) {
      throw new AppError(
        'FEATURE_DEPENDENCY_VIOLATION',
        violations.map((v) => v.message).join(' '),
        400
      );
    }
    const featureLevels = normalizeIncomingFeatureLevels(
      input.featureLevels,
      featureEntitlements,
      BASIC_PLAN_DEFAULT_LEVELS
    );

    const policy: PlanPolicyConfig = {
      customStartPolicy:
        input.policy?.customStartPolicy === 'ALLOW_CUSTOM_START'
          ? 'ALLOW_CUSTOM_START'
          : DEFAULT_PLAN_POLICY.customStartPolicy,
      renewalPolicy:
        input.policy?.renewalPolicy === 'MANUAL' ||
        input.policy?.renewalPolicy === 'AUTO_INVOICE'
          ? input.policy.renewalPolicy
          : DEFAULT_PLAN_POLICY.renewalPolicy,
      upgradeEligible:
        input.policy?.upgradeEligible ?? DEFAULT_PLAN_POLICY.upgradeEligible,
      downgradeEligible:
        input.policy?.downgradeEligible ?? DEFAULT_PLAN_POLICY.downgradeEligible,
      acceptNewSubscriptions:
        input.policy?.acceptNewSubscriptions ??
        DEFAULT_PLAN_POLICY.acceptNewSubscriptions,
      acceptUpgradeRequests:
        input.policy?.acceptUpgradeRequests ??
        DEFAULT_PLAN_POLICY.acceptUpgradeRequests,
    };

    const now = new Date();
    const billingCycle = input.durationUnit === 'YEARS' ? 'ANNUAL' : 'MONTHLY';

    const created = await this.store.createPlanWithVersion({
      code,
      name,
      subtitle: input.subtitle?.trim() || null,
      description: input.description?.trim() || null,
      recommendedLabel: input.recommendedLabel?.trim() || null,
      isRecommended: Boolean(input.isRecommended),
      billingCycle,
      durationValue: Math.max(1, input.durationValue || 1),
      durationUnit: input.durationUnit,
      pricePaise: input.pricePaise,
      currency: (input.currency || 'INR').trim().toUpperCase(),
      maxBuildings: input.maxBuildings,
      maxStudents: input.maxStudents,
      defaultGracePeriodDays: input.defaultGracePeriodDays,
      policy,
      storageQuotaBytes: input.storageQuotaBytes ?? 2_147_483_648,
      displayOrder: input.displayOrder ?? 100,
      featureEntitlements,
      featureLevels,
      actorUserId: input.actorUserId,
      now,
    });

    await this.store.insertAuditLog({
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'SUBSCRIPTION_PLAN_CREATED',
      newStateJson: {
        planId: created.plan.id,
        code: created.plan.code,
        versionNumber: 1,
        maxBuildings: created.version.maxBuildings,
        maxStudents: created.version.maxStudents,
        pricePaise: created.version.pricePaise,
        featureLevels,
      },
    });

    return created;
  }

  /**
   * Publishes a new immutable plan version without modifying active subscribers
   * currently pinned to prior versions.
   */
  async updatePlanAsNewVersion(input: {
    actorUserId: string;
    planId: string;
    name?: string;
    subtitle?: string | null;
    description?: string | null;
    recommendedLabel?: string | null;
    isRecommended?: boolean;
    durationValue?: number;
    durationUnit?: DurationUnit;
    pricePaise?: number;
    currency?: string;
    maxBuildings?: number;
    maxStudents?: number;
    defaultGracePeriodDays?: number;
    policy?: Partial<PlanPolicyConfig>;
    storageQuotaBytes?: number;
    displayOrder?: number;
    features?: Record<string, unknown>;
    featureLevels?: Record<string, unknown>;
    reason?: string;
  }) {
    const plan = await this.store.findPlanById(input.planId);
    if (!plan) {
      throw new AppError('NOT_FOUND', 'Subscription plan not found.', 404);
    }
    const prevVersion = await this.store.findLatestPlanVersion(plan.id);
    const prevFeatures = buildFeatureEntitlementMap(
      prevVersion?.featureEntitlementsJson ?? BASIC_PLAN_DEFAULT_FEATURES
    );

    const nextVersionNumber = plan.currentVersionNumber + 1;
    const durationUnit = input.durationUnit ?? plan.durationUnit;
    const durationValue = input.durationValue ?? plan.durationValue;
    const maxBuildings = input.maxBuildings ?? plan.maxBuildings;
    const maxStudents = input.maxStudents ?? plan.maxStudents ?? 30;
    const pricePaise = input.pricePaise ?? plan.pricePaise;
    const defaultGracePeriodDays =
      input.defaultGracePeriodDays ?? plan.defaultGracePeriodDays;

    if (
      pricePaise < 0 ||
      maxBuildings <= 0 ||
      maxStudents < 0 ||
      defaultGracePeriodDays < 0 ||
      (durationUnit !== 'CUSTOM' && durationValue <= 0)
    ) {
      throw new AppError('INVALID_INPUT', 'Plan version limits/pricing invalid.', 400);
    }

    const features = input.features
      ? normalizeIncomingFeatureMap(input.features, prevFeatures)
      : prevFeatures;

    const violations = findFeatureDependencyViolations(
      features,
      input.featureLevels
    );
    if (violations.length > 0) {
      throw new AppError(
        'FEATURE_DEPENDENCY_VIOLATION',
        violations.map((v) => v.message).join(' '),
        400
      );
    }
    const featureLevels = normalizeIncomingFeatureLevels(
      input.featureLevels,
      features,
      prevVersion?.featureLevelsJson
    );

    const policy: PlanPolicyConfig = {
      customStartPolicy:
        input.policy?.customStartPolicy ?? plan.customStartPolicy,
      renewalPolicy: input.policy?.renewalPolicy ?? plan.renewalPolicy,
      upgradeEligible: input.policy?.upgradeEligible ?? plan.upgradeEligible,
      downgradeEligible:
        input.policy?.downgradeEligible ?? plan.downgradeEligible,
      acceptNewSubscriptions:
        input.policy?.acceptNewSubscriptions ?? plan.acceptNewSubscriptions,
      acceptUpgradeRequests:
        input.policy?.acceptUpgradeRequests ?? plan.acceptUpgradeRequests,
    };

    const now = new Date();
    const updated = await this.store.createNewPlanVersion({
      planId: plan.id,
      versionNumber: nextVersionNumber,
      name: (input.name ?? plan.name).trim(),
      subtitle:
        input.subtitle !== undefined
          ? input.subtitle?.trim() || null
          : plan.subtitle,
      description:
        input.description !== undefined
          ? input.description?.trim() || null
          : plan.description,
      recommendedLabel:
        input.recommendedLabel !== undefined
          ? input.recommendedLabel?.trim() || null
          : plan.recommendedLabel,
      isRecommended:
        input.isRecommended !== undefined
          ? input.isRecommended
          : plan.isRecommended,
      billingCycle: durationUnit === 'YEARS' ? 'ANNUAL' : 'MONTHLY',
      durationValue: Math.max(1, durationValue),
      durationUnit,
      pricePaise,
      currency: (input.currency ?? plan.currency).trim().toUpperCase(),
      maxBuildings,
      maxStudents,
      defaultGracePeriodDays,
      policy,
      storageQuotaBytes: input.storageQuotaBytes ?? plan.storageQuotaBytes,
      displayOrder: input.displayOrder ?? plan.displayOrder,
      featureEntitlements: features,
      featureLevels,
      actorUserId: input.actorUserId,
      now,
    });

    await this.store.insertAuditLog({
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'SUBSCRIPTION_PLAN_VERSION_PUBLISHED',
      previousStateJson: prevVersion
        ? {
            versionNumber: prevVersion.versionNumber,
            pricePaise: prevVersion.pricePaise,
            maxBuildings: prevVersion.maxBuildings,
            maxStudents: prevVersion.maxStudents,
          }
        : undefined,
      newStateJson: {
        planId: plan.id,
        code: plan.code,
        versionNumber: nextVersionNumber,
        pricePaise,
        maxBuildings,
        maxStudents,
        featureLevels,
      },
      reason: input.reason ?? null,
    });

    return updated;
  }

  async setPlanLifecycleStatus(input: {
    actorUserId: string;
    planId: string;
    lifecycleStatus: PlanLifecycleStatus;
    reason?: string;
  }): Promise<SubscriptionPlanRecord> {
    const plan = await this.store.findPlanById(input.planId);
    if (!plan) {
      throw new AppError('NOT_FOUND', 'Subscription plan not found.', 404);
    }
    const updated = await this.store.updatePlanLifecycle({
      planId: plan.id,
      lifecycleStatus: input.lifecycleStatus,
      now: new Date(),
    });
    await this.store.insertAuditLog({
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: `SUBSCRIPTION_PLAN_${input.lifecycleStatus}`,
      previousStateJson: { lifecycleStatus: plan.lifecycleStatus },
      newStateJson: { lifecycleStatus: updated.lifecycleStatus, planId: plan.id },
      reason: input.reason ?? null,
    });
    return updated;
  }

  /**
   * Synchronizes expired / grace-period state idempotently without ever deleting
   * existing hostel buildings, student accounts, or invoices.
   */
  async evaluateAndSyncSubscription(
    sub: HostelSubscriptionRecord,
    now = new Date()
  ): Promise<HostelSubscriptionRecord> {
    if (sub.status === 'SUSPENDED' || sub.status === 'CANCELLED') {
      return sub;
    }

    const periodEnd = sub.currentPeriodEnd;
    const graceUntil =
      sub.graceUntil ?? addDays(periodEnd, sub.gracePeriodDays);

    if (now <= periodEnd) {
      return sub;
    }

    if (now <= graceUntil) {
      if (sub.status !== 'GRACE_PERIOD' || sub.restrictionMode !== 'GRACE_LOCK_NEW_CAPACITY') {
        const updated = await this.store.updateSubscription(sub.id, {
          status: 'GRACE_PERIOD',
          restrictionMode: 'GRACE_LOCK_NEW_CAPACITY',
          graceUntil,
          expiredAt: sub.expiredAt ?? periodEnd,
          updatedAt: now,
        });
        const existingRenewalLog = await this.store.findRenewalByReasonKey(
          sub.id,
          'GRACE_ENTERED',
          periodEnd
        );
        if (!existingRenewalLog) {
          await this.store.insertRenewal({
            hostelId: sub.hostelId,
            subscriptionId: sub.id,
            requestId: null,
            paymentId: null,
            planId: sub.planId,
            planVersionId: sub.planVersionId!,
            planCode: sub.planCode ?? 'PLAN',
            planVersionNumber: sub.planVersionNumber,
            actionType: 'GRACE_ENTERED',
            agreedPricePaise: sub.agreedPricePaise,
            currency: sub.currency,
            periodStart: sub.currentPeriodStart,
            periodEnd,
            graceUntil,
            maxBuildingsSnapshot: sub.maxBuildingsSnapshot,
            maxStudentsSnapshot: sub.maxStudentsSnapshot,
            actorPlatformUserId: null,
            reason: 'Subscription period ended; entered configured grace period.',
          });
        }
        return updated;
      }
      return sub;
    }

    // Past graceUntil -> mark PAST_DUE + RESTRICTED
    if (sub.status !== 'PAST_DUE' || sub.restrictionMode !== 'RESTRICTED') {
      const updated = await this.store.updateSubscription(sub.id, {
        status: 'PAST_DUE',
        restrictionMode: 'RESTRICTED',
        graceUntil,
        expiredAt: sub.expiredAt ?? periodEnd,
        updatedAt: now,
      });
      const existingRestricted = await this.store.findRenewalByReasonKey(
        sub.id,
        'RESTRICTED',
        periodEnd
      );
      if (!existingRestricted) {
        await this.store.insertRenewal({
          hostelId: sub.hostelId,
          subscriptionId: sub.id,
          requestId: null,
          paymentId: null,
          planId: sub.planId,
          planVersionId: sub.planVersionId!,
          planCode: sub.planCode ?? 'PLAN',
          planVersionNumber: sub.planVersionNumber,
          actionType: 'RESTRICTED',
          agreedPricePaise: sub.agreedPricePaise,
          currency: sub.currency,
          periodStart: sub.currentPeriodStart,
          periodEnd,
          graceUntil,
          maxBuildingsSnapshot: sub.maxBuildingsSnapshot,
          maxStudentsSnapshot: sub.maxStudentsSnapshot,
          actorPlatformUserId: null,
          reason: 'Grace period elapsed; subscription restricted awaiting renewal.',
        });
      }
      return updated;
    }

    return sub;
  }

  async getTenantEntitlementSnapshot(
    hostelId: string
  ): Promise<TenantEntitlementSnapshot> {
    const rawSub =
      (await this.store.findCurrentSubscriptionForHostel(hostelId)) ??
      (await this.store.findLatestSubscriptionForHostel(hostelId));

    if (!rawSub) {
      return {
        hostelId,
        hasSubscription: false,
        subscriptionId: null,
        planId: null,
        planCode: null,
        planName: null,
        planVersionId: null,
        planVersionNumber: null,
        rawStatus: null,
        effectiveLifecycle: 'NONE',
        restrictionMode: 'RESTRICTED',
        agreedPricePaise: 0,
        currency: 'INR',
        currentPeriodStart: null,
        currentPeriodEnd: null,
        gracePeriodDays: 0,
        graceUntil: null,
        daysUntilExpiry: null,
        renewalReminderDue: false,
        maxBuildings: 0,
        maxStudents: 0,
        features: buildFeatureEntitlementMap({}, false),
        featureLevels: {},
      };
    }

    const now = new Date();
    const sub = await this.evaluateAndSyncSubscription(rawSub, now);
    const msPerDay = 86_400_000;
    const daysUntilExpiry = Math.ceil(
      (sub.currentPeriodEnd.getTime() - now.getTime()) / msPerDay
    );

    let effectiveLifecycle: TenantEntitlementSnapshot['effectiveLifecycle'] =
      'ACTIVE';
    if (sub.status === 'SUSPENDED' || sub.status === 'CANCELLED') {
      effectiveLifecycle = 'SUSPENDED';
    } else if (sub.status === 'GRACE_PERIOD') {
      effectiveLifecycle = 'GRACE_PERIOD';
    } else if (sub.status === 'PAST_DUE' || sub.restrictionMode === 'RESTRICTED') {
      effectiveLifecycle = 'RESTRICTED';
    } else if (now > sub.currentPeriodEnd) {
      effectiveLifecycle = 'EXPIRED';
    }

    const version = sub.planVersionId
      ? await this.store.findPlanVersionById(sub.planVersionId)
      : null;

    const features = sub.featureEntitlementsSnapshot
      ? sub.featureEntitlementsSnapshot
      : version
        ? buildFeatureEntitlementMap(version.featureEntitlementsJson ?? {}, true)
        : buildFeatureEntitlementMap({}, false);

    // Disabled features must NEVER grant any capability level access.
    const featureLevels = normalizeIncomingFeatureLevels(
      sub.featureLevelsSnapshot ?? version?.featureLevelsJson ?? {},
      features
    );

    return {
      hostelId,
      hasSubscription: true,
      subscriptionId: sub.id,
      planId: sub.planId,
      planCode: sub.planCode ?? null,
      planName: sub.planName ?? null,
      planVersionId: sub.planVersionId,
      planVersionNumber: sub.planVersionNumber,
      rawStatus: sub.status,
      effectiveLifecycle,
      restrictionMode: sub.restrictionMode,
      agreedPricePaise: sub.agreedPricePaise,
      currency: sub.currency,
      currentPeriodStart: sub.currentPeriodStart.toISOString(),
      currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
      gracePeriodDays: sub.gracePeriodDays,
      graceUntil: sub.graceUntil ? sub.graceUntil.toISOString() : null,
      daysUntilExpiry,
      renewalReminderDue: daysUntilExpiry <= 7,
      maxBuildings: sub.maxBuildingsSnapshot,
      maxStudents: sub.maxStudentsSnapshot,
      features,
      featureLevels,
    };
  }

  async assertFeatureAllowed(
    hostelId: string,
    featureKey: FeatureKey
  ): Promise<void> {
    const snap = await this.getTenantEntitlementSnapshot(hostelId);
    if (!snap.hasSubscription) {
      throw new AppError(
        'SUBSCRIPTION_REQUIRED',
        'No platform subscription is active for this hostel. Contact Super Master to assign a plan.',
        403
      );
    }
    if (snap.effectiveLifecycle === 'SUSPENDED') {
      throw new AppError(
        'SUBSCRIPTION_SUSPENDED',
        'Hostel subscription is currently suspended.',
        403
      );
    }
    if (!snap.features[featureKey]) {
      throw new AppError(
        'FEATURE_NOT_ENTITLED',
        `Feature ${featureKey} is not enabled on your current subscription plan (${snap.planName ?? 'Current'}). Request a plan upgrade to unlock it.`,
        403
      );
    }
  }

  async assertFeatureLevelAtLeast(
    hostelId: string,
    featureKey: FeatureKey,
    minimumLevel: FeatureLevel
  ): Promise<FeatureLevel> {
    const snap = await this.getTenantEntitlementSnapshot(hostelId);
    if (!snap.hasSubscription) {
      throw new AppError(
        'SUBSCRIPTION_REQUIRED',
        'No platform subscription is active for this hostel. Contact Super Master to assign a plan.',
        403
      );
    }
    if (snap.effectiveLifecycle === 'SUSPENDED') {
      throw new AppError(
        'SUBSCRIPTION_SUSPENDED',
        'Hostel subscription is currently suspended.',
        403
      );
    }
    if (!snap.features[featureKey]) {
      throw new AppError(
        'FEATURE_NOT_ENTITLED',
        `Feature ${featureKey} is disabled on your current subscription plan; level ${minimumLevel} access is denied.`,
        403
      );
    }
    const grantedLevel = snap.featureLevels[featureKey] ?? 'BASIC';
    if (FEATURE_LEVEL_RANK[grantedLevel] < FEATURE_LEVEL_RANK[minimumLevel]) {
      throw new AppError(
        'FEATURE_LEVEL_INSUFFICIENT',
        `Feature ${featureKey} requires level ${minimumLevel}, but current plan provides ${grantedLevel}.`,
        403
      );
    }
    return grantedLevel;
  }

  private assertCapacityWritable(
    snap: TenantEntitlementSnapshot,
    resourceLabel: string
  ): void {
    if (!snap.hasSubscription) {
      throw new AppError(
        'SUBSCRIPTION_REQUIRED',
        `An active platform subscription is required before registering ${resourceLabel}.`,
        403
      );
    }
    if (snap.effectiveLifecycle === 'SUSPENDED') {
      throw new AppError(
        'SUBSCRIPTION_SUSPENDED',
        `Subscription is suspended; cannot register ${resourceLabel}.`,
        403
      );
    }
    if (snap.effectiveLifecycle === 'RESTRICTED') {
      throw new AppError(
        'SUBSCRIPTION_EXPIRED',
        `Subscription grace period has expired; renew your subscription before registering ${resourceLabel}.`,
        403
      );
    }
    if (snap.effectiveLifecycle === 'GRACE_PERIOD') {
      throw new AppError(
        'GRACE_PERIOD_CAPACITY_LOCKED',
        `Subscription is in grace period until ${snap.graceUntil?.slice(0, 10) ?? 'expiry'}. Existing operations remain available, but new ${resourceLabel} cannot be added until renewal.`,
        403
      );
    }
  }

  async assertCanCreateBuilding(
    hostelId: string,
    currentBuildingCount: number
  ): Promise<TenantEntitlementSnapshot> {
    const snap = await this.getTenantEntitlementSnapshot(hostelId);
    this.assertCapacityWritable(snap, 'buildings');
    if (!snap.features.BUILDING_MANAGEMENT) {
      throw new AppError(
        'FEATURE_NOT_ENTITLED',
        'Building Management is not included in the current subscription plan.',
        403
      );
    }
    if (currentBuildingCount >= snap.maxBuildings) {
      throw new AppError(
        'ENTITLEMENT_LIMIT_EXCEEDED',
        `Building limit reached (${currentBuildingCount}/${snap.maxBuildings} on ${snap.planName ?? 'current'} plan). Upgrade your subscription to add more buildings.`,
        403
      );
    }
    return snap;
  }

  async assertCanActivateStudentAccount(
    hostelId: string,
    currentActiveStudentCount: number
  ): Promise<TenantEntitlementSnapshot> {
    const snap = await this.getTenantEntitlementSnapshot(hostelId);
    this.assertCapacityWritable(snap, 'active student accounts');
    if (!snap.features.STUDENT_MANAGEMENT) {
      throw new AppError(
        'FEATURE_NOT_ENTITLED',
        'Student Management is not included in the current subscription plan.',
        403
      );
    }
    if (currentActiveStudentCount >= snap.maxStudents) {
      throw new AppError(
        'ENTITLEMENT_LIMIT_EXCEEDED',
        `Active student account limit reached (${currentActiveStudentCount}/${snap.maxStudents} on ${snap.planName ?? 'current'} plan). Deactivate unused student accounts or upgrade your subscription.`,
        403
      );
    }
    return snap;
  }

  /**
   * Direct Super Master plan assignment / upgrade / downgrade / renewal with confirmed payment or manual authorization.
   */
  async assignOrUpdateSubscription(input: {
    actorUserId: string;
    hostelId: string;
    planId: string;
    planVersionId?: string | null;
    durationValue?: number;
    durationUnit?: DurationUnit;
    customStartDate?: string | null;
    customEndDate?: string | null;
    agreedPricePaise?: number;
    gracePeriodDays?: number;
    paymentReference?: string;
    verificationReason?: string;
    actionType?:
      | 'ASSIGNED'
      | 'UPGRADED'
      | 'DOWNGRADED'
      | 'RENEWED'
      | 'VERSION_MIGRATED';
    notes?: string | null;
  }): Promise<{
    subscription: HostelSubscriptionRecord;
    payment: SubscriptionPaymentRecord | null;
  }> {
    const hostel = await this.store.findHostelBasic(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const plan = await this.store.findPlanById(input.planId);
    if (!plan) {
      throw new AppError('NOT_FOUND', 'Subscription plan not found.', 404);
    }
    const version = input.planVersionId
      ? await this.store.findPlanVersionById(input.planVersionId)
      : await this.store.findLatestPlanVersion(plan.id);
    if (!version || version.planId !== plan.id) {
      throw new AppError('NOT_FOUND', 'Subscription plan version not found.', 404);
    }

    const agreedPricePaise = input.agreedPricePaise ?? version.pricePaise;
    if (agreedPricePaise > 0 && !(input.verificationReason && input.verificationReason.trim().length >= 3)) {
      throw new AppError(
        'PAYMENT_CONFIRMATION_REQUIRED',
        'Paid subscription assignment requires verified payment or an authorized Super Master confirmation reason.',
        400
      );
    }

    const now = new Date();
    const existing =
      (await this.store.findCurrentSubscriptionForHostel(hostel.hostelId)) ??
      (await this.store.findLatestSubscriptionForHostel(hostel.hostelId));

    const startDate = input.customStartDate
      ? new Date(input.customStartDate)
      : input.actionType === 'RENEWED' &&
          existing &&
          existing.currentPeriodEnd > now
        ? existing.currentPeriodEnd
        : now;
    if (Number.isNaN(startDate.getTime())) {
      throw new AppError('INVALID_INPUT', 'Invalid start date.', 400);
    }

    const durationUnit = input.durationUnit ?? version.durationUnit;
    const durationValue = input.durationValue ?? version.durationValue;
    const customEnd = input.customEndDate ? new Date(input.customEndDate) : null;
    if (customEnd && Number.isNaN(customEnd.getTime())) {
      throw new AppError('INVALID_INPUT', 'Invalid custom end date.', 400);
    }

    const periodEnd = computeSubscriptionPeriodEnd({
      startDate,
      durationValue,
      durationUnit,
      customEndDate: customEnd,
    });
    const gracePeriodDays = input.gracePeriodDays ?? version.gracePeriodDays;
    const graceUntil = addDays(periodEnd, gracePeriodDays);
    const features = buildFeatureEntitlementMap(version.featureEntitlementsJson);
    const featureLevels: FeatureLevelMap = normalizeIncomingFeatureLevels(
      version.featureLevelsJson,
      features
    );

    let subscription: HostelSubscriptionRecord;
    const actionType =
      input.actionType ?? (existing ? 'UPGRADED' : 'ASSIGNED');

    if (
      existing &&
      ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD'].includes(existing.status)
    ) {
      subscription = await this.store.updateSubscription(existing.id, {
        planId: plan.id,
        planVersionId: version.id,
        planVersionNumber: version.versionNumber,
        status: 'ACTIVE',
        restrictionMode: 'NONE',
        agreedPricePaise,
        currency: version.currency,
        customDurationValue: durationValue,
        customDurationUnit: durationUnit,
        gracePeriodDays,
        maxBuildingsSnapshot: version.maxBuildings,
        maxStudentsSnapshot: version.maxStudents,
        featureEntitlementsSnapshot: features,
        featureLevelsSnapshot: featureLevels,
        currentPeriodStart: startDate,
        currentPeriodEnd: periodEnd,
        graceUntil,
        expiredAt: null,
        suspendedAt: null,
        activatedByPlatformUserId: input.actorUserId,
        activatedAt: now,
        renewalCount:
          actionType === 'RENEWED'
            ? existing.renewalCount + 1
            : existing.renewalCount,
        notes: input.notes ?? existing.notes,
        updatedAt: now,
      });
    } else {
      subscription = await this.store.createSubscription({
        hostelId: hostel.hostelId,
        planId: plan.id,
        planVersionId: version.id,
        planVersionNumber: version.versionNumber,
        status: 'ACTIVE',
        restrictionMode: 'NONE',
        agreedPricePaise,
        currency: version.currency,
        customDurationValue: durationValue,
        customDurationUnit: durationUnit,
        gracePeriodDays,
        maxBuildingsSnapshot: version.maxBuildings,
        maxStudentsSnapshot: version.maxStudents,
        featureEntitlementsSnapshot: features,
        featureLevelsSnapshot: featureLevels,
        currentPeriodStart: startDate,
        currentPeriodEnd: periodEnd,
        graceUntil,
        activatedByPlatformUserId: input.actorUserId,
        activatedAt: now,
        notes: input.notes ?? null,
      });
    }

    let payment: SubscriptionPaymentRecord | null = null;
    if (agreedPricePaise > 0) {
      payment = await this.store.createPayment({
        hostelId: hostel.hostelId,
        subscriptionId: subscription.id,
        requestId: null,
        paymentReference:
          input.paymentReference?.trim() ||
          `MANUAL-${hostel.hostelSlug.toUpperCase()}-${Date.now()}`,
        gatewayOrderId: null,
        gatewayPaymentId: null,
        amountPaise: agreedPricePaise,
        currency: version.currency,
        status: 'VERIFIED',
        verificationSource: 'SUPER_MASTER_MANUAL',
        verifiedByPlatformUserId: input.actorUserId,
        verifiedByReason: input.verificationReason!.trim(),
        webhookEventId: null,
        paidAt: now,
        verifiedAt: now,
        idempotencyKey: null,
      });
    }

    await this.store.insertRenewal({
      hostelId: hostel.hostelId,
      subscriptionId: subscription.id,
      requestId: null,
      paymentId: payment?.id ?? null,
      planId: plan.id,
      planVersionId: version.id,
      planCode: plan.code,
      planVersionNumber: version.versionNumber,
      actionType,
      agreedPricePaise,
      currency: version.currency,
      periodStart: startDate,
      periodEnd,
      graceUntil,
      maxBuildingsSnapshot: version.maxBuildings,
      maxStudentsSnapshot: version.maxStudents,
      actorPlatformUserId: input.actorUserId,
      reason: input.verificationReason?.trim() || input.notes || null,
    });

    await this.store.insertAuditLog({
      hostelId: hostel.hostelId,
      subscriptionId: subscription.id,
      paymentId: payment?.id ?? null,
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: `SUBSCRIPTION_${actionType}`,
      previousStateJson: existing
        ? {
            planId: existing.planId,
            planVersionNumber: existing.planVersionNumber,
            status: existing.status,
            maxBuildings: existing.maxBuildingsSnapshot,
            maxStudents: existing.maxStudentsSnapshot,
          }
        : undefined,
      newStateJson: {
        planCode: plan.code,
        planVersionNumber: version.versionNumber,
        status: subscription.status,
        maxBuildings: version.maxBuildings,
        maxStudents: version.maxStudents,
        agreedPricePaise,
      },
      reason: input.verificationReason?.trim() || input.notes || null,
    });

    return { subscription, payment };
  }

  async suspendOrRestoreSubscription(input: {
    actorUserId: string;
    subscriptionId: string;
    action: 'SUSPEND' | 'RESTORE';
    reason: string;
  }): Promise<HostelSubscriptionRecord> {
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'A clear reason is required to suspend or restore a subscription.',
        400
      );
    }
    const sub = await this.store.findSubscriptionById(input.subscriptionId);
    if (!sub) {
      throw new AppError('NOT_FOUND', 'Hostel subscription not found.', 404);
    }

    const now = new Date();
    if (input.action === 'SUSPEND') {
      const updated = await this.store.updateSubscription(sub.id, {
        status: 'SUSPENDED',
        restrictionMode: 'SUSPENDED',
        suspendedAt: now,
        updatedAt: now,
      });
      await this.store.insertRenewal({
        hostelId: sub.hostelId,
        subscriptionId: sub.id,
        requestId: null,
        paymentId: null,
        planId: sub.planId,
        planVersionId: sub.planVersionId!,
        planCode: sub.planCode ?? 'PLAN',
        planVersionNumber: sub.planVersionNumber,
        actionType: 'SUSPENDED',
        agreedPricePaise: sub.agreedPricePaise,
        currency: sub.currency,
        periodStart: sub.currentPeriodStart,
        periodEnd: sub.currentPeriodEnd,
        graceUntil: sub.graceUntil,
        maxBuildingsSnapshot: sub.maxBuildingsSnapshot,
        maxStudentsSnapshot: sub.maxStudentsSnapshot,
        actorPlatformUserId: input.actorUserId,
        reason,
      });
      await this.store.insertAuditLog({
        hostelId: sub.hostelId,
        subscriptionId: sub.id,
        actorPlatformUserId: input.actorUserId,
        actorType: 'SUPER_MASTER',
        action: 'SUBSCRIPTION_SUSPENDED',
        previousStateJson: { status: sub.status },
        newStateJson: { status: 'SUSPENDED' },
        reason,
      });
      return updated;
    }

    // Restore: evaluate dates so expired ones don't bypass validity without renewal
    const graceUntil = sub.graceUntil ?? addDays(sub.currentPeriodEnd, sub.gracePeriodDays);
    const nextStatus =
      now <= sub.currentPeriodEnd
        ? 'ACTIVE'
        : now <= graceUntil
          ? 'GRACE_PERIOD'
          : 'PAST_DUE';
    const nextRestriction =
      nextStatus === 'ACTIVE'
        ? 'NONE'
        : nextStatus === 'GRACE_PERIOD'
          ? 'GRACE_LOCK_NEW_CAPACITY'
          : 'RESTRICTED';

    const updated = await this.store.updateSubscription(sub.id, {
      status: nextStatus,
      restrictionMode: nextRestriction,
      suspendedAt: null,
      updatedAt: now,
    });
    await this.store.insertRenewal({
      hostelId: sub.hostelId,
      subscriptionId: sub.id,
      requestId: null,
      paymentId: null,
      planId: sub.planId,
      planVersionId: sub.planVersionId!,
      planCode: sub.planCode ?? 'PLAN',
      planVersionNumber: sub.planVersionNumber,
      actionType: 'RESTORED',
      agreedPricePaise: sub.agreedPricePaise,
      currency: sub.currency,
      periodStart: sub.currentPeriodStart,
      periodEnd: sub.currentPeriodEnd,
      graceUntil,
      maxBuildingsSnapshot: sub.maxBuildingsSnapshot,
      maxStudentsSnapshot: sub.maxStudentsSnapshot,
      actorPlatformUserId: input.actorUserId,
      reason,
    });
    await this.store.insertAuditLog({
      hostelId: sub.hostelId,
      subscriptionId: sub.id,
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'SUBSCRIPTION_RESTORED',
      previousStateJson: { status: sub.status },
      newStateJson: { status: nextStatus, restrictionMode: nextRestriction },
      reason,
    });
    return updated;
  }

  // --- Hostel Admin Upgrade Request Workflow ---

  async submitUpgradeRequest(input: {
    hostelId: string;
    hostelUserId: string;
    actorEmail: string;
    requestedPlanId: string;
    durationValue?: number;
    durationUnit?: DurationUnit;
    requestNotes?: string | null;
    idempotencyKey?: string | null;
  }): Promise<SubscriptionRequestRecord> {
    if (input.idempotencyKey) {
      const existing = await this.store.findRequestByIdempotencyKey(
        input.idempotencyKey
      );
      if (existing) return existing;
    }

    const plan = await this.store.findPlanById(input.requestedPlanId);
    if (!plan || plan.lifecycleStatus !== 'ACTIVE') {
      throw new AppError(
        'PLAN_UNAVAILABLE',
        'Requested subscription plan is not active.',
        400
      );
    }
    const version = await this.store.findLatestPlanVersion(plan.id);
    if (!version) {
      throw new AppError('NOT_FOUND', 'Plan version missing.', 404);
    }

    const currentSub =
      await this.store.findCurrentSubscriptionForHostel(input.hostelId);
    const requestType = !currentSub
      ? 'INITIAL'
      : currentSub.planId === plan.id
        ? 'RENEWAL'
        : version.maxStudents >= currentSub.maxStudentsSnapshot
          ? 'UPGRADE'
          : 'DOWNGRADE';

    if (requestType === 'INITIAL' && !plan.acceptNewSubscriptions) {
      throw new AppError(
        'PLAN_UNAVAILABLE',
        'This subscription plan does not accept new initial subscriptions.',
        400
      );
    }
    if (requestType === 'UPGRADE' && (!plan.upgradeEligible || !plan.acceptUpgradeRequests)) {
      throw new AppError(
        'PLAN_UNAVAILABLE',
        'This subscription plan is not currently accepting upgrade requests.',
        400
      );
    }
    if (requestType === 'DOWNGRADE' && !plan.downgradeEligible) {
      throw new AppError(
        'PLAN_UNAVAILABLE',
        'Downgrading directly to this plan is disabled by plan policy.',
        400
      );
    }

    const reqRecord = await this.store.createRequest({
      hostelId: input.hostelId,
      currentSubscriptionId: currentSub?.id ?? null,
      requestedPlanId: plan.id,
      requestedPlanVersionId: version.id,
      requestedPlanCode: plan.code,
      requestedPlanName: version.name,
      requestedVersionNumber: version.versionNumber,
      requestedByHostelUserId: input.hostelUserId,
      requestedByEmail: input.actorEmail,
      requestType,
      status: 'PENDING',
      proposedPricePaise: version.pricePaise,
      currency: version.currency,
      durationValue: input.durationValue ?? version.durationValue,
      durationUnit: input.durationUnit ?? version.durationUnit,
      customStartDate: null,
      customEndDate: null,
      requestNotes: input.requestNotes?.trim() || null,
      idempotencyKey: input.idempotencyKey ?? null,
    });

    await this.store.insertAuditLog({
      hostelId: input.hostelId,
      subscriptionId: currentSub?.id ?? null,
      requestId: reqRecord.id,
      actorHostelUserId: input.hostelUserId,
      actorType: 'HOSTEL_ADMIN',
      action: 'SUBSCRIPTION_REQUEST_SUBMITTED',
      newStateJson: {
        requestId: reqRecord.id,
        requestedPlanCode: plan.code,
        requestedVersionNumber: version.versionNumber,
        requestType,
        status: 'PENDING',
      },
      reason: reqRecord.requestNotes,
    });

    return reqRecord;
  }

  async cancelRequestByHostelAdmin(input: {
    hostelId: string;
    hostelUserId: string;
    requestId: string;
    reason?: string | null;
  }): Promise<SubscriptionRequestRecord> {
    const reqRecord = await this.store.findRequestById(input.requestId);
    if (!reqRecord || reqRecord.hostelId !== input.hostelId) {
      throw new AppError(
        'NOT_FOUND',
        'Subscription request not found for this hostel.',
        404
      );
    }
    assertValidRequestTransition(reqRecord.status, 'CANCELLED');
    const now = new Date();
    const updated = await this.store.updateRequest(reqRecord.id, {
      status: 'CANCELLED',
      rejectionReason: input.reason?.trim() || 'Cancelled by Hostel Admin.',
      updatedAt: now,
    });
    await this.store.insertAuditLog({
      hostelId: reqRecord.hostelId,
      requestId: reqRecord.id,
      actorHostelUserId: input.hostelUserId,
      actorType: 'HOSTEL_ADMIN',
      action: 'SUBSCRIPTION_REQUEST_CANCELLED',
      previousStateJson: { status: reqRecord.status },
      newStateJson: { status: 'CANCELLED' },
      reason: input.reason?.trim() || 'Cancelled by Hostel Admin.',
    });
    return updated;
  }

  async reviewUpgradeRequest(input: {
    actorUserId: string;
    requestId: string;
    decision: 'APPROVE' | 'REJECT';
    confirmedPricePaise?: number;
    durationValue?: number;
    durationUnit?: DurationUnit;
    customStartDate?: string | null;
    customEndDate?: string | null;
    reviewNotes?: string | null;
    rejectionReason?: string | null;
  }): Promise<SubscriptionRequestRecord> {
    const reqRecord = await this.store.findRequestById(input.requestId);
    if (!reqRecord) {
      throw new AppError('NOT_FOUND', 'Subscription request not found.', 404);
    }

    const now = new Date();
    if (input.decision === 'REJECT') {
      assertValidRequestTransition(reqRecord.status, 'REJECTED');
      const reason = (input.rejectionReason ?? '').trim();
      if (reason.length < 3) {
        throw new AppError(
          'REASON_REQUIRED',
          'A rejection reason is required.',
          400
        );
      }
      const updated = await this.store.updateRequest(reqRecord.id, {
        status: 'REJECTED',
        reviewedByPlatformUserId: input.actorUserId,
        reviewedAt: now,
        rejectionReason: reason,
        reviewNotes: input.reviewNotes?.trim() || null,
        updatedAt: now,
      });
      await this.store.insertAuditLog({
        hostelId: reqRecord.hostelId,
        requestId: reqRecord.id,
        actorPlatformUserId: input.actorUserId,
        actorType: 'SUPER_MASTER',
        action: 'SUBSCRIPTION_REQUEST_REJECTED',
        previousStateJson: { status: reqRecord.status },
        newStateJson: { status: 'REJECTED' },
        reason,
      });
      return updated;
    }

    assertValidRequestTransition(reqRecord.status, 'APPROVED');
    const confirmedPricePaise =
      input.confirmedPricePaise ?? reqRecord.proposedPricePaise;
    if (!Number.isInteger(confirmedPricePaise) || confirmedPricePaise < 0) {
      throw new AppError('INVALID_INPUT', 'Confirmed price is invalid.', 400);
    }

    const updated = await this.store.updateRequest(reqRecord.id, {
      status: 'APPROVED',
      confirmedPricePaise,
      durationValue: input.durationValue ?? reqRecord.durationValue,
      durationUnit: input.durationUnit ?? reqRecord.durationUnit,
      customStartDate: input.customStartDate
        ? new Date(input.customStartDate)
        : null,
      customEndDate: input.customEndDate ? new Date(input.customEndDate) : null,
      reviewedByPlatformUserId: input.actorUserId,
      reviewedAt: now,
      reviewNotes: input.reviewNotes?.trim() || null,
      updatedAt: now,
    });

    await this.store.insertAuditLog({
      hostelId: reqRecord.hostelId,
      requestId: reqRecord.id,
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'SUBSCRIPTION_REQUEST_APPROVED',
      previousStateJson: { status: reqRecord.status },
      newStateJson: {
        status: 'APPROVED',
        confirmedPricePaise,
        durationValue: updated.durationValue,
        durationUnit: updated.durationUnit,
      },
      reason: input.reviewNotes?.trim() || null,
    });

    return updated;
  }

  async createRequestPaymentOrder(input: {
    actorUserId: string;
    requestId: string;
    idempotencyKey?: string | null;
  }): Promise<{
    request: SubscriptionRequestRecord;
    payment: SubscriptionPaymentRecord;
  }> {
    const reqRecord = await this.store.findRequestById(input.requestId);
    if (!reqRecord) {
      throw new AppError('NOT_FOUND', 'Subscription request not found.', 404);
    }
    if (reqRecord.status !== 'APPROVED' && reqRecord.status !== 'PAYMENT_PENDING') {
      throw new AppError(
        'INVALID_REQUEST_STATE',
        `Request must be APPROVED before initiating payment (current: ${reqRecord.status}).`,
        409
      );
    }

    if (input.idempotencyKey) {
      const existingPay = await this.store.findPaymentByIdempotencyKey(
        input.idempotencyKey
      );
      if (existingPay) {
        return { request: reqRecord, payment: existingPay };
      }
    }

    const existingPending = await this.store.findPaymentByRequestId(reqRecord.id);
    if (existingPending && existingPending.status === 'PENDING') {
      return { request: reqRecord, payment: existingPending };
    }

    const amountPaise =
      reqRecord.confirmedPricePaise ?? reqRecord.proposedPricePaise;
    const now = new Date();
    const orderId = `sub_ord_${reqRecord.hostelId.slice(0, 8)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

    const payment = await this.store.createPayment({
      hostelId: reqRecord.hostelId,
      subscriptionId: reqRecord.currentSubscriptionId,
      requestId: reqRecord.id,
      paymentReference: `REQ-${reqRecord.id.slice(0, 8).toUpperCase()}`,
      gatewayOrderId: orderId,
      gatewayPaymentId: null,
      amountPaise,
      currency: reqRecord.currency,
      status: 'PENDING',
      verificationSource: null,
      verifiedByPlatformUserId: null,
      verifiedByReason: null,
      webhookEventId: null,
      paidAt: null,
      verifiedAt: null,
      idempotencyKey: input.idempotencyKey ?? null,
    });

    const updatedReq =
      reqRecord.status === 'APPROVED'
        ? await this.store.updateRequest(reqRecord.id, {
            status: 'PAYMENT_PENDING',
            updatedAt: now,
          })
        : reqRecord;

    return { request: updatedReq, payment };
  }

  /** Rejects client-submitted browser redirects cleanly — server webhooks or manual Super Master verification only. */
  rejectClientRedirectPaymentConfirmation(): never {
    throw new AppError(
      'PAYMENT_CONFIRMATION_FORBIDDEN',
      'Subscription payments cannot be confirmed from browser redirects. Verified Razorpay webhooks or authorized Super Master confirmation are required.',
      403
    );
  }

  async verifyManualSubscriptionPayment(input: {
    actorUserId: string;
    requestId: string;
    paymentReference: string;
    reason: string;
    amountPaise?: number;
    idempotencyKey?: string | null;
  }): Promise<{
    request: SubscriptionRequestRecord;
    payment: SubscriptionPaymentRecord;
  }> {
    const reason = input.reason.trim();
    const paymentReference = input.paymentReference.trim();
    if (reason.length < 3 || paymentReference.length < 3) {
      throw new AppError(
        'INVALID_INPUT',
        'Payment reference and verification reason are mandatory.',
        400
      );
    }

    const reqRecord = await this.store.findRequestById(input.requestId);
    if (!reqRecord) {
      throw new AppError('NOT_FOUND', 'Subscription request not found.', 404);
    }
    if (
      reqRecord.status === 'PAYMENT_VERIFIED' ||
      reqRecord.status === 'ACTIVATED'
    ) {
      throw new AppError(
        'DUPLICATE_PAYMENT_CONFIRMATION',
        'Payment has already been verified for this subscription request.',
        409
      );
    }
    assertValidRequestTransition(reqRecord.status, 'PAYMENT_VERIFIED');

    if (input.idempotencyKey) {
      const existingPay = await this.store.findPaymentByIdempotencyKey(
        input.idempotencyKey
      );
      if (existingPay) {
        throw new AppError(
          'DUPLICATE_PAYMENT_CONFIRMATION',
          'Duplicate payment verification key.',
          409
        );
      }
    }

    const now = new Date();
    const expectedAmount =
      reqRecord.confirmedPricePaise ?? reqRecord.proposedPricePaise;
    const amountPaise = input.amountPaise ?? expectedAmount;
    const existingPay = await this.store.findPaymentByRequestId(reqRecord.id);

    const payment = existingPay
      ? await this.store.updatePayment(existingPay.id, {
          status: 'VERIFIED',
          verificationSource: 'SUPER_MASTER_MANUAL',
          verifiedByPlatformUserId: input.actorUserId,
          verifiedByReason: reason,
          paidAt: now,
          verifiedAt: now,
          updatedAt: now,
        })
      : await this.store.createPayment({
          hostelId: reqRecord.hostelId,
          subscriptionId: reqRecord.currentSubscriptionId,
          requestId: reqRecord.id,
          paymentReference,
          gatewayOrderId: null,
          gatewayPaymentId: null,
          amountPaise,
          currency: reqRecord.currency,
          status: 'VERIFIED',
          verificationSource: 'SUPER_MASTER_MANUAL',
          verifiedByPlatformUserId: input.actorUserId,
          verifiedByReason: reason,
          webhookEventId: null,
          paidAt: now,
          verifiedAt: now,
          idempotencyKey: input.idempotencyKey ?? null,
        });

    const updatedReq = await this.store.updateRequest(reqRecord.id, {
      status: 'PAYMENT_VERIFIED',
      paymentVerifiedAt: now,
      updatedAt: now,
    });

    await this.store.insertAuditLog({
      hostelId: reqRecord.hostelId,
      requestId: reqRecord.id,
      paymentId: payment.id,
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'SUBSCRIPTION_PAYMENT_VERIFIED_MANUAL',
      previousStateJson: { status: reqRecord.status },
      newStateJson: {
        status: 'PAYMENT_VERIFIED',
        paymentId: payment.id,
        paymentReference,
        amountPaise: payment.amountPaise,
      },
      reason,
    });

    return { request: updatedReq, payment };
  }

  /**
   * Verifies server-to-server Razorpay platform billing webhook using HMAC-SHA256
   * against Control DB `RAZORPAY_PLATFORM_BILLING` encrypted webhook secret.
   */
  async processPlatformPaymentWebhook(input: {
    rawBody: string;
    signatureHeader: string | undefined;
    eventIdHeader: string | undefined;
  }): Promise<{ accepted: true; deduplicated: boolean; status: string }> {
    if (!input.signatureHeader) {
      throw new AppError(
        'WEBHOOK_SIGNATURE_MISSING',
        'Missing platform webhook signature header.',
        401
      );
    }

    const gatewayConfig =
      await this.store.findPlatformBillingGatewayConfig();
    if (!gatewayConfig || !gatewayConfig.encryptedEnvelope) {
      throw new AppError(
        'GATEWAY_NOT_CONFIGURED',
        'Platform Razorpay billing credentials are not configured by Super Master.',
        409
      );
    }

    const aad = buildEnvelopeAad(
      'GLOBAL',
      null,
      'RAZORPAY_PLATFORM_BILLING',
      gatewayConfig.keyVersion ?? this.keyVersion
    );
    const decrypted = JSON.parse(
      await decryptSecretEnvelope({
        envelope: gatewayConfig.encryptedEnvelope,
        masterKeyB64: this.masterKeyB64,
        expectedAad: aad,
      })
    ) as PlatformGatewayCredentialsPayload;

    const expectedHex = await computeHmacSha256Hex(
      decrypted.webhookSecret,
      input.rawBody
    );
    const providedHex = input.signatureHeader.trim().toLowerCase();
    if (!constantTimeEqualStrings(expectedHex, providedHex)) {
      throw new AppError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Platform webhook HMAC signature verification failed.',
        401
      );
    }

    const parsed = JSON.parse(input.rawBody) as {
      eventId?: string;
      event?: string;
      payload?: {
        gatewayOrderId?: string;
        gatewayPaymentId?: string;
        amountPaise?: number;
      };
    };

    const eventId = (
      input.eventIdHeader?.trim() ||
      parsed.eventId?.trim() ||
      ''
    ).slice(0, 160);
    if (!eventId) {
      throw new AppError(
        'INVALID_WEBHOOK_PAYLOAD',
        'Webhook payload missing eventId.',
        400
      );
    }

    const existingEvent = await this.store.findWebhookEvent(
      'RAZORPAY_PLATFORM_BILLING',
      eventId
    );
    if (existingEvent) {
      return {
        accepted: true,
        deduplicated: true,
        status: existingEvent.resultStatus,
      };
    }

    const payloadSha256 = await sha256Hex(input.rawBody);
    const orderId = parsed.payload?.gatewayOrderId?.trim() ?? '';
    const gatewayPaymentId = parsed.payload?.gatewayPaymentId?.trim() ?? '';

    const payment = orderId
      ? await this.store.findPaymentByGatewayOrderId(orderId)
      : null;
    if (!payment) {
      await this.store.recordWebhookEvent({
        provider: 'RAZORPAY_PLATFORM_BILLING',
        eventId,
        eventType: parsed.event ?? 'unknown',
        signatureVerified: true,
        payloadSha256,
        resultStatus: 'IGNORED_UNKNOWN_ORDER',
      });
      return {
        accepted: true,
        deduplicated: false,
        status: 'IGNORED_UNKNOWN_ORDER',
      };
    }

    const duplicatePayment = gatewayPaymentId
      ? await this.store.findPaymentByGatewayPaymentId(gatewayPaymentId)
      : null;
    if (duplicatePayment || payment.status === 'VERIFIED') {
      await this.store.recordWebhookEvent({
        provider: 'RAZORPAY_PLATFORM_BILLING',
        eventId,
        eventType: parsed.event ?? 'payment.captured',
        signatureVerified: true,
        payloadSha256,
        resultStatus: 'DEDUPLICATED_PAYMENT',
      });
      return {
        accepted: true,
        deduplicated: true,
        status: 'DEDUPLICATED_PAYMENT',
      };
    }

    const now = new Date();
    if (parsed.event === 'payment.captured') {
      await this.store.updatePayment(payment.id, {
        gatewayPaymentId: gatewayPaymentId || `rzp_pay_${eventId}`,
        status: 'VERIFIED',
        verificationSource: 'RAZORPAY_WEBHOOK',
        webhookEventId: eventId,
        verifiedByReason: 'Verified via HMAC-SHA256 Razorpay platform webhook.',
        paidAt: now,
        verifiedAt: now,
        updatedAt: now,
      });

      if (payment.requestId) {
        const reqRecord = await this.store.findRequestById(payment.requestId);
        if (
          reqRecord &&
          (reqRecord.status === 'APPROVED' ||
            reqRecord.status === 'PAYMENT_PENDING')
        ) {
          await this.store.updateRequest(reqRecord.id, {
            status: 'PAYMENT_VERIFIED',
            paymentVerifiedAt: now,
            updatedAt: now,
          });
        }
      }

      await this.store.recordWebhookEvent({
        provider: 'RAZORPAY_PLATFORM_BILLING',
        eventId,
        eventType: parsed.event,
        signatureVerified: true,
        payloadSha256,
        resultStatus: 'PAYMENT_VERIFIED',
      });

      await this.store.insertAuditLog({
        hostelId: payment.hostelId,
        requestId: payment.requestId,
        paymentId: payment.id,
        actorType: 'WEBHOOK',
        action: 'SUBSCRIPTION_PAYMENT_VERIFIED_WEBHOOK',
        newStateJson: {
          paymentId: payment.id,
          gatewayOrderId: orderId,
          gatewayPaymentId,
          eventId,
        },
      });

      return {
        accepted: true,
        deduplicated: false,
        status: 'PAYMENT_VERIFIED',
      };
    }

    await this.store.recordWebhookEvent({
      provider: 'RAZORPAY_PLATFORM_BILLING',
      eventId,
      eventType: parsed.event ?? 'payment.failed',
      signatureVerified: true,
      payloadSha256,
      resultStatus: 'PAYMENT_FAILED',
    });

    await this.store.updatePayment(payment.id, {
      status: 'FAILED',
      updatedAt: now,
    });

    return {
      accepted: true,
      deduplicated: false,
      status: 'PAYMENT_FAILED',
    };
  }

  /**
   * Activates a PAYMENT_VERIFIED request, updating/creating `hostel_subscriptions`
   * with new capacity & feature entitlements without deleting historical tenant data.
   */
  async activateVerifiedRequest(input: {
    actorUserId: string;
    requestId: string;
    notes?: string | null;
  }): Promise<{
    request: SubscriptionRequestRecord;
    subscription: HostelSubscriptionRecord;
  }> {
    const reqRecord = await this.store.findRequestById(input.requestId);
    if (!reqRecord) {
      throw new AppError('NOT_FOUND', 'Subscription request not found.', 404);
    }
    if (reqRecord.status === 'ACTIVATED') {
      throw new AppError(
        'DUPLICATE_ACTIVATION',
        'This subscription request has already been activated.',
        409
      );
    }
    if (reqRecord.status !== 'PAYMENT_VERIFIED') {
      throw new AppError(
        'PAYMENT_NOT_VERIFIED',
        `Subscription activation requires verified payment first (current status: ${reqRecord.status}).`,
        409
      );
    }

    const payment = await this.store.findPaymentByRequestId(reqRecord.id);
    if (!payment || payment.status !== 'VERIFIED') {
      throw new AppError(
        'PAYMENT_NOT_VERIFIED',
        'Verified payment record is missing for this subscription request.',
        409
      );
    }

    const version = await this.store.findPlanVersionById(
      reqRecord.requestedPlanVersionId
    );
    if (!version) {
      throw new AppError('NOT_FOUND', 'Requested plan version missing.', 404);
    }

    const now = new Date();
    const existing =
      (await this.store.findCurrentSubscriptionForHostel(reqRecord.hostelId)) ??
      (await this.store.findLatestSubscriptionForHostel(reqRecord.hostelId));
    const startDate = reqRecord.customStartDate ?? now;
    const periodEnd = computeSubscriptionPeriodEnd({
      startDate,
      durationValue: reqRecord.durationValue,
      durationUnit: reqRecord.durationUnit,
      customEndDate: reqRecord.customEndDate,
    });
    const graceUntil = addDays(periodEnd, version.gracePeriodDays);
    const features = buildFeatureEntitlementMap(version.featureEntitlementsJson);
    const featureLevels: FeatureLevelMap = normalizeIncomingFeatureLevels(
      version.featureLevelsJson,
      features
    );
    const agreedPrice =
      reqRecord.confirmedPricePaise ?? reqRecord.proposedPricePaise;

    let subscription: HostelSubscriptionRecord;
    if (
      existing &&
      ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD'].includes(existing.status)
    ) {
      subscription = await this.store.updateSubscription(existing.id, {
        planId: reqRecord.requestedPlanId,
        planVersionId: version.id,
        planVersionNumber: version.versionNumber,
        status: 'ACTIVE',
        restrictionMode: 'NONE',
        agreedPricePaise: agreedPrice,
        currency: reqRecord.currency,
        customDurationValue: reqRecord.durationValue,
        customDurationUnit: reqRecord.durationUnit,
        gracePeriodDays: version.gracePeriodDays,
        maxBuildingsSnapshot: version.maxBuildings,
        maxStudentsSnapshot: version.maxStudents,
        featureEntitlementsSnapshot: features,
        featureLevelsSnapshot: featureLevels,
        currentPeriodStart: startDate,
        currentPeriodEnd: periodEnd,
        graceUntil,
        expiredAt: null,
        suspendedAt: null,
        activatedByPlatformUserId: input.actorUserId,
        activatedAt: now,
        renewalCount:
          reqRecord.requestType === 'RENEWAL'
            ? existing.renewalCount + 1
            : existing.renewalCount,
        notes: input.notes ?? existing.notes,
        updatedAt: now,
      });
    } else {
      subscription = await this.store.createSubscription({
        hostelId: reqRecord.hostelId,
        planId: reqRecord.requestedPlanId,
        planVersionId: version.id,
        planVersionNumber: version.versionNumber,
        status: 'ACTIVE',
        restrictionMode: 'NONE',
        agreedPricePaise: agreedPrice,
        currency: reqRecord.currency,
        customDurationValue: reqRecord.durationValue,
        customDurationUnit: reqRecord.durationUnit,
        gracePeriodDays: version.gracePeriodDays,
        maxBuildingsSnapshot: version.maxBuildings,
        maxStudentsSnapshot: version.maxStudents,
        featureEntitlementsSnapshot: features,
        featureLevelsSnapshot: featureLevels,
        currentPeriodStart: startDate,
        currentPeriodEnd: periodEnd,
        graceUntil,
        activatedByPlatformUserId: input.actorUserId,
        activatedAt: now,
        notes: input.notes ?? null,
      });
    }

    const updatedRequest = await this.store.updateRequest(reqRecord.id, {
      status: 'ACTIVATED',
      activatedAt: now,
      updatedAt: now,
    });

    await this.store.updatePayment(payment.id, {
      subscriptionId: subscription.id,
      updatedAt: now,
    });

    const renewalAction =
      reqRecord.requestType === 'DOWNGRADE'
        ? 'DOWNGRADED'
        : reqRecord.requestType === 'RENEWAL'
          ? 'RENEWED'
          : reqRecord.requestType === 'INITIAL'
            ? 'ACTIVATED'
            : 'UPGRADED';

    await this.store.insertRenewal({
      hostelId: reqRecord.hostelId,
      subscriptionId: subscription.id,
      requestId: reqRecord.id,
      paymentId: payment.id,
      planId: reqRecord.requestedPlanId,
      planVersionId: version.id,
      planCode: reqRecord.requestedPlanCode,
      planVersionNumber: version.versionNumber,
      actionType: renewalAction,
      agreedPricePaise: agreedPrice,
      currency: reqRecord.currency,
      periodStart: startDate,
      periodEnd,
      graceUntil,
      maxBuildingsSnapshot: version.maxBuildings,
      maxStudentsSnapshot: version.maxStudents,
      actorPlatformUserId: input.actorUserId,
      reason: input.notes?.trim() || 'Activated after payment verification.',
    });

    await this.store.insertAuditLog({
      hostelId: reqRecord.hostelId,
      subscriptionId: subscription.id,
      requestId: reqRecord.id,
      paymentId: payment.id,
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'SUBSCRIPTION_REQUEST_ACTIVATED',
      previousStateJson: { requestStatus: 'PAYMENT_VERIFIED' },
      newStateJson: {
        requestStatus: 'ACTIVATED',
        planCode: reqRecord.requestedPlanCode,
        versionNumber: version.versionNumber,
        maxBuildings: version.maxBuildings,
        maxStudents: version.maxStudents,
      },
      reason: input.notes?.trim() || null,
    });

    return { request: updatedRequest, subscription };
  }

  // --- Platform Razorpay Gateway Config (Global, Super Master Only) ---

  async getPlatformBillingGatewaySummary() {
    const cfg = await this.store.findPlatformBillingGatewayConfig();
    const meta = (cfg?.publicMetadata ?? {}) as {
      mode?: 'TEST' | 'LIVE';
      keyIdMasked?: string;
      hasWebhookSecret?: boolean;
    };
    return {
      configured: Boolean(cfg?.encryptedEnvelope),
      status: cfg?.status ?? 'PENDING',
      mode: meta.mode ?? 'TEST',
      keyIdMasked: meta.keyIdMasked ?? null,
      hasWebhookSecret: Boolean(meta.hasWebhookSecret),
      updatedAt: cfg?.updatedAt.toISOString() ?? null,
    };
  }

  async savePlatformBillingGatewayConfig(input: {
    actorUserId: string;
    mode: 'TEST' | 'LIVE';
    keyId: string;
    keySecret: string;
    webhookSecret: string;
  }) {
    const keyId = input.keyId.trim();
    const keySecret = input.keySecret.trim();
    const webhookSecret = input.webhookSecret.trim();
    if (keyId.length < 6 || keySecret.length < 8 || webhookSecret.length < 8) {
      throw new AppError(
        'INVALID_INPUT',
        'Platform Razorpay Key ID, Key Secret, and Webhook Secret must meet minimum security lengths.',
        400
      );
    }

    const aad = buildEnvelopeAad(
      'GLOBAL',
      null,
      'RAZORPAY_PLATFORM_BILLING',
      this.keyVersion
    );
    const encryptedEnvelope = await encryptSecretEnvelope({
      plaintextJson: JSON.stringify({
        keyId,
        keySecret,
        webhookSecret,
        mode: input.mode,
      } satisfies PlatformGatewayCredentialsPayload),
      masterKeyB64: this.masterKeyB64,
      keyVersion: this.keyVersion,
      aad,
    });

    const now = new Date();
    await this.store.upsertPlatformBillingGatewayConfig({
      secretReference: 'global/razorpay-platform-billing',
      encryptedEnvelope,
      keyVersion: this.keyVersion,
      publicMetadata: {
        mode: input.mode,
        keyIdMasked: maskKeyId(keyId),
        hasWebhookSecret: true,
      },
      status: 'ACTIVE',
      now,
    });

    await this.store.insertAuditLog({
      actorPlatformUserId: input.actorUserId,
      actorType: 'SUPER_MASTER',
      action: 'PLATFORM_BILLING_GATEWAY_CONFIGURED',
      newStateJson: { mode: input.mode, keyIdMasked: maskKeyId(keyId) },
    });

    return this.getPlatformBillingGatewaySummary();
  }

  // --- Super Master Dashboard Data Aggregator ---

  async getSuperMasterDashboard() {
    await this.seedInitialPlansIfEmpty();
    const [hostels, plans, rawSubs, requests, payments, renewals, auditLogs, platformGateway] =
      await Promise.all([
        this.store.listHostelsBasic(),
        this.store.listPlans(),
        this.store.listSubscriptions(),
        this.store.listRequests(),
        this.store.listPayments(),
        this.store.listRenewals(),
        this.store.listAuditLogs(undefined, 120),
        this.getPlatformBillingGatewaySummary(),
      ]);

    const now = new Date();
    const subscriptions = await Promise.all(
      rawSubs.map((s) => this.evaluateAndSyncSubscription(s, now))
    );

    const activeCount = subscriptions.filter(
      (s) => s.status === 'ACTIVE' || s.status === 'TRIALING'
    ).length;
    const basicCount = subscriptions.filter(
      (s) => s.planCode === 'BASIC' && s.status !== 'CANCELLED'
    ).length;
    const advancedCount = subscriptions.filter(
      (s) => s.planCode === 'ADVANCED' && s.status !== 'CANCELLED'
    ).length;
    const otherPlanCount = subscriptions.filter(
      (s) =>
        s.planCode !== 'BASIC' &&
        s.planCode !== 'ADVANCED' &&
        s.status !== 'CANCELLED'
    ).length;
    const expiringSoonThreshold = addDays(now, 14);
    const expiringSubscriptions = subscriptions.filter(
      (s) =>
        s.status === 'ACTIVE' && s.currentPeriodEnd <= expiringSoonThreshold
    );
    const expiredOrGrace = subscriptions.filter(
      (s) => s.status === 'GRACE_PERIOD' || s.status === 'PAST_DUE'
    );
    const suspendedCount = subscriptions.filter(
      (s) => s.status === 'SUSPENDED'
    ).length;

    return {
      metrics: {
        totalActiveSubscriptions: activeCount,
        availablePlansCount: plans.filter((p) => p.lifecycleStatus === 'ACTIVE')
          .length,
        totalPlansCount: plans.length,
        basicSubscribers: basicCount,
        advancedSubscribers: advancedCount,
        otherPlanSubscribers: otherPlanCount,
        pendingUpgradeRequests: requests.filter((r) => r.status === 'PENDING')
          .length,
        paymentsAwaitingVerification:
          payments.filter((p) => p.status === 'PENDING').length +
          requests.filter(
            (r) => r.status === 'APPROVED' || r.status === 'PAYMENT_PENDING'
          ).length,
        expiringSubscriptionsCount: expiringSubscriptions.length,
        expiredOrGraceCount: expiredOrGrace.length,
        suspendedSubscriptionsCount: suspendedCount,
      },
      featureCatalog: FEATURE_ENTITLEMENTS,
      hostels,
      plans,
      subscriptions,
      requests,
      payments,
      renewals,
      auditLogs,
      platformGateway,
    };
  }

  async listRenewals(hostelId?: string): Promise<SubscriptionRenewalRecord[]> {
    return this.store.listRenewals(hostelId);
  }

  async listAuditLogs(hostelId?: string, limit = 100): Promise<SubscriptionAuditRecord[]> {
    return this.store.listAuditLogs(hostelId, limit);
  }

  async listRequestsForHostel(
    hostelId: string
  ): Promise<SubscriptionRequestRecord[]> {
    return this.store.listRequests(hostelId);
  }
}
