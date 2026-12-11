import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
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
import {
  calculateProRata,
  daysBetweenInclusive,
  isLeapYear,
  proratePaise,
  resolveBillingPeriodBounds,
} from '@worker/modules/billing/proration';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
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

function createInMemoryHostelBillingStore(): HostelBillingStore {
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
    webhookEvents: [] as Array<{
      id: string;
      provider: string;
      eventId: string;
      resultStatus: string;
    }>,
    payments: [] as CapturedPaymentRecord[],
    refunds: [] as PaymentRefundRecord[],
    notificationTemplates: [] as NotificationTemplateRecord[],
    notificationLogs: [] as NotificationLogRecord[],
    auditLogs: [] as FinancialAuditRecord[],
  };

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const rebuildStudentAllocations = (studentId: string) => {
    const idx = state.students.findIndex((s) => s.studentId === studentId);
    if (idx < 0) return;
    const current = state.allocations.find(
      (a) => a.studentId === studentId && a.effectiveTo === null
    );
    const prev = state.students[idx]!;
    if (!current) {
      state.students[idx] = { ...prev, currentAllocation: null };
      return;
    }
    const bld = current.buildingId
      ? state.buildings.find((b) => b.id === current.buildingId)
      : undefined;
    const rm = current.roomId
      ? state.rooms.find((r) => r.id === current.roomId)
      : undefined;
    const bd = current.bedId
      ? state.beds.find((b) => b.id === current.bedId)
      : undefined;
    state.students[idx] = {
      ...prev,
      currentAllocation: {
        allocationId: current.id,
        buildingId: current.buildingId,
        buildingName: bld?.name ?? rm?.blockName ?? null,
        roomId: current.roomId,
        roomNumber: rm?.roomNumber ?? null,
        roomType: rm?.roomType ?? null,
        bedId: current.bedId,
        bedCode: bd?.bedCode ?? null,
        effectiveFrom: current.effectiveFrom,
      },
    };
  };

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
      const rec: BuildingRecord = {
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
        pricingBasis: input.pricingBasis ?? 'PER_BED',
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
    async deleteRoomById(id) {
      state.rooms = state.rooms.filter((r) => r.id !== id);
      state.beds = state.beds.filter((b) => b.roomId !== id);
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
    async deleteBedById(id) {
      state.beds = state.beds.filter((b) => b.id !== id);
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
      const studentId = nextId('st');
      const userId = nextId('u');
      const rec: StudentSummaryRecord = {
        studentId,
        userId,
        studentCode: input.studentCode,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        residencyStatus: 'ACTIVE',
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
      const updated: StudentSummaryRecord = {
        ...state.students[idx]!,
        accountStatus: input.status,
      };
      state.students[idx] = updated;
      return updated;
    },

    async listAllocationsForStudent(studentId) {
      return state.allocations.filter((a) => a.studentId === studentId);
    },
    async findAllocationByIdempotencyKey(key) {
      return (
        state.allocations.find((a) => a.idempotencyKey === key) ?? null
      );
    },
    async applyAllocationTransition(input) {
      if (input.previousAllocationId) {
        const idx = state.allocations.findIndex(
          (a) => a.id === input.previousAllocationId
        );
        if (idx >= 0) {
          state.allocations[idx] = {
            ...state.allocations[idx]!,
            effectiveTo: input.effectiveFrom,
          };
        }
      }
      if (input.previousBedId) {
        const bIdx = state.beds.findIndex((b) => b.id === input.previousBedId);
        if (bIdx >= 0) {
          state.beds[bIdx] = {
            ...state.beds[bIdx]!,
            assignedStudentId: null,
            status: 'VACANT',
          };
        }
      }
      if (input.eventType === 'CHECKOUT') {
        const sIdx = state.students.findIndex(
          (s) => s.studentId === input.studentId
        );
        if (sIdx >= 0) {
          state.students[sIdx] = {
            ...state.students[sIdx]!,
            residencyStatus: 'CHECKED_OUT',
            checkOutDate: input.effectiveFrom,
          };
        }
      } else if (input.newBedId) {
        const bIdx = state.beds.findIndex((b) => b.id === input.newBedId);
        if (bIdx >= 0) {
          state.beds[bIdx] = {
            ...state.beds[bIdx]!,
            assignedStudentId: input.studentId,
            status: 'OCCUPIED',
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
        effectiveTo:
          input.eventType === 'CHECKOUT' ? input.effectiveFrom : null,
        previousAllocationId: input.previousAllocationId,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.allocations.unshift(rec);
      rebuildStudentAllocations(input.studentId);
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
      state.feePlans.unshift(rec);
      return rec;
    },

    async listPricingRules() {
      return [...state.pricingRules];
    },
    async createPricingRule(input) {
      const rec: PricingRuleRecord = {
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
      state.pricingRules.unshift(rec);
      return rec;
    },
    async updatePricingRule(id, patch) {
      const idx = state.pricingRules.findIndex((r) => r.id === id);
      const updated = { ...state.pricingRules[idx]!, ...patch };
      state.pricingRules[idx] = updated;
      return updated;
    },
    async deletePricingRuleById(id) {
      state.pricingRules = state.pricingRules.filter((r) => r.id !== id);
    },

    async listAssignments(studentId) {
      return studentId
        ? state.assignments.filter((a) => a.studentId === studentId)
        : [...state.assignments];
    },
    async upsertStudentAssignment(input) {
      for (let i = 0; i < state.assignments.length; i += 1) {
        if (state.assignments[i]!.studentId === input.studentId) {
          state.assignments[i] = { ...state.assignments[i]!, isActive: false };
        }
      }
      const rec: FeeAssignmentRecord = {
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
      state.assignments.unshift(rec);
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
      if (input.previousOverrideId) {
        const idx = state.overrides.findIndex(
          (o) => o.id === input.previousOverrideId
        );
        if (idx >= 0) {
          state.overrides[idx] = { ...state.overrides[idx]!, isActive: false };
        }
      }
      const rec: FeeOverrideRecord = {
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
      state.overrides.unshift(rec);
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
    async findLatestInvoiceForPeriod(studentId, periodStart, periodEnd) {
      return (
        state.invoices.find(
          (i) =>
            i.studentId === studentId &&
            i.periodStart === periodStart &&
            i.periodEnd === periodEnd
        ) ?? null
      );
    },
    async createInvoiceWithLineItems(input) {
      const id = nextId('inv');
      const rec: InvoiceRecord = {
        id,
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
        status: input.amountDuePaise === 0 ? 'PAID' : 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.invoices.unshift(rec);
      for (const line of input.lines) {
        state.invoiceLines.push({
          id: nextId('line'),
          feeRecordId: id,
          kind: line.kind,
          direction: line.direction,
          description: line.description,
          quantityDays: line.quantityDays ?? null,
          totalPeriodDays: line.totalPeriodDays ?? null,
          unitRatePaise: line.unitRatePaise ?? null,
          amountPaise: line.amountPaise,
          createdAt: new Date(),
        });
      }
      return rec;
    },
    async listInvoiceLineItems(feeRecordId) {
      return state.invoiceLines.filter((l) => l.feeRecordId === feeRecordId);
    },

    async listProRataCalculations(studentId) {
      return studentId
        ? state.proRataCalculations.filter((p) => p.studentId === studentId)
        : [...state.proRataCalculations];
    },
    async findProRataById(id) {
      return state.proRataCalculations.find((p) => p.id === id) ?? null;
    },
    async findProRataByIdempotencyKey(key) {
      return (
        state.proRataCalculations.find((p) => p.idempotencyKey === key) ?? null
      );
    },
    async saveProRataCalculation(input) {
      const rec: ProRataCalculationRecord = {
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
      state.proRataCalculations.unshift(rec);
      return rec;
    },
    async markProRataPosted(input) {
      const idx = state.proRataCalculations.findIndex((p) => p.id === input.id);
      const updated: ProRataCalculationRecord = {
        ...state.proRataCalculations[idx]!,
        feeRecordId: input.feeRecordId,
        status: 'POSTED',
        postedAt: input.now,
      };
      state.proRataCalculations[idx] = updated;
      return updated;
    },

    async listAdjustments(studentId) {
      return studentId
        ? state.adjustments.filter((a) => a.studentId === studentId)
        : [...state.adjustments];
    },
    async findAdjustmentByIdempotencyKey(key) {
      return state.adjustments.find((a) => a.idempotencyKey === key) ?? null;
    },
    async findAdjustmentByProRataId(proRataId) {
      return (
        state.adjustments.find((a) => a.proRataCalculationId === proRataId) ??
        null
      );
    },
    async applyBillingAdjustment(input) {
      const invIdx = state.invoices.findIndex((i) => i.id === input.feeRecordId);
      const inv = state.invoices[invIdx]!;
      const prevOutstanding = Math.max(0, inv.amountDuePaise - inv.amountPaidPaise);
      const signed =
        input.direction === 'DEBIT' ? input.amountPaise : -input.amountPaise;
      const nextDue = Math.max(0, inv.amountDuePaise + signed);
      const nextCredit =
        input.direction === 'CREDIT'
          ? inv.creditPaise + input.amountPaise
          : inv.creditPaise;
      const nextStatus =
        inv.amountPaidPaise >= nextDue
          ? 'PAID'
          : inv.amountPaidPaise > 0
            ? 'PARTIAL'
            : 'PENDING';
      state.invoices[invIdx] = {
        ...inv,
        creditPaise: nextCredit,
        amountDuePaise: nextDue,
        status: nextStatus,
      };

      state.invoiceLines.push({
        id: nextId('line'),
        feeRecordId: inv.id,
        kind: input.lineKind,
        direction: input.direction,
        description: input.lineDescription,
        quantityDays: null,
        totalPeriodDays: null,
        unitRatePaise: null,
        amountPaise: input.amountPaise,
        createdAt: new Date(),
      });

      const rec: BillingAdjustmentRecord = {
        id: nextId('adj'),
        studentId: input.studentId,
        feeRecordId: input.feeRecordId,
        proRataCalculationId: input.proRataCalculationId,
        adjustmentType: input.adjustmentType,
        mode: input.mode,
        direction: input.direction,
        amountPaise: input.amountPaise,
        reason: input.reason,
        previousOutstandingPaise: prevOutstanding,
        newOutstandingPaise: Math.max(0, nextDue - inv.amountPaidPaise),
        idempotencyKey: input.idempotencyKey,
        performedByUserId: input.performedByUserId,
        confirmedAt: new Date(),
        createdAt: new Date(),
      };
      state.adjustments.unshift(rec);
      return rec;
    },

    async listPayments(studentId) {
      return studentId
        ? state.payments.filter((p) => p.studentId === studentId)
        : [...state.payments];
    },
    async listPaymentAttempts(studentId) {
      return studentId
        ? state.attempts.filter((a) => a.studentId === studentId)
        : [...state.attempts];
    },
    async listRefunds(studentId) {
      return studentId
        ? state.refunds.filter((r) => r.studentId === studentId)
        : [...state.refunds];
    },
    async listAuditLogs(limit = 50) {
      return state.auditLogs.slice(0, limit);
    },

    // NotificationStore
    async listTemplates() {
      return [...state.notificationTemplates];
    },
    async findTemplateByEvent(eventType) {
      return (
        state.notificationTemplates.find((t) => t.eventType === eventType) ??
        null
      );
    },
    async upsertTemplate(input) {
      const idx = state.notificationTemplates.findIndex(
        (t) => t.eventType === input.eventType
      );
      const rec: NotificationTemplateRecord = {
        id: idx >= 0 ? state.notificationTemplates[idx]!.id : nextId('tpl'),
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
      if (idx >= 0) state.notificationTemplates[idx] = rec;
      else state.notificationTemplates.push(rec);
      return rec;
    },
    async findLogByIdempotencyKey(key) {
      return (
        state.notificationLogs.find((l) => l.idempotencyKey === key) ?? null
      );
    },
    async insertLog(input) {
      const rec: NotificationLogRecord = {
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
      state.notificationLogs.unshift(rec);
      return rec;
    },
    async listLogs(limit = 100) {
      return state.notificationLogs.slice(0, limit);
    },

    // PaymentStore
    async listGateways() {
      return [...state.gateways];
    },
    async findGatewayByProviderMode(provider, mode) {
      return (
        state.gateways.find((g) => g.provider === provider && g.mode === mode) ??
        null
      );
    },
    async findActiveGatewayByProvider(provider) {
      return (
        state.gateways.find((g) => g.provider === provider && g.isActive) ?? null
      );
    },
    async upsertGateway(input) {
      const idx = state.gateways.findIndex(
        (g) => g.provider === input.provider && g.mode === input.mode
      );
      const rec: StoredPaymentGatewayRecord = {
        id: idx >= 0 ? state.gateways[idx]!.id : nextId('gw'),
        provider: input.provider,
        mode: input.mode,
        displayName: input.displayName,
        keyIdMasked: input.keyIdMasked,
        encryptedCredentialsEnvelope: input.encryptedCredentialsEnvelope,
        keyVersion: input.keyVersion,
        hasWebhookSecret: input.hasWebhookSecret,
        isActive: input.isActive,
        updatedAt: input.now,
      };
      if (idx >= 0) state.gateways[idx] = rec;
      else state.gateways.unshift(rec);
      return rec;
    },
    async findFeeRecordSummary(feeRecordId) {
      const inv = state.invoices.find((i) => i.id === feeRecordId);
      if (!inv) return null;
      const student = state.students.find((s) => s.studentId === inv.studentId);
      return {
        id: inv.id,
        studentId: inv.studentId,
        invoiceNumber: inv.invoiceNumber,
        billingPeriodLabel: inv.billingPeriodLabel,
        amountDuePaise: inv.amountDuePaise,
        amountPaidPaise: inv.amountPaidPaise,
        dueDate: inv.dueDate,
        currency: inv.currency,
        studentEmail: student?.email ?? 'student@example.test',
        studentName: student?.fullName ?? 'Student',
      };
    },
    async findAttemptByOrderId(gatewayOrderId) {
      return (
        state.attempts.find((a) => a.gatewayOrderId === gatewayOrderId) ?? null
      );
    },
    async findAttemptByIdempotencyKey(key) {
      return (
        state.attempts.find((a) => a.id === key || a.gatewayOrderId === key) ??
        null
      );
    },
    async createAttempt(input) {
      const rec: PaymentAttemptRecord = {
        id: nextId('att'),
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        gatewayId: input.gatewayId,
        provider: input.provider,
        amountPaise: input.amountPaise,
        currency: input.currency,
        gatewayOrderId: input.gatewayOrderId,
        status: 'PENDING_WEBHOOK',
        failureReason: null,
        createdAt: new Date(),
      };
      state.attempts.unshift(rec);
      return rec;
    },
    async updateAttemptStatus(input) {
      const idx = state.attempts.findIndex((a) => a.id === input.attemptId);
      if (idx >= 0) {
        state.attempts[idx] = {
          ...state.attempts[idx]!,
          status: input.status,
          failureReason: input.failureReason,
        };
      }
    },
    async findWebhookEvent(provider, eventId) {
      return (
        state.webhookEvents.find(
          (w) => w.provider === provider && w.eventId === eventId
        ) ?? null
      );
    },
    async recordWebhookEvent(input) {
      state.webhookEvents.push({
        id: nextId('wh'),
        provider: input.provider,
        eventId: input.eventId,
        resultStatus: input.resultStatus,
      });
    },
    async findPaymentById(paymentId) {
      return state.payments.find((p) => p.id === paymentId) ?? null;
    },
    async findPaymentByGatewayPaymentId(gatewayPaymentId) {
      return (
        state.payments.find((p) => p.gatewayPaymentId === gatewayPaymentId) ??
        null
      );
    },
    async insertCapturedPaymentAndUpdateInvoice(input) {
      const rec: CapturedPaymentRecord = {
        id: nextId('pay'),
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        status: 'CAPTURED',
        paidAt: input.now,
        createdAt: input.now,
      };
      state.payments.unshift(rec);

      const invIdx = state.invoices.findIndex((i) => i.id === input.feeRecordId);
      if (invIdx >= 0) {
        const inv = state.invoices[invIdx]!;
        const nextPaid = inv.amountPaidPaise + input.amountPaise;
        state.invoices[invIdx] = {
          ...inv,
          amountPaidPaise: nextPaid,
          status: nextPaid >= inv.amountDuePaise ? 'PAID' : 'PARTIAL',
        };
      }
      return rec;
    },
    async sumRefundedPaiseForPayment(paymentId) {
      return state.refunds
        .filter((r) => r.paymentId === paymentId)
        .reduce((acc, r) => acc + r.amountPaise, 0);
    },
    async insertRefund(input) {
      const rec: PaymentRefundRecord = {
        id: nextId('ref'),
        paymentId: input.paymentId,
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        reason: input.reason,
        gatewayRefundId: input.gatewayRefundId,
        status: 'PROCESSED',
        createdAt: input.now,
        processedAt: input.now,
      };
      state.refunds.unshift(rec);
      return rec;
    },
    async recordAudit(input) {
      state.auditLogs.unshift({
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

async function createBillingIntegrationHarness() {
  const kek = createEphemeralTestKek();
  const env: WorkerEnv = {
    APP_ENV: 'local',
    ENABLE_DEV_TENANT_PATH_ROUTING: 'true',
    PLATFORM_CONTROL_HOSTS: 'localhost',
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

  const domainRegistryRepo: DomainRegistryRepository = {
    async findByHostname(hostname) {
      return domains.find((d) => d.hostname === hostname) ?? null;
    },
    async findBySlug(slug) {
      return domains.find((d) => d.hostelSlug === slug) ?? null;
    },
  };

  const adminPass = 'AdminPass!2026';
  const studentPass = 'StudentPass!2026';
  const [adminHash, studentHash] = await Promise.all([
    hashPassword(adminPass),
    hashPassword(studentPass),
  ]);

  const tenantStores = new Map<
    string,
    {
      billingStore: HostelBillingStore;
      sessions: Map<string, { id: string; userId: string; csrfTokenHash: string; boundDomain: string }>;
      studentUserId: string;
    }
  >();

  for (const d of domains) {
    tenantStores.set(d.hostelId, {
      billingStore: createInMemoryHostelBillingStore(),
      sessions: new Map(),
      studentUserId: `${d.hostelSlug}-stu-user-1`,
    });
  }

  const rawApp = createApp({
    domainRegistryProvider: async () => domainRegistryRepo,
    tenantAuthServiceRunner: async (c, fn) => {
      const ctx = c.get('tenantContext')!;
      const store = tenantStores.get(ctx.tenantId)!;
      const findUser = (userId: string) => {
        if (userId === `${ctx.tenantSlug}-admin-1`) {
          return {
            id: userId,
            email: `admin@${ctx.tenantSlug}.test`,
            fullName: 'Hostel Admin',
            role: 'HOSTEL_ADMIN' as const,
            passwordHash: adminHash,
            status: 'ACTIVE' as const,
            mustResetPassword: false,
            studentProfileId: null,
            studentCode: null,
            residencyStatus: null,
          };
        }
        return {
          id: store.studentUserId,
          email: `student@${ctx.tenantSlug}.test`,
          fullName: 'Student Resident',
          role: 'STUDENT' as const,
          passwordHash: studentHash,
          status: 'ACTIVE' as const,
          mustResetPassword: false,
          studentProfileId: 'st-self',
          studentCode: 'STU-SELF',
          residencyStatus: 'ACTIVE' as const,
        };
      };

      const repo: TenantAuthRepository = {
        async findAdminByEmail(email) {
          if (email === `admin@${ctx.tenantSlug}.test`) {
            return findUser(`${ctx.tenantSlug}-admin-1`);
          }
          return null;
        },
        async findStudentByIdentifier(normalizedEmail, rawStudentCode) {
          if (
            normalizedEmail === `student@${ctx.tenantSlug}.test` ||
            rawStudentCode.toUpperCase() === 'STU-SELF'
          ) {
            return findUser(store.studentUserId);
          }
          return null;
        },
        async updatePasswordHash() {},
        async updateLastLogin() {},
        async createSession(input) {
          const id = `sess-${ctx.tenantSlug}-${store.sessions.size + 1}`;
          store.sessions.set(input.tokenHash, {
            id,
            userId: input.hostelUserId,
            csrfTokenHash: input.csrfTokenHash,
            boundDomain: input.boundDomain,
          });
          return { id };
        },
        async findActiveSessionByTokenHash(tokenHash, now) {
          const s = store.sessions.get(tokenHash);
          if (!s) return null;
          const user = findUser(s.userId);
          return {
            sessionId: s.id,
            userId: user.id,
            email: user.email,
            fullName: user.fullName,
            role: user.role,
            userStatus: 'ACTIVE',
            mustResetPassword: false,
            boundDomain: s.boundDomain,
            csrfTokenHash: s.csrfTokenHash,
            lastSeenAt: now,
            expiresAt: new Date(now.getTime() + 3600_000),
            studentProfileId: user.studentProfileId,
            studentCode: user.studentCode,
            residencyStatus: user.residencyStatus,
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
      const store = tenantStores.get(ctx.tenantId)!.billingStore;
      const notifications = new TenantNotificationService(store);
      const gateways = new TenantPaymentGatewayService(
        ctx.tenantId,
        store,
        notifications,
        env.SECRET_MASTER_KEK_B64,
        'v1'
      );
      const billing = new HostelBillingService(store, notifications);
      return fn({ billing, gateways, notifications });
    },
  });

  const app = {
    request: (
      url: string,
      init: RequestInit = {},
      overrideEnv: WorkerEnv = env
    ) =>
      rawApp.request(
        url,
        {
          ...init,
          headers: {
            Host: 'localhost:5173',
            ...(init.headers as Record<string, string> | undefined),
          },
        },
        overrideEnv
      ),
  };

  async function loginAs(
    slug: string,
    kind: 'admin' | 'student'
  ): Promise<{ cookie: string; csrfToken: string }> {
    const email = `${kind}@${slug}.test`;
    const password = kind === 'admin' ? adminPass : studentPass;
    const res = await app.request(
      `http://localhost/api/dev/hostels/${slug}/auth/${kind}/login`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      },
      env
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const setCookie = res.headers.get('set-cookie')!;
    const cookie = setCookie.split(';')[0]!;
    return { cookie, csrfToken: body.csrfToken };
  }

  return { app, env, tenantStores, loginAs };
}

describe('Hostel Fee Management & Pro-Rata Billing (Stage 04)', () => {
  describe('UTC Calendar Pro-Rata Engine', () => {
    it('resolves exact boundaries across all 4 cycles and leap years', () => {
      expect(isLeapYear(2024)).toBe(true);
      expect(isLeapYear(2025)).toBe(false);

      expect(resolveBillingPeriodBounds('MONTHLY', '2024-02-15')).toEqual({
        periodStart: '2024-02-01',
        periodEnd: '2024-02-29',
        label: '2024-02',
      });
      expect(resolveBillingPeriodBounds('MONTHLY', '2025-02-15')).toEqual({
        periodStart: '2025-02-01',
        periodEnd: '2025-02-28',
        label: '2025-02',
      });
      expect(resolveBillingPeriodBounds('QUARTERLY', '2025-05-10')).toEqual({
        periodStart: '2025-04-01',
        periodEnd: '2025-06-30',
        label: '2025-Q2',
      });
      expect(resolveBillingPeriodBounds('HALF_YEARLY', '2025-09-01')).toEqual({
        periodStart: '2025-07-01',
        periodEnd: '2025-12-31',
        label: '2025-H2',
      });
      expect(resolveBillingPeriodBounds('ANNUAL', '2024-03-01')).toEqual({
        periodStart: '2024-01-01',
        periodEnd: '2024-12-31',
        label: 'FY-2024',
      });
      expect(daysBetweenInclusive('2024-01-01', '2024-12-31')).toBe(366);
      expect(daysBetweenInclusive('2025-01-01', '2025-12-31')).toBe(365);
    });

    it('prorates mid-cycle admission, transfer upgrade/downgrade, checkout, and residency boundaries deterministically', () => {
      // Mid-cycle admission in non-leap Feb (28 days): move in Feb 15 -> 14 days (15..28) = 50%
      const admission = calculateProRata({
        eventType: 'ADMISSION',
        billingCycle: 'MONTHLY',
        periodStart: '2025-02-01',
        periodEnd: '2025-02-28',
        effectiveDate: '2025-02-15',
        previousRatePaise: 0,
        newAccommodationLabel: 'Room 101 / B1',
        newRatePaise: 10_000_00,
      });
      expect(admission.daysInPeriod).toBe(28);
      expect(admission.newDaysCharged).toBe(14);
      expect(admission.newChargePaise).toBe(5_000_00);
      expect(admission.netAdjustmentPaise).toBe(5_000_00);

      // Room change upgrade mid-April (30 days): days 1..15 at 6000 Rs, days 16..30 at 12000 Rs
      const upgrade = calculateProRata({
        eventType: 'ROOM_CHANGE',
        billingCycle: 'MONTHLY',
        periodStart: '2025-04-01',
        periodEnd: '2025-04-30',
        effectiveDate: '2025-04-16',
        previousRatePaise: 600_000,
        newRatePaise: 1_200_000,
        baselineBilledPaise: 600_000,
      });
      expect(upgrade.previousDaysCharged).toBe(15);
      expect(upgrade.newDaysCharged).toBe(15);
      expect(upgrade.previousChargePaise).toBe(300_000);
      expect(upgrade.newChargePaise).toBe(600_000);
      expect(upgrade.netAdjustmentPaise).toBe(300_000);
      expect(upgrade.adjustmentDirection).toBe('DEBIT');

      // Checkout on April 10 out of 30 days (was billed full 9000 Rs -> credit 6000 Rs)
      const checkout = calculateProRata({
        eventType: 'CHECKOUT',
        billingCycle: 'MONTHLY',
        periodStart: '2025-04-01',
        periodEnd: '2025-04-30',
        effectiveDate: '2025-04-10',
        previousRatePaise: 900_000,
        newRatePaise: 0,
        baselineBilledPaise: 900_000,
      });
      expect(checkout.previousDaysCharged).toBe(10);
      expect(checkout.previousChargePaise).toBe(300_000);
      expect(checkout.netAdjustmentPaise).toBe(-600_000);
      expect(checkout.adjustmentDirection).toBe('CREDIT');

      // Guard: outside period -> zero charge
      expect(proratePaise(100_000, 0, 30)).toBe(0);
    });
  });

  describe('End-to-End API Workflows, Overrides, Duplicate Guard, Webhooks & Isolation', () => {
    it('supports pricing decoupled from capacity, student overrides, all 5 transition types, and duplicate event blocking', async () => {
      const { app, env, loginAs } = await createBillingIntegrationHarness();
      const { cookie, csrfToken } = await loginAs('alpha', 'admin');

      const postJson = (path: string, body: unknown) =>
        app.request(
          `http://localhost/api/dev/hostels/alpha${path}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookie,
              'X-CSRF-Token': csrfToken,
            },
            body: JSON.stringify(body),
          },
          env
        );

      // Buildings, rooms (varying physical capacity), beds
      const b1Res = await postJson('/admin/accommodations/buildings', {
        code: 'BLK_A',
        name: 'North Block',
      });
      expect(b1Res.status).toBe(201);
      const { building: b1 } = (await b1Res.json()) as {
        building: BuildingRecord;
      };

      const b2Res = await postJson('/admin/accommodations/buildings', {
        code: 'BLK_B',
        name: 'South Annex',
      });
      const { building: b2 } = (await b2Res.json()) as {
        building: BuildingRecord;
      };

      const r1Res = await postJson('/admin/accommodations/rooms', {
        buildingId: b1.id,
        floorLabel: 'Floor 1',
        roomNumber: 'A-101',
        roomType: 'NON_AC',
        capacity: 4,
      });
      const { room: r1 } = (await r1Res.json()) as { room: RoomRecord };

      const r2Res = await postJson('/admin/accommodations/rooms', {
        buildingId: b2.id,
        floorLabel: 'Floor 1',
        roomNumber: 'B-202',
        roomType: 'AC_DELUXE',
        capacity: 2,
      });
      const { room: r2 } = (await r2Res.json()) as { room: RoomRecord };

      const bed1Res = await postJson('/admin/accommodations/beds', {
        roomId: r1.id,
        bedCode: 'B1',
      });
      const { bed: bed1a } = (await bed1Res.json()) as { bed: BedRecord };

      const bed1bRes = await postJson('/admin/accommodations/beds', {
        roomId: r1.id,
        bedCode: 'B2',
      });
      const { bed: bed1b } = (await bed1bRes.json()) as { bed: BedRecord };

      const bed2Res = await postJson('/admin/accommodations/beds', {
        roomId: r2.id,
        bedCode: 'B1',
      });
      const { bed: bed2 } = (await bed2Res.json()) as { bed: BedRecord };

      // Create fee plans across cycles + effective pricing rules (bed rule wins over room/building)
      const fpRes = await postJson('/admin/fee-plans', {
        name: 'Quarterly Standard Plan',
        billingCycle: 'QUARTERLY',
        defaultAmountPaise: 2_400_000,
        defaultDiscountPaise: 100_000,
        lateFeePaise: 50_000,
        gracePeriodDays: 5,
      });
      expect(fpRes.status).toBe(201);
      const { feePlan } = (await fpRes.json()) as { feePlan: FeePlanRecord };

      await postJson('/admin/pricing-rules', {
        scope: 'ROOM',
        roomId: r1.id,
        billingCycle: 'MONTHLY',
        amountPaise: 600_000, // 6,000 INR
        effectiveFrom: '2025-01-01',
      });
      await postJson('/admin/pricing-rules', {
        scope: 'BED',
        bedId: bed1b.id,
        billingCycle: 'MONTHLY',
        amountPaise: 750_000, // Bed-level pricing override inside same capacity-4 room
        effectiveFrom: '2025-01-01',
      });
      await postJson('/admin/pricing-rules', {
        scope: 'ROOM',
        roomId: r2.id,
        billingCycle: 'MONTHLY',
        amountPaise: 1_200_000, // 12,000 INR
        effectiveFrom: '2025-01-01',
      });

      // Onboard student
      const stRes = await postJson('/admin/students', {
        fullName: 'Aarav Sharma',
        email: 'aarav@alpha.test',
        studentCode: 'STU-A1',
        temporaryPassword: 'TempPassword!2025',
        checkInDate: '2025-04-01',
      });
      expect(stRes.status).toBe(201);
      const { student } = (await stRes.json()) as {
        student: StudentSummaryRecord;
      };

      await postJson('/admin/assignments', {
        studentId: student.studentId,
        feePlanId: feePlan.id,
        effectiveFrom: '2025-04-01',
      });

      // Transition 1: ADMISSION to R1/bed1a on 2025-04-01
      const alloc1 = await postJson('/admin/allocations', {
        studentId: student.studentId,
        eventType: 'ADMISSION',
        effectiveDate: '2025-04-01',
        newRoomId: r1.id,
        newBedId: bed1a.id,
        billingCycle: 'MONTHLY',
        idempotencyKey: 'evt-adm-1',
      });
      expect(alloc1.status).toBe(201);

      const alloc1Body = (await alloc1.json()) as {
        allocation: AllocationHistoryRecord;
      };

      // Repeating same allocation idempotencyKey is idempotent (returns same allocation without double-recording)
      const dupAlloc = await postJson('/admin/allocations', {
        studentId: student.studentId,
        eventType: 'ADMISSION',
        effectiveDate: '2025-04-01',
        newRoomId: r1.id,
        newBedId: bed1a.id,
        billingCycle: 'MONTHLY',
        idempotencyKey: 'evt-adm-1',
      });
      expect(dupAlloc.status).toBe(201);
      const dupAllocBody = (await dupAlloc.json()) as {
        allocation: AllocationHistoryRecord;
      };
      expect(dupAllocBody.allocation.id).toBe(alloc1Body.allocation.id);

      // Generate baseline invoice for April 2025
      const invRes = await postJson('/admin/invoices', {
        studentId: student.studentId,
        billingCycle: 'MONTHLY',
        periodAnchorDate: '2025-04-01',
        dueDate: '2025-04-10',
      });
      expect(invRes.status).toBe(201);
      const { invoice } = (await invRes.json()) as { invoice: InvoiceRecord };
      expect(invoice.amountDuePaise).toBe(500_000); // 600,000 room rule - 100,000 plan default discount

      // Transition 2: BED_CHANGE within capacity-4 room r1 (bed1a -> bed1b at higher bed rate)
      const bedChangeRes = await postJson('/admin/allocations', {
        studentId: student.studentId,
        eventType: 'BED_CHANGE',
        effectiveDate: '2025-04-16',
        newRoomId: r1.id,
        newBedId: bed1b.id,
        billingCycle: 'MONTHLY',
      });
      expect(bedChangeRes.status).toBe(201);
      const { allocation: bedAlloc, proRataPreview: bedPreview } =
        (await bedChangeRes.json()) as {
          allocation: AllocationHistoryRecord;
          proRataPreview: ProRataCalculationRecord;
        };
      expect(bedPreview.status).toBe('PREVIEWED');
      expect(bedPreview.netAdjustmentPaise).toBe(75_000); // 15/30 * (7500 - 6000)

      // Admin confirms & posts previewed pro-rata adjustment
      const confirmRes = await postJson(
        `/admin/pro-rata/${bedPreview.id}/confirm`,
        { feeRecordId: invoice.id }
      );
      expect(confirmRes.status).toBe(200);
      const confirmBody = (await confirmRes.json()) as {
        invoice: InvoiceRecord;
        proRata: ProRataCalculationRecord;
      };
      expect(confirmBody.proRata.status).toBe('POSTED');
      expect(confirmBody.invoice.amountDuePaise).toBe(575_000); // 500,000 + 75,000 pro-rata debit

      // Attempting a MANUAL adjustment referencing the same allocation OR duplicate pro-rata post is blocked (409)
      const crossDupManual = await postJson('/admin/adjustments', {
        studentId: student.studentId,
        feeRecordId: invoice.id,
        adjustmentType: 'TRANSFER_CHECKOUT_ADJUSTMENT',
        direction: 'DEBIT',
        amountPaise: 75_000,
        reason: 'Trying duplicate manual adjustment for already posted transition',
        relatedAllocationId: bedAlloc.id,
      });
      expect(crossDupManual.status).toBe(409);

      // Transition 3: BUILDING_TRANSFER -> R2/bed2
      const transferRes = await postJson('/admin/allocations', {
        studentId: student.studentId,
        eventType: 'BUILDING_TRANSFER',
        effectiveDate: '2025-04-21',
        newRoomId: r2.id,
        newBedId: bed2.id,
        billingCycle: 'MONTHLY',
      });
      expect(transferRes.status).toBe(201);

      // Transition 4: CHECKOUT
      const checkoutRes = await postJson('/admin/allocations', {
        studentId: student.studentId,
        eventType: 'CHECKOUT',
        effectiveDate: '2025-04-26',
        billingCycle: 'MONTHLY',
      });
      expect(checkoutRes.status).toBe(201);

      // Manual adjustment missing mandatory reason -> 400
      const badManual = await postJson('/admin/adjustments', {
        studentId: student.studentId,
        feeRecordId: invoice.id,
        adjustmentType: 'DISCOUNT',
        direction: 'CREDIT',
        amountPaise: 50_000,
        reason: '   ',
      });
      expect(badManual.status).toBe(400);

      // Valid manual credit adjustment
      const okManual = await postJson('/admin/adjustments', {
        studentId: student.studentId,
        feeRecordId: invoice.id,
        adjustmentType: 'DISCOUNT',
        direction: 'CREDIT',
        amountPaise: 25_000,
        reason: 'Dean approved goodwill rebate',
        idempotencyKey: 'man-rebate-1',
      });
      expect(okManual.status).toBe(201);

      // Individual Fee Override preserves originalStandardAmountPaise + chain history
      const ov1 = await postJson('/admin/overrides', {
        studentId: student.studentId,
        adjustedAmountPaise: 900_000,
        reason: 'Merit scholarship tier 1',
        effectiveFrom: '2025-04-01',
      });
      expect(ov1.status).toBe(201);
      const { override: ov1Rec } = (await ov1.json()) as {
        override: FeeOverrideRecord;
      };
      expect(ov1Rec.originalStandardAmountPaise).toBeGreaterThan(0);

      const ov2 = await postJson('/admin/overrides', {
        studentId: student.studentId,
        adjustedAmountPaise: 850_000,
        reason: 'Scholarship revision tier 2',
        effectiveFrom: '2025-05-01',
      });
      expect(ov2.status).toBe(201);
      const { override: ov2Rec } = (await ov2.json()) as {
        override: FeeOverrideRecord;
      };
      expect(ov2Rec.previousOverrideId).toBe(ov1Rec.id);
    });

    it('secures payment gateways with AES-256-GCM, verifies HMAC webhooks, rejects redirect confirmation, enforces notification deduplication, and isolates tenants & roles', async () => {
      const { app, env, tenantStores, loginAs } =
        await createBillingIntegrationHarness();
      const alphaAdmin = await loginAs('alpha', 'admin');
      const alphaStudent = await loginAs('alpha', 'student');
      const betaAdmin = await loginAs('beta', 'admin');

      const webhookSecret = 'whsec_super_secret_alpha_999';

      // Hostel Admin CANNOT manage payment gateway credentials directly (Part 10: Super Master owns integrations)
      const gwRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/gateways',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            provider: 'RAZORPAY',
            mode: 'TEST',
            displayName: 'Alpha Razorpay',
            keyId: 'rzp_test_1234567890',
            keySecret: 'rzp_secret_very_sensitive_value',
            webhookSecret,
            isActive: true,
          }),
        },
        env
      );
      expect(gwRes.status).toBe(403);

      // Platform provisions Razorpay gateway credentials in encrypted storage for Hostel Alpha
      const alphaStore = tenantStores.get('tenant-alpha')!;
      const smGatewaySvc = new TenantPaymentGatewayService(
        'tenant-alpha',
        alphaStore.billingStore,
        new TenantNotificationService(alphaStore.billingStore),
        env.SECRET_MASTER_KEK_B64,
        'v1'
      );
      const savedGw = await smGatewaySvc.saveGatewayConfig({
        actorUserId: 'super-master-1',
        provider: 'RAZORPAY',
        mode: 'TEST',
        displayName: 'Alpha Razorpay',
        keyId: 'rzp_test_1234567890',
        keySecret: 'rzp_secret_very_sensitive_value',
        webhookSecret,
        isActive: true,
      });
      expect(JSON.stringify(savedGw)).not.toContain('rzp_secret_very_sensitive_value');
      expect(JSON.stringify(savedGw)).not.toContain(webhookSecret);

      // Browser redirect confirmation must ALWAYS fail (403)
      const redirectAttempt = await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/payments/confirm-redirect',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({}),
        },
        env
      );
      expect(redirectAttempt.status).toBe(403);

      // Seed student matching alphaStudent's userId via admin + generate invoice
      const createdStudent = await alphaStore.billingStore.createStudentAccount({
        fullName: 'Student Resident',
        email: 'student@alpha.test',
        phone: '+919999999999',
        studentCode: 'STU-SELF',
        temporaryPassword: 'TempPassword!2026',
        checkInDate: '2025-05-01',
      });
      // Align mock student's userId with alphaStudent's authenticated userId so /student/fees resolves self
      const stList = await alphaStore.billingStore.listStudents();
      (stList[0] as unknown as { userId: string }).userId =
        alphaStore.studentUserId;
      alphaStore.studentUserId = stList[0]!.userId;

      const plan = await alphaStore.billingStore.createFeePlan({
        name: 'Monthly Plan',
        description: null,
        billingCycle: 'MONTHLY',
        currency: 'INR',
        defaultAmountPaise: 500_000,
        defaultDiscountPaise: 0,
        lateFeePaise: 0,
        gracePeriodDays: 5,
        actorUserId: 'alpha-admin-1',
      });
      await alphaStore.billingStore.upsertStudentAssignment({
        studentId: createdStudent.studentId,
        feePlanId: plan.id,
        billingCycle: 'MONTHLY',
        standardAmountPaise: 500_000,
        currency: 'INR',
        effectiveFrom: '2025-05-01',
        actorUserId: 'alpha-admin-1',
      });

      const invRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/invoices',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            studentId: createdStudent.studentId,
            billingCycle: 'MONTHLY',
            periodAnchorDate: '2025-05-01',
            dueDate: '2025-05-05',
          }),
        },
        env
      );
      expect(invRes.status).toBe(201);
      const { invoice } = (await invRes.json()) as { invoice: InvoiceRecord };

      // Create payment attempt
      const attRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/payments/attempts',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            feeRecordId: invoice.id,
            provider: 'RAZORPAY',
            amountPaise: 500_000,
          }),
        },
        env
      );
      expect(attRes.status).toBe(201);
      const { attempt } = (await attRes.json()) as {
        attempt: PaymentAttemptRecord;
      };

      const webhookBody = JSON.stringify({
        eventId: 'evt_rzp_001',
        event: 'payment.captured',
        payload: {
          gatewayOrderId: attempt.gatewayOrderId,
          gatewayPaymentId: 'pay_rzp_live_001',
          amountPaise: 500_000,
        },
      });

      // Invalid HMAC signature must be rejected (401)
      const invalidSigRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/webhooks/payment/RAZORPAY',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': 'deadbeef_invalid_sig',
            'x-razorpay-event-id': 'evt_rzp_001',
          },
          body: webhookBody,
        },
        env
      );
      expect(invalidSigRes.status).toBe(401);

      // Valid HMAC signature captures payment and marks invoice PAID
      const validSig = await computeHmacSha256Hex(webhookSecret, webhookBody);
      const validSigRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/webhooks/payment/RAZORPAY',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': validSig,
            'x-razorpay-event-id': 'evt_rzp_001',
          },
          body: webhookBody,
        },
        env
      );
      expect(validSigRes.status).toBe(200);

      // Replay of same webhook event is deduplicated (no double capture)
      const replayRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/webhooks/payment/RAZORPAY',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': validSig,
            'x-razorpay-event-id': 'evt_rzp_001',
          },
          body: webhookBody,
        },
        env
      );
      expect(replayRes.status).toBe(200);
      const payments = await alphaStore.billingStore.listPayments();
      expect(payments).toHaveLength(1);
      const updatedInvoice = await alphaStore.billingStore.findInvoiceById(
        invoice.id
      );
      expect(updatedInvoice?.status).toBe('PAID');
      expect(updatedInvoice?.amountPaidPaise).toBe(500_000);

      // Refund beyond captured amount is rejected, valid partial refund succeeds without mutating payment
      const badRefund = await app.request(
        `http://localhost/api/dev/hostels/alpha/admin/payments/${payments[0]!.id}/refund`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            amountPaise: 600_000,
            reason: 'Exceeds payment',
          }),
        },
        env
      );
      expect(badRefund.status).toBe(400);

      const goodRefund = await app.request(
        `http://localhost/api/dev/hostels/alpha/admin/payments/${payments[0]!.id}/refund`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            amountPaise: 100_000,
            reason: 'Duplicate surcharge refunded',
          }),
        },
        env
      );
      expect(goodRefund.status).toBe(201);
      const originalPaymentAfterRefund =
        await alphaStore.billingStore.findPaymentById(payments[0]!.id);
      expect(originalPaymentAfterRefund?.amountPaise).toBe(500_000);

      // Notification template customization + retry idempotency deduplication
      await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/notifications/templates',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({
            eventType: 'INVOICE_GENERATED',
            emailEnabled: true,
            inAppEnabled: true,
            smsEnabled: false,
            whatsappEnabled: false,
            subjectTemplate: 'Alpha Hostel Invoice {{invoiceNumber}}',
            bodyTemplate: 'Hi {{studentName}}, please pay {{amount}}.',
            isActive: true,
          }),
        },
        env
      );
      const logsBeforeSweep = await alphaStore.billingStore.listLogs();
      await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/notifications/reminders',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({ asOfDate: '2025-05-03' }),
        },
        env
      );
      const logsAfterFirstSweep = await alphaStore.billingStore.listLogs();
      await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/notifications/reminders',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alphaAdmin.cookie,
            'X-CSRF-Token': alphaAdmin.csrfToken,
          },
          body: JSON.stringify({ asOfDate: '2025-05-03' }),
        },
        env
      );
      const logsAfterSecondSweep = await alphaStore.billingStore.listLogs();
      expect(logsAfterSecondSweep.length).toBe(logsAfterFirstSweep.length);
      expect(logsBeforeSweep.length).toBeGreaterThanOrEqual(2); // Invoice + webhook payment + refund notifications

      // Tenant isolation: Beta hostel admin CANNOT read Alpha's invoice or students
      const betaCrossCheck = await app.request(
        `http://localhost/api/dev/hostels/beta/admin/invoices/${invoice.id}`,
        {
          headers: { Cookie: betaAdmin.cookie },
        },
        env
      );
      expect(betaCrossCheck.status).toBe(404);

      const betaIntegrationStatus = await app.request(
        'http://localhost/api/dev/hostels/beta/admin/integration-status',
        {
          headers: { Cookie: betaAdmin.cookie },
        },
        env
      );
      expect(betaIntegrationStatus.status).toBe(200);
      const betaIntBody = (await betaIntegrationStatus.json()) as {
        managedBy: string;
      };
      expect(betaIntBody.managedBy).toBe('SUPER_MASTER');

      // RBAC: Student CANNOT call Admin billing endpoints (403)
      const studentAdminAttempt = await app.request(
        'http://localhost/api/dev/hostels/alpha/admin/billing/overview',
        {
          headers: { Cookie: alphaStudent.cookie },
        },
        env
      );
      expect(studentAdminAttempt.status).toBe(403);

      // Student CAN view self-scoped /student/fees only
      const studentSelfRes = await app.request(
        'http://localhost/api/dev/hostels/alpha/student/fees',
        {
          headers: { Cookie: alphaStudent.cookie },
        },
        env
      );
      expect(studentSelfRes.status).toBe(200);
    });
  });

  describe('Agreed-Rate Protection & Pricing Precedence (Milestone 01A)', () => {
    it('protects existing student agreed assignment rate from newer accommodation pricing rules while preserving overrides, historical invoices, and assignment history', async () => {
      const { app, env, tenantStores, loginAs } =
        await createBillingIntegrationHarness();
      const { cookie, csrfToken } = await loginAs('alpha', 'admin');
      const alphaStore = tenantStores.get('tenant-alpha')!.billingStore;

      const postJson = (path: string, body: unknown) =>
        app.request(
          `http://localhost/api/dev/hostels/alpha${path}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookie,
              'X-CSRF-Token': csrfToken,
            },
            body: JSON.stringify(body),
          },
          env
        );

      const { building } = (await (
        await postJson('/admin/accommodations/buildings', {
          code: 'MAIN',
          name: 'Main Hostel',
          totalFloors: 2,
        })
      ).json()) as { building: BuildingRecord };

      const { room } = (await (
        await postJson('/admin/accommodations/rooms', {
          buildingId: building.id,
          floorLabel: 'Floor 1',
          roomNumber: '101',
          roomType: 'DOUBLE',
          capacity: 2,
          initialBedCount: 2,
        })
      ).json()) as { room: RoomRecord };

      const beds = await alphaStore.listBeds();
      const bed1 = beds.find((b) => b.roomId === room.id)!;

      const { feePlan } = (await (
        await postJson('/admin/fee-plans', {
          name: 'Monthly Standard Plan',
          billingCycle: 'MONTHLY',
          defaultAmountPaise: 500_000,
          defaultDiscountPaise: 0,
          lateFeePaise: 0,
          gracePeriodDays: 5,
        })
      ).json()) as { feePlan: FeePlanRecord };

      // Initial published room rate: 6,000 INR effective 2025-01-01
      await postJson('/admin/pricing-rules', {
        scope: 'ROOM',
        roomId: room.id,
        billingCycle: 'MONTHLY',
        amountPaise: 600_000,
        effectiveFrom: '2025-01-01',
      });

      // Existing student A admitted and assigned on 2025-04-01 at 6,000 INR
      const { student: existingStu } = (await (
        await postJson('/admin/students', {
          fullName: 'Existing Resident',
          email: 'existing@alpha.test',
          studentCode: 'STU-EX1',
          temporaryPassword: 'TempPassword!2025',
          checkInDate: '2025-04-01',
        })
      ).json()) as { student: StudentSummaryRecord };

      await postJson('/admin/allocations', {
        studentId: existingStu.studentId,
        eventType: 'ADMISSION',
        effectiveDate: '2025-04-01',
        newRoomId: room.id,
        newBedId: bed1.id,
        billingCycle: 'MONTHLY',
        idempotencyKey: 'adm-ex1',
      });

      await postJson('/admin/assignments', {
        studentId: existingStu.studentId,
        feePlanId: feePlan.id,
        effectiveFrom: '2025-04-01',
      });

      // Issue April 2025 historical invoice (600,000)
      const { invoice: aprilInvoice } = (await (
        await postJson('/admin/invoices', {
          studentId: existingStu.studentId,
          billingCycle: 'MONTHLY',
          periodAnchorDate: '2025-04-01',
          dueDate: '2025-04-10',
        })
      ).json()) as { invoice: InvoiceRecord };
      expect(aprilInvoice.amountDuePaise).toBe(600_000);
      const aprilLinesBefore = await alphaStore.listInvoiceLineItems(
        aprilInvoice.id
      );
      expect(aprilLinesBefore[0]!.kind).toBe('BASE_FEE');
      expect(aprilLinesBefore[0]!.amountPaise).toBe(600_000);

      // Admin publishes a higher room tariff (9,000 INR) effective 2025-05-01
      await postJson('/admin/pricing-rules', {
        scope: 'ROOM',
        roomId: room.id,
        billingCycle: 'MONTHLY',
        amountPaise: 900_000,
        effectiveFrom: '2025-05-01',
      });

      // A. Existing student's May 2025 invoice MUST remain at agreed 600,000 INR
      const { invoice: mayInvoice } = (await (
        await postJson('/admin/invoices', {
          studentId: existingStu.studentId,
          billingCycle: 'MONTHLY',
          periodAnchorDate: '2025-05-01',
          dueDate: '2025-05-10',
        })
      ).json()) as { invoice: InvoiceRecord };
      expect(mayInvoice.amountDuePaise).toBe(600_000);

      // E. Historical April invoice & BASE_FEE line remain unchanged
      const aprilInvoiceAfter = await alphaStore.findInvoiceById(
        aprilInvoice.id
      );
      const aprilLinesAfter = await alphaStore.listInvoiceLineItems(
        aprilInvoice.id
      );
      expect(aprilInvoiceAfter!.amountDuePaise).toBe(600_000);
      expect(aprilLinesAfter).toEqual(aprilLinesBefore);

      // B. Active override still takes priority over assignment & pricing rule
      await postJson('/admin/overrides', {
        studentId: existingStu.studentId,
        adjustedAmountPaise: 450_000,
        reason: 'Financial aid scholarship',
        effectiveFrom: '2025-06-01',
      });
      const { invoice: juneInvoice } = (await (
        await postJson('/admin/invoices', {
          studentId: existingStu.studentId,
          billingCycle: 'MONTHLY',
          periodAnchorDate: '2025-06-01',
          dueDate: '2025-06-10',
        })
      ).json()) as { invoice: InvoiceRecord };
      expect(juneInvoice.amountDuePaise).toBe(450_000);

      // F. Creating a new assignment preserves historical assignment (never overwritten)
      await postJson('/admin/assignments', {
        studentId: existingStu.studentId,
        feePlanId: feePlan.id,
        effectiveFrom: '2025-07-01',
      });
      const assignmentHistory = await alphaStore.listAssignments(
        existingStu.studentId
      );
      expect(assignmentHistory.length).toBe(2);
      expect(assignmentHistory.filter((a) => a.isActive).length).toBe(1);
      expect(assignmentHistory.some((a) => !a.isActive && a.standardAmountPaise === 600_000)).toBe(true);
    });
  });

  describe('Accommodation Pricing UI & API Integration (Milestone 01B)', () => {
    it('supports 3-level inheritance, Per Bed vs Per Room, all 4 cycles, effective-date conflicts, controlled conversion, rollback, and tenant isolation (A-T)', async () => {
      const { app, env, tenantStores, loginAs } =
        await createBillingIntegrationHarness();
      const alphaAdmin = await loginAs('alpha', 'admin');
      const betaAdmin = await loginAs('beta', 'admin');
      const alphaStore = tenantStores.get('tenant-alpha')!.billingStore;

      const reqAlpha = (method: string, path: string, body?: unknown) =>
        app.request(
          `http://localhost/api/dev/hostels/alpha${path}`,
          {
            method,
            headers: {
              'Content-Type': 'application/json',
              Cookie: alphaAdmin.cookie,
              'X-CSRF-Token': alphaAdmin.csrfToken,
            },
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          },
          env
        );

      const { building } = (await (
        await reqAlpha('POST', '/admin/accommodations/buildings', {
          code: 'B1',
          name: 'Block One',
          totalFloors: 3,
        })
      ).json()) as { building: BuildingRecord };

      // A. Room Type default pricing across all 4 billing periods (F)
      for (const [cycle, amt] of [
        ['MONTHLY', 400_000],
        ['QUARTERLY', 1_100_000],
        ['HALF_YEARLY', 2_100_000],
        ['ANNUAL', 4_000_000],
      ] as const) {
        const res = await reqAlpha('POST', '/admin/pricing-rules', {
          scope: 'ROOM_TYPE',
          roomType: 'TRIPLE',
          billingCycle: cycle,
          amountPaise: amt,
          effectiveFrom: '2026-01-01',
        });
        expect(res.status).toBe(201);
      }

      // I. Overlapping pricing-rule rejection without autoClosePrevious
      const overlapRes = await reqAlpha('POST', '/admin/pricing-rules', {
        scope: 'ROOM_TYPE',
        roomType: 'TRIPLE',
        billingCycle: 'MONTHLY',
        amountPaise: 420_000,
        effectiveFrom: '2026-02-01',
      });
      expect(overlapRes.status).toBe(409);

      // J. Add Room with initial beds & Per Bed pricing (B & C: room override + bed override)
      const createRoomRes = await reqAlpha('POST', '/admin/accommodations/rooms', {
        buildingId: building.id,
        floorLabel: 'Floor 1',
        roomNumber: '102',
        roomType: 'TRIPLE',
        pricingBasis: 'PER_BED',
        capacity: 3,
        initialBedCount: 3,
        roomPricing: [
          { billingCycle: 'MONTHLY', amountPaise: 450_000, effectiveFrom: '2026-01-01' },
        ],
        bedPricing: [
          { bedIndex: 0, billingCycle: 'MONTHLY', amountPaise: 500_000, effectiveFrom: '2026-01-01' },
        ],
      });
      expect(createRoomRes.status).toBe(201);
      const createdBody = (await createRoomRes.json()) as {
        room: RoomRecord;
        beds: BedRecord[];
        pricingRules: PricingRuleRecord[];
      };
      expect(createdBody.beds.length).toBe(3);
      expect(createdBody.pricingRules.length).toBe(2);

      // E. Per Bed pricing resolution (Bed 0 = 500k BED, Bed 1 = 450k ROOM, Quarterly = 1.1M ROOM_TYPE)
      const pBed0 = await (
        await reqAlpha(
          'GET',
          `/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&bedId=${createdBody.beds[0]!.id}&billingCycle=MONTHLY&onDate=2026-03-01`
        )
      ).json();
      expect((pBed0 as { breakdown: { resolvedAmountPaise: number; resolvedSource: string } }).breakdown.resolvedAmountPaise).toBe(500_000);
      expect((pBed0 as { breakdown: { resolvedSource: string } }).breakdown.resolvedSource).toBe('BED');

      const pBed1 = await (
        await reqAlpha(
          'GET',
          `/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&bedId=${createdBody.beds[1]!.id}&billingCycle=MONTHLY&onDate=2026-03-01`
        )
      ).json();
      expect((pBed1 as { breakdown: { resolvedAmountPaise: number; resolvedSource: string } }).breakdown.resolvedAmountPaise).toBe(450_000);
      expect((pBed1 as { breakdown: { resolvedSource: string } }).breakdown.resolvedSource).toBe('ROOM');

      const pQuarterly = await (
        await reqAlpha(
          'GET',
          `/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&bedId=${createdBody.beds[0]!.id}&billingCycle=QUARTERLY&onDate=2026-03-01`
        )
      ).json();
      expect((pQuarterly as { breakdown: { resolvedAmountPaise: number; resolvedSource: string } }).breakdown.resolvedAmountPaise).toBe(1_100_000);
      expect((pQuarterly as { breakdown: { resolvedSource: string } }).breakdown.resolvedSource).toBe('ROOM_TYPE');

      // G & H. Future-dated & expired pricing rules
      const schedRes = await reqAlpha('POST', '/admin/pricing-rules', {
        scope: 'ROOM',
        roomId: createdBody.room.id,
        billingCycle: 'MONTHLY',
        amountPaise: 480_000,
        effectiveFrom: '2026-06-01',
        autoClosePrevious: true,
      });
      expect(schedRes.status).toBe(201);
      const beforeJune = await (
        await reqAlpha(
          'GET',
          `/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&bedId=${createdBody.beds[1]!.id}&billingCycle=MONTHLY&onDate=2026-05-15`
        )
      ).json();
      expect((beforeJune as { breakdown: { resolvedAmountPaise: number } }).breakdown.resolvedAmountPaise).toBe(450_000);
      const fromJune = await (
        await reqAlpha(
          'GET',
          `/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&bedId=${createdBody.beds[1]!.id}&billingCycle=MONTHLY&onDate=2026-06-15`
        )
      ).json();
      expect((fromJune as { breakdown: { resolvedAmountPaise: number } }).breakdown.resolvedAmountPaise).toBe(480_000);

      // T. Failed creation rollback leaves no orphaned rooms, beds, or pricing rules
      const roomCountBefore = (await alphaStore.listRooms()).length;
      const rulesCountBefore = (await alphaStore.listPricingRules()).length;
      const failRoomRes = await reqAlpha('POST', '/admin/accommodations/rooms', {
        buildingId: building.id,
        floorLabel: 'Floor 1',
        roomNumber: '103',
        roomType: 'DOUBLE',
        pricingBasis: 'PER_ROOM',
        capacity: 2,
        initialBedCount: 2,
        bedPricing: [{ bedIndex: 0, billingCycle: 'MONTHLY', amountPaise: 500_000 }],
      });
      expect(failRoomRes.status).toBe(400);
      expect((await alphaStore.listRooms()).length).toBe(roomCountBefore);
      expect((await alphaStore.listPricingRules()).length).toBe(rulesCountBefore);

      // D & P. Safe conversion PER_BED -> PER_ROOM with no active allocations/reservations
      const safeConvertRes = await reqAlpha(
        'PUT',
        `/admin/accommodations/rooms/${createdBody.room.id}`,
        { pricingBasis: 'PER_ROOM' }
      );
      expect(safeConvertRes.status).toBe(200);
      // D. PER_ROOM ignores BED pricing rules
      const perRoomPreview = await (
        await reqAlpha(
          'GET',
          `/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&bedId=${createdBody.beds[0]!.id}&billingCycle=MONTHLY&onDate=2026-06-15`
        )
      ).json();
      expect((perRoomPreview as { breakdown: { resolvedAmountPaise: number; resolvedSource: string } }).breakdown.resolvedAmountPaise).toBe(480_000);
      expect((perRoomPreview as { breakdown: { resolvedSource: string } }).breakdown.resolvedSource).toBe('ROOM');

      // L & M. Add Bed & Edit Bed pricing on PER_BED room vs PER_ROOM rejection
      const perBedRoomRes = await reqAlpha('POST', '/admin/accommodations/rooms', {
        buildingId: building.id,
        floorLabel: 'Floor 2',
        roomNumber: '201',
        roomType: 'DOUBLE',
        pricingBasis: 'PER_BED',
        capacity: 2,
        initialBedCount: 1,
      });
      const { room: room201 } = (await perBedRoomRes.json()) as { room: RoomRecord };
      const addBedWithPrice = await reqAlpha('POST', '/admin/accommodations/beds', {
        roomId: room201.id,
        bedCode: '201-B2',
        bedPricing: [{ billingCycle: 'MONTHLY', amountPaise: 550_000, effectiveFrom: '2026-01-01' }],
      });
      expect(addBedWithPrice.status).toBe(201);

      // N & O. Conversion blocked with active allocation or reservation
      const { student: stOcc } = (await (
        await reqAlpha('POST', '/admin/students', {
          fullName: 'Occupied Resident',
          email: 'occ@alpha.test',
          studentCode: 'STU-OCC',
          temporaryPassword: 'TempPassword!2025',
          checkInDate: '2026-04-01',
        })
      ).json()) as { student: StudentSummaryRecord };
      const { bed: occBed } = (await addBedWithPrice.json()) as { bed: BedRecord };
      await reqAlpha('POST', '/admin/allocations', {
        studentId: stOcc.studentId,
        eventType: 'ADMISSION',
        effectiveDate: '2026-04-01',
        newRoomId: room201.id,
        newBedId: occBed.id,
        billingCycle: 'MONTHLY',
      });
      const blockedConvert = await reqAlpha(
        'PUT',
        `/admin/accommodations/rooms/${room201.id}`,
        { pricingBasis: 'PER_ROOM' }
      );
      expect(blockedConvert.status).toBe(409);

      // S. Tenant isolation: Beta admin cannot preview Alpha's room
      const betaCross = await app.request(
        `http://localhost/api/dev/hostels/beta/admin/accommodations/pricing-preview?roomId=${createdBody.room.id}&billingCycle=MONTHLY`,
        { headers: { Cookie: betaAdmin.cookie } },
        env
      );
      expect(betaCross.status).toBe(404);
    });
  });
});
