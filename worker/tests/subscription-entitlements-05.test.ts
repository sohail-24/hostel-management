import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type {
  AllocationHistoryRecord,
  BedRecord,
  BillingAdjustmentRecord,
  BuildingRecord,
  FeeAssignmentRecord,
  FeeOverrideRecord,
  FeePlanRecord,
  FinancialAuditRecord,
  HostelBillingStore,
  InvoiceLineItemRecord,
  InvoiceRecord,
  PricingRuleRecord,
  ProRataCalculationRecord,
  RoomRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationLogRecord,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import {
  computeHmacSha256Hex,
  TenantPaymentGatewayService,
  type CapturedPaymentRecord,
  type PaymentAttemptRecord,
  type PaymentRefundRecord,
  type StoredPaymentGatewayRecord,
} from '@worker/modules/billing/payment-gateway.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import {
  ADVANCED_PLAN_DEFAULT_FEATURES,
  BASIC_PLAN_DEFAULT_FEATURES,
} from '@worker/modules/subscriptions/entitlements';
import type {
  HostelSubscriptionRecord,
  PlatformBillingGatewayRecord,
  SubscriptionAuditRecord,
  SubscriptionPaymentRecord,
  SubscriptionPlanRecord,
  SubscriptionPlanVersionRecord,
  SubscriptionRenewalRecord,
  SubscriptionRequestRecord,
  SubscriptionStore,
} from '@worker/modules/subscriptions/subscription.repository';
import { PlatformSubscriptionService } from '@worker/modules/subscriptions/subscription.service';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';

function createEphemeralTestKek(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createInMemorySubscriptionStore(
  hostelList: Array<{
    hostelId: string;
    hostelSlug: string;
    hostelName: string;
    status: string;
  }>
): SubscriptionStore {
  const state = {
    plans: [] as SubscriptionPlanRecord[],
    versions: [] as SubscriptionPlanVersionRecord[],
    subscriptions: [] as HostelSubscriptionRecord[],
    requests: [] as SubscriptionRequestRecord[],
    payments: [] as SubscriptionPaymentRecord[],
    webhooks: [] as Array<{ id: string; provider: string; eventId: string; resultStatus: string }>,
    renewals: [] as SubscriptionRenewalRecord[],
    audits: [] as SubscriptionAuditRecord[],
    gateway: null as PlatformBillingGatewayRecord | null,
  };
  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  const hydrateSub = (s: HostelSubscriptionRecord): HostelSubscriptionRecord => {
    const h = hostelList.find((x) => x.hostelId === s.hostelId);
    const pl = state.plans.find((x) => x.id === s.planId);
    return {
      ...s,
      hostelSlug: h?.hostelSlug,
      hostelName: h?.hostelName,
      planCode: pl?.code,
      planName: pl?.name,
    };
  };

  return {
    async listHostelsBasic() {
      return [...hostelList];
    },
    async findHostelBasic(hostelId) {
      return hostelList.find((h) => h.hostelId === hostelId) ?? null;
    },
    async listPlans() {
      return state.plans.map((p) => ({
        ...p,
        versions: state.versions
          .filter((v) => v.planId === p.id)
          .sort((a, b) => b.versionNumber - a.versionNumber),
      }));
    },
    async findPlanById(id) {
      return state.plans.find((p) => p.id === id) ?? null;
    },
    async findPlanByCode(code) {
      return state.plans.find((p) => p.code === code) ?? null;
    },
    async findPlanVersionById(versionId) {
      return state.versions.find((v) => v.id === versionId) ?? null;
    },
    async findLatestPlanVersion(planId) {
      return (
        state.versions
          .filter((v) => v.planId === planId)
          .sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null
      );
    },
    async createPlanWithVersion(input) {
      const policy = input.policy ?? {};
      const featureLevels = (input.featureLevels ?? {}) as Record<string, string>;
      const plan: SubscriptionPlanRecord = {
        id: nextId('plan'),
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
      };
      const version: SubscriptionPlanVersionRecord = {
        id: nextId('pver'),
        planId: plan.id,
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
      };
      state.plans.push(plan);
      state.versions.push(version);
      return { plan, version };
    },
    async createNewPlanVersion(input) {
      const idx = state.plans.findIndex((p) => p.id === input.planId);
      const prev = state.plans[idx]!;
      const policy = input.policy ?? {};
      const featureLevels = (input.featureLevels ?? {}) as Record<string, string>;
      const plan: SubscriptionPlanRecord = {
        ...prev,
        name: input.name,
        subtitle: input.subtitle !== undefined ? input.subtitle : prev.subtitle,
        description: input.description,
        recommendedLabel:
          input.recommendedLabel !== undefined
            ? input.recommendedLabel
            : prev.recommendedLabel,
        isRecommended:
          input.isRecommended !== undefined
            ? input.isRecommended
            : prev.isRecommended,
        customStartPolicy: policy.customStartPolicy ?? prev.customStartPolicy,
        renewalPolicy: policy.renewalPolicy ?? prev.renewalPolicy,
        upgradeEligible: policy.upgradeEligible ?? prev.upgradeEligible,
        downgradeEligible: policy.downgradeEligible ?? prev.downgradeEligible,
        acceptNewSubscriptions:
          policy.acceptNewSubscriptions ?? prev.acceptNewSubscriptions,
        acceptUpgradeRequests:
          policy.acceptUpgradeRequests ?? prev.acceptUpgradeRequests,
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
      };
      state.plans[idx] = plan;
      const version: SubscriptionPlanVersionRecord = {
        id: nextId('pver'),
        planId: plan.id,
        versionNumber: input.versionNumber,
        name: input.name,
        subtitle: plan.subtitle,
        description: input.description,
        recommendedLabel: plan.recommendedLabel,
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
      };
      state.versions.push(version);
      return { plan, version };
    },
    async updatePlanLifecycle(input) {
      const idx = state.plans.findIndex((p) => p.id === input.planId);
      const updated: SubscriptionPlanRecord = {
        ...state.plans[idx]!,
        lifecycleStatus: input.lifecycleStatus,
        isActive: input.lifecycleStatus === 'ACTIVE',
        updatedAt: input.now,
      };
      state.plans[idx] = updated;
      return updated;
    },

    async listSubscriptions() {
      return state.subscriptions.map(hydrateSub);
    },
    async findSubscriptionById(id) {
      const s = state.subscriptions.find((x) => x.id === id);
      return s ? hydrateSub(s) : null;
    },
    async findCurrentSubscriptionForHostel(hostelId) {
      const s = state.subscriptions.find(
        (x) =>
          x.hostelId === hostelId &&
          ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD'].includes(x.status)
      );
      return s ? hydrateSub(s) : null;
    },
    async findLatestSubscriptionForHostel(hostelId) {
      const matches = state.subscriptions.filter((x) => x.hostelId === hostelId);
      const s = matches[0];
      return s ? hydrateSub(s) : null;
    },
    async createSubscription(input) {
      const now = new Date();
      const rec: HostelSubscriptionRecord = {
        id: nextId('sub'),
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
        billingProvider: 'RAZORPAY_PLATFORM_BILLING',
        externalSubscriptionRef: null,
        currentPeriodStart: input.currentPeriodStart,
        currentPeriodEnd: input.currentPeriodEnd,
        graceUntil: input.graceUntil,
        expiredAt: null,
        suspendedAt: null,
        activatedByPlatformUserId: input.activatedByPlatformUserId,
        activatedAt: input.activatedAt,
        renewalCount: 0,
        notes: input.notes,
        createdAt: now,
        updatedAt: now,
      };
      state.subscriptions.unshift(rec);
      return hydrateSub(rec);
    },
    async updateSubscription(id, patch) {
      const idx = state.subscriptions.findIndex((s) => s.id === id);
      const updated = {
        ...state.subscriptions[idx]!,
        ...patch,
        updatedAt: patch.updatedAt ?? new Date(),
      };
      state.subscriptions[idx] = updated;
      return hydrateSub(updated);
    },

    async listRequests(hostelId) {
      return hostelId
        ? state.requests.filter((r) => r.hostelId === hostelId)
        : [...state.requests];
    },
    async findRequestById(id) {
      return state.requests.find((r) => r.id === id) ?? null;
    },
    async findRequestByIdempotencyKey(key) {
      return state.requests.find((r) => r.idempotencyKey === key) ?? null;
    },
    async createRequest(input) {
      const h = hostelList.find((x) => x.hostelId === input.hostelId);
      const now = new Date();
      const rec: SubscriptionRequestRecord = {
        ...input,
        id: nextId('sreq'),
        hostelSlug: h?.hostelSlug,
        hostelName: h?.hostelName,
        confirmedPricePaise: null,
        reviewedByPlatformUserId: null,
        reviewedAt: null,
        reviewNotes: null,
        rejectionReason: null,
        paymentVerifiedAt: null,
        activatedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      state.requests.unshift(rec);
      return rec;
    },
    async updateRequest(id, patch) {
      const idx = state.requests.findIndex((r) => r.id === id);
      const updated = {
        ...state.requests[idx]!,
        ...patch,
        updatedAt: patch.updatedAt ?? new Date(),
      };
      state.requests[idx] = updated;
      return updated;
    },

    async listPayments(hostelId) {
      return hostelId
        ? state.payments.filter((p) => p.hostelId === hostelId)
        : [...state.payments];
    },
    async findPaymentById(id) {
      return state.payments.find((p) => p.id === id) ?? null;
    },
    async findPaymentByRequestId(requestId) {
      return state.payments.find((p) => p.requestId === requestId) ?? null;
    },
    async findPaymentByGatewayOrderId(orderId) {
      return state.payments.find((p) => p.gatewayOrderId === orderId) ?? null;
    },
    async findPaymentByGatewayPaymentId(payId) {
      return state.payments.find((p) => p.gatewayPaymentId === payId) ?? null;
    },
    async findPaymentByIdempotencyKey(key) {
      return state.payments.find((p) => p.idempotencyKey === key) ?? null;
    },
    async createPayment(input) {
      const h = hostelList.find((x) => x.hostelId === input.hostelId);
      const now = new Date();
      const rec: SubscriptionPaymentRecord = {
        ...input,
        id: nextId('spay'),
        hostelSlug: h?.hostelSlug,
        hostelName: h?.hostelName,
        createdAt: now,
        updatedAt: now,
      };
      state.payments.unshift(rec);
      return rec;
    },
    async updatePayment(id, patch) {
      const idx = state.payments.findIndex((p) => p.id === id);
      const updated = {
        ...state.payments[idx]!,
        ...patch,
        updatedAt: patch.updatedAt ?? new Date(),
      };
      state.payments[idx] = updated;
      return updated;
    },

    async findWebhookEvent(provider, eventId) {
      return (
        state.webhooks.find(
          (w) => w.provider === provider && w.eventId === eventId
        ) ?? null
      );
    },
    async recordWebhookEvent(input) {
      state.webhooks.push({ id: nextId('swh'), ...input });
    },

    async listRenewals(hostelId) {
      return hostelId
        ? state.renewals.filter((r) => r.hostelId === hostelId)
        : [...state.renewals];
    },
    async findRenewalByReasonKey(subscriptionId, actionType, periodEnd) {
      return (
        state.renewals.find(
          (r) =>
            r.subscriptionId === subscriptionId &&
            r.actionType === actionType &&
            r.periodEnd.getTime() === periodEnd.getTime()
        ) ?? null
      );
    },
    async insertRenewal(input) {
      const h = hostelList.find((x) => x.hostelId === input.hostelId);
      const rec: SubscriptionRenewalRecord = {
        ...input,
        id: nextId('sren'),
        hostelSlug: h?.hostelSlug,
        hostelName: h?.hostelName,
        createdAt: new Date(),
      };
      state.renewals.unshift(rec);
      return rec;
    },

    async listAuditLogs(hostelId, limit = 100) {
      const list = hostelId
        ? state.audits.filter((a) => a.hostelId === hostelId)
        : state.audits;
      return list.slice(0, limit);
    },
    async insertAuditLog(input) {
      state.audits.unshift({
        id: nextId('saud'),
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
        createdAt: new Date(),
      });
    },

    async findPlatformBillingGatewayConfig() {
      return state.gateway;
    },
    async upsertPlatformBillingGatewayConfig(input) {
      state.gateway = {
        id: state.gateway?.id ?? 'gw-plat-1',
        encryptedEnvelope: input.encryptedEnvelope,
        keyVersion: input.keyVersion,
        publicMetadata: input.publicMetadata,
        status: input.status,
        updatedAt: input.now,
      };
      return state.gateway;
    },
  };
}

function createInMemoryTenantBillingStore(): HostelBillingStore {
  const state = {
    buildings: [] as BuildingRecord[],
    rooms: [] as RoomRecord[],
    beds: [] as BedRecord[],
    students: [] as StudentSummaryRecord[],
    allocations: [] as AllocationHistoryRecord[],
    feePlans: [] as FeePlanRecord[],
    pricingRules: [] as PricingRuleRecord[],
    assignments: [] as FeeAssignmentRecord[],
    overrides: [] as FeeOverrideRecord[],
    invoices: [] as InvoiceRecord[],
    invoiceLines: [] as InvoiceLineItemRecord[],
    proRataCalculations: [] as ProRataCalculationRecord[],
    adjustments: [] as BillingAdjustmentRecord[],
    gateways: [] as StoredPaymentGatewayRecord[],
    attempts: [] as PaymentAttemptRecord[],
    webhookEvents: [] as Array<{ id: string; provider: string; eventId: string; resultStatus: string }>,
    payments: [] as CapturedPaymentRecord[],
    refunds: [] as PaymentRefundRecord[],
    notificationTemplates: [] as NotificationTemplateRecord[],
    notificationLogs: [] as NotificationLogRecord[],
    auditLogs: [] as FinancialAuditRecord[],
  };
  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  return {
    async listBuildings() {
      return [...state.buildings];
    },
    async countBuildings() {
      return state.buildings.length;
    },
    async findBuildingById(id) {
      return state.buildings.find((b) => b.id === id) ?? null;
    },
    async createBuilding(input) {
      // Simulate tiny async yield to truly exercise concurrent interleaving protection
      await Promise.resolve();
      const rec: BuildingRecord = {
        id: nextId('bld'),
        code: input.code,
        name: input.name,
        description: input.description,
        isActive: true,
      };
      state.buildings.push(rec);
      return rec;
    },
    async deleteBuildingById(id) {
      const idx = state.buildings.findIndex((b) => b.id === id);
      if (idx >= 0) state.buildings.splice(idx, 1);
    },
    async listRooms() {
      return [...state.rooms];
    },
    async findRoomById(id) {
      return state.rooms.find((r) => r.id === id) ?? null;
    },
    async createRoom(input) {
      const rec: RoomRecord = {
        id: nextId('rm'),
        buildingId: input.buildingId,
        blockName: input.blockName,
        roomNumber: input.roomNumber,
        floorLabel: input.floorLabel,
        capacity: input.capacity,
        roomType: input.roomType,
        status: 'AVAILABLE',
      };
      state.rooms.push(rec);
      return rec;
    },
    async listBeds() {
      return [...state.beds];
    },
    async findBedById(id) {
      return state.beds.find((b) => b.id === id) ?? null;
    },
    async createBed(input) {
      const rec: BedRecord = {
        id: nextId('bed'),
        roomId: input.roomId,
        bedCode: input.bedCode,
        assignedStudentId: null,
        status: 'VACANT',
      };
      state.beds.push(rec);
      return rec;
    },
    async listStudents() {
      return [...state.students];
    },
    async countActiveStudentAccounts() {
      return state.students.filter((s) => s.accountStatus === 'ACTIVE').length;
    },
    async findStudentById(studentId) {
      return state.students.find((s) => s.studentId === studentId) ?? null;
    },
    async findStudentByUserId(userId) {
      return state.students.find((s) => s.userId === userId) ?? null;
    },
    async createStudentAccount(input) {
      await Promise.resolve();
      const rec: StudentSummaryRecord = {
        studentId: nextId('st'),
        userId: nextId('u'),
        studentCode: input.studentCode,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        residencyStatus: input.checkInDate ? 'ACTIVE' : 'APPLICANT',
        accountStatus: input.activateAccount === false ? 'INVITED' : 'ACTIVE',
        checkInDate: input.checkInDate,
        checkOutDate: null,
        currentAllocation: null,
      };
      state.students.push(rec);
      return rec;
    },
    async setStudentAccountStatus(input) {
      const idx = state.students.findIndex((s) => s.studentId === input.studentId);
      const updated = { ...state.students[idx]!, accountStatus: input.status };
      state.students[idx] = updated;
      return updated;
    },
    async listAllocationsForStudent(studentId) {
      return state.allocations.filter((a) => a.studentId === studentId);
    },
    async findAllocationByIdempotencyKey(key) {
      return state.allocations.find((a) => a.idempotencyKey === key) ?? null;
    },
    async applyAllocationTransition(input) {
      if (input.eventType === 'CHECKOUT') {
        const idx = state.students.findIndex((s) => s.studentId === input.studentId);
        if (idx >= 0) {
          state.students[idx] = {
            ...state.students[idx]!,
            residencyStatus: 'CHECKED_OUT',
            checkOutDate: input.effectiveFrom,
          };
        }
      }
      const rec: AllocationHistoryRecord = {
        id: nextId('alloc'),
        studentId: input.studentId,
        buildingId: input.newBuildingId,
        roomId: input.newRoomId,
        bedId: input.newBedId,
        eventType: input.eventType,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.eventType === 'CHECKOUT' ? input.effectiveFrom : null,
        previousAllocationId: input.previousAllocationId,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.allocations.push(rec);
      return rec;
    },
    async listFeePlans() {
      return [...state.feePlans];
    },
    async findFeePlanById(id) {
      return state.feePlans.find((f) => f.id === id) ?? null;
    },
    async createFeePlan(input) {
      const rec: FeePlanRecord = {
        id: nextId('fp'),
        name: input.name,
        description: input.description,
        billingCycle: input.billingCycle,
        currency: input.currency,
        defaultAmountPaise: input.defaultAmountPaise,
        defaultDiscountPaise: input.defaultDiscountPaise,
        lateFeePaise: input.lateFeePaise,
        gracePeriodDays: input.gracePeriodDays,
        prorationConvention: 'ACTUAL_DAYS',
        isActive: true,
        createdAt: new Date(),
      };
      state.feePlans.push(rec);
      return rec;
    },
    async listPricingRules() {
      return [...state.pricingRules];
    },
    async createPricingRule(input) {
      const rec: PricingRuleRecord = {
        ...input,
        id: nextId('pr'),
        isActive: true,
        createdAt: new Date(),
      };
      state.pricingRules.push(rec);
      return rec;
    },
    async listAssignments() {
      return [];
    },
    async upsertStudentAssignment(input) {
      return {
        id: nextId('asg'),
        studentId: input.studentId,
        feePlanId: input.feePlanId,
        billingCycle: input.billingCycle,
        standardAmountPaise: input.standardAmountPaise,
        currency: input.currency,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: null,
        isActive: true,
        createdAt: new Date(),
      };
    },
    async listOverrides() {
      return [];
    },
    async findActiveOverride() {
      return null;
    },
    async createFeeOverride(input) {
      return {
        id: nextId('ov'),
        studentId: input.studentId,
        assignmentId: input.assignmentId,
        originalStandardAmountPaise: input.originalStandardAmountPaise,
        adjustedAmountPaise: input.adjustedAmountPaise,
        currency: input.currency,
        reason: input.reason,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        previousOverrideId: input.previousOverrideId,
        isActive: true,
        adjustedByUserId: input.actorUserId,
        revokedAt: null,
        createdAt: new Date(),
      };
    },
    async listInvoices() {
      return [...state.invoices];
    },
    async findInvoiceById(id) {
      return state.invoices.find((i) => i.id === id) ?? null;
    },
    async findInvoiceByIdempotencyKey(key) {
      return state.invoices.find((i) => i.idempotencyKey === key) ?? null;
    },
    async findLatestInvoiceForPeriod() {
      return null;
    },
    async createInvoiceWithLineItems(input) {
      const rec: InvoiceRecord = {
        id: nextId('inv'),
        studentId: input.studentId,
        feePlanId: input.feePlanId,
        invoiceNumber: input.invoiceNumber,
        billingCycle: input.billingCycle,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        currency: input.currency,
        billingPeriodLabel: input.billingPeriodLabel,
        subtotalPaise: input.subtotalPaise,
        discountPaise: input.discountPaise,
        lateFeePaise: input.lateFeePaise,
        creditPaise: input.creditPaise,
        amountDuePaise: input.amountDuePaise,
        amountPaidPaise: 0,
        dueDate: input.dueDate,
        status: 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.invoices.push(rec);
      return rec;
    },
    async listInvoiceLineItems() {
      return [];
    },
    async listProRataCalculations() {
      return [];
    },
    async findProRataById() {
      return null;
    },
    async findProRataByIdempotencyKey() {
      return null;
    },
    async saveProRataCalculation(input) {
      return {
        id: nextId('prorata'),
        studentId: input.studentId,
        allocationId: input.allocationId,
        feeRecordId: input.feeRecordId,
        eventType: input.breakdown.eventType,
        billingCycle: input.breakdown.billingCycle,
        periodStart: input.breakdown.periodStart,
        periodEnd: input.breakdown.periodEnd,
        effectiveDate: input.breakdown.effectiveDate,
        previousAccommodationLabel: input.breakdown.previousAccommodationLabel,
        previousRatePaise: input.breakdown.previousRatePaise,
        newAccommodationLabel: input.breakdown.newAccommodationLabel,
        newRatePaise: input.breakdown.newRatePaise,
        daysInPeriod: input.breakdown.daysInPeriod,
        previousDaysCharged: input.breakdown.previousDaysCharged,
        newDaysCharged: input.breakdown.newDaysCharged,
        previousChargePaise: input.breakdown.previousChargePaise,
        newChargePaise: input.breakdown.newChargePaise,
        netAdjustmentPaise: input.breakdown.netAdjustmentPaise,
        dayCountConvention: input.breakdown.dayCountConvention,
        mode: input.mode,
        status: input.status,
        breakdownJson: input.breakdown,
        idempotencyKey: input.idempotencyKey,
        postedAt: null,
        createdAt: new Date(),
      };
    },
    async markProRataPosted() {
      throw new Error('Not used');
    },
    async listAdjustments() {
      return [];
    },
    async findAdjustmentByIdempotencyKey() {
      return null;
    },
    async findAdjustmentByProRataId() {
      return null;
    },
    async applyBillingAdjustment() {
      throw new Error('Not used');
    },
    async listPayments() {
      return [...state.payments];
    },
    async listPaymentAttempts() {
      return [];
    },
    async listRefunds() {
      return [];
    },
    async listAuditLogs() {
      return [...state.auditLogs];
    },
    async listTemplates() {
      return [...state.notificationTemplates];
    },
    async findTemplateByEvent() {
      return null;
    },
    async upsertTemplate(input) {
      return { id: nextId('tpl'), ...input, updatedAt: input.now };
    },
    async findLogByIdempotencyKey() {
      return null;
    },
    async insertLog(input) {
      const rec: NotificationLogRecord = { id: nextId('nlog'), ...input, createdAt: new Date() };
      state.notificationLogs.push(rec);
      return rec;
    },
    async listLogs() {
      return [...state.notificationLogs];
    },
    async listGateways() {
      return [];
    },
    async findGatewayByProviderMode() {
      return null;
    },
    async findActiveGatewayByProvider() {
      return null;
    },
    async upsertGateway() {
      throw new Error('Not expected');
    },
    async findFeeRecordSummary() {
      return null;
    },
    async findAttemptByOrderId() {
      return null;
    },
    async findAttemptByIdempotencyKey() {
      return null;
    },
    async createAttempt() {
      throw new Error('Not expected');
    },
    async updateAttemptStatus() {},
    async findWebhookEvent() {
      return null;
    },
    async recordWebhookEvent() {},
    async findPaymentById() {
      return null;
    },
    async findPaymentByGatewayPaymentId() {
      return null;
    },
    async insertCapturedPaymentAndUpdateInvoice() {
      throw new Error('Not expected');
    },
    async sumRefundedPaiseForPayment() {
      return 0;
    },
    async insertRefund() {
      throw new Error('Not expected');
    },
    async recordAudit(input) {
      state.auditLogs.push({
        id: nextId('aud'),
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        previousValueJson: input.previousValueJson ?? null,
        newValueJson: input.newValueJson ?? null,
        reason: input.reason ?? null,
        createdAt: new Date(),
      });
    },
  };
}

async function createStage05Harness() {
  const kek = createEphemeralTestKek();
  const env: WorkerEnv = {
    APP_ENV: 'local',
    ENABLE_DEV_TENANT_PATH_ROUTING: 'true',
    PLATFORM_CONTROL_HOSTS: 'localhost,control.platform.test',
    SECRET_PROVIDER_MODE: 'envelope',
    NEON_DRIVER_MODE: 'http',
    CONTROL_DATABASE_URL:
      'postgresql://ctrl_u:ctrl_p@ep-ctrl.ap-southeast-1.aws.neon.tech/control_db?sslmode=require',
    SECRET_MASTER_KEK_B64: kek,
    SECRET_KEY_VERSION: 'v1',
  };

  const domains: DomainResolutionRecord[] = [
    {
      domainId: 'dom-alpha',
      hostname: 'alpha.hostel.test',
      domainStatus: 'ACTIVE',
      verificationStatus: 'VERIFIED',
      hostelId: 'tenant-alpha',
      hostelSlug: 'alpha',
      displayName: 'Alpha Residency',
      hostelStatus: 'ACTIVE',
      r2StoragePrefix: 'hostels/tenant-alpha/',
      databaseConfiguration: {
        id: 'db-alpha',
        neonProjectId: 'proj-alpha',
        neonBranchId: null,
        databaseName: 'neondb',
        secretReference: 'hostels/tenant-alpha/neon-database-url',
        encryptedEnvelope: null,
        keyVersion: 'v1',
        driverMode: 'NEON_HTTP',
        status: 'ACTIVE',
      },
    },
    {
      domainId: 'dom-beta',
      hostname: 'beta.hostel.test',
      domainStatus: 'ACTIVE',
      verificationStatus: 'VERIFIED',
      hostelId: 'tenant-beta',
      hostelSlug: 'beta',
      displayName: 'Beta Residency',
      hostelStatus: 'ACTIVE',
      r2StoragePrefix: 'hostels/tenant-beta/',
      databaseConfiguration: {
        id: 'db-beta',
        neonProjectId: 'proj-beta',
        neonBranchId: null,
        databaseName: 'neondb',
        secretReference: 'hostels/tenant-beta/neon-database-url',
        encryptedEnvelope: null,
        keyVersion: 'v1',
        driverMode: 'NEON_HTTP',
        status: 'ACTIVE',
      },
    },
  ];

  const subStore = createInMemorySubscriptionStore(
    domains.map((d) => ({
      hostelId: d.hostelId,
      hostelSlug: d.hostelSlug,
      hostelName: d.displayName,
      status: d.hostelStatus,
    }))
  );
  const subscriptionService = new PlatformSubscriptionService(
    subStore,
    env.SECRET_MASTER_KEK_B64,
    'v1'
  );

  const pass = 'StrongPass!2026';
  const passHash = await hashPassword(pass);
  const platformSessions = new Map<
    string,
    { id: string; userId: string; csrfTokenHash: string; issuedHost: string }
  >();

  const platformAuthRepo: PlatformAuthRepository = {
    async findSuperMaster() {
      return {
        id: 'sm-user-1',
        email: 'owner@platform.test',
        fullName: 'Super Master',
        role: 'SUPER_MASTER',
        passwordHash: passHash,
        status: 'ACTIVE',
      };
    },
    async findUserByEmail(email) {
      if (email !== 'owner@platform.test') return null;
      return this.findSuperMaster();
    },
    async createSuperMasterUser() {
      throw new Error('Not needed');
    },
    async updatePasswordHash() {},
    async updateLastLogin() {},
    async createSession(input) {
      const id = `sm-sess-${platformSessions.size + 1}`;
      platformSessions.set(input.tokenHash, {
        id,
        userId: input.platformUserId,
        csrfTokenHash: input.csrfTokenHash,
        issuedHost: input.issuedHost,
      });
      return { id };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = platformSessions.get(tokenHash);
      if (!s) return null;
      return {
        sessionId: s.id,
        userId: s.userId,
        email: 'owner@platform.test',
        fullName: 'Super Master',
        role: 'SUPER_MASTER',
        userStatus: 'ACTIVE',
        issuedHost: s.issuedHost,
        csrfTokenHash: s.csrfTokenHash,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + 3600_000),
      };
    },
    async touchSession() {},
    async revokeSession() {},
    async revokeAllUserSessions() {},
    async recordAuditEvent() {},
  };

  const tenantStores = new Map<
    string,
    {
      billingStore: HostelBillingStore;
      sessions: Map<string, { id: string; userId: string; csrfTokenHash: string; boundDomain: string }>;
    }
  >();
  for (const d of domains) {
    tenantStores.set(d.hostelId, {
      billingStore: createInMemoryTenantBillingStore(),
      sessions: new Map(),
    });
  }

  const rawApp = createApp({
    domainRegistryProvider: async () =>
      ({
        async findByHostname(h) {
          return domains.find((d) => d.hostname === h) ?? null;
        },
        async findBySlug(s) {
          return domains.find((d) => d.hostelSlug === s) ?? null;
        },
      }) satisfies DomainRegistryRepository,
    platformAuthServiceProvider: async () =>
      new SuperMasterAuthService(platformAuthRepo),
    subscriptionServiceProvider: async () => subscriptionService,
    hostelCapacityUsageProvider: async (_c, hostelId) => {
      const t = tenantStores.get(hostelId);
      if (!t) return null;
      return new HostelBillingService(
        t.billingStore,
        new TenantNotificationService(t.billingStore)
      ).getCapacityUsageSummary();
    },
    tenantAuthServiceRunner: async (c, fn) => {
      const ctx = c.get('tenantContext')!;
      const t = tenantStores.get(ctx.tenantId)!;
      const findUser = (id: string) =>
        id.includes('admin')
          ? {
              id,
              email: `admin@${ctx.tenantSlug}.test`,
              fullName: 'Hostel Admin',
              role: 'HOSTEL_ADMIN' as const,
              passwordHash: passHash,
              status: 'ACTIVE' as const,
              mustResetPassword: false,
              studentProfileId: null,
              studentCode: null,
              residencyStatus: null,
            }
          : {
              id,
              email: `student@${ctx.tenantSlug}.test`,
              fullName: 'Student Resident',
              role: 'STUDENT' as const,
              passwordHash: passHash,
              status: 'ACTIVE' as const,
              mustResetPassword: false,
              studentProfileId: 'st-self',
              studentCode: 'STU-SELF',
              residencyStatus: 'ACTIVE' as const,
            };

      const repo: TenantAuthRepository = {
        async findAdminByEmail(email) {
          if (email === `admin@${ctx.tenantSlug}.test`) {
            return findUser(`${ctx.tenantSlug}-admin-1`);
          }
          return null;
        },
        async findStudentByIdentifier(email, code) {
          if (
            email === `student@${ctx.tenantSlug}.test` ||
            code === 'STU-SELF'
          ) {
            return findUser(`${ctx.tenantSlug}-stu-1`);
          }
          return null;
        },
        async updatePasswordHash() {},
        async updateLastLogin() {},
        async createSession(input) {
          const id = `ts-${t.sessions.size + 1}`;
          t.sessions.set(input.tokenHash, {
            id,
            userId: input.hostelUserId,
            csrfTokenHash: input.csrfTokenHash,
            boundDomain: input.boundDomain,
          });
          return { id };
        },
        async findActiveSessionByTokenHash(hash, now) {
          const s = t.sessions.get(hash);
          if (!s) return null;
          const u = findUser(s.userId);
          return {
            sessionId: s.id,
            userId: u.id,
            email: u.email,
            fullName: u.fullName,
            role: u.role,
            userStatus: 'ACTIVE',
            mustResetPassword: false,
            boundDomain: s.boundDomain,
            csrfTokenHash: s.csrfTokenHash,
            lastSeenAt: now,
            expiresAt: new Date(now.getTime() + 3600_000),
            studentProfileId: u.studentProfileId,
            studentCode: u.studentCode,
            residencyStatus: u.residencyStatus,
          };
        },
        async touchSession() {},
        async revokeSession() {},
        async revokeAllUserSessions() {},
      };
      return fn(new TenantAuthService(repo));
    },
    tenantBillingServiceRunner: async (c, fn) => {
      const ctx = c.get('tenantContext')!;
      const t = tenantStores.get(ctx.tenantId)!;
      const notifications = new TenantNotificationService(t.billingStore);
      const gateways = new TenantPaymentGatewayService(
        ctx.tenantId,
        t.billingStore,
        notifications,
        env.SECRET_MASTER_KEK_B64,
        'v1'
      );
      const billing = new HostelBillingService(t.billingStore, notifications, {
        tenantId: ctx.tenantId,
        entitlements: subscriptionService,
      });
      return fn({
        billing,
        gateways,
        notifications,
        subscriptions: subscriptionService,
        getSafeIntegrationStatus: async () => ({
          razorpay: { configured: true, status: 'ACTIVE', activeMode: 'TEST' },
        }),
      });
    },
  });

  const req = (
    url: string,
    init: RequestInit = {},
    host = 'control.platform.test'
  ) =>
    rawApp.request(
      url,
      {
        ...init,
        headers: {
          Host: host,
          ...(init.headers as Record<string, string> | undefined),
        },
      },
      env
    );

  async function loginSuperMaster() {
    const res = await req(
      'http://control.platform.test/api/platform/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@platform.test',
          password: pass,
        }),
      },
      'control.platform.test'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    return { cookie, csrfToken: body.csrfToken };
  }

  async function loginTenant(slug: string, kind: 'admin' | 'student') {
    const res = await req(
      `http://localhost/api/dev/hostels/${slug}/auth/${kind}/login`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          kind === 'admin'
            ? { email: `admin@${slug}.test`, password: pass }
            : { identifier: `student@${slug}.test`, password: pass }
        ),
      },
      'localhost'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    return { cookie, csrfToken: body.csrfToken };
  }

  return {
    req,
    env,
    subStore,
    subscriptionService,
    tenantStores,
    loginSuperMaster,
    loginTenant,
  };
}

describe('Platform Subscription & Entitlement System (Stage 05)', () => {
  it('supports dynamic plan creation, immutable versioning, deactivation/archival, and feature entitlements', async () => {
    const h = await createStage05Harness();
    const sm = await h.loginSuperMaster();
    const alphaAdmin = await h.loginTenant('alpha', 'admin');

    // Initial overview seeds BASIC (v1: 1B/30S) & ADVANCED (v1: 2B/60S)
    const ov1 = await h.req(
      'http://control.platform.test/api/platform/subscriptions/overview',
      { headers: { Cookie: sm.cookie, 'X-CSRF-Token': sm.csrfToken } }
    );
    expect(ov1.status).toBe(200);
    const ovBody = (await ov1.json()) as {
      plans: Array<{ id: string; code: string; maxBuildings: number; maxStudents: number }>;
    };
    const basicPlan = ovBody.plans.find((p) => p.code === 'BASIC')!;
    const advancedPlan = ovBody.plans.find((p) => p.code === 'ADVANCED')!;
    expect(basicPlan.maxBuildings).toBe(1);
    expect(basicPlan.maxStudents).toBe(30);
    expect(advancedPlan.maxBuildings).toBe(2);
    expect(advancedPlan.maxStudents).toBe(60);

    // Assign BASIC v1 to Hostel Alpha
    const assignRes = await h.req(
      'http://control.platform.test/api/platform/subscriptions/assign',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          hostelId: 'tenant-alpha',
          planId: basicPlan.id,
          durationValue: 30,
          durationUnit: 'DAYS',
          agreedPricePaise: 149_900,
          gracePeriodDays: 7,
          verificationReason: 'Verified onboarding NEFT receipt',
        }),
      }
    );
    expect(assignRes.status).toBe(201);

    // Publish Basic v2 (40 students) — active Basic v1 subscriber MUST keep 30 student cap until migrated!
    const editRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/plans/${basicPlan.id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          maxStudents: 40,
          reason: 'Basic v2 capacity expansion',
        }),
      }
    );
    expect(editRes.status).toBe(200);

    const alphaSubRes = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/subscription',
      { headers: { Cookie: alphaAdmin.cookie } },
      'localhost'
    );
    expect(alphaSubRes.status).toBe(200);
    const alphaSubBody = (await alphaSubRes.json()) as {
      subscription: { planVersionNumber: number; maxStudents: number; features: Record<string, boolean> };
    };
    expect(alphaSubBody.subscription.planVersionNumber).toBe(1);
    expect(alphaSubBody.subscription.maxStudents).toBe(30);
    expect(alphaSubBody.subscription.features.ADVANCED_ANALYTICS).toBe(false);

    // Create custom Enterprise plan & archive it cleanly
    const entRes = await h.req(
      'http://control.platform.test/api/platform/subscriptions/plans',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          code: 'ENTERPRISE',
          name: 'Enterprise Campus',
          durationValue: 1,
          durationUnit: 'YEARS',
          pricePaise: 2_500_000,
          maxBuildings: 10,
          maxStudents: 500,
          defaultGracePeriodDays: 14,
          features: ADVANCED_PLAN_DEFAULT_FEATURES,
        }),
      }
    );
    expect(entRes.status).toBe(201);
    const { plan: entPlan } = (await entRes.json()) as { plan: { id: string } };

    // Deactivate & archive without deletion
    const archiveRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/plans/${entPlan.id}/lifecycle`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({ lifecycleStatus: 'ARCHIVED' }),
      }
    );
    expect(archiveRes.status).toBe(200);

    // Hostel Admin cannot request an inactive/archived plan
    const reqArchived = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/subscription/requests',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({ requestedPlanId: entPlan.id }),
      },
      'localhost'
    );
    expect(reqArchived.status).toBe(400);

    // Direct backend feature check: ADVANCED_ANALYTICS denied on Basic, allowed when upgraded
    await expect(
      h.subscriptionService.assertFeatureAllowed(
        'tenant-alpha',
        'ADVANCED_ANALYTICS'
      )
    ).rejects.toThrow();
    await h.subscriptionService.assertFeatureAllowed(
      'tenant-alpha',
      'FEE_MANAGEMENT'
    );
  });

  it('enforces upgrade request workflow, HMAC platform webhooks, browser redirect rejection, duplicate activation guard, expiry/grace/suspension, and tenant isolation', async () => {
    const h = await createStage05Harness();
    const sm = await h.loginSuperMaster();
    const alphaAdmin = await h.loginTenant('alpha', 'admin');
    const alphaStudent = await h.loginTenant('alpha', 'student');
    const betaAdmin = await h.loginTenant('beta', 'admin');

    await h.subscriptionService.seedInitialPlansIfEmpty('sm-user-1');
    const plans = await h.subStore.listPlans();
    const basicPlan = plans.find((p) => p.code === 'BASIC')!;
    const advancedPlan = plans.find((p) => p.code === 'ADVANCED')!;

    // Assign Basic to Alpha
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-alpha',
      planId: basicPlan.id,
      verificationReason: 'Initial Basic subscription paid',
    });

    // Configure global RAZORPAY_PLATFORM_BILLING credentials
    const platformWebhookSecret = 'whsec_platform_saas_999';
    const gwSave = await h.req(
      'http://control.platform.test/api/platform/subscriptions/gateway',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          mode: 'TEST',
          keyId: 'rzp_test_platform_1234',
          keySecret: 'rzp_secret_platform_secret',
          webhookSecret: platformWebhookSecret,
        }),
      }
    );
    expect(gwSave.status).toBe(200);
    expect(await gwSave.text()).not.toContain(platformWebhookSecret);

    // 1) Hostel Admin submits upgrade request -> Rejected request must NOT alter subscription
    const req1Res = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/subscription/requests',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({ requestedPlanId: advancedPlan.id }),
      },
      'localhost'
    );
    expect(req1Res.status).toBe(201);
    const { request: req1 } = (await req1Res.json()) as {
      request: { id: string; status: string };
    };
    const rejRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/requests/${req1.id}/review`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          decision: 'REJECT',
          rejectionReason: 'Incomplete GST billing details',
        }),
      }
    );
    expect(rejRes.status).toBe(200);
    const afterRejSub = await h.subStore.findCurrentSubscriptionForHostel(
      'tenant-alpha'
    );
    expect(afterRejSub?.planCode).toBe('BASIC');

    // 2) Full Upgrade Request -> Approve -> Order -> Webhook -> Activate workflow
    const req2Res = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/subscription/requests',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({
          requestedPlanId: advancedPlan.id,
          requestNotes: 'Ready for Block B',
        }),
      },
      'localhost'
    );
    expect(req2Res.status).toBe(201);
    const { request: req2 } = (await req2Res.json()) as {
      request: { id: string };
    };

    const appRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/requests/${req2.id}/review`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          decision: 'APPROVE',
          confirmedPricePaise: 299_900,
          durationValue: 3,
          durationUnit: 'MONTHS',
        }),
      }
    );
    expect(appRes.status).toBe(200);

    // Browser redirect payment confirmation rejected (403)
    const redirectRes = await h.req(
      'http://control.platform.test/api/platform/subscriptions/payments/confirm-redirect',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({}),
      }
    );
    expect(redirectRes.status).toBe(403);

    const ordRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/requests/${req2.id}/payment-order`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({}),
      }
    );
    expect(ordRes.status).toBe(201);
    const { payment } = (await ordRes.json()) as {
      payment: { gatewayOrderId: string };
    };

    const whBody = JSON.stringify({
      eventId: 'evt_sub_001',
      event: 'payment.captured',
      payload: {
        gatewayOrderId: payment.gatewayOrderId,
        gatewayPaymentId: 'pay_sub_rzp_001',
        amountPaise: 299_900,
      },
    });

    // Invalid webhook signature -> 401
    const badWh = await h.req(
      'http://control.platform.test/api/platform/webhooks/subscription-payment',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': 'tampered_sig',
        },
        body: whBody,
      }
    );
    expect(badWh.status).toBe(401);

    // Valid webhook -> verifies payment & updates request to PAYMENT_VERIFIED
    const sig = await computeHmacSha256Hex(platformWebhookSecret, whBody);
    const goodWh = await h.req(
      'http://control.platform.test/api/platform/webhooks/subscription-payment',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': sig,
          'x-razorpay-event-id': 'evt_sub_001',
        },
        body: whBody,
      }
    );
    expect(goodWh.status).toBe(200);
    expect((await goodWh.json()) as { status: string }).toMatchObject({
      status: 'PAYMENT_VERIFIED',
    });

    // Duplicate webhook replay deduplicated cleanly
    const dupWh = await h.req(
      'http://control.platform.test/api/platform/webhooks/subscription-payment',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': sig,
          'x-razorpay-event-id': 'evt_sub_001',
        },
        body: whBody,
      }
    );
    expect(dupWh.status).toBe(200);
    expect((await dupWh.json()) as { deduplicated: boolean }).toMatchObject({
      deduplicated: true,
    });

    // Activate request -> upgrades Alpha to ADVANCED (2 buildings, 60 students)
    const actRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/requests/${req2.id}/activate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({}),
      }
    );
    expect(actRes.status).toBe(200);

    // Duplicate activation rejected (409)
    const dupAct = await h.req(
      `http://control.platform.test/api/platform/subscriptions/requests/${req2.id}/activate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({}),
      }
    );
    expect(dupAct.status).toBe(409);

    // Check Expiry -> Grace Period -> Blocks new buildings while keeping financial/existing operations intact
    const currentSub = await h.subStore.findCurrentSubscriptionForHostel(
      'tenant-alpha'
    );
    await h.subStore.updateSubscription(currentSub!.id, {
      currentPeriodEnd: new Date(Date.now() - 2 * 86_400_000),
      graceUntil: new Date(Date.now() + 5 * 86_400_000),
    });
    const bldBlockedGrace = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/accommodations/buildings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({ code: 'GRACE_BLK', name: 'Grace Blocked Block' }),
      },
      'localhost'
    );
    expect(bldBlockedGrace.status).toBe(403);
    // Existing financial overview & student fees still work during grace period!
    const graceOverview = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/billing/overview',
      { headers: { Cookie: alphaAdmin.cookie } },
      'localhost'
    );
    expect(graceOverview.status).toBe(200);

    // Suspend & Restore lifecycle
    await h.subscriptionService.suspendOrRestoreSubscription({
      actorUserId: 'sm-user-1',
      subscriptionId: currentSub!.id,
      action: 'SUSPEND',
      reason: 'Compliance hold test',
    });
    expect(
      (await h.subscriptionService.getTenantEntitlementSnapshot('tenant-alpha'))
        .effectiveLifecycle
    ).toBe('SUSPENDED');
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-alpha',
      planId: advancedPlan.id,
      actionType: 'RENEWED',
      verificationReason: 'Renewal payment received cleanly',
    });
    expect(
      (await h.subscriptionService.getTenantEntitlementSnapshot('tenant-alpha'))
        .effectiveLifecycle
    ).toBe('ACTIVE');

    // Tenant isolation & RBAC checks:
    // 1) Beta cannot see Alpha's requests
    const betaSubRes = await h.req(
      'http://localhost/api/dev/hostels/beta/admin/subscription',
      { headers: { Cookie: betaAdmin.cookie } },
      'localhost'
    );
    const betaSubBody = (await betaSubRes.json()) as { requests: unknown[] };
    expect(betaSubBody.requests).toHaveLength(0);

    // 2) Student blocked from Admin subscription endpoints (403)
    const stuSubRes = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/subscription',
      { headers: { Cookie: alphaStudent.cookie } },
      'localhost'
    );
    expect(stuSubRes.status).toBe(403);

    // 3) Hostel Admin blocked from Super Master platform endpoints (403 / 401)
    const adminPlatformAttempt = await h.req(
      'http://control.platform.test/api/platform/subscriptions/overview',
      { headers: { Cookie: alphaAdmin.cookie } }
    );
    expect(adminPlatformAttempt.status).toBe(401);
  });

  it('strictly enforces building & active student account limits including concurrent requests, checkout independence, and downgrade preservation', async () => {
    const h = await createStage05Harness();
    const alphaAdmin = await h.loginTenant('alpha', 'admin');

    await h.subscriptionService.seedInitialPlansIfEmpty('sm-user-1');
    const plans = await h.subStore.listPlans();
    const basicPlan = plans.find((p) => p.code === 'BASIC')!;
    const advancedPlan = plans.find((p) => p.code === 'ADVANCED')!;

    // Create custom Mini plan (1 building, 2 active students) to thoroughly test concurrency & exact limits,
    // plus test Basic (1B/30S) & Advanced (2B/60S)
    const { plan: miniPlan } = await h.subscriptionService.createPlan({
      actorUserId: 'sm-user-1',
      code: 'MINI_CONCURRENCY',
      name: 'Mini Concurrency Plan',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 50_000,
      maxBuildings: 2,
      maxStudents: 2,
      defaultGracePeriodDays: 7,
      features: BASIC_PLAN_DEFAULT_FEATURES,
    });

    // Assign BASIC (1 building, 30 students) first
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-alpha',
      planId: basicPlan.id,
      verificationReason: 'Initial Basic plan',
    });

    const createBuildingApi = (code: string) =>
      h.req(
        'http://localhost/api/dev/hostels/alpha/admin/accommodations/buildings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({ code, name: `Building ${code}` }),
        },
        'localhost'
      );

    // Basic allows 1 building -> 2nd fails (403)
    expect((await createBuildingApi('B1')).status).toBe(201);
    expect((await createBuildingApi('B2')).status).toBe(403);

    // Upgrade to ADVANCED (allows 2 buildings) -> fire 2 concurrent building creates when 1 slot remains!
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-alpha',
      planId: advancedPlan.id,
      actionType: 'UPGRADED',
      verificationReason: 'Upgraded to Advanced',
    });
    const [concB2, concB3] = await Promise.all([
      createBuildingApi('B2'),
      createBuildingApi('B3'),
    ]);
    const bStatuses = [concB2.status, concB3.status].sort();
    expect(bStatuses).toEqual([201, 403]);
    expect(
      await h.tenantStores.get('tenant-alpha')!.billingStore.countBuildings()
    ).toBe(2);

    // Downgrade back to BASIC (maxBuildings: 1) -> existing 2 buildings PRESERVED, 3rd blocked!
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-alpha',
      planId: basicPlan.id,
      actionType: 'DOWNGRADED',
      verificationReason: 'Downgraded to Basic',
    });
    expect(
      await h.tenantStores.get('tenant-alpha')!.billingStore.countBuildings()
    ).toBe(2);
    expect((await createBuildingApi('B4')).status).toBe(403);

    // Switch to Mini plan (maxStudents: 2) to test all student counting & concurrency rules cleanly
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-alpha',
      planId: miniPlan.id,
      actionType: 'UPGRADED',
      verificationReason: 'Testing exact student cap',
    });

    const createStudentApi = (code: string, activateAccount = true) =>
      h.req(
        'http://localhost/api/dev/hostels/alpha/admin/students',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            fullName: `Student ${code}`,
            email: `${code.toLowerCase()}@alpha.test`,
            studentCode: code,
            temporaryPassword: 'TempPassword!2026',
            activateAccount,
          }),
        },
        'localhost'
      );

    // Pending applicant WITHOUT active account (activateAccount: false) consumes 0 slots!
    const pendingRes = await createStudentApi('PEND1', false);
    expect(pendingRes.status).toBe(201);
    const { student: pendingStudent } = (await pendingRes.json()) as {
      student: StudentSummaryRecord;
    };
    expect(pendingStudent.accountStatus).toBe('INVITED');
    expect(
      await h.tenantStores
        .get('tenant-alpha')!
        .billingStore.countActiveStudentAccounts()
    ).toBe(0);

    // Active accounts awaiting bed (no room/bed assigned) DO count -> race 3 concurrent creates against limit 2!
    const [s1, s2, s3] = await Promise.all([
      createStudentApi('S1', true),
      createStudentApi('S2', true),
      createStudentApi('S3', true),
    ]);
    expect([s1.status, s2.status, s3.status].sort()).toEqual([201, 201, 403]);
    expect(
      await h.tenantStores
        .get('tenant-alpha')!
        .billingStore.countActiveStudentAccounts()
    ).toBe(2);

    const activeStudents = await h.tenantStores
      .get('tenant-alpha')!
      .billingStore.listStudents();
    const firstActive = activeStudents.find((s) => s.accountStatus === 'ACTIVE')!;

    // Checkout must NOT automatically deactivate student account (slot remains consumed!)
    const checkoutRes = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/allocations',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({
          studentId: firstActive.studentId,
          eventType: 'CHECKOUT',
          effectiveDate: '2026-12-01',
        }),
      },
      'localhost'
    );
    expect(checkoutRes.status).toBe(201);
    expect(
      await h.tenantStores
        .get('tenant-alpha')!
        .billingStore.countActiveStudentAccounts()
    ).toBe(2);

    // Explicit deactivation frees 1 slot -> allows activating pending student!
    const deactRes = await h.req(
      `http://localhost/api/dev/hostels/alpha/admin/students/${firstActive.studentId}/deactivate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({ reason: 'Graduated & moved out' }),
      },
      'localhost'
    );
    expect(deactRes.status).toBe(200);
    expect(
      await h.tenantStores
        .get('tenant-alpha')!
        .billingStore.countActiveStudentAccounts()
    ).toBe(1);

    const actPendingRes = await h.req(
      `http://localhost/api/dev/hostels/alpha/admin/students/${pendingStudent.studentId}/activate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({}),
      },
      'localhost'
    );
    expect(actPendingRes.status).toBe(200);
    expect(
      await h.tenantStores
        .get('tenant-alpha')!
        .billingStore.countActiveStudentAccounts()
    ).toBe(2);

    // Reactivating firstActive when cap 2 is now full -> rejected (403 ENTITLEMENT_LIMIT_EXCEEDED)!
    const reactivateOverLimit = await h.req(
      `http://localhost/api/dev/hostels/alpha/admin/students/${firstActive.studentId}/activate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({}),
      },
      'localhost'
    );
    expect(reactivateOverLimit.status).toBe(403);
  });

  it('supports Dynamic Plan Builder catalog (Starter/Professional/Business/Enterprise), hybrid levels, parent dependencies, reload persistence, and RBAC', async () => {
    const h = await createStage05Harness();
    const sm = await h.loginSuperMaster();
    const alphaAdmin = await h.loginTenant('alpha', 'admin');

    const postPlan = (payload: Record<string, unknown>) =>
      h.req('http://control.platform.test/api/platform/subscriptions/plans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify(payload),
      });

    // 1-4) Create Starter, Professional, Business (custom limits), Enterprise (custom hybrid levels)
    const starterRes = await postPlan({
      code: 'STARTER',
      name: 'Starter',
      subtitle: 'Single-building essentials',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 99_900,
      maxBuildings: 1,
      maxStudents: 30,
      defaultGracePeriodDays: 7,
      features: {
        ...BASIC_PLAN_DEFAULT_FEATURES,
        FINANCIAL_REPORTS: true,
        ADVANCED_ANALYTICS: false,
      },
      featureLevels: {
        FINANCIAL_REPORTS: 'BASIC',
        NOTIFICATIONS: 'BASIC',
      },
    });
    expect(starterRes.status).toBe(201);

    const proRes = await postPlan({
      code: 'PROFESSIONAL',
      name: 'Professional',
      subtitle: 'Multi-building SaaS plan',
      recommendedLabel: 'Most Popular',
      isRecommended: true,
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 249_900,
      maxBuildings: 2,
      maxStudents: 60,
      defaultGracePeriodDays: 10,
      features: {
        ...ADVANCED_PLAN_DEFAULT_FEATURES,
        WHATSAPP_NOTIFICATIONS: false,
      },
      featureLevels: {
        FINANCIAL_REPORTS: 'ADVANCED',
        NOTIFICATIONS: 'ADVANCED',
        ADVANCED_ANALYTICS: 'ADVANCED',
      },
    });
    expect(proRes.status).toBe(201);

    const bizRes = await postPlan({
      code: 'BUSINESS',
      name: 'Business',
      durationValue: 6,
      durationUnit: 'MONTHS',
      pricePaise: 1_299_900,
      maxBuildings: 5,
      maxStudents: 200,
      defaultGracePeriodDays: 14,
      features: ADVANCED_PLAN_DEFAULT_FEATURES,
      featureLevels: {
        FINANCIAL_REPORTS: 'PREMIUM',
        NOTIFICATIONS: 'PREMIUM',
        ADVANCED_ANALYTICS: 'PREMIUM',
      },
    });
    expect(bizRes.status).toBe(201);

    const entRes = await postPlan({
      code: 'ENTERPRISE_CUSTOM',
      name: 'Enterprise Custom',
      durationValue: 1,
      durationUnit: 'YEARS',
      pricePaise: 4_999_900,
      maxBuildings: 25,
      maxStudents: 2500,
      defaultGracePeriodDays: 30,
      policy: {
        customStartPolicy: 'ALLOW_CUSTOM_START',
        renewalPolicy: 'MANUAL',
        upgradeEligible: true,
        downgradeEligible: false,
        acceptNewSubscriptions: true,
        acceptUpgradeRequests: true,
      },
      features: ADVANCED_PLAN_DEFAULT_FEATURES,
      featureLevels: {
        FINANCIAL_REPORTS: 'PREMIUM',
        NOTIFICATIONS: 'PREMIUM',
        ADVANCED_ANALYTICS: 'PREMIUM',
      },
    });
    expect(entRes.status).toBe(201);
    const { plan: bizPlan } = (await bizRes.json()) as {
      plan: { id: string; code: string };
    };
    const { plan: proPlan } = (await proRes.json()) as {
      plan: { id: string };
    };

    // 5) Reject duplicate plan code
    const dupRes = await postPlan({
      code: 'STARTER',
      name: 'Duplicate Starter',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 99_900,
      maxBuildings: 1,
      maxStudents: 30,
      defaultGracePeriodDays: 7,
      features: BASIC_PLAN_DEFAULT_FEATURES,
    });
    expect(dupRes.status).toBe(409);

    // 7-8) Reject parent dependency violations & disabled hybrid feature level
    const depViolation1 = await postPlan({
      code: 'BAD_DEP_FIN',
      name: 'Bad Finance Dependency',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 50_000,
      maxBuildings: 1,
      maxStudents: 20,
      defaultGracePeriodDays: 5,
      features: {
        ...BASIC_PLAN_DEFAULT_FEATURES,
        FEE_MANAGEMENT: false,
        FINANCIAL_REPORTS: true,
      },
    });
    expect(depViolation1.status).toBe(400);

    const depViolation2 = await postPlan({
      code: 'BAD_DISABLED_LVL',
      name: 'Disabled Hybrid Level Violation',
      durationValue: 1,
      durationUnit: 'MONTHS',
      pricePaise: 50_000,
      maxBuildings: 1,
      maxStudents: 20,
      defaultGracePeriodDays: 5,
      features: {
        ...BASIC_PLAN_DEFAULT_FEATURES,
        ADVANCED_ANALYTICS: false,
      },
      featureLevels: {
        ADVANCED_ANALYTICS: 'PREMIUM',
      },
    });
    expect(depViolation2.status).toBe(400);

    // 9) Save plan and reload it directly from GET /plans/:planId
    const detailRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/plans/${bizPlan.id}`,
      { headers: { Cookie: sm.cookie, 'X-CSRF-Token': sm.csrfToken } }
    );
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      plan: {
        id: string;
        code: string;
        versions: Array<{
          versionNumber: number;
          featureLevelsJson: Record<string, string>;
        }>;
      };
      assignedHostelsCount: number;
    };
    expect(detailBody.plan.code).toBe('BUSINESS');
    expect(detailBody.plan.versions[0]?.featureLevelsJson.FINANCIAL_REPORTS).toBe(
      'PREMIUM'
    );
    // 13) Creating a plan must NOT auto-assign any hostel
    expect(detailBody.assignedHostelsCount).toBe(0);
    expect((await h.subStore.listSubscriptions()).length).toBe(0);

    // 14) Hostel Admin must NOT access Super Master plan builder APIs
    const adminCreateAttempt = await h.req(
      'http://control.platform.test/api/platform/subscriptions/plans',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alphaAdmin.cookie,
          'X-CSRF-Token': alphaAdmin.csrfToken,
        },
        body: JSON.stringify({
          code: 'HACK_PLAN',
          name: 'Unauthorized',
          durationValue: 1,
          durationUnit: 'MONTHS',
          pricePaise: 0,
          maxBuildings: 1,
          maxStudents: 10,
          defaultGracePeriodDays: 0,
        }),
      }
    );
    expect([401, 403]).toContain(adminCreateAttempt.status);

    // 10-12) Assign Business v1 to Alpha, test HYBRID level behavior (PREMIUM WhatsApp allowed), edit Business v2 & deactivate Business cleanly
    const assignRes = await h.req(
      'http://control.platform.test/api/platform/subscriptions/assign',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          hostelId: 'tenant-alpha',
          planId: bizPlan.id,
          verificationReason: 'Verified B2B onboarding transfer',
        }),
      }
    );
    expect(assignRes.status).toBe(201);

    // Edit Business -> publishes v2; Alpha stays pinned on v1 & deactivated Business keeps Alpha running!
    const v2Res = await h.req(
      `http://control.platform.test/api/platform/subscriptions/plans/${bizPlan.id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          maxStudents: 250,
          reason: 'Business v2 expanded student capacity',
        }),
      }
    );
    expect(v2Res.status).toBe(200);

    const deactivateRes = await h.req(
      `http://control.platform.test/api/platform/subscriptions/plans/${bizPlan.id}/lifecycle`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sm.cookie,
          'X-CSRF-Token': sm.csrfToken,
        },
        body: JSON.stringify({
          lifecycleStatus: 'INACTIVE',
          reason: 'Retired from new sales',
        }),
      }
    );
    expect(deactivateRes.status).toBe(200);

    const alphaSubAfter = await h.req(
      'http://localhost/api/dev/hostels/alpha/admin/subscription',
      { headers: { Cookie: alphaAdmin.cookie } },
      'localhost'
    );
    expect(alphaSubAfter.status).toBe(200);
    const alphaSubJson = (await alphaSubAfter.json()) as {
      subscription: {
        effectiveLifecycle: string;
        planVersionNumber: number;
        maxStudents: number;
        featureLevels: Record<string, string>;
      };
    };
    expect(alphaSubJson.subscription.effectiveLifecycle).toBe('ACTIVE');
    expect(alphaSubJson.subscription.planVersionNumber).toBe(1);
    expect(alphaSubJson.subscription.maxStudents).toBe(200);
    expect(alphaSubJson.subscription.featureLevels.FINANCIAL_REPORTS).toBe(
      'PREMIUM'
    );

    // Assign Professional (ADVANCED Notifications, WHATSAPP_NOTIFICATIONS=false) to Beta -> WhatsApp notification template save rejected 403, Financial report reflects ADVANCED!
    const betaAdmin = await h.loginTenant('beta', 'admin');
    await h.subscriptionService.assignOrUpdateSubscription({
      actorUserId: 'sm-user-1',
      hostelId: 'tenant-beta',
      planId: proPlan.id,
      verificationReason: 'Beta Professional verified',
    });

    const betaOverviewRes = await h.req(
      'http://localhost/api/dev/hostels/beta/admin/billing/overview',
      { headers: { Cookie: betaAdmin.cookie } },
      'localhost'
    );
    expect(betaOverviewRes.status).toBe(200);
    const betaOverviewJson = (await betaOverviewRes.json()) as {
      overview: { reportLevel: string; analyticsLevel: string };
    };
    expect(betaOverviewJson.overview.reportLevel).toBe('ADVANCED');
    expect(betaOverviewJson.overview.analyticsLevel).toBe('ADVANCED');

    const betaWhatsappBlocked = await h.req(
      'http://localhost/api/dev/hostels/beta/admin/notifications/templates',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: betaAdmin.cookie,
          'X-CSRF-Token': betaAdmin.csrfToken,
        },
        body: JSON.stringify({
          eventType: 'INVOICE_GENERATED',
          emailEnabled: true,
          inAppEnabled: true,
          smsEnabled: false,
          whatsappEnabled: true,
          subjectTemplate: 'Invoice due',
          bodyTemplate: 'Please pay your invoice.',
        }),
      },
      'localhost'
    );
    expect(betaWhatsappBlocked.status).toBe(403);
  });
});
