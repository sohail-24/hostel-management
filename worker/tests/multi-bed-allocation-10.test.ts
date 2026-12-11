import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';
import { fullHostelSchema } from '@worker/database/hostel/client';
import type { BillingCycle } from '@worker/modules/billing/types';
import type {
  AdmissionsStore,
  ApplicationHistoryRecord,
  BedReservationRecord,
  StudentApplicationRecord,
  StudentInvitationRecord,
} from '@worker/modules/admissions/admissions.repository';
import { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import {
  DrizzleHostelBillingRepository,
  type AllocationHistoryRecord,
  type BedRecord,
  type BillingAdjustmentRecord,
  type BuildingRecord,
  type FeeAssignmentRecord,
  type FeeOverrideRecord,
  type FeePlanRecord,
  type FinancialAuditRecord,
  type HostelBillingStore,
  type InvoiceLineItemRecord,
  type InvoiceRecord,
  type PricingRuleRecord,
  type ProRataCalculationRecord,
  type RoomRecord,
  type StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import { AppError } from '@worker/types/errors';

function createMultiBedAdmissionFixture() {
  const state = {
    buildings: [] as BuildingRecord[],
    rooms: [] as RoomRecord[],
    beds: [] as BedRecord[],
    students: [] as StudentSummaryRecord[],
    feePlans: [] as FeePlanRecord[],
    pricingRules: [] as PricingRuleRecord[],
    assignments: [] as FeeAssignmentRecord[],
    overrides: [] as FeeOverrideRecord[],
    allocations: [] as AllocationHistoryRecord[],
    invoices: [] as InvoiceRecord[],
    lineItems: [] as InvoiceLineItemRecord[],
    proRata: [] as ProRataCalculationRecord[],
    adjustments: [] as BillingAdjustmentRecord[],
    audits: [] as FinancialAuditRecord[],
    applications: [] as StudentApplicationRecord[],
    history: [] as ApplicationHistoryRecord[],
    reservations: [] as BedReservationRecord[],
    invitations: [] as StudentInvitationRecord[],
    usersByEmail: new Map<
      string,
      { userId: string; studentId: string | null; email: string; status: string }
    >(),
  };

  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  const billingStore: HostelBillingStore = {
    ...({} as HostelBillingStore),
    async listBuildings() {
      return [...state.buildings];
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
    async listRooms() {
      return [...state.rooms];
    },
    async findRoomById(id) {
      return state.rooms.find((r) => r.id === id) ?? null;
    },
    async listBeds() {
      return [...state.beds];
    },
    async findBedById(id) {
      return state.beds.find((b) => b.id === id) ?? null;
    },
    async listFeePlans() {
      return [...state.feePlans];
    },
    async findFeePlanById(id) {
      return state.feePlans.find((p) => p.id === id) ?? null;
    },
    async listPricingRules() {
      return [...state.pricingRules];
    },
    async updatePricingRule(id, patch) {
      const idx = state.pricingRules.findIndex((r) => r.id === id);
      const updated = { ...state.pricingRules[idx]!, ...patch };
      state.pricingRules[idx] = updated;
      return updated;
    },
    async listStudents() {
      return [...state.students];
    },
    async countActiveStudentAccounts() {
      return state.students.filter((s) => s.residencyStatus === 'ACTIVE').length;
    },
    async findStudentById(id) {
      return state.students.find((s) => s.studentId === id) ?? null;
    },
    async findStudentByUserId(userId) {
      return state.students.find((s) => s.userId === userId) ?? null;
    },
    async listAssignments(studentId) {
      return state.assignments.filter((a) => a.studentId === studentId);
    },
    async upsertStudentAssignment(input) {
      state.assignments = state.assignments.map((a) =>
        a.studentId === input.studentId && a.isActive
          ? { ...a, isActive: false }
          : a
      );
      const rec: FeeAssignmentRecord = {
        id: nextId('asn'),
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
      return state.overrides.filter((o) => o.studentId === studentId);
    },
    async findActiveOverride(studentId, _onDate) {
      return (
        state.overrides.find((o) => o.studentId === studentId && o.isActive) ??
        null
      );
    },
    async listAllocationsForStudent(studentId) {
      return state.allocations.filter((a) => a.studentId === studentId);
    },
    async findAllocationByIdempotencyKey(key) {
      return state.allocations.find((a) => a.idempotencyKey === key) ?? null;
    },
    async allocateMultipleBedsForAdmission(input) {
      const uniqueIds = Array.from(new Set(input.bedIds));
      const targets = uniqueIds.map((id) => state.beds.find((b) => b.id === id));
      if (targets.some((b) => !b)) {
        throw new AppError(
          'BED_NOT_FOUND',
          'One or more selected beds do not exist.',
          404
        );
      }
      const resolved = targets as BedRecord[];
      if (resolved.some((b) => b.roomId !== input.roomId)) {
        throw new AppError(
          'BED_ROOM_MISMATCH',
          'All selected beds must belong to the same selected room.',
          400
        );
      }
      if (
        resolved.some(
          (b) =>
            b.status === 'OCCUPIED' ||
            b.status === 'MAINTENANCE' ||
            (b.assignedStudentId !== null &&
              b.assignedStudentId !== input.studentId)
        )
      ) {
        throw new AppError(
          'BED_ALREADY_OCCUPIED',
          'One or more selected beds are no longer available.',
          409
        );
      }

      const created: AllocationHistoryRecord[] = [];
      for (let i = 0; i < resolved.length; i += 1) {
        const bed = resolved[i]!;
        const idx = state.beds.findIndex((b) => b.id === bed.id);
        state.beds[idx] = {
          ...bed,
          status: 'OCCUPIED',
          assignedStudentId: input.studentId,
        };
        const alloc: AllocationHistoryRecord = {
          id: nextId('alloc'),
          studentId: input.studentId,
          buildingId: input.buildingId,
          roomId: input.roomId,
          bedId: bed.id,
          eventType: 'ADMISSION',
          effectiveFrom: input.effectiveFrom,
          effectiveTo: null,
          previousAllocationId: null,
          notes: input.notes,
          idempotencyKey:
            i === 0
              ? input.idempotencyKeyPrefix
              : `${input.idempotencyKeyPrefix}:${bed.id}`,
          createdAt: new Date(),
        };
        state.allocations.push(alloc);
        created.push(alloc);
      }
      const stIdx = state.students.findIndex(
        (s) => s.studentId === input.studentId
      );
      if (stIdx >= 0) {
        const prev = state.students[stIdx]!;
        const room = state.rooms.find((r) => r.id === input.roomId);
        const bld = input.buildingId
          ? state.buildings.find((b) => b.id === input.buildingId)
          : null;
        state.students[stIdx] = {
          ...prev,
          residencyStatus: 'ACTIVE',
          checkInDate: input.effectiveFrom,
          currentAllocation: {
            allocationId: created[0]!.id,
            buildingId: input.buildingId,
            buildingName: bld?.name ?? null,
            roomId: input.roomId,
            roomNumber: room?.roomNumber ?? null,
            roomType: room?.roomType ?? null,
            bedId: resolved[0]!.id,
            bedCode: resolved[0]!.bedCode,
            effectiveFrom: input.effectiveFrom,
          },
        };
      }
      return created;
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
    async listInvoiceLineItems(feeRecordId) {
      return state.lineItems.filter((li) => li.feeRecordId === feeRecordId);
    },
    async createInvoiceWithLineItems(input) {
      const inv: InvoiceRecord = {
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
        status: input.amountDuePaise === 0 ? 'PAID' : 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.invoices.push(inv);
      const lines: InvoiceLineItemRecord[] = input.lines.map((li) => ({
        id: nextId('li'),
        feeRecordId: inv.id,
        kind: li.kind,
        direction: li.direction,
        description: li.description,
        quantityDays: li.quantityDays ?? null,
        totalPeriodDays: li.totalPeriodDays ?? null,
        unitRatePaise: li.unitRatePaise ?? null,
        amountPaise: li.amountPaise,
        createdAt: new Date(),
      }));
      state.lineItems.push(...lines);
      return inv;
    },
    async recordAudit(input) {
      const rec: FinancialAuditRecord = {
        id: nextId('aud'),
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        previousValueJson: input.previousValueJson ?? null,
        newValueJson: input.newValueJson ?? null,
        reason: input.reason ?? null,
        createdAt: new Date(),
      };
      state.audits.push(rec);
    },
    async listTemplates() {
      return [] as NotificationTemplateRecord[];
    },
    async findTemplateByEvent() {
      return null;
    },
    async findLogByIdempotencyKey() {
      return null;
    },
    async insertLog(input) {
      return {
        id: nextId('nlog'),
        ...input,
        createdAt: new Date(),
      };
    },
  };

  const admissionsStore: AdmissionsStore = {
    ...({} as AdmissionsStore),
    async listApplications() {
      return state.applications.filter((a) => !a.deletedAt);
    },
    async findApplicationById(id) {
      return state.applications.find((a) => a.id === id) ?? null;
    },
    async updateApplication(id, patch) {
      const idx = state.applications.findIndex((a) => a.id === id);
      const updated = { ...state.applications[idx]!, ...patch };
      state.applications[idx] = updated;
      return updated;
    },
    async listHistoryForApplication(applicationId) {
      return state.history.filter((h) => h.applicationId === applicationId);
    },
    async insertHistory(input) {
      const rec: ApplicationHistoryRecord = {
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
      state.history.push(rec);
      return rec;
    },
    async expireStaleReservations() {
      return 0;
    },
    async listReservations() {
      return [...state.reservations];
    },
    async findActiveReservationForBed(bedId) {
      return (
        state.reservations.find(
          (r) =>
            r.bedId === bedId &&
            (r.status === 'ACTIVE' || r.status === 'CONFIRMED')
        ) ?? null
      );
    },
    async updateReservation(id, patch) {
      const idx = state.reservations.findIndex((r) => r.id === id);
      const updated = { ...state.reservations[idx]!, ...patch };
      state.reservations[idx] = updated;
      return updated;
    },
    async releaseOtherActiveReservationsForStudent(
      studentId,
      keepReservationId,
      now
    ) {
      const releasedIds: string[] = [];
      state.reservations = state.reservations.map((r) => {
        if (
          r.studentId === studentId &&
          r.id !== keepReservationId &&
          r.status === 'ACTIVE'
        ) {
          releasedIds.push(r.id);
          return { ...r, status: 'RELEASED', updatedAt: now };
        }
        return r;
      });
      return releasedIds;
    },
    async findStudentUserByEmail(email) {
      return state.usersByEmail.get(email.toLowerCase()) ?? null;
    },
    async createInvitedStudentFromApplication(input) {
      const userId = nextId('usr');
      const studentId = nextId('stu');
      const rec: StudentSummaryRecord = {
        studentId,
        userId,
        studentCode: input.studentCode,
        fullName: input.application.fullName,
        email: input.application.email,
        phone: input.application.mobile,
        residencyStatus: 'APPLICANT',
        accountStatus: 'INVITED',
        checkInDate: null,
        checkOutDate: null,
        currentAllocation: null,
      };
      state.students.push(rec);
      state.usersByEmail.set(input.application.email.toLowerCase(), {
        userId,
        studentId,
        email: input.application.email,
        status: 'INVITED',
      });
      return { userId, studentId };
    },
    async revokeActiveInvitationsForStudent(studentId, now) {
      state.invitations = state.invitations.map((inv) =>
        inv.studentId === studentId && !inv.usedAt && !inv.revokedAt
          ? { ...inv, revokedAt: now }
          : inv
      );
    },
    async createInvitation(input) {
      const rec: StudentInvitationRecord = {
        id: nextId('invt'),
        userId: input.userId,
        studentId: input.studentId,
        applicationId: input.applicationId,
        email: input.email,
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
    async recordEmailDeliveryLog() {},
    async findApplicationByIdempotencyKey() {
      return null;
    },
    async insertAdminNotification(input) {
      return {
        id: nextId('notif'),
        ...input,
        isRead: false,
        readAt: null,
        createdAt: new Date(),
      };
    },
  };

  const notifications = new TenantNotificationService(billingStore);
  const billingService = new HostelBillingService(billingStore, notifications);
  const admissionsService = new HostelAdmissionsService(
    admissionsStore,
    billingStore,
    billingService,
    {
      tenantId: 'tenant-1',
      tenantSlug: 'sohail-student-residency',
      r2StoragePrefix: 'tenants/tenant-1',
    }
  );

  function seedBuilding(name = 'KTK-building', id = 'bld-1'): BuildingRecord {
    const b: BuildingRecord = {
      id,
      code: name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6),
      name,
      description: null,
      totalFloors: 3,
      addressNotes: null,
      isActive: true,
    };
    state.buildings.push(b);
    return b;
  }

  function seedRoom(opts: {
    id: string;
    buildingId: string | null;
    blockName?: string;
    floorLabel?: string;
    roomNumber: string;
    capacity: number;
    pricingBasis?: 'PER_BED' | 'PER_ROOM';
  }): RoomRecord {
    const r: RoomRecord = {
      id: opts.id,
      buildingId: opts.buildingId,
      blockName: opts.blockName ?? 'Main Block',
      floorLabel: opts.floorLabel ?? 'Floor 1',
      roomNumber: opts.roomNumber,
      roomType: 'DOUBLE',
      capacity: opts.capacity,
      pricingBasis: opts.pricingBasis ?? 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: 'MALE',
      status: 'AVAILABLE',
    };
    state.rooms.push(r);
    return r;
  }

  function seedBed(opts: {
    id: string;
    roomId: string;
    bedCode: string;
    status?: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
    assignedStudentId?: string | null;
  }): BedRecord {
    const b: BedRecord = {
      id: opts.id,
      roomId: opts.roomId,
      bedCode: opts.bedCode,
      status: opts.status ?? 'VACANT',
      assignedStudentId: opts.assignedStudentId ?? null,
    };
    state.beds.push(b);
    return b;
  }

  function seedPricingRules(opts: {
    scope: 'BUILDING' | 'ROOM' | 'BED';
    scopeId: string;
    monthlyPaise: number;
    quarterlyPaise?: number;
    halfYearlyPaise?: number;
    annualPaise?: number;
    effectiveFrom?: string;
  }): PricingRuleRecord[] {
    const cycles: Array<[BillingCycle, number]> = [
      ['MONTHLY', opts.monthlyPaise],
      ['QUARTERLY', opts.quarterlyPaise ?? opts.monthlyPaise * 3],
      ['HALF_YEARLY', opts.halfYearlyPaise ?? opts.monthlyPaise * 6],
      ['ANNUAL', opts.annualPaise ?? opts.monthlyPaise * 12],
    ];
    const created: PricingRuleRecord[] = [];
    for (const [billingCycle, amountPaise] of cycles) {
      const pr: PricingRuleRecord = {
        id: nextId('pr'),
        feePlanId: null,
        scope: opts.scope,
        buildingId: opts.scope === 'BUILDING' ? opts.scopeId : null,
        roomType: null,
        roomId: opts.scope === 'ROOM' ? opts.scopeId : null,
        bedId: opts.scope === 'BED' ? opts.scopeId : null,
        billingCycle,
        amountPaise,
        currency: 'INR',
        effectiveFrom: opts.effectiveFrom ?? '2026-01-01',
        effectiveTo: null,
        notes: null,
        isActive: true,
        createdAt: new Date(),
      };
      state.pricingRules.push(pr);
      created.push(pr);
    }
    return created;
  }

  function seedApplication(id = 'app-1', email = 'student@example.com') {
    const now = new Date('2026-06-01T10:00:00Z');
    const app: StudentApplicationRecord = {
      id,
      applicationRef: `APP-${id}`,
      qrTokenId: null,
      sourceType: 'QR',
      campaignNameSnapshot: null,
      status: 'UNDER_REVIEW',
      fullName: 'Aarav Sharma',
      dateOfBirth: '2004-05-12',
      gender: 'MALE',
      mobile: '9876543210',
      email,
      residentialAddress: '12 MG Road, Bengaluru',
      identityDocType: 'AADHAAR',
      identityDocNumberMasked: 'XXXX-XXXX-1234',
      duplicateWarningJson: null,
      submissionIdempotencyKey: null,
      versionNumber: 1,
      reviewedByUserId: null,
      reviewedAt: null,
      approvedByUserId: null,
      approvedAt: null,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      linkedStudentId: null,
      deletedAt: null,
      deletedByUserId: null,
      deletionReason: null,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    state.applications.push(app);
    return app;
  }

  return {
    state,
    billingStore,
    admissionsService,
    billingService,
    seedBuilding,
    seedRoom,
    seedBed,
    seedPricingRules,
    seedApplication,
  };
}

const ORIGIN = 'https://sohail.example.com';

describe('Multi-Bed Admission Allocation & Direct Pricing (Stage 10)', () => {
  it('1-3: supports 1 bed, 2 of 2 beds, and 2 of 3 beds for one student', async () => {
    const fx = createMultiBedAdmissionFixture();
    fx.seedBuilding('KTK-building', 'bld-1');
    fx.seedRoom({ id: 'rm-2', buildingId: 'bld-1', roomNumber: '101', capacity: 2 });
    fx.seedBed({ id: 'b-1', roomId: 'rm-2', bedCode: '101-A' });
    fx.seedBed({ id: 'b-2', roomId: 'rm-2', bedCode: '101-B' });
    fx.seedPricingRules({ scope: 'ROOM', scopeId: 'rm-2', monthlyPaise: 500000 });

    fx.seedRoom({ id: 'rm-3', buildingId: 'bld-1', roomNumber: '102', capacity: 3 });
    fx.seedBed({ id: 'b-3', roomId: 'rm-3', bedCode: '102-A' });
    fx.seedBed({ id: 'b-4', roomId: 'rm-3', bedCode: '102-B' });
    fx.seedBed({ id: 'b-5', roomId: 'rm-3', bedCode: '102-C' });
    fx.seedPricingRules({ scope: 'ROOM', scopeId: 'rm-3', monthlyPaise: 400000 });

    fx.seedApplication('app-1', 's1@example.com');
    const p1 = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-2',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
    });
    expect(p1.selectedBedCount).toBe(1);
    expect(p1.calculatedPricePaise).toBe(500000);

    const p2 = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-2',
      bedIds: ['b-1', 'b-2'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
    });
    expect(p2.selectedBedCount).toBe(2);
    expect(p2.calculatedPricePaise).toBe(1000000);

    const c3 = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-3',
      bedIds: ['b-3', 'b-4'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      confirmExplicit: true,
      idempotencyKey: 'k-2of3',
      originBaseUrl: ORIGIN,
      requestId: 'req-1',
    });
    expect(c3.application.status).toBe('APPROVED');
    expect(fx.state.beds.find((b) => b.id === 'b-3')?.assignedStudentId).toBe(
      c3.studentId
    );
    expect(fx.state.beds.find((b) => b.id === 'b-4')?.assignedStudentId).toBe(
      c3.studentId
    );
    expect(fx.state.beds.find((b) => b.id === 'b-5')?.status).toBe('VACANT');
  });

  it('4-6: rejects occupied bed, reserved-for-other bed, and bed from another room', async () => {
    const fx = createMultiBedAdmissionFixture();
    fx.seedBuilding('KTK-building', 'bld-1');
    fx.seedRoom({ id: 'rm-1', buildingId: 'bld-1', roomNumber: '101', capacity: 3 });
    fx.seedRoom({ id: 'rm-2', buildingId: 'bld-1', roomNumber: '102', capacity: 1 });
    fx.seedBed({
      id: 'b-occ',
      roomId: 'rm-1',
      bedCode: '101-A',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-other',
    });
    fx.seedBed({ id: 'b-res', roomId: 'rm-1', bedCode: '101-B', status: 'RESERVED' });
    fx.seedBed({ id: 'b-vac', roomId: 'rm-1', bedCode: '101-C', status: 'VACANT' });
    fx.seedBed({
      id: 'b-other-rm',
      roomId: 'rm-2',
      bedCode: '102-A',
      status: 'VACANT',
    });
    fx.seedPricingRules({ scope: 'BUILDING', scopeId: 'bld-1', monthlyPaise: 500000 });
    fx.seedApplication('app-1');

    fx.state.reservations.push({
      id: 'res-other',
      bedId: 'b-res',
      studentId: 'stu-other-applicant',
      status: 'ACTIVE',
      reservedByUserId: 'admin-1',
      expiresAt: new Date('2026-07-01T00:00:00Z'),
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-occ'],
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'BED_ALREADY_OCCUPIED' });

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-res'],
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'BED_RESERVED' });

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-vac', 'b-other-rm'],
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'BED_ROOM_MISMATCH' });
  });

  it('7-10: calculates PER_BED sum, enforces PER_ROOM full-room selection, supports all 4 cycles, and requires no Fee Plan', async () => {
    const fx = createMultiBedAdmissionFixture();
    fx.seedBuilding('KTK-building', 'bld-1');

    fx.seedRoom({
      id: 'rm-bed',
      buildingId: 'bld-1',
      roomNumber: '201',
      capacity: 2,
      pricingBasis: 'PER_BED',
    });
    fx.seedBed({ id: 'rb-1', roomId: 'rm-bed', bedCode: '201-A' });
    fx.seedBed({ id: 'rb-2', roomId: 'rm-bed', bedCode: '201-B' });
    fx.seedPricingRules({ scope: 'BED', scopeId: 'rb-1', monthlyPaise: 550000 });
    fx.seedPricingRules({ scope: 'BED', scopeId: 'rb-2', monthlyPaise: 650000 });

    fx.seedRoom({
      id: 'rm-full',
      buildingId: 'bld-1',
      roomNumber: '202',
      capacity: 2,
      pricingBasis: 'PER_ROOM',
    });
    fx.seedBed({ id: 'rf-1', roomId: 'rm-full', bedCode: '202-A' });
    fx.seedBed({ id: 'rf-2', roomId: 'rm-full', bedCode: '202-B' });
    fx.seedPricingRules({
      scope: 'ROOM',
      scopeId: 'rm-full',
      monthlyPaise: 1400000,
      quarterlyPaise: 4000000,
      halfYearlyPaise: 7800000,
      annualPaise: 15000000,
    });

    fx.seedApplication('app-1');
    expect(fx.state.feePlans).toHaveLength(0);

    const perBed = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-bed',
      bedIds: ['rb-1', 'rb-2'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
    });
    expect(perBed.pricingBasis).toBe('PER_BED');
    expect(perBed.calculatedPricePaise).toBe(1200000);
    expect(perBed.feePlan).toBeNull();

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        roomId: 'rm-full',
        bedIds: ['rf-1'],
        billingCycle: 'MONTHLY',
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'PER_ROOM_FULL_SELECTION_REQUIRED',
    });

    const cycles: Array<[BillingCycle, number]> = [
      ['MONTHLY', 1400000],
      ['QUARTERLY', 4000000],
      ['HALF_YEARLY', 7800000],
      ['ANNUAL', 15000000],
    ];
    for (const [cycle, expectedPaise] of cycles) {
      const prev = await fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        roomId: 'rm-full',
        bedIds: ['rf-1', 'rf-2'],
        billingCycle: cycle,
        startDate: '2026-06-01',
      });
      expect(prev.pricingBasis).toBe('PER_ROOM');
      expect(prev.calculatedPricePaise).toBe(expectedPaise);
    }
  });

  it('11-16: supports default/increased/decreased Final Price, rejects invalid Final Price, logs audit reason, and protects agreed rate from later tariff edits', async () => {
    const fx = createMultiBedAdmissionFixture();
    fx.seedBuilding('KTK-building', 'bld-1');
    fx.seedRoom({ id: 'rm-1', buildingId: 'bld-1', roomNumber: '101', capacity: 2 });
    fx.seedBed({ id: 'b-1', roomId: 'rm-1', bedCode: '101-A' });
    fx.seedBed({ id: 'b-2', roomId: 'rm-1', bedCode: '101-B' });
    const rules = fx.seedPricingRules({
      scope: 'ROOM',
      scopeId: 'rm-1',
      monthlyPaise: 500000,
    });
    const monthlyRule = rules.find((r) => r.billingCycle === 'MONTHLY')!;

    fx.seedApplication('app-def', 'def@example.com');
    const prevDef = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-def',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
    });
    expect(prevDef.finalPricePaise).toBe(500000);

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-def',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-1'],
        finalPricePaise: -100,
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_FINAL_PRICE' });

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-def',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-1'],
        finalPricePaise: 123.45,
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_FINAL_PRICE' });

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-def',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-1'],
        finalPricePaise: 9999999999,
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_FINAL_PRICE' });

    fx.seedApplication('app-dec', 'dec@example.com');
    const decRes = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-dec',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      finalPricePaise: 420000,
      priceAdjustmentReason: 'Merit scholarship discount',
      confirmExplicit: true,
      idempotencyKey: 'k-dec',
      originBaseUrl: ORIGIN,
      requestId: 'req-dec',
    });
    expect(decRes.invoice.amountDuePaise).toBe(420000);

    fx.seedApplication('app-inc', 'inc@example.com');
    const incRes = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-inc',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-2'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      finalPricePaise: 650000,
      priceAdjustmentReason: 'Corner window premium',
      confirmExplicit: true,
      idempotencyKey: 'k-inc',
      originBaseUrl: ORIGIN,
      requestId: 'req-inc',
    });
    expect(incRes.invoice.amountDuePaise).toBe(650000);

    const adjustAudits = fx.state.audits.filter(
      (a) => a.action === 'STUDENT_AGREED_PRICE_ADJUSTED'
    );
    expect(adjustAudits.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(adjustAudits)).toContain('Merit scholarship discount');
    expect(JSON.stringify(adjustAudits)).toContain('Corner window premium');

    await fx.billingStore.updatePricingRule!(monthlyRule.id, {
      amountPaise: 900000,
    });
    const nextInv = await fx.billingService.generateStudentInvoice({
      actorUserId: 'admin-1',
      studentId: decRes.studentId,
      billingCycle: 'MONTHLY',
      periodAnchorDate: '2026-07-01',
      dueDate: '2026-07-10',
      idempotencyKey: 'inv-jul-dec',
      requestId: 'req-jul',
    });
    expect(nextInv.amountDuePaise).toBe(420000);
  });

  it('17-18: allocates all selected beds to the same student and rejects concurrent double-booking with 409', async () => {
    const fx = createMultiBedAdmissionFixture();
    fx.seedBuilding('KTK-building', 'bld-1');
    fx.seedRoom({ id: 'rm-1', buildingId: 'bld-1', roomNumber: '301', capacity: 2 });
    fx.seedBed({ id: 'b-1', roomId: 'rm-1', bedCode: '301-A' });
    fx.seedBed({ id: 'b-2', roomId: 'rm-1', bedCode: '301-B' });
    fx.seedPricingRules({ scope: 'ROOM', scopeId: 'rm-1', monthlyPaise: 500000 });

    fx.seedApplication('app-a', 'a@example.com');
    fx.seedApplication('app-b', 'b@example.com');

    const resA = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-a',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1', 'b-2'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      confirmExplicit: true,
      idempotencyKey: 'k-a',
      originBaseUrl: ORIGIN,
      requestId: 'req-a',
    });
    const studentAllocs = fx.state.allocations.filter(
      (a) => a.studentId === resA.studentId
    );
    expect(studentAllocs).toHaveLength(2);

    await expect(
      fx.admissionsService.confirmAdmissionAndAllocateBed({
        actorUserId: 'admin-1',
        applicationId: 'app-b',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-2'],
        billingCycle: 'MONTHLY',
        startDate: '2026-06-01',
        confirmExplicit: true,
        idempotencyKey: 'k-b',
        originBaseUrl: ORIGIN,
        requestId: 'req-b',
      })
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('19-20: resolves legacy Main Block rooms under single active KTK-building, but keeps multiple active buildings separated without guessing', async () => {
    const fxSingle = createMultiBedAdmissionFixture();
    fxSingle.seedBuilding('KTK-building', 'bld-ktk');
    fxSingle.seedRoom({
      id: 'rm-legacy',
      buildingId: null,
      blockName: 'Main Block',
      roomNumber: '104',
      capacity: 1,
    });
    fxSingle.seedBed({ id: 'b-leg', roomId: 'rm-legacy', bedCode: '104-A' });
    fxSingle.seedApplication('app-single');

    const singleOpts =
      await fxSingle.admissionsService.getApplicationAllocationOptions(
        'app-single'
      );
    expect(singleOpts.buildings).toHaveLength(1);
    expect(singleOpts.buildings[0]!.id).toBe('bld-ktk');
    expect(singleOpts.buildings[0]!.name).toBe('KTK-building');
    expect(singleOpts.rooms).toHaveLength(0);
    expect(singleOpts.unassignedRoomsNeedingReconciliation).toHaveLength(1);
    expect(singleOpts.unassignedRoomsNeedingReconciliation[0]!.id).toBe(
      'rm-legacy'
    );

    const fxMulti = createMultiBedAdmissionFixture();
    fxMulti.seedBuilding('KTK-building', 'bld-ktk');
    fxMulti.seedBuilding('North Wing', 'bld-north');
    fxMulti.seedRoom({
      id: 'rm-ambig',
      buildingId: null,
      blockName: 'Main Block',
      roomNumber: '105',
      capacity: 1,
    });
    fxMulti.seedBed({ id: 'b-amb', roomId: 'rm-ambig', bedCode: '105-A' });
    fxMulti.seedApplication('app-multi');

    const multiOpts =
      await fxMulti.admissionsService.getApplicationAllocationOptions(
        'app-multi'
      );
    expect(multiOpts.buildings.some((b) => b.id.startsWith('block:'))).toBe(
      false
    );
    expect(multiOpts.rooms).toHaveLength(0);
    expect(multiOpts.unassignedRoomsNeedingReconciliation).toHaveLength(1);
  });

  it('21 & Neon HTTP: allocateMultipleBedsForAdmission uses single-statement CTE with FOR UPDATE and no db.transaction()', async () => {
    const executedSql: string[] = [];
    const resultRow = {
      req_count: 2,
      found_count: 2,
      same_room_count: 2,
      has_unavailable: false,
      claimed_count: 2,
      allocations_json: [
        {
          id: '33333333-3333-4333-8333-333333333331',
          studentId: '11111111-1111-4111-8111-111111111111',
          buildingId: null,
          roomId: '22222222-2222-4222-8222-222222222222',
          bedId: '44444444-4444-4444-8444-444444444441',
          eventType: 'ADMISSION',
          effectiveFrom: '2026-06-01',
          effectiveTo: null,
          previousAllocationId: null,
          notes: 'Multi-bed test',
          idempotencyKey: 'k-1',
          createdAt: '2026-06-01T00:00:00.000Z',
        },
        {
          id: '33333333-3333-4333-8333-333333333332',
          studentId: '11111111-1111-4111-8111-111111111111',
          buildingId: null,
          roomId: '22222222-2222-4222-8222-222222222222',
          bedId: '44444444-4444-4444-8444-444444444442',
          eventType: 'ADMISSION',
          effectiveFrom: '2026-06-01',
          effectiveTo: null,
          previousAllocationId: null,
          notes: 'Multi-bed test',
          idempotencyKey: 'k-1:44444444-4444-4444-8444-444444444442',
          createdAt: '2026-06-01T00:00:00.000Z',
        },
      ],
    };

    const fakeNeonClient = Object.assign(
      async () => ({ rows: [resultRow] }),
      {
        query: async (sqlText: string) => {
          executedSql.push(sqlText);
          return {
            rows: [resultRow],
            fields: [],
            rowCount: 1,
            command: 'SELECT',
            rowAsArray: false,
          };
        },
      }
    );

    const db = drizzleHttp(fakeNeonClient as never, { schema: fullHostelSchema });
    const repo = new DrizzleHostelBillingRepository(db);

    const allocs = await repo.allocateMultipleBedsForAdmission({
      studentId: '11111111-1111-4111-8111-111111111111',
      buildingId: null,
      roomId: '22222222-2222-4222-8222-222222222222',
      bedIds: [
        '44444444-4444-4444-8444-444444444441',
        '44444444-4444-4444-8444-444444444442',
      ],
      effectiveFrom: '2026-06-01',
      notes: 'Multi-bed test',
      idempotencyKeyPrefix: 'k-1',
      actorUserId: '55555555-5555-4555-8555-555555555555',
    });

    expect(allocs).toHaveLength(2);
    expect(executedSql).toHaveLength(1);
    expect(executedSql[0]).toContain('FOR UPDATE');
    expect(executedSql[0]).toContain('UPDATE beds');
    expect(executedSql[0]).toContain('INSERT INTO student_bed_allocations');
  });

  it('22: requires priceAdjustmentReason when Final Price differs from Calculated Price and saves ₹1,500 + reason cleanly in audit history', async () => {
    const fx = createMultiBedAdmissionFixture();
    fx.seedBuilding('KTK-building', 'bld-1');
    fx.seedRoom({ id: 'rm-1', buildingId: 'bld-1', roomNumber: '101', capacity: 1 });
    fx.seedBed({ id: 'b-1', roomId: 'rm-1', bedCode: '101-A' });
    fx.seedPricingRules({ scope: 'ROOM', scopeId: 'rm-1', monthlyPaise: 100000 });
    fx.seedApplication('app-req', 'req@example.com');

    // Missing reason when final price (₹1,500) differs from calculated price (₹1,000) -> 400
    await expect(
      fx.admissionsService.confirmAdmissionAndAllocateBed({
        actorUserId: 'admin-1',
        applicationId: 'app-req',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-1'],
        billingCycle: 'MONTHLY',
        startDate: '2026-06-01',
        finalPricePaise: 150000,
        priceAdjustmentReason: '   ',
        confirmExplicit: true,
        idempotencyKey: 'k-missing-reason',
        originBaseUrl: ORIGIN,
        requestId: 'req-missing-reason',
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'PRICE_ADJUSTMENT_REASON_REQUIRED',
    });

    // Valid reason with numbers inside prose is never parsed as money; exact ₹1,500 is saved
    const reasonText =
      "Special concession due to student's financial situation (case 2026).";
    const okRes = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-req',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      finalPricePaise: 150000,
      priceAdjustmentReason: reasonText,
      confirmExplicit: true,
      idempotencyKey: 'k-with-reason',
      originBaseUrl: ORIGIN,
      requestId: 'req-with-reason',
    });

    expect(okRes.invoice.amountDuePaise).toBe(150000);
    const activeAsn = fx.state.assignments.find(
      (a) => a.studentId === okRes.studentId && a.isActive
    );
    expect(activeAsn?.standardAmountPaise).toBe(150000);

    const hist = fx.state.history.find(
      (h) =>
        h.applicationId === 'app-req' &&
        h.eventType === 'APPROVED_AND_ALLOCATED'
    );
    expect(hist?.newValuesJson).toMatchObject({
      calculatedPricePaise: 100000,
      finalPricePaise: 150000,
      priceAdjustmentReason: reasonText,
      bedCode: '101-A',
      buildingName: 'KTK-building',
      roomNumber: '101',
      billingCycle: 'MONTHLY',
      firstInvoiceAmountPaise: 150000,
    });
  });
});
