import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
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
import type {
  CapturedPaymentRecord,
  PaymentAttemptRecord,
  PaymentRefundRecord,
  StoredPaymentGatewayRecord,
} from '@worker/modules/billing/payment-gateway.service';
import type {
  AdmissionQrTokenRecord,
  AdmissionsStore,
  ApplicationCorrectionRequestRecord,
  ApplicationDocumentRecord,
  ApplicationHistoryRecord,
  BedReservationRecord,
  HostelAdminNotificationRecord,
  StudentApplicationRecord,
  StudentInvitationRecord,
} from '@worker/modules/admissions/admissions.repository';
import {
  HostelAdmissionsService,
  type AdmissionDocumentStorageAdapter,
  type AdmissionMailerAdapter,
} from '@worker/modules/admissions/admissions.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import {
  BASIC_PLAN_DEFAULT_FEATURES,
  BASIC_PLAN_DEFAULT_LEVELS,
  type TenantEntitlementSnapshot,
} from '@worker/modules/subscriptions/entitlements';
import type { TenantEntitlementEnforcer } from '@worker/modules/subscriptions/subscription.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import { hashPassword } from '@worker/security/password';
import {
  LoginRateLimiter,
  type RateLimitBucket,
  type RateLimitStore,
} from '@worker/security/rate-limiter';
import type { WorkerEnv } from '@worker/types/context';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function createEphemeralTestKek(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);

function createInMemoryTenantHarness(options: {
  tenantId: string;
  tenantSlug: string;
  hostelName: string;
  maxActiveStudents?: number;
}) {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const state = {
    buildings: [] as Mutable<BuildingRecord>[],
    rooms: [] as Mutable<RoomRecord>[],
    beds: [] as Mutable<BedRecord>[],
    students: [] as Array<
      Mutable<StudentSummaryRecord> & {
        passwordHash: string;
        dateOfBirth?: string | null;
      }
    >,
    allocations: [] as Mutable<AllocationHistoryRecord>[],
    feePlans: [] as Mutable<FeePlanRecord>[],
    pricingRules: [] as Mutable<PricingRuleRecord>[],
    assignments: [] as Mutable<FeeAssignmentRecord>[],
    overrides: [] as Mutable<FeeOverrideRecord>[],
    invoices: [] as Mutable<InvoiceRecord>[],
    lineItems: [] as Mutable<InvoiceLineItemRecord>[],
    proRata: [] as Mutable<ProRataCalculationRecord>[],
    adjustments: [] as Mutable<BillingAdjustmentRecord>[],
    payments: [] as Mutable<CapturedPaymentRecord>[],
    attempts: [] as Mutable<PaymentAttemptRecord>[],
    refunds: [] as Mutable<PaymentRefundRecord>[],
    audits: [] as Mutable<FinancialAuditRecord>[],
    gateways: [] as Mutable<StoredPaymentGatewayRecord>[],
    templates: [] as Mutable<NotificationTemplateRecord>[],
    notificationLogs: [] as Mutable<NotificationLogRecord>[],
    qrTokens: [] as Mutable<AdmissionQrTokenRecord>[],
    applications: [] as Mutable<StudentApplicationRecord>[],
    documents: [] as Mutable<ApplicationDocumentRecord>[],
    appHistory: [] as Mutable<ApplicationHistoryRecord>[],
    corrections: [] as Mutable<ApplicationCorrectionRequestRecord>[],
    invitations: [] as Mutable<StudentInvitationRecord>[],
    reservations: [] as Mutable<BedReservationRecord>[],
    adminAlerts: [] as Mutable<HostelAdminNotificationRecord>[],
    emailIdempKeys: new Set<string>(),
    notices: [
      {
        id: 'notice-1',
        title: 'Orientation Schedule',
        body: 'Welcome to orientation at 10:00 AM.',
        publishedAt: new Date('2026-08-01T08:00:00Z'),
      },
    ],
    r2Blobs: new Map<string, Uint8Array>(),
    sentMails: [] as Array<{
      to: string;
      subject: string;
      text: string;
      category: string;
    }>,
    rateBuckets: new Map<string, RateLimitBucket>(),
    sessions: new Map<
      string,
      {
        id: string;
        hostelUserId: string;
        role: 'HOSTEL_ADMIN' | 'STUDENT';
        tokenHash: string;
        csrfTokenHash: string;
        boundDomain: string;
        lastSeenAt: Date;
        expiresAt: Date;
        revokedAt: Date | null;
      }
    >(),
  };

  let failMailer = false;

  const billingStore: HostelBillingStore = {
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
      const rec: Mutable<BuildingRecord> = {
        id: nextId('bld'),
        code: input.code,
        name: input.name,
        description: input.description,
        totalFloors: input.totalFloors ?? 1,
        addressNotes: input.addressNotes ?? null,
        isActive: true,
      };
      state.buildings.push(rec);
      return rec;
    },
    async updateBuilding(id, patch) {
      const idx = state.buildings.findIndex((b) => b.id === id);
      const updated = { ...state.buildings[idx]!, ...patch };
      state.buildings[idx] = updated;
      return updated;
    },
    async deleteBuildingById(id) {
      state.buildings = state.buildings.filter((b) => b.id !== id);
    },
    async listRooms() {
      return [...state.rooms];
    },
    async findRoomById(id) {
      return state.rooms.find((r) => r.id === id) ?? null;
    },
    async createRoom(input) {
      const rec: Mutable<RoomRecord> = {
        id: nextId('room'),
        buildingId: input.buildingId,
        blockName: input.blockName,
        roomNumber: input.roomNumber,
        floorLabel: input.floorLabel,
        capacity: input.capacity,
        roomType: input.roomType,
        occupancyPolicy: input.occupancyPolicy ?? 'SINGLE_GENDER',
        genderRestriction: input.genderRestriction ?? null,
        notes: input.notes ?? null,
        status: 'AVAILABLE',
      };
      state.rooms.push(rec);
      return rec;
    },
    async updateRoom(id, patch) {
      const idx = state.rooms.findIndex((r) => r.id === id);
      const updated = { ...state.rooms[idx]!, ...patch };
      state.rooms[idx] = updated;
      return updated;
    },
    async listBeds() {
      return [...state.beds];
    },
    async findBedById(id) {
      return state.beds.find((b) => b.id === id) ?? null;
    },
    async createBed(input) {
      const rec: Mutable<BedRecord> = {
        id: nextId('bed'),
        roomId: input.roomId,
        bedCode: input.bedCode,
        assignedStudentId: null,
        notes: input.notes ?? null,
        status: 'VACANT',
      };
      state.beds.push(rec);
      return rec;
    },
    async updateBed(id, patch) {
      const idx = state.beds.findIndex((b) => b.id === id);
      const updated = { ...state.beds[idx]!, ...patch };
      state.beds[idx] = updated;
      return updated;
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
      const studentId = nextId('stu');
      const userId = nextId('usr');
      const rec = {
        studentId,
        userId,
        email: input.email.toLowerCase(),
        fullName: input.fullName,
        phone: input.phone,
        studentCode: input.studentCode,
        residencyStatus: 'APPLICANT' as const,
        accountStatus: (input.activateAccount === false
          ? 'INVITED'
          : 'ACTIVE') as 'INVITED' | 'ACTIVE',
        checkInDate: input.checkInDate,
        checkOutDate: null,
        currentAllocation: null,
        passwordHash: await hashPassword(input.temporaryPassword),
      };
      state.students.push(rec);
      return rec;
    },
    async setStudentAccountStatus(input) {
      const s = state.students.find((x) => x.studentId === input.studentId)!;
      s.accountStatus = input.status;
      return s;
    },
    async listAllocationsForStudent(studentId) {
      return state.allocations.filter((a) => a.studentId === studentId);
    },
    async findAllocationByIdempotencyKey(key) {
      return state.allocations.find((a) => a.idempotencyKey === key) ?? null;
    },
    async applyAllocationTransition(input) {
      if (input.previousBedId) {
        const oldBed = state.beds.find((b) => b.id === input.previousBedId);
        if (oldBed) {
          oldBed.assignedStudentId = null;
          oldBed.status = 'VACANT';
        }
      }
      if (input.newBedId && input.eventType !== 'CHECKOUT') {
        const bed = state.beds.find((b) => b.id === input.newBedId)!;
        if (bed.status === 'OCCUPIED' || bed.status === 'MAINTENANCE') {
          const { AppError } = await import('@worker/types/errors');
          throw new AppError(
            'BED_ALREADY_OCCUPIED',
            'Selected bed is no longer available.',
            409
          );
        }
        bed.assignedStudentId = input.studentId;
        bed.status = 'OCCUPIED';
      }
      for (const prev of state.allocations) {
        if (prev.studentId === input.studentId && !prev.effectiveTo) {
          prev.effectiveTo = input.effectiveFrom;
        }
      }
      const alloc: Mutable<AllocationHistoryRecord> = {
        id: nextId('alloc'),
        studentId: input.studentId,
        eventType: input.eventType,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: null,
        buildingId: input.newBuildingId,
        roomId: input.newRoomId,
        bedId: input.newBedId,
        previousAllocationId: input.previousAllocationId,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.allocations.push(alloc);

      const st = state.students.find((s) => s.studentId === input.studentId)!;
      if (input.eventType === 'CHECKOUT') {
        st.residencyStatus = 'CHECKED_OUT';
        st.checkOutDate = input.effectiveFrom;
        st.currentAllocation = null;
      } else {
        const rm = input.newRoomId
          ? state.rooms.find((r) => r.id === input.newRoomId)
          : null;
        const bld = input.newBuildingId
          ? state.buildings.find((b) => b.id === input.newBuildingId)
          : null;
        const bd = input.newBedId
          ? state.beds.find((b) => b.id === input.newBedId)
          : null;
        st.residencyStatus = 'ACTIVE';
        st.checkInDate = st.checkInDate ?? input.effectiveFrom;
        st.currentAllocation = {
          allocationId: alloc.id,
          buildingId: bld?.id ?? null,
          buildingName: bld?.name ?? null,
          roomId: rm?.id ?? null,
          roomNumber: rm?.roomNumber ?? null,
          roomType: rm?.roomType ?? null,
          bedId: bd?.id ?? null,
          bedCode: bd?.bedCode ?? null,
          effectiveFrom: input.effectiveFrom,
        };
      }
      return alloc;
    },
    async listFeePlans() {
      return [...state.feePlans];
    },
    async findFeePlanById(id) {
      return state.feePlans.find((f) => f.id === id) ?? null;
    },
    async createFeePlan(input) {
      const rec: Mutable<FeePlanRecord> = {
        id: nextId('fp'),
        name: input.name,
        description: input.description,
        billingCycle: input.billingCycle,
        currency: input.currency,
        defaultAmountPaise: input.defaultAmountPaise,
        defaultDiscountPaise: input.defaultDiscountPaise,
        lateFeePaise: input.lateFeePaise,
        gracePeriodDays: input.gracePeriodDays,
        prorationConvention: 'ACTUAL_DAYS_IN_PERIOD',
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
      const rec: Mutable<PricingRuleRecord> = {
        id: nextId('pr'),
        feePlanId: input.feePlanId,
        scope: input.scope,
        buildingId: input.buildingId,
        roomType: input.roomType,
        roomId: input.roomId,
        bedId: input.bedId,
        billingCycle: input.billingCycle,
        amountPaise: input.amountPaise,
        currency: input.currency,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        notes: input.notes,
        isActive: true,
        createdAt: new Date(),
      };
      state.pricingRules.push(rec);
      return rec;
    },
    async listAssignments(studentId) {
      return studentId
        ? state.assignments.filter((a) => a.studentId === studentId)
        : [...state.assignments];
    },
    async upsertStudentAssignment(input) {
      for (const a of state.assignments) {
        if (a.studentId === input.studentId && a.isActive) {
          a.isActive = false;
        }
      }
      const rec: Mutable<FeeAssignmentRecord> = {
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
      state.assignments.push(rec);
      return rec;
    },
    async listOverrides(studentId) {
      return studentId
        ? state.overrides.filter((o) => o.studentId === studentId)
        : [...state.overrides];
    },
    async findActiveOverride(studentId, onDate) {
      return (
        state.overrides.find(
          (o) =>
            o.studentId === studentId &&
            o.isActive &&
            o.effectiveFrom <= onDate &&
            (!o.effectiveTo || o.effectiveTo >= onDate)
        ) ?? null
      );
    },
    async createFeeOverride(input) {
      for (const o of state.overrides) {
        if (o.studentId === input.studentId && o.isActive) {
          o.isActive = false;
        }
      }
      const rec: Mutable<FeeOverrideRecord> = {
        id: nextId('ovr'),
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
      state.overrides.push(rec);
      return rec;
    },
    async listInvoices(studentId) {
      return studentId
        ? state.invoices.filter((i) => i.studentId === studentId)
        : [...state.invoices];
    },
    async findInvoiceById(id) {
      return state.invoices.find((i) => i.id === id) ?? null;
    },
    async findInvoiceByIdempotencyKey(key) {
      return state.invoices.find((i) => i.idempotencyKey === key) ?? null;
    },
    async findLatestInvoiceForPeriod(studentId, start, end) {
      return (
        state.invoices.find(
          (i) =>
            i.studentId === studentId &&
            i.periodStart === start &&
            i.periodEnd === end
        ) ?? null
      );
    },
    async createInvoiceWithLineItems(input) {
      const inv: Mutable<InvoiceRecord> = {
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
      state.invoices.push(inv);
      for (const l of input.lines) {
        state.lineItems.push({
          id: nextId('li'),
          feeRecordId: inv.id,
          kind: l.kind,
          direction: l.direction,
          description: l.description,
          quantityDays: l.quantityDays ?? null,
          totalPeriodDays: l.totalPeriodDays ?? null,
          unitRatePaise: l.unitRatePaise ?? null,
          amountPaise: l.amountPaise,
          createdAt: new Date(),
        });
      }
      return inv;
    },
    async listInvoiceLineItems(feeRecordId) {
      return state.lineItems.filter((l) => l.feeRecordId === feeRecordId);
    },
    async listProRataCalculations(studentId) {
      return studentId
        ? state.proRata.filter((p) => p.studentId === studentId)
        : [...state.proRata];
    },
    async findProRataById(id) {
      return state.proRata.find((p) => p.id === id) ?? null;
    },
    async findProRataByIdempotencyKey(key) {
      return state.proRata.find((p) => p.idempotencyKey === key) ?? null;
    },
    async saveProRataCalculation(input) {
      const rec: Mutable<ProRataCalculationRecord> = {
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
        postedAt: input.status === 'POSTED' ? new Date() : null,
        createdAt: new Date(),
      };
      state.proRata.push(rec);
      return rec;
    },
    async markProRataPosted(input) {
      const rec = state.proRata.find((p) => p.id === input.id)!;
      rec.status = 'POSTED';
      rec.feeRecordId = input.feeRecordId;
      rec.postedAt = input.now;
      return rec;
    },
    async listAdjustments(studentId) {
      return studentId
        ? state.adjustments.filter((a) => a.studentId === studentId)
        : [...state.adjustments];
    },
    async findAdjustmentByIdempotencyKey(key) {
      return state.adjustments.find((a) => a.idempotencyKey === key) ?? null;
    },
    async findAdjustmentByProRataId(prId) {
      return (
        state.adjustments.find((a) => a.proRataCalculationId === prId) ?? null
      );
    },
    async applyBillingAdjustment(input) {
      const rec: Mutable<BillingAdjustmentRecord> = {
        id: nextId('adj'),
        studentId: input.studentId,
        feeRecordId: input.feeRecordId,
        proRataCalculationId: input.proRataCalculationId,
        adjustmentType: input.adjustmentType,
        mode: input.mode,
        direction: input.direction,
        amountPaise: input.amountPaise,
        reason: input.reason,
        previousOutstandingPaise: 0,
        newOutstandingPaise: 0,
        performedByUserId: input.performedByUserId,
        idempotencyKey: input.idempotencyKey,
        confirmedAt: new Date(),
        createdAt: new Date(),
      };
      state.adjustments.push(rec);
      return rec;
    },
    async listAuditLogs() {
      return [...state.audits];
    },
    async recordAudit(input) {
      state.audits.push({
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
    async listGateways() {
      return [...state.gateways];
    },
    async findActiveGatewayByProvider(provider) {
      return (
        state.gateways.find((g) => g.provider === provider && g.isActive) ??
        null
      );
    },
    async findGatewayByProviderMode(provider, mode) {
      return (
        state.gateways.find((g) => g.provider === provider && g.mode === mode) ??
        null
      );
    },
    async upsertGateway() {
      throw new Error('Not needed in admissions test');
    },
    async findFeeRecordSummary(feeRecordId) {
      const inv = state.invoices.find((i) => i.id === feeRecordId);
      if (!inv) return null;
      const st = state.students.find((s) => s.studentId === inv.studentId);
      return {
        id: inv.id,
        studentId: inv.studentId,
        invoiceNumber: inv.invoiceNumber,
        billingPeriodLabel: inv.billingPeriodLabel,
        amountDuePaise: inv.amountDuePaise,
        amountPaidPaise: inv.amountPaidPaise,
        dueDate: inv.dueDate,
        currency: inv.currency,
        studentEmail: st?.email ?? 'student@example.com',
        studentName: st?.fullName ?? 'Student',
      };
    },
    async listPaymentAttempts(studentId) {
      return studentId
        ? state.attempts.filter((a) => a.studentId === studentId)
        : [...state.attempts];
    },
    async findAttemptByOrderId(orderId) {
      return state.attempts.find((a) => a.gatewayOrderId === orderId) ?? null;
    },
    async findAttemptByIdempotencyKey() {
      return null;
    },
    async createAttempt() {
      throw new Error('Not needed');
    },
    async updateAttemptStatus() {},
    async listPayments(studentId) {
      return studentId
        ? state.payments.filter((p) => p.studentId === studentId)
        : [...state.payments];
    },
    async findPaymentById(id) {
      return state.payments.find((p) => p.id === id) ?? null;
    },
    async findPaymentByGatewayPaymentId(gwPaymentId) {
      return (
        state.payments.find((p) => p.gatewayPaymentId === gwPaymentId) ?? null
      );
    },
    async insertCapturedPaymentAndUpdateInvoice() {
      throw new Error('Not needed');
    },
    async sumRefundedPaiseForPayment() {
      return 0;
    },
    async insertRefund() {
      throw new Error('Not needed');
    },
    async listRefunds(studentId) {
      return studentId
        ? state.refunds.filter((r) => r.studentId === studentId)
        : [...state.refunds];
    },
    async findWebhookEvent() {
      return null;
    },
    async recordWebhookEvent() {},
    async listTemplates() {
      return [...state.templates];
    },
    async findTemplateByEvent(eventType) {
      return state.templates.find((t) => t.eventType === eventType) ?? null;
    },
    async upsertTemplate(input) {
      const rec: Mutable<NotificationTemplateRecord> = {
        id: nextId('tpl'),
        eventType: input.eventType,
        emailEnabled: input.emailEnabled,
        inAppEnabled: input.inAppEnabled,
        smsEnabled: input.smsEnabled,
        whatsappEnabled: input.whatsappEnabled,
        subjectTemplate: input.subjectTemplate,
        bodyTemplate: input.bodyTemplate,
        isActive: input.isActive,
        updatedByUserId: input.updatedByUserId,
        updatedAt: input.now,
      };
      state.templates.push(rec);
      return rec;
    },
    async listLogs() {
      return [...state.notificationLogs];
    },
    async findLogByIdempotencyKey(key) {
      return (
        state.notificationLogs.find((l) => l.idempotencyKey === key) ?? null
      );
    },
    async insertLog(input) {
      const rec: Mutable<NotificationLogRecord> = {
        id: nextId('nlog'),
        studentId: input.studentId,
        eventType: input.eventType,
        channel: input.channel,
        recipient: input.recipient,
        subject: input.subject,
        bodyRendered: input.bodyRendered,
        status: input.status,
        idempotencyKey: input.idempotencyKey,
        errorMessageSafe: input.errorMessageSafe,
        sentAt: input.sentAt,
        createdAt: new Date(),
      };
      state.notificationLogs.push(rec);
      return rec;
    },
  };

  const admissionsStore: AdmissionsStore = {
    async getHostelSettings() {
      return {
        hostelName: options.hostelName,
        tagline: 'Verified Student Living',
        contactEmail: 'warden@hostel.example',
        contactPhone: '+919999999999',
        city: 'Pune',
        state: 'MH',
        currency: 'INR',
      };
    },
    async listQrTokens() {
      return [...state.qrTokens].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
      );
    },
    async findQrById(id) {
      return state.qrTokens.find((q) => q.id === id) ?? null;
    },
    async findQrByTokenHash(hash) {
      return state.qrTokens.find((q) => q.tokenHash === hash) ?? null;
    },
    async findActivePermanentQr() {
      return (
        state.qrTokens.find(
          (q) => q.tokenType === 'PERMANENT' && q.status === 'ACTIVE'
        ) ?? null
      );
    },
    async createQrToken(input) {
      const rec: Mutable<AdmissionQrTokenRecord> = {
        id: nextId('qr'),
        tokenType: input.tokenType,
        publicToken: input.publicToken,
        tokenHash: input.tokenHash,
        campaignName: input.campaignName,
        description: input.description,
        startsAt: input.startsAt,
        expiresAt: input.expiresAt,
        status: 'ACTIVE',
        internalNotes: input.internalNotes,
        submissionCount: 0,
        lastSubmittedAt: null,
        createdByUserId: input.createdByUserId,
        createdAt: input.now,
        updatedAt: input.now,
      };
      state.qrTokens.push(rec);
      return rec;
    },
    async updateQrToken(id, patch) {
      const idx = state.qrTokens.findIndex((q) => q.id === id);
      const updated = { ...state.qrTokens[idx]!, ...patch };
      state.qrTokens[idx] = updated;
      return updated;
    },
    async incrementQrSubmission(qrId, submittedAt) {
      const q = state.qrTokens.find((x) => x.id === qrId);
      if (q) {
        q.submissionCount += 1;
        q.lastSubmittedAt = submittedAt;
      }
    },
    async listApplications() {
      return [...state.applications].sort(
        (a, b) => b.submittedAt.getTime() - a.submittedAt.getTime()
      );
    },
    async findApplicationById(id) {
      return state.applications.find((a) => a.id === id) ?? null;
    },
    async findApplicationByRef(ref) {
      return (
        state.applications.find(
          (a) => a.applicationRef.toUpperCase() === ref.toUpperCase()
        ) ?? null
      );
    },
    async findApplicationByIdempotencyKey(key) {
      return (
        state.applications.find((a) => a.submissionIdempotencyKey === key) ??
        null
      );
    },
    async findDuplicateCandidates(input) {
      const matchedApps = state.applications.filter(
        (a) =>
          a.id !== input.excludeApplicationId &&
          (a.mobile === input.mobile || a.email === input.email)
      );
      const matchedStudents = state.students.filter(
        (s) => s.phone === input.mobile || s.email === input.email
      );
      return {
        matchingPhone:
          matchedApps.some((a) => a.mobile === input.mobile) ||
          matchedStudents.some((s) => s.phone === input.mobile),
        matchingEmail:
          matchedApps.some((a) => a.email === input.email) ||
          matchedStudents.some((s) => s.email === input.email),
        matchedApplicationIds: matchedApps.map((a) => a.id),
        matchedStudentIds: matchedStudents.map((s) => s.studentId),
      };
    },
    async createApplication(input) {
      const rec: Mutable<StudentApplicationRecord> = {
        id: nextId('app'),
        applicationRef: input.applicationRef,
        qrTokenId: input.qrTokenId,
        sourceType: input.sourceType,
        campaignNameSnapshot: input.campaignNameSnapshot,
        status: 'PENDING_REVIEW',
        fullName: input.fullName,
        dateOfBirth: input.dateOfBirth,
        gender: input.gender,
        mobile: input.mobile,
        email: input.email,
        residentialAddress: input.residentialAddress,
        identityDocType: input.identityDocType,
        identityDocNumberMasked: input.identityDocNumberMasked,
        duplicateWarningJson: input.duplicateWarningJson,
        submissionIdempotencyKey: input.submissionIdempotencyKey,
        versionNumber: 1,
        reviewedByUserId: null,
        reviewedAt: null,
        approvedByUserId: null,
        approvedAt: null,
        rejectedByUserId: null,
        rejectedAt: null,
        rejectionReason: null,
        linkedStudentId: null,
        submittedAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      };
      state.applications.push(rec);
      return rec;
    },
    async updateApplication(id, patch) {
      const idx = state.applications.findIndex((a) => a.id === id);
      const updated = { ...state.applications[idx]!, ...patch };
      state.applications[idx] = updated;
      return updated;
    },
    async listDocumentsForApplication(applicationId) {
      return state.documents.filter((d) => d.applicationId === applicationId);
    },
    async findDocumentById(documentId) {
      return state.documents.find((d) => d.id === documentId) ?? null;
    },
    async insertDocument(input) {
      const rec: Mutable<ApplicationDocumentRecord> = {
        id: input.id ?? nextId('doc'),
        applicationId: input.applicationId,
        docKind: input.docKind,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Hex: input.sha256Hex,
        storageBackend: input.storageBackend,
        objectKey: input.objectKey,
        privateBlobBase64: input.privateBlobBase64,
        retentionUntil: input.retentionUntil,
        createdAt: input.now,
      };
      state.documents.push(rec);
      return rec;
    },
    async listHistoryForApplication(applicationId) {
      return state.appHistory
        .filter((h) => h.applicationId === applicationId)
        .sort((a, b) => b.versionNumber - a.versionNumber);
    },
    async insertHistory(input) {
      const rec: Mutable<ApplicationHistoryRecord> = {
        id: nextId('hist'),
        applicationId: input.applicationId,
        versionNumber: input.versionNumber,
        eventType: input.eventType,
        actorType: input.actorType,
        actorUserId: input.actorUserId,
        previousValuesJson: input.previousValuesJson,
        newValuesJson: input.newValuesJson,
        notes: input.notes,
        createdAt: input.now,
      };
      state.appHistory.push(rec);
      return rec;
    },
    async listCorrectionRequestsForApplication(applicationId) {
      return state.corrections
        .filter((c) => c.applicationId === applicationId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    async findCorrectionByTokenHash(tokenHash) {
      return state.corrections.find((c) => c.tokenHash === tokenHash) ?? null;
    },
    async createCorrectionRequest(input) {
      const rec: Mutable<ApplicationCorrectionRequestRecord> = {
        id: nextId('corr'),
        applicationId: input.applicationId,
        requestedFieldsJson: input.requestedFieldsJson,
        reason: input.reason,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        usedAt: null,
        revokedAt: null,
        requestedByUserId: input.requestedByUserId,
        createdAt: input.now,
      };
      state.corrections.push(rec);
      return rec;
    },
    async revokeActiveCorrectionsForApplication(applicationId, revokedAt) {
      for (const c of state.corrections) {
        if (
          c.applicationId === applicationId &&
          !c.usedAt &&
          !c.revokedAt
        ) {
          c.revokedAt = revokedAt;
        }
      }
    },
    async markCorrectionUsed(id, usedAt) {
      const c = state.corrections.find((x) => x.id === id);
      if (c) c.usedAt = usedAt;
    },
    async findStudentUserByEmail(email) {
      const st = state.students.find(
        (s) => s.email.toLowerCase() === email.trim().toLowerCase()
      );
      if (!st) return null;
      return {
        userId: st.userId,
        studentId: st.studentId,
        email: st.email,
        status: st.accountStatus,
      };
    },
    async createInvitedStudentFromApplication(input) {
      const st = await billingStore.createStudentAccount({
        fullName: input.application.fullName,
        email: input.application.email,
        phone: input.application.mobile,
        studentCode: input.studentCode,
        temporaryPassword: crypto.randomUUID(),
        checkInDate: null,
        activateAccount: false,
      });
      const rec = state.students.find((s) => s.studentId === st.studentId)!;
      rec.dateOfBirth = input.application.dateOfBirth;
      return { studentId: st.studentId, userId: st.userId };
    },
    async listInvitationsForApplication(applicationId) {
      return state.invitations
        .filter((i) => i.applicationId === applicationId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    async findInvitationById(id) {
      return state.invitations.find((i) => i.id === id) ?? null;
    },
    async findInvitationByTokenHash(tokenHash) {
      return state.invitations.find((i) => i.tokenHash === tokenHash) ?? null;
    },
    async revokeActiveInvitationsForStudent(studentId, revokedAt) {
      for (const i of state.invitations) {
        if (i.studentId === studentId && !i.usedAt && !i.revokedAt) {
          i.revokedAt = revokedAt;
        }
      }
    },
    async createInvitation(input) {
      const rec: Mutable<StudentInvitationRecord> = {
        id: nextId('invt'),
        applicationId: input.applicationId,
        studentId: input.studentId,
        userId: input.userId,
        email: input.email.toLowerCase(),
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        usedAt: null,
        revokedAt: null,
        deliveryStatus: 'PENDING',
        deliveryErrorSafe: null,
        attemptCount: 1,
        invitedByUserId: input.invitedByUserId,
        lastAttemptAt: input.now,
        createdAt: input.now,
      };
      state.invitations.push(rec);
      return rec;
    },
    async updateInvitation(id, patch) {
      const idx = state.invitations.findIndex((i) => i.id === id);
      const updated = { ...state.invitations[idx]!, ...patch };
      state.invitations[idx] = updated;
      return updated;
    },
    async activateInvitedStudentAccount(input) {
      const st = state.students.find((s) => s.userId === input.userId)!;
      st.accountStatus = 'ACTIVE';
      st.passwordHash = input.passwordHash;
    },
    async listReservations() {
      return [...state.reservations];
    },
    async findReservationById(id) {
      return state.reservations.find((r) => r.id === id) ?? null;
    },
    async findActiveReservationForBed(bedId) {
      const now = Date.now();
      return (
        state.reservations.find(
          (r) =>
            r.bedId === bedId &&
            r.status === 'ACTIVE' &&
            r.expiresAt.getTime() > now
        ) ?? null
      );
    },
    async expireStaleReservations(now) {
      let count = 0;
      for (const r of state.reservations) {
        if (r.status === 'ACTIVE' && r.expiresAt.getTime() <= now.getTime()) {
          r.status = 'EXPIRED';
          const bed = state.beds.find((b) => b.id === r.bedId);
          if (bed && bed.status === 'RESERVED') bed.status = 'VACANT';
          count += 1;
        }
      }
      return count;
    },
    async createReservation(input) {
      const existingActive = state.reservations.find(
        (r) =>
          r.bedId === input.bedId &&
          r.status === 'ACTIVE' &&
          r.expiresAt.getTime() > input.now.getTime()
      );
      if (existingActive) {
        throw new Error('duplicate key value violates unique constraint');
      }
      const rec: Mutable<BedReservationRecord> = {
        id: nextId('res'),
        studentId: input.studentId,
        bedId: input.bedId,
        reservedByUserId: input.reservedByUserId,
        status: 'ACTIVE',
        expiresAt: input.expiresAt,
        notes: input.notes,
        createdAt: input.now,
        updatedAt: input.now,
      };
      state.reservations.push(rec);
      return rec;
    },
    async updateReservation(id, patch) {
      const idx = state.reservations.findIndex((r) => r.id === id);
      const updated = { ...state.reservations[idx]!, ...patch };
      state.reservations[idx] = updated;
      return updated;
    },
    async releaseOtherActiveReservationsForStudent(
      studentId,
      exceptReservationId,
      now
    ) {
      const releasedBedIds: string[] = [];
      for (const r of state.reservations) {
        if (
          r.studentId === studentId &&
          r.status === 'ACTIVE' &&
          r.id !== exceptReservationId
        ) {
          r.status = 'RELEASED';
          r.updatedAt = now;
          releasedBedIds.push(r.bedId);
          const bed = state.beds.find((b) => b.id === r.bedId);
          if (bed && bed.status === 'RESERVED') bed.status = 'VACANT';
        }
      }
      return releasedBedIds;
    },
    async syncBedStatus(bedId, status) {
      const b = state.beds.find((x) => x.id === bedId);
      if (b) b.status = status;
    },
    async listAdminNotifications(limit = 50) {
      return state.adminAlerts.slice(0, limit);
    },
    async insertAdminNotification(input) {
      if (
        input.idempotencyKey &&
        state.adminAlerts.some((a) => a.idempotencyKey === input.idempotencyKey)
      ) {
        return null;
      }
      const rec: Mutable<HostelAdminNotificationRecord> = {
        id: nextId('alert'),
        eventType: input.eventType,
        title: input.title,
        message: input.message,
        entityType: input.entityType,
        entityId: input.entityId,
        isRead: false,
        idempotencyKey: input.idempotencyKey,
        createdAt: input.now,
      };
      state.adminAlerts.unshift(rec);
      return rec;
    },
    async markAdminNotificationRead(id) {
      const a = state.adminAlerts.find((x) => x.id === id);
      if (a) a.isRead = true;
    },
    async findEmailDeliveryLog(key) {
      return state.emailIdempKeys.has(key);
    },
    async recordEmailDeliveryLog(input) {
      state.emailIdempKeys.add(input.idempotencyKey);
    },
    async countCommittedStudentSeats() {
      return state.students.filter(
        (s) => s.accountStatus === 'ACTIVE' || s.residencyStatus === 'ACTIVE'
      ).length;
    },
    async getStudentPortalData(userId) {
      const settings = await this.getHostelSettings();
      const st = state.students.find((s) => s.userId === userId);
      if (!st) {
        return {
          hostel: settings,
          profile: null,
          accommodation: null,
          notices: state.notices,
          activeFeePlan: null,
          invoices: [],
          payments: [],
        };
      }
      const linkedApp = state.applications.find(
        (a) => a.linkedStudentId === st.studentId
      );
      const activeAlloc = state.allocations.find(
        (a) => a.studentId === st.studentId && !a.effectiveTo
      );
      const bld = activeAlloc?.buildingId
        ? state.buildings.find((b) => b.id === activeAlloc.buildingId)
        : null;
      const rm = activeAlloc?.roomId
        ? state.rooms.find((r) => r.id === activeAlloc.roomId)
        : null;
      const bd = activeAlloc?.bedId
        ? state.beds.find((b) => b.id === activeAlloc.bedId)
        : null;
      const activeAssign = state.assignments.find(
        (a) => a.studentId === st.studentId && a.isActive
      );
      return {
        hostel: settings,
        profile: {
          studentId: st.studentId,
          userId: st.userId,
          studentCode: st.studentCode,
          fullName: st.fullName,
          email: st.email,
          phone: st.phone,
          dateOfBirth: st.dateOfBirth ?? null,
          gender: linkedApp?.gender ?? null,
          residentialAddress: linkedApp?.residentialAddress ?? null,
          residencyStatus: st.residencyStatus,
          accountStatus: st.accountStatus,
          checkInDate: st.checkInDate,
          applicationStatus: linkedApp?.status ?? null,
          applicationRef: linkedApp?.applicationRef ?? null,
        },
        accommodation: activeAlloc
          ? {
              buildingName: bld?.name ?? rm?.blockName ?? null,
              buildingCode: bld?.code ?? null,
              floorLabel: rm?.floorLabel ?? null,
              roomNumber: rm?.roomNumber ?? null,
              roomType: rm?.roomType ?? null,
              occupancyPolicy: rm?.occupancyPolicy ?? null,
              bedCode: bd?.bedCode ?? null,
              effectiveFrom: activeAlloc.effectiveFrom,
            }
          : null,
        notices: state.notices,
        activeFeePlan: activeAssign
          ? {
              feePlanName: 'Assigned Fee Plan',
              billingCycle: activeAssign.billingCycle,
              standardAmountPaise: activeAssign.standardAmountPaise,
              currency: activeAssign.currency,
              effectiveFrom: activeAssign.effectiveFrom,
            }
          : null,
        invoices: state.invoices
          .filter((i) => i.studentId === st.studentId)
          .map((i) => ({
            id: i.id,
            invoiceNumber: i.invoiceNumber,
            billingPeriodLabel: i.billingPeriodLabel,
            amountDuePaise: i.amountDuePaise,
            amountPaidPaise: i.amountPaidPaise,
            status: i.status,
            dueDate: i.dueDate,
            currency: i.currency,
          })),
        payments: state.payments
          .filter((p) => p.studentId === st.studentId)
          .map((p) => ({
            id: p.id,
            amountPaise: p.amountPaise,
            paymentMethod: p.paymentMethod,
            status: p.status,
            referenceCode: p.gatewayPaymentId,
            paidAt: p.paidAt ? p.paidAt.toISOString() : null,
            currency: p.currency,
          })),
      };
    },
  };

  const notifications = new TenantNotificationService(billingStore);

  const buildEntitlementSnapshot = (): TenantEntitlementSnapshot => {
    const cap = options.maxActiveStudents ?? 100;
    return {
      hostelId: options.tenantId,
      hasSubscription: true,
      subscriptionId: 'sub-1',
      planId: 'plan-1',
      planCode: 'PRO',
      planName: 'Professional',
      planVersionId: 'ver-1',
      planVersionNumber: 1,
      rawStatus: 'ACTIVE',
      effectiveLifecycle: 'ACTIVE',
      restrictionMode: 'NONE',
      agreedPricePaise: 299900,
      currency: 'INR',
      currentPeriodStart: '2026-08-01',
      currentPeriodEnd: '2026-08-31',
      gracePeriodDays: 7,
      graceUntil: null,
      daysUntilExpiry: 20,
      renewalReminderDue: false,
      maxBuildings: 20,
      maxStudents: cap,
      features: { ...BASIC_PLAN_DEFAULT_FEATURES },
      featureLevels: { ...BASIC_PLAN_DEFAULT_LEVELS },
    };
  };

  const entitlements: TenantEntitlementEnforcer = {
    async getTenantEntitlementSnapshot() {
      return buildEntitlementSnapshot();
    },
    async assertFeatureAllowed() {},
    async assertFeatureLevelAtLeast(_hostelId, _key, minimumLevel) {
      return minimumLevel;
    },
    async assertCanCreateBuilding() {
      return buildEntitlementSnapshot();
    },
    async assertCanActivateStudentAccount(_tenantId, currentActiveCount) {
      const cap = options.maxActiveStudents ?? 100;
      if (currentActiveCount >= cap) {
        const { AppError } = await import('@worker/types/errors');
        throw new AppError(
          'SUBSCRIPTION_STUDENT_LIMIT_REACHED',
          `Active student cap (${cap}) reached for this plan.`,
          403
        );
      }
      return buildEntitlementSnapshot();
    },
  };

  const billingService = new HostelBillingService(billingStore, notifications, {
    tenantId: options.tenantId,
    entitlements,
  });

  const mailer: AdmissionMailerAdapter = {
    async sendMail(input) {
      if (failMailer) {
        return { ok: false, errorSafe: 'Simulated SMTP outage' };
      }
      state.sentMails.push({
        to: input.to,
        subject: input.subject,
        text: input.text,
        category: input.category,
      });
      return { ok: true };
    },
  };

  const storage: AdmissionDocumentStorageAdapter = {
    async putObject(key, bytes) {
      state.r2Blobs.set(key, bytes);
      return 'R2';
    },
    async getObject(key) {
      return state.r2Blobs.get(key) ?? null;
    },
  };

  const rateLimitStore: RateLimitStore = {
    async getBucket(bucketKey) {
      return state.rateBuckets.get(bucketKey) ?? null;
    },
    async upsertBucket(bucket) {
      state.rateBuckets.set(bucket.bucketKey, bucket);
    },
    async deleteBucket(bucketKey) {
      state.rateBuckets.delete(bucketKey);
    },
  };
  const rateLimiter = new LoginRateLimiter(rateLimitStore);

  const admissionsService = new HostelAdmissionsService(
    admissionsStore,
    billingStore,
    billingService,
    {
      tenantId: options.tenantId,
      tenantSlug: options.tenantSlug,
      r2StoragePrefix: `hostels/${options.tenantSlug}/`,
      entitlements,
      mailer,
      storage,
      rateLimiter,
    }
  );

  const adminUserPromise = hashPassword('AdminPass!234').then((ph) => ({
    id: 'admin-usr-1',
    email: `admin@${options.tenantSlug}.local`,
    fullName: `${options.hostelName} Warden`,
    role: 'HOSTEL_ADMIN' as const,
    passwordHash: ph,
    mustResetPassword: false,
    status: 'ACTIVE' as const,
  }));

  const tenantAuthRepo: TenantAuthRepository = {
    async findAdminByEmail(normalizedEmail) {
      const adminUser = await adminUserPromise;
      return normalizedEmail === adminUser.email ? adminUser : null;
    },
    async findStudentByIdentifier(normalizedEmail, rawStudentCode) {
      const lower = normalizedEmail.trim().toLowerCase();
      const st = state.students.find(
        (s) =>
          s.email === lower ||
          s.studentCode.toLowerCase() === rawStudentCode.trim().toLowerCase()
      );
      if (!st) return null;
      return {
        id: st.userId,
        email: st.email,
        fullName: st.fullName,
        role: 'STUDENT',
        passwordHash: st.passwordHash,
        mustResetPassword: false,
        status: st.accountStatus,
        studentProfileId: st.studentId,
        studentCode: st.studentCode,
        residencyStatus: st.residencyStatus,
      };
    },
    async updatePasswordHash(userId, newHash) {
      const st = state.students.find((s) => s.userId === userId);
      if (st) st.passwordHash = newHash;
    },
    async updateLastLogin() {},
    async createSession(input) {
      const id = nextId('tsess');
      state.sessions.set(id, {
        id,
        hostelUserId: input.hostelUserId,
        role: input.role,
        tokenHash: input.tokenHash,
        csrfTokenHash: input.csrfTokenHash,
        boundDomain: input.boundDomain,
        lastSeenAt: new Date(),
        expiresAt: input.expiresAt,
        revokedAt: null,
      });
      return { id };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const adminUser = await adminUserPromise;
      for (const sess of state.sessions.values()) {
        if (
          sess.tokenHash === tokenHash &&
          !sess.revokedAt &&
          sess.expiresAt.getTime() > now.getTime()
        ) {
          if (sess.hostelUserId === adminUser.id) {
            return {
              sessionId: sess.id,
              userId: adminUser.id,
              email: adminUser.email,
              fullName: adminUser.fullName,
              role: 'HOSTEL_ADMIN',
              userStatus: adminUser.status,
              mustResetPassword: false,
              boundDomain: sess.boundDomain,
              csrfTokenHash: sess.csrfTokenHash,
              lastSeenAt: sess.lastSeenAt,
              expiresAt: sess.expiresAt,
              studentProfileId: null,
              studentCode: null,
              residencyStatus: null,
            };
          }
          const st = state.students.find((s) => s.userId === sess.hostelUserId);
          if (!st) return null;
          return {
            sessionId: sess.id,
            userId: st.userId,
            email: st.email,
            fullName: st.fullName,
            role: 'STUDENT',
            userStatus: st.accountStatus,
            mustResetPassword: false,
            boundDomain: sess.boundDomain,
            csrfTokenHash: sess.csrfTokenHash,
            lastSeenAt: sess.lastSeenAt,
            expiresAt: sess.expiresAt,
            studentProfileId: st.studentId,
            studentCode: st.studentCode,
            residencyStatus: st.residencyStatus,
          };
        }
      }
      return null;
    },
    async touchSession(sessionId, now) {
      const s = state.sessions.get(sessionId);
      if (s) s.lastSeenAt = now;
    },
    async revokeSession(sessionId, now) {
      const s = state.sessions.get(sessionId);
      if (s) s.revokedAt = now;
    },
    async revokeAllUserSessions(userId, now) {
      for (const s of state.sessions.values()) {
        if (s.hostelUserId === userId) s.revokedAt = now;
      }
    },
  };

  const authService = new TenantAuthService(tenantAuthRepo, rateLimiter);

  return {
    tenantId: options.tenantId,
    tenantSlug: options.tenantSlug,
    state,
    billingStore,
    admissionsStore,
    billingService,
    admissionsService,
    authService,
    setMailerFailing(flag: boolean) {
      failMailer = flag;
    },
    domainRecord(): DomainResolutionRecord {
      return {
        domainId: `dom-${options.tenantSlug}`,
        hostname: `${options.tenantSlug}.local.test`,
        domainStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        hostelId: options.tenantId,
        hostelSlug: options.tenantSlug,
        displayName: options.hostelName,
        hostelStatus: 'ACTIVE',
        r2StoragePrefix: `hostels/${options.tenantSlug}/`,
        databaseConfiguration: {
          id: `db-${options.tenantSlug}`,
          neonProjectId: `proj-${options.tenantSlug}`,
          neonBranchId: null,
          databaseName: `${options.tenantSlug}_db`,
          secretReference: `hostel/${options.tenantSlug}/db`,
          encryptedEnvelope: null,
          keyVersion: 'v1',
          driverMode: 'NEON_HTTP',
          status: 'ACTIVE',
        },
      };
    },
  };
}

function extractCookie(res: Response) {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match =
    /(__Host-[^=]+=[^;]+)/.exec(setCookie) ?? /([^=]+=[^;]+)/.exec(setCookie);
  return match ? match[1]! : '';
}

function extractUrlToken(mailText: string, marker: string): string {
  const re = new RegExp(`${marker}/([A-Za-z0-9_\\-%.]+)`);
  const m = re.exec(mailText);
  return m ? decodeURIComponent(m[1]!) : '';
}

describe('Hostel Admin Accommodation & Student QR Admission System (Milestone 06)', () => {
  const env: WorkerEnv = {
    APP_ENV: 'development',
    PLATFORM_CONTROL_HOSTS: 'localhost',
    ENABLE_DEV_TENANT_PATH_ROUTING: 'true',
    SECRET_MASTER_KEK_B64: createEphemeralTestKek(),
    SECRET_KEY_VERSION: 'v1',
  };

  function setupTwoTenantsApp(maxActiveStudents = 2) {
    const tA = createInMemoryTenantHarness({
      tenantId: 'hostel-a-id',
      tenantSlug: 'hostel-a',
      hostelName: 'Hostel Alpha',
      maxActiveStudents,
    });
    const tB = createInMemoryTenantHarness({
      tenantId: 'hostel-b-id',
      tenantSlug: 'hostel-b',
      hostelName: 'Hostel Beta',
      maxActiveStudents: 10,
    });

    const domainRegistry: DomainRegistryRepository = {
      async findByHostname(hostname) {
        if (hostname.includes('hostel-a')) return tA.domainRecord();
        if (hostname.includes('hostel-b')) return tB.domainRecord();
        return null;
      },
      async findBySlug(slug) {
        if (slug === 'hostel-a') return tA.domainRecord();
        if (slug === 'hostel-b') return tB.domainRecord();
        return null;
      },
    };

    const pick = (tenantId: string) => (tenantId === 'hostel-a-id' ? tA : tB);

    const app = createApp({
      domainRegistryProvider: async () => domainRegistry,
      tenantAuthServiceRunner: async (c, fn) => {
        const tenant = pick(c.get('tenantContext')!.tenantId);
        return fn(tenant.authService);
      },
      tenantBillingServiceRunner: async (c, fn) => {
        const tenant = pick(c.get('tenantContext')!.tenantId);
        return fn({
          billing: tenant.billingService,
          gateways: {} as never,
          notifications: new TenantNotificationService(tenant.billingStore),
          getSafeIntegrationStatus: async () => ({
            razorpay: {
              configured: false,
              status: 'PENDING',
              activeMode: 'TEST',
              keyIdMasked: null,
              hasWebhookSecret: false,
              lastTestedAt: null,
              lastTestStatus: null,
            },
            resend: {
              configured: false,
              status: 'PENDING',
              senderEmail: null,
              senderName: null,
              maskedApiKey: null,
              lastTestedAt: null,
              lastTestStatus: null,
            },
            whatsapp: {
              configured: false,
              status: 'PENDING',
              phoneNumberId: null,
              wabaId: null,
              maskedAccessToken: null,
              lastTestedAt: null,
              lastTestStatus: null,
            },
            cloudflareR2: {
              sharedBucketArchitecture: true,
              storagePrefix: `hostels/${tenant.tenantSlug}/`,
              quotaBytes: 1024 * 1024 * 1024,
              usedBytes: 0,
              enabledCategories: [],
            },
          }),
        });
      },
      tenantAdmissionsServiceRunner: async (c, fn) => {
        const tenant = pick(c.get('tenantContext')!.tenantId);
        return fn(tenant.admissionsService);
      },
    });

    const req = (path: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (!headers.has('Host')) headers.set('Host', 'localhost:5173');
      if (!headers.has('Origin')) headers.set('Origin', 'http://localhost:5173');
      return app.request(`http://localhost:5173${path}`, { ...init, headers }, env);
    };

    const loginAdmin = async (slug: string) => {
      const res = await req(`/api/dev/hostels/${slug}/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `admin@${slug}.local`,
          password: 'AdminPass!234',
        }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { csrfToken: string };
      return { cookie: extractCookie(res), csrf: body.csrfToken };
    };

    const loginStudent = async (slug: string, email: string, password: string) => {
      const res = await req(`/api/dev/hostels/${slug}/auth/student/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: email, password }),
      });
      const body = (await res.json()) as { csrfToken?: string };
      return {
        status: res.status,
        cookie: extractCookie(res),
        csrf: body.csrfToken ?? '',
      };
    };

    return { tA, tB, req, loginAdmin, loginStudent };
  }

  it('supports Building/Room/Bed Create+Edit with explicit occupancyPolicy and inventory guards', async () => {
    const { req, loginAdmin } = setupTwoTenantsApp();
    const admin = await loginAdmin('hostel-a');

    const bldRes = await req(
      '/api/dev/hostels/hostel-a/admin/accommodations/buildings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          code: 'NORTH',
          name: 'North Wing',
          totalFloors: 4,
          addressNotes: 'Near Library Lawn',
        }),
      }
    );
    expect(bldRes.status).toBe(201);
    const { building } = (await bldRes.json()) as { building: BuildingRecord };
    expect(building.totalFloors).toBe(4);
    expect(building.addressNotes).toBe('Near Library Lawn');

    // Create 2-bed room with EXPLICIT CO_LIVING policy (never auto-inferred from capacity=2!)
    const rmRes = await req(
      '/api/dev/hostels/hostel-a/admin/accommodations/rooms',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          buildingId: building.id,
          roomNumber: '101',
          floorLabel: 'Floor 1',
          roomType: 'DOUBLE',
          occupancyPolicy: 'CO_LIVING',
          genderRestriction: 'COED',
          capacity: 2,
        }),
      }
    );
    expect(rmRes.status).toBe(201);
    const { room } = (await rmRes.json()) as { room: RoomRecord };
    expect(room.occupancyPolicy).toBe('CO_LIVING');

    // Add 2 beds, attempt 3rd bed exceeding capacity -> 409 conflict
    const bed1Res = await req(
      '/api/dev/hostels/hostel-a/admin/accommodations/beds',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ roomId: room.id, bedCode: '101-A' }),
      }
    );
    expect(bed1Res.status).toBe(201);

    const bed2Res = await req(
      '/api/dev/hostels/hostel-a/admin/accommodations/beds',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ roomId: room.id, bedCode: '101-B' }),
      }
    );
    expect(bed2Res.status).toBe(201);
    const { bed: bed2 } = (await bed2Res.json()) as { bed: BedRecord };

    const bed3Res = await req(
      '/api/dev/hostels/hostel-a/admin/accommodations/beds',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ roomId: room.id, bedCode: '101-C' }),
      }
    );
    expect(bed3Res.status).toBe(409);

    // Edit Room & Bed cleanly
    const editRoom = await req(
      `/api/dev/hostels/hostel-a/admin/accommodations/rooms/${room.id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          occupancyPolicy: 'SINGLE_GENDER',
          genderRestriction: 'FEMALE',
        }),
      }
    );
    expect(editRoom.status).toBe(200);
    const editedRoom = (await editRoom.json()) as { room: RoomRecord };
    expect(editedRoom.room.occupancyPolicy).toBe('SINGLE_GENDER');
    expect(editedRoom.room.genderRestriction).toBe('FEMALE');

    const editBed = await req(
      `/api/dev/hostels/hostel-a/admin/accommodations/beds/${bed2.id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ status: 'MAINTENANCE', notes: 'Ladder repair' }),
      }
    );
    expect(editBed.status).toBe(200);
    expect(((await editBed.json()) as { bed: BedRecord }).bed.status).toBe(
      'MAINTENANCE'
    );
  });

  it('enforces QR lifecycle (permanent/campaign/pause/rotate), upload validation, Aadhaar masking, duplicate warning, and authorized documents', async () => {
    const { req, loginAdmin, tA, tB } = setupTwoTenantsApp();
    const adminA = await loginAdmin('hostel-a');
    const adminB = await loginAdmin('hostel-b');

    const qrRes = await req('/api/dev/hostels/hostel-a/admin/qr', {
      headers: { Cookie: adminA.cookie },
    });
    expect(qrRes.status).toBe(200);
    const qrData = (await qrRes.json()) as {
      permanentQr: AdmissionQrTokenRecord;
    };
    const firstPermToken = qrData.permanentQr.publicToken;
    expect(firstPermToken.startsWith('qrp_')).toBe(true);

    const pausePermRes = await req(
      `/api/dev/hostels/hostel-a/admin/qr/${qrData.permanentQr.id}/status`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminA.cookie,
          'X-CSRF-Token': adminA.csrf,
        },
        body: JSON.stringify({ status: 'PAUSED' }),
      }
    );
    expect(pausePermRes.status).toBe(400);
    const activePublic = await req(
      `/api/dev/hostels/hostel-a/public/register/${firstPermToken}`
    );
    expect(activePublic.status).toBe(200);

    const rotRes = await req(
      '/api/dev/hostels/hostel-a/admin/qr/permanent/rotate',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminA.cookie,
          'X-CSRF-Token': adminA.csrf,
        },
        body: JSON.stringify({}),
      }
    );
    expect(rotRes.status).toBe(200);
    const rotatedToken = (
      (await rotRes.json()) as { permanentQr: AdmissionQrTokenRecord }
    ).permanentQr.publicToken;
    expect(rotatedToken).not.toBe(firstPermToken);

    const oldLookup = await req(
      `/api/dev/hostels/hostel-a/public/register/${firstPermToken}`
    );
    expect(oldLookup.status).toBe(403);

    const campRes = await req('/api/dev/hostels/hostel-a/admin/qr/campaigns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminA.cookie,
        'X-CSRF-Token': adminA.csrf,
      },
      body: JSON.stringify({
        campaignName: 'Fall 2026 Walk-In',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    expect(campRes.status).toBe(201);
    const campToken = (
      (await campRes.json()) as { campaign: AdmissionQrTokenRecord }
    ).campaign.publicToken;

    // Upload signature validation: reject spoofed text disguised as PNG
    const badRes = await req(
      `/api/dev/hostels/hostel-a/public/register/${campToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Bad File User',
          dateOfBirth: '2003-01-10',
          gender: 'MALE',
          mobile: '+919811111111',
          email: 'badfile@student.test',
          residentialAddress: '101 College Road, Pune',
          identityDocType: 'PASSPORT',
          identityDocNumber: 'Z998877',
          confirmAccurate: true,
          documents: [
            {
              docKind: 'PHOTO',
              fileName: 'evil.png',
              mimeType: 'image/png',
              contentBase64: btoa('NOT_A_PNG'),
            },
          ],
        }),
      }
    );
    expect(badRes.status).toBe(400);

    // Valid public submission with Aadhaar masked to XXXX-XXXX-4321 (Photo upload only)
    const goodBody = {
      idempotencyKey: 'sub-idem-1',
      fullName: 'Ananya Verma',
      dateOfBirth: '2004-05-15',
      gender: 'FEMALE',
      mobile: '+919822222222',
      email: 'ananya@student.test',
      residentialAddress: '45 Shivaji Nagar, Pune',
      identityDocType: 'MASKED_AADHAAR',
      identityDocNumber: '123456784321',
      confirmAccurate: true,
      documents: [
        {
          docKind: 'PHOTO',
          fileName: 'photo.png',
          mimeType: 'image/png',
          contentBase64: btoa(String.fromCharCode(...VALID_PNG_BYTES)),
        },
      ],
    };

    const okSubmit = await req(
      `/api/dev/hostels/hostel-a/public/register/${campToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(goodBody),
      }
    );
    expect(okSubmit.status).toBe(201);
    const submitJson = (await okSubmit.json()) as {
      applicationRef: string;
      campaignName: string;
    };
    expect(submitJson.campaignName).toBe('Fall 2026 Walk-In');
    expect(tA.state.applications[0]!.identityDocNumberMasked).toBe(
      'XXXX-XXXX-4321'
    );

    // Duplicate email/phone flagged automatically
    const dupSubmit = await req(
      `/api/dev/hostels/hostel-a/public/register/${rotatedToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...goodBody,
          idempotencyKey: 'sub-idem-2',
          fullName: 'Ananya Duplicate',
        }),
      }
    );
    expect(dupSubmit.status).toBe(201);
    expect(tA.state.applications[1]!.duplicateWarningJson?.matchingEmail).toBe(
      true
    );

    const appId = tA.state.applications[0]!.id;
    const docId = tA.state.documents[0]!.id;

    expect(
      (
        await req(
          `/api/dev/hostels/hostel-a/admin/applications/${appId}/documents/${docId}`
        )
      ).status
    ).toBe(401);

    expect(
      (
        await req(
          `/api/dev/hostels/hostel-a/admin/applications/${appId}/documents/${docId}`,
          { headers: { Cookie: adminB.cookie } }
        )
      ).status
    ).toBe(401);
    expect(tB.state.applications.length).toBe(0);

    const adminDoc = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/documents/${docId}`,
      { headers: { Cookie: adminA.cookie } }
    );
    expect(adminDoc.status).toBe(200);
    expect(adminDoc.headers.get('content-type')).toBe('image/png');
  });

  it('executes complete Correction -> Approval -> Invitation -> Activation -> Temporary Bed Hold -> Confirmed Bed Allocation -> First Invoice & Subscription Capacity flow', async () => {
    const { req, loginAdmin, loginStudent, tA } = setupTwoTenantsApp(2);
    const admin = await loginAdmin('hostel-a');

    const bld = await tA.billingService.createBuilding({
      actorUserId: 'admin-usr-1',
      code: 'MAIN',
      name: 'Main Residence',
      totalFloors: 3,
    });
    const room = await tA.billingService.createRoom({
      actorUserId: 'admin-usr-1',
      buildingId: bld.id,
      roomNumber: '204',
      floorLabel: 'Floor 2',
      capacity: 2,
      roomType: 'DOUBLE',
      occupancyPolicy: 'SINGLE_GENDER',
    });
    const bed1 = await tA.billingService.createBed({
      actorUserId: 'admin-usr-1',
      roomId: room.id,
      bedCode: '204-A',
    });
    const bed2 = await tA.billingService.createBed({
      actorUserId: 'admin-usr-1',
      roomId: room.id,
      bedCode: '204-B',
    });
    const plan = await tA.billingService.createFeePlan({
      actorUserId: 'admin-usr-1',
      name: 'Double Standard Monthly',
      billingCycle: 'MONTHLY',
      defaultAmountPaise: 900000,
    });

    const qrRes = await req('/api/dev/hostels/hostel-a/admin/qr', {
      headers: { Cookie: admin.cookie },
    });
    const permToken = (
      (await qrRes.json()) as { permanentQr: AdmissionQrTokenRecord }
    ).permanentQr.publicToken;

    await req(`/api/dev/hostels/hostel-a/public/register/${permToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Rohan Kulkarni',
        dateOfBirth: '2004-09-12',
        gender: 'MALE',
        mobile: '+919700000001',
        email: 'rohan@student.test',
        residentialAddress: 'Old Typo Address',
        identityDocType: 'PASSPORT',
        identityDocNumber: 'M8899001',
        confirmAccurate: true,
        documents: [
          {
            docKind: 'PHOTO',
            fileName: 'p.png',
            mimeType: 'image/png',
            contentBase64: btoa(String.fromCharCode(...VALID_PNG_BYTES)),
          },
        ],
      }),
    });
    const appId = tA.state.applications[0]!.id;

    const corrReqRes = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/request-correction`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          requestedFields: ['residentialAddress', 'mobile'],
          reason: 'Please enter complete pin code and verified mobile.',
        }),
      }
    );
    expect(corrReqRes.status).toBe(200);

    // Security: Admin detail API must NOT leak raw correction token!
    const detailCheck = await (
      await req(`/api/dev/hostels/hostel-a/admin/applications/${appId}`, {
        headers: { Cookie: admin.cookie },
      })
    ).json();
    expect(JSON.stringify(detailCheck)).not.toContain('corr_');

    const corrToken = extractUrlToken(tA.state.sentMails[0]!.text, 'correct');
    expect(corrToken).toBeTruthy();

    // Unrequested field locked -> 403 FIELD_LOCKED
    const badCorr = await req(
      `/api/dev/hostels/hostel-a/public/corrections/${corrToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: { fullName: 'Hacked Name' } }),
      }
    );
    expect(badCorr.status).toBe(403);

    // Valid correction updates fields, bumps version, logs diff, alerts Admin
    const okCorr = await req(
      `/api/dev/hostels/hostel-a/public/corrections/${corrToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates: {
            residentialAddress: '12 FC Road, Pune 411004',
            mobile: '+919700000099',
          },
        }),
      }
    );
    expect(okCorr.status).toBe(200);
    expect(tA.state.applications[0]!.status).toBe('PENDING_REVIEW');
    expect(tA.state.applications[0]!.versionNumber).toBe(2);
    expect(tA.state.adminAlerts.length).toBe(2);
    expect(tA.state.adminAlerts[0]!.eventType).toBe(
      'APPLICATION_CORRECTION_RESUBMITTED'
    );

    // Replay blocked (409)
    expect(
      (
        await req(
          `/api/dev/hostels/hostel-a/public/corrections/${corrToken}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ updates: { mobile: '+919700000000' } }),
          }
        )
      ).status
    ).toBe(409);

    // Standalone /approve without allocation is now rejected!
    const legacyApprove = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ notes: 'Should fail without bed' }),
      }
    );
    expect(legacyApprove.status).toBe(400);

    // Admin loads dynamic Building -> Floor -> Room -> Bed allocation options
    const optsRes = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/allocation-options`,
      { headers: { Cookie: admin.cookie } }
    );
    expect(optsRes.status).toBe(200);
    const optsJson = (await optsRes.json()) as {
      hasAnyEligibleBed: boolean;
      buildings: Array<{ id: string; eligibleFloors: string[] }>;
      rooms: Array<{ id: string; isEligible: boolean }>;
      beds: Array<{ id: string; isEligible: boolean }>;
    };
    expect(optsJson.hasAnyEligibleBed).toBe(true);
    expect(optsJson.buildings[0]!.eligibleFloors).toContain('Floor 2');

    // Live Price Preview (Mid-cycle Aug 16 on MONTHLY INR 9,000 plan)
    const previewRes = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/preview-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          buildingId: bld.id,
          floorLabel: 'Floor 2',
          roomId: room.id,
          bedId: bed1.id,
          feePlanId: plan.id,
          billingCycle: 'MONTHLY',
          startDate: '2026-08-16',
        }),
      }
    );
    expect(previewRes.status).toBe(200);
    const { preview } = (await previewRes.json()) as {
      preview: {
        standardCycleRatePaise: number;
        firstInvoiceAmountPaise: number;
        isProRata: boolean;
      };
    };
    expect(preview.standardCycleRatePaise).toBe(900000);
    expect(preview.isProRata).toBe(true);
    expect(preview.firstInvoiceAmountPaise).toBeLessThan(900000);

    // Simulate temporary mailer outage on Confirm Admission & Allocate Bed -> admission + bed + invoice succeed, invitation delivery FAILED (retryable!)
    tA.setMailerFailing(true);
    const confirmBody = {
      buildingId: bld.id,
      floorLabel: 'Floor 2',
      roomId: room.id,
      bedId: bed1.id,
      feePlanId: plan.id,
      billingCycle: 'MONTHLY',
      startDate: '2026-08-16',
      dueDate: '2026-08-23',
      confirmExplicit: true,
      idempotencyKey: 'confirm-rohan-admission',
    };
    const confirm1 = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/confirm-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify(confirmBody),
      }
    );
    expect(confirm1.status).toBe(201);
    const confirmJson1 = (await confirm1.json()) as {
      idempotentReplay: boolean;
      studentId: string;
      allocationId: string;
      invoice: { id: string; amountDuePaise: number };
      invitation: { deliveryStatus: string };
    };
    expect(confirmJson1.idempotentReplay).toBe(false);
    expect(confirmJson1.invitation.deliveryStatus).toBe('FAILED');
    expect(confirmJson1.invoice.amountDuePaise).toBe(
      preview.firstInvoiceAmountPaise
    );
    expect(tA.state.beds.find((b) => b.id === bed1.id)!.status).toBe(
      'OCCUPIED'
    );
    expect(tA.state.applications[0]!.status).toBe('APPROVED');
    expect(tA.state.invoices.length).toBe(1);

    // Idempotent retry of confirm-admission -> zero duplicate allocations, invoices, or invitations!
    const confirmRetry = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/confirm-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify(confirmBody),
      }
    );
    expect(confirmRetry.status).toBe(201);
    const retryJson = (await confirmRetry.json()) as {
      idempotentReplay: boolean;
      allocationId: string;
      invoice: { id: string };
    };
    expect(retryJson.idempotentReplay).toBe(true);
    expect(retryJson.allocationId).toBe(confirmJson1.allocationId);
    expect(retryJson.invoice.id).toBe(confirmJson1.invoice.id);
    expect(tA.state.invoices.length).toBe(1);
    expect(tA.state.invitations.length).toBe(1);

    // Recover mailer & retry invitation delivery -> SENT
    tA.setMailerFailing(false);
    const sentInvite = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${appId}/invite`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({}),
      }
    );
    expect(sentInvite.status).toBe(201);
    const invJson = (await sentInvite.json()) as {
      studentId: string;
      deliveryStatus: string;
    };
    expect(invJson.deliveryStatus).toBe('SENT');
    const mailWithInvite = tA.state.sentMails[tA.state.sentMails.length - 1]!;
    const actToken = extractUrlToken(mailWithInvite.text, 'activate');
    expect(actToken).toBeTruthy();

    // Activate Student Account -> ACTIVE status, Student Portal shows allocated Building/Room/Bed & generated Invoice!
    const actRes = await req(
      `/api/dev/hostels/hostel-a/public/invitations/${actToken}/activate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'rohan@student.test',
          dateOfBirth: '2004-09-12',
          password: 'StudentPass!999',
        }),
      }
    );
    expect(actRes.status).toBe(200);
    expect(await tA.billingStore.countActiveStudentAccounts()).toBe(1);

    expect(
      (
        await req(
          `/api/dev/hostels/hostel-a/public/invitations/${actToken}/activate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: 'rohan@student.test',
              password: 'AnotherPass!999',
            }),
          }
        )
      ).status
    ).toBe(409);

    const stSess = await loginStudent(
      'hostel-a',
      'rohan@student.test',
      'StudentPass!999'
    );
    expect(stSess.status).toBe(200);
    const activeSnapshot = (await (
      await req('/api/dev/hostels/hostel-a/student/portal', {
        headers: { Cookie: stSess.cookie },
      })
    ).json()) as {
      profile: { residencyStatus: string };
      accommodation: {
        buildingName: string | null;
        roomNumber: string | null;
        bedCode: string | null;
      };
      invoices: unknown[];
    };
    expect(activeSnapshot.profile.residencyStatus).toBe('ACTIVE');
    expect(activeSnapshot.accommodation.buildingName).toBe('Main Residence');
    expect(activeSnapshot.accommodation.roomNumber).toBe('204');
    expect(activeSnapshot.accommodation.bedCode).toBe('204-A');
    expect(activeSnapshot.invoices.length).toBe(1);

    expect(
      (
        await req('/api/dev/hostels/hostel-a/admin/qr', {
          headers: { Cookie: stSess.cookie },
        })
      ).status
    ).toBe(403);

    // Concurrent Bed Allocation Guard + Single-Gender Occupancy Policy + Subscription Capacity Limit:
    // Submit 2 more male applications (App 2 & App 3) racing for bed2; only 1 wins bed2, and 3rd student cannot exceed maxStudents=2!
    const submitApplicant = async (name: string, email: string, mobile: string) => {
      const subRes = await req(
        `/api/dev/hostels/hostel-a/public/register/${permToken}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: name,
            dateOfBirth: '2004-04-10',
            gender: 'MALE',
            mobile,
            email,
            residentialAddress: '100 University Road, Pune',
            identityDocType: 'PASSPORT',
            identityDocNumber: 'P112233',
            confirmAccurate: true,
            documents: [
              {
                docKind: 'PHOTO',
                fileName: 'p.png',
                mimeType: 'image/png',
                contentBase64: btoa(String.fromCharCode(...VALID_PNG_BYTES)),
              },
            ],
          }),
        }
      );
      expect(subRes.status).toBe(201);
      return tA.state.applications.find((a) => a.email === email)!;
    };

    const app2 = await submitApplicant('Arjun Mehta', 'arjun@student.test', '+919700000012');
    const app3 = await submitApplicant('Kabir Rao', 'kabir@student.test', '+919700000013');

    // Concurrent race on bed2: only 1 succeeds (201), loser fails (409 BED_ALREADY_OCCUPIED) and stays PENDING_REVIEW
    const [race1, race2] = await Promise.all([
      req(
        `/api/dev/hostels/hostel-a/admin/applications/${app2.id}/confirm-admission`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: admin.cookie,
            'X-CSRF-Token': admin.csrf,
          },
          body: JSON.stringify({
            buildingId: bld.id,
            floorLabel: 'Floor 2',
            roomId: room.id,
            bedId: bed2.id,
            feePlanId: plan.id,
            startDate: '2026-08-16',
            confirmExplicit: true,
          }),
        }
      ),
      req(
        `/api/dev/hostels/hostel-a/admin/applications/${app3.id}/confirm-admission`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: admin.cookie,
            'X-CSRF-Token': admin.csrf,
          },
          body: JSON.stringify({
            buildingId: bld.id,
            floorLabel: 'Floor 2',
            roomId: room.id,
            bedId: bed2.id,
            feePlanId: plan.id,
            startDate: '2026-08-16',
            confirmExplicit: true,
          }),
        }
      ),
    ]);
    const raceStatuses = [race1.status, race2.status].sort();
    expect(raceStatuses).toEqual([201, 409]);

    // Add a 3rd room & bed -> confirming app3 now hits maxStudents=2 subscription limit -> 403 and app3 stays recoverable!
    const roomExtra = await tA.billingService.createRoom({
      actorUserId: 'admin-usr-1',
      buildingId: bld.id,
      roomNumber: '205',
      floorLabel: 'Floor 2',
      capacity: 1,
      roomType: 'SINGLE',
      occupancyPolicy: 'SINGLE_GENDER',
    });
    const bedExtra = await tA.billingService.createBed({
      actorUserId: 'admin-usr-1',
      roomId: roomExtra.id,
      bedCode: '205-A',
    });

    const losingApp = race1.status === 409 ? app2 : app3;
    const capBlocked = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${losingApp.id}/confirm-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          buildingId: bld.id,
          floorLabel: 'Floor 2',
          roomId: roomExtra.id,
          bedId: bedExtra.id,
          feePlanId: plan.id,
          startDate: '2026-08-16',
          confirmExplicit: true,
        }),
      }
    );
    expect(capBlocked.status).toBe(403);
    expect(tA.state.applications.find((a) => a.id === losingApp.id)!.status).toBe(
      'PENDING_REVIEW'
    );

    // Reject workflow works cleanly on unapproved application
    const rejRes = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${losingApp.id}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ reason: 'Plan capacity reached for term.' }),
      }
    );
    expect(rejRes.status).toBe(200);
    expect(tA.state.applications.find((a) => a.id === losingApp.id)!.status).toBe(
      'REJECTED'
    );
  });

  it('applies future-dated tariffs only from effectiveFrom on new admissions and preserves idempotency (Milestone 01A)', async () => {
    const { req, loginAdmin, tA } = setupTwoTenantsApp();
    const admin = await loginAdmin('hostel-a');

    const bld = await tA.billingService.createBuilding({
      actorUserId: 'admin-usr-1',
      code: 'M1A',
      name: 'Milestone Block',
      totalFloors: 2,
    });
    const room = await tA.billingService.createRoom({
      actorUserId: 'admin-usr-1',
      buildingId: bld.id,
      floorLabel: 'Floor 1',
      roomNumber: '101',
      capacity: 2,
      roomType: 'DOUBLE',
      occupancyPolicy: 'SINGLE_GENDER',
    });
    const bed1 = await tA.billingService.createBed({
      actorUserId: 'admin-usr-1',
      roomId: room.id,
      bedCode: '101-B1',
    });

    const plan = await tA.billingService.createFeePlan({
      actorUserId: 'admin-usr-1',
      name: 'Monthly Plan',
      billingCycle: 'MONTHLY',
      defaultAmountPaise: 500_000,
    });

    // Current tariff: 6,000 INR from 2026-08-01; future tariff: 8,000 INR from 2026-09-01
    await tA.billingService.createPricingRule({
      actorUserId: 'admin-usr-1',
      scope: 'ROOM',
      roomId: room.id,
      billingCycle: 'MONTHLY',
      amountPaise: 600_000,
      effectiveFrom: '2026-08-01',
      effectiveTo: '2026-08-31',
    });
    await tA.billingService.createPricingRule({
      actorUserId: 'admin-usr-1',
      scope: 'ROOM',
      roomId: room.id,
      billingCycle: 'MONTHLY',
      amountPaise: 800_000,
      effectiveFrom: '2026-09-01',
    });

    const qrOverview = (await (
      await req('/api/dev/hostels/hostel-a/admin/qr', {
        headers: { Cookie: admin.cookie },
      })
    ).json()) as { permanentQr: { publicToken: string } };

    const submitRes = await req(
      `/api/dev/hostels/hostel-a/public/register/${qrOverview.permanentQr.publicToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: 'm1a-future-1',
          fullName: 'Future Tariff Applicant',
          dateOfBirth: '2004-05-15',
          gender: 'MALE',
          mobile: '+919911002233',
          email: 'future.tariff@test.local',
          residentialAddress: '100 Main Road, Pune',
          identityDocType: 'MASKED_AADHAAR',
          identityDocNumber: '123456784321',
          confirmAccurate: true,
          documents: [
            {
              docKind: 'PHOTO',
              fileName: 'photo.png',
              mimeType: 'image/png',
              contentBase64: btoa(String.fromCharCode(...VALID_PNG_BYTES)),
            },
          ],
        }),
      }
    );
    expect(submitRes.status).toBe(201);
    const app = tA.state.applications[0]!;

    // D1: Before effectiveFrom (2026-08-15), preview resolves old tariff (600,000)
    const beforePreviewRes = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${app.id}/preview-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({
          buildingId: bld.id,
          floorLabel: 'Floor 1',
          roomId: room.id,
          bedId: bed1.id,
          feePlanId: plan.id,
          billingCycle: 'MONTHLY',
          startDate: '2026-08-15',
        }),
      }
    );
    expect(beforePreviewRes.status).toBe(200);
    const beforePreview = (await beforePreviewRes.json()) as {
      preview: { standardCycleRatePaise: number };
    };
    expect(beforePreview.preview.standardCycleRatePaise).toBe(600_000);

    // C & D2: From effectiveFrom (2026-09-01), confirm captures new tariff (800,000) in assignment & invoice
    const confirmBody = {
      buildingId: bld.id,
      floorLabel: 'Floor 1',
      roomId: room.id,
      bedId: bed1.id,
      feePlanId: plan.id,
      billingCycle: 'MONTHLY',
      startDate: '2026-09-01',
      confirmExplicit: true,
    };

    const confirmRes1 = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${app.id}/confirm-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify(confirmBody),
      }
    );
    expect(confirmRes1.status).toBe(201);
    const c1 = (await confirmRes1.json()) as {
      studentId: string;
      invoice: { id: string; amountDuePaise: number };
    };
    expect(c1.invoice.amountDuePaise).toBe(800_000);

    const assignmentsAfter1 = await tA.billingStore.listAssignments(c1.studentId);
    expect(assignmentsAfter1.length).toBe(1);
    expect(assignmentsAfter1[0]!.standardAmountPaise).toBe(800_000);

    // G. Repeated confirmation is idempotent and creates no duplicate assignments or invoices
    const confirmRes2 = await req(
      `/api/dev/hostels/hostel-a/admin/applications/${app.id}/confirm-admission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify(confirmBody),
      }
    );
    expect(confirmRes2.status).toBe(201);
    const c2 = (await confirmRes2.json()) as {
      idempotentReplay?: boolean;
      invoice: { id: string };
    };
    expect(c2.idempotentReplay).toBe(true);
    expect(c2.invoice.id).toBe(c1.invoice.id);
    expect((await tA.billingStore.listAssignments(c1.studentId)).length).toBe(1);
    expect((await tA.billingStore.listInvoices(c1.studentId)).length).toBe(1);
  });
});
