import { describe, expect, it } from 'vitest';
import type {
  AdmissionsStore,
  ApplicationHistoryRecord,
  BedReservationRecord,
  StudentApplicationRecord,
  StudentInvitationRecord,
} from '@worker/modules/admissions/admissions.repository';
import { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import type {
  AllocationHistoryRecord,
  BedRecord,
  BuildingRecord,
  FeeAssignmentRecord,
  FeeOverrideRecord,
  FeePlanRecord,
  FinancialAuditRecord,
  HostelBillingStore,
  InvoiceLineItemRecord,
  InvoiceRecord,
  PricingRuleRecord,
  RoomRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import { AppError } from '@worker/types/errors';

function createSyncTestFixture() {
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
    async listStudents() {
      return [...state.students];
    },
    async countActiveStudentAccounts() {
      return state.students.filter((s) => s.residencyStatus === 'ACTIVE').length;
    },
    async findStudentById(id) {
      return state.students.find((s) => s.studentId === id) ?? null;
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
    async findActiveOverride(studentId) {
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
        throw new AppError('NOT_FOUND', 'Bed not found.', 404);
      }
      const resolved = targets as BedRecord[];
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
          'Bed is already occupied.',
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
      return created;
    },
    async listInvoices(studentId) {
      return studentId
        ? state.invoices.filter((i) => i.studentId === studentId)
        : [...state.invoices];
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
        status: 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.invoices.push(inv);
      return inv;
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
      return { id: nextId('nlog'), ...input, createdAt: new Date() };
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
    async softDeleteApplicationSafe(input) {
      const idx = state.applications.findIndex((a) => a.id === input.applicationId);
      if (idx < 0 || state.applications[idx]!.deletedAt) {
        return { deleted: false, code: 'NOT_FOUND', message: 'Not found', statusCode: 404 };
      }
      const app = state.applications[idx]!;
      state.applications[idx] = {
        ...app,
        deletedAt: input.now,
        deletedByUserId: input.actorUserId,
        deletionReason: input.reason,
        updatedAt: input.now,
      };
      return {
        deleted: true,
        applicationRef: app.applicationRef,
        historyRecorded: true,
      };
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
    async revokeActiveCorrectionsForApplication() {},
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
    async releaseOtherActiveReservationsForStudent(studentId, keepId, now) {
      const ids: string[] = [];
      state.reservations = state.reservations.map((r) => {
        if (r.studentId === studentId && r.id !== keepId && r.status === 'ACTIVE') {
          ids.push(r.id);
          return { ...r, status: 'RELEASED', updatedAt: now };
        }
        return r;
      });
      return ids;
    },
    async findStudentUserByEmail(email) {
      return state.usersByEmail.get(email.toLowerCase()) ?? null;
    },
    async createInvitedStudentFromApplication(input) {
      const userId = nextId('usr');
      const studentId = nextId('stu');
      state.students.push({
        studentId,
        userId,
        studentCode: input.studentCode,
        fullName: input.application.fullName,
        email: input.application.email,
        phone: input.application.mobile,
        residencyStatus: 'ACTIVE',
        accountStatus: 'INVITED',
        checkInDate: null,
        checkOutDate: null,
        currentAllocation: null,
      });
      state.usersByEmail.set(input.application.email.toLowerCase(), {
        userId,
        studentId,
        email: input.application.email,
        status: 'INVITED',
      });
      return { userId, studentId };
    },
    async revokeActiveInvitationsForStudent() {},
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

  function seedApp(
    id = 'app-1',
    email = 'a@example.com',
    linkedStudentId: string | null = null,
    statusOverride?: StudentApplicationRecord['status']
  ) {
    const now = new Date('2026-06-01T10:00:00Z');
    state.applications.push({
      id,
      applicationRef: `APP-${id}`,
      qrTokenId: null,
      sourceType: 'QR',
      campaignNameSnapshot: null,
      status: statusOverride ?? (linkedStudentId ? 'APPROVED' : 'PENDING_REVIEW'),
      fullName: 'Student Name',
      dateOfBirth: '2004-01-01',
      gender: 'MALE',
      mobile: '9999999999',
      email,
      residentialAddress: 'Address',
      identityDocType: 'AADHAAR',
      identityDocNumberMasked: 'XXXX-1234',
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
      linkedStudentId,
      deletedAt: null,
      deletedByUserId: null,
      deletionReason: null,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  return { state, admissionsService, seedApp };
}

const ORIGIN = 'https://sohail.example.com';

describe('Live Accommodation Synchronization in Admissions & QR (Stage 11)', () => {
  it('1-6: returns only active buildings/rooms belonging to them, filters floors, excludes deleted/nonexistent/unassigned rooms', async () => {
    const fx = createSyncTestFixture();
    fx.state.buildings.push(
      { id: 'bld-act', code: 'KTK', name: 'KTK-building', description: null, isActive: true },
      { id: 'bld-inact', code: 'OLD', name: 'Old Building', description: null, isActive: false }
    );
    fx.state.rooms.push(
      { id: 'rm-f1', buildingId: 'bld-act', blockName: 'KTK-building', roomNumber: '101', floorLabel: 'Floor 1', capacity: 2, roomType: 'DOUBLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'AVAILABLE' },
      { id: 'rm-inact-bld', buildingId: 'bld-inact', blockName: 'Old Building', roomNumber: '102', floorLabel: 'Floor 1', capacity: 1, roomType: 'SINGLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'AVAILABLE' },
      { id: 'rm-inact-rm', buildingId: 'bld-act', blockName: 'KTK-building', roomNumber: '103', floorLabel: 'Floor 2', capacity: 1, roomType: 'SINGLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'INACTIVE' },
      { id: 'rm-201-legacy', buildingId: null, blockName: 'Main Block', roomNumber: '201', floorLabel: 'Floor 2', capacity: 3, roomType: 'TRIPLE', pricingBasis: 'PER_BED', occupancyPolicy: 'CO_LIVING', genderRestriction: null, status: 'AVAILABLE' }
    );
    fx.state.beds.push(
      { id: 'b-101-1', roomId: 'rm-f1', bedCode: '101-B1', status: 'VACANT', assignedStudentId: null },
      { id: 'b-201-leg', roomId: 'rm-201-legacy', bedCode: '201-B1', status: 'VACANT', assignedStudentId: null }
    );
    fx.seedApp('app-1');

    const opts = await fx.admissionsService.getApplicationAllocationOptions('app-1');

    // 1. Only active buildings
    expect(opts.buildings.map((b) => b.id)).toEqual(['bld-act']);
    // 2, 3, 4, 6. Only active room rm-f1 in bld-act on Floor 1; no Floor 2 Room 201 or inactive room
    expect(opts.rooms.map((r) => r.id)).toEqual(['rm-f1']);
    expect(opts.buildings[0]!.allFloors).toEqual(['Floor 1']);
    expect(opts.unassignedRoomsNeedingReconciliation.map((r) => r.id)).toEqual(['rm-201-legacy']);

    // 5 & 6. Nonexistent room or legacy unassigned room rejected on preview
    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-act',
        roomId: 'rm-does-not-exist',
        bedIds: ['b-101-1'],
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-act',
        roomId: 'rm-201-legacy',
        bedIds: ['b-201-leg'],
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'ROOM_BUILDING_MISMATCH' });
  });

  it('7-10: returns actual room beds, excludes occupied beds, allows vacant beds, and blocks concurrent allocation', async () => {
    const fx = createSyncTestFixture();
    fx.state.buildings.push({ id: 'bld-1', code: 'KTK', name: 'KTK-building', description: null, isActive: true });
    fx.state.rooms.push({ id: 'rm-1', buildingId: 'bld-1', blockName: 'KTK-building', roomNumber: '101', floorLabel: 'Floor 1', capacity: 3, roomType: 'TRIPLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'AVAILABLE' });
    fx.state.beds.push(
      { id: 'b-occ', roomId: 'rm-1', bedCode: '101-B1', status: 'OCCUPIED', assignedStudentId: 'stu-1' },
      { id: 'b-vac1', roomId: 'rm-1', bedCode: '101-B2', status: 'VACANT', assignedStudentId: null },
      { id: 'b-vac2', roomId: 'rm-1', bedCode: '101-B3', status: 'VACANT', assignedStudentId: null }
    );
    fx.state.pricingRules.push({
      id: 'pr-1',
      feePlanId: null,
      scope: 'ROOM',
      buildingId: null,
      roomType: null,
      roomId: 'rm-1',
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 500000,
      currency: 'INR',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      notes: null,
      isActive: true,
      createdAt: new Date(),
    });
    fx.seedApp('app-1', 's1@example.com');
    fx.seedApp('app-2', 's2@example.com');

    const opts = await fx.admissionsService.getApplicationAllocationOptions('app-1');
    expect(opts.beds.find((b) => b.id === 'b-occ')?.isEligible).toBe(false);
    expect(opts.beds.find((b) => b.id === 'b-vac1')?.isEligible).toBe(true);

    // Allocate b-vac1 to app-1
    await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-vac1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      confirmExplicit: true,
      idempotencyKey: 'k-1',
      originBaseUrl: ORIGIN,
    });

    // Concurrent attempt on b-vac1 by app-2 fails with 409
    await expect(
      fx.admissionsService.confirmAdmissionAndAllocateBed({
        actorUserId: 'admin-1',
        applicationId: 'app-2',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-vac1'],
        billingCycle: 'MONTHLY',
        startDate: '2026-06-01',
        confirmExplicit: true,
        idempotencyKey: 'k-2',
        originBaseUrl: ORIGIN,
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'BED_ALREADY_OCCUPIED' });
  });

  it('11-12: rejecting pending app releases temporary reservations, while deleting approved app preserves legitimate student allocation', async () => {
    const fx = createSyncTestFixture();
    fx.state.buildings.push({ id: 'bld-1', code: 'KTK', name: 'KTK-building', description: null, isActive: true });
    fx.state.rooms.push({ id: 'rm-1', buildingId: 'bld-1', blockName: 'KTK-building', roomNumber: '101', floorLabel: 'Floor 1', capacity: 2, roomType: 'DOUBLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'AVAILABLE' });
    fx.state.beds.push(
      { id: 'b-1', roomId: 'rm-1', bedCode: '101-B1', status: 'OCCUPIED', assignedStudentId: 'stu-real' },
      { id: 'b-2', roomId: 'rm-1', bedCode: '101-B2', status: 'VACANT', assignedStudentId: null }
    );
    fx.state.allocations.push({
      id: 'alloc-real',
      studentId: 'stu-real',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedId: 'b-1',
      eventType: 'ADMISSION',
      effectiveFrom: '2026-06-01',
      effectiveTo: null,
      previousAllocationId: null,
      notes: null,
      idempotencyKey: 'k-real',
      createdAt: new Date(),
    });
    fx.state.reservations.push({
      id: 'res-pend',
      bedId: 'b-2',
      studentId: 'stu-pend',
      status: 'ACTIVE',
      reservedByUserId: 'admin-1',
      expiresAt: new Date('2026-12-31T00:00:00Z'),
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fx.seedApp('app-pend', 'pend@example.com', 'stu-pend', 'PENDING_REVIEW');
    fx.seedApp('app-real', 'real@example.com', 'stu-real');

    await fx.admissionsService.rejectApplication({
      applicationId: 'app-pend',
      actorUserId: 'admin-1',
      reason: 'Incomplete documents',
    });
    expect(fx.state.reservations[0]!.status).toBe('RELEASED');

    await fx.admissionsService.deleteApplication({
      applicationId: 'app-real',
      actorUserId: 'admin-1',
      reason: 'Cleanup queue',
    });
    expect(fx.state.beds[0]!.assignedStudentId).toBe('stu-real');
    expect(fx.state.allocations).toHaveLength(1);
  });

  it('13-15: supports multi-bed allocation, rejects floor/building mismatch, and reflects refreshed DB state immediately', async () => {
    const fx = createSyncTestFixture();
    fx.state.buildings.push({ id: 'bld-1', code: 'KTK', name: 'KTK-building', description: null, isActive: true });
    fx.state.rooms.push({ id: 'rm-1', buildingId: 'bld-1', blockName: 'KTK-building', roomNumber: '101', floorLabel: 'Floor 1', capacity: 2, roomType: 'DOUBLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'AVAILABLE' });
    fx.state.beds.push(
      { id: 'b-1', roomId: 'rm-1', bedCode: '101-B1', status: 'VACANT', assignedStudentId: null },
      { id: 'b-2', roomId: 'rm-1', bedCode: '101-B2', status: 'VACANT', assignedStudentId: null }
    );
    fx.state.pricingRules.push({
      id: 'pr-1',
      feePlanId: null,
      scope: 'ROOM',
      buildingId: null,
      roomType: null,
      roomId: 'rm-1',
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 500000,
      currency: 'INR',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      notes: null,
      isActive: true,
      createdAt: new Date(),
    });
    fx.seedApp('app-1', 'm@example.com');

    // 14. Mismatched floor rejected
    await expect(
      fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        floorLabel: 'Floor 2',
        roomId: 'rm-1',
        bedIds: ['b-1'],
        startDate: '2026-06-01',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'ROOM_FLOOR_MISMATCH' });

    // 15. Newly added room/bed in DB appears on refresh
    fx.state.rooms.push({ id: 'rm-new', buildingId: 'bld-1', blockName: 'KTK-building', roomNumber: '205', floorLabel: 'Floor 2', capacity: 1, roomType: 'SINGLE', pricingBasis: 'PER_BED', occupancyPolicy: 'SINGLE_GENDER', genderRestriction: 'MALE', status: 'AVAILABLE' });
    fx.state.beds.push({ id: 'b-new', roomId: 'rm-new', bedCode: '205-B1', status: 'VACANT', assignedStudentId: null });

    const refreshed = await fx.admissionsService.getApplicationAllocationOptions('app-1');
    expect(refreshed.buildings[0]!.allFloors).toEqual(['Floor 1', 'Floor 2']);
    expect(refreshed.rooms.some((r) => r.id === 'rm-new')).toBe(true);

    // 13. Multi-bed allocation works
    const res = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      actorUserId: 'admin-1',
      applicationId: 'app-1',
      buildingId: 'bld-1',
      floorLabel: 'Floor 1',
      roomId: 'rm-1',
      bedIds: ['b-1', 'b-2'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
      confirmExplicit: true,
      idempotencyKey: 'k-multi',
      originBaseUrl: ORIGIN,
    });
    expect(fx.state.allocations.filter((a) => a.studentId === res.studentId)).toHaveLength(2);
  });

  it('16: editing room/bed or assigning a bed updates live options immediately, and pending inspection/preview never creates allocations', async () => {
    const fx = createSyncTestFixture();
    fx.state.buildings.push({
      id: 'bld-1',
      code: 'KTK',
      name: 'KTK-building',
      description: null,
      isActive: true,
    });
    fx.state.rooms.push({
      id: 'rm-1',
      buildingId: 'bld-1',
      blockName: 'KTK-building',
      roomNumber: '101',
      floorLabel: 'Floor 1',
      capacity: 2,
      roomType: 'DOUBLE',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: 'MALE',
      status: 'AVAILABLE',
    });
    fx.state.beds.push(
      {
        id: 'b-1',
        roomId: 'rm-1',
        bedCode: '101-B1',
        status: 'VACANT',
        assignedStudentId: null,
      },
      {
        id: 'b-2',
        roomId: 'rm-1',
        bedCode: '101-B2',
        status: 'VACANT',
        assignedStudentId: null,
      }
    );
    fx.state.pricingRules.push({
      id: 'pr-1',
      feePlanId: null,
      scope: 'ROOM',
      buildingId: null,
      roomType: null,
      roomId: 'rm-1',
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 500000,
      currency: 'INR',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      notes: null,
      isActive: true,
      createdAt: new Date(),
    });
    fx.seedApp('app-pend', 'pend@example.com');

    // Pending inspection & preview must NOT occupy beds or create allocations
    const initialOpts =
      await fx.admissionsService.getApplicationAllocationOptions('app-pend');
    expect(initialOpts.hasAnyEligibleBed).toBe(true);

    await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-pend',
      buildingId: 'bld-1',
      floorLabel: 'Floor 1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
    });
    expect(fx.state.allocations).toHaveLength(0);
    expect(fx.state.beds.every((b) => b.status === 'VACANT')).toBe(true);

    // Bed assigned to another student (even if status wasn't updated) is excluded
    fx.state.beds[0] = {
      ...fx.state.beds[0]!,
      assignedStudentId: 'stu-other',
    };
    const afterBedEdit =
      await fx.admissionsService.getApplicationAllocationOptions('app-pend');
    expect(afterBedEdit.beds.find((b) => b.id === 'b-1')?.isEligible).toBe(
      false
    );
    expect(afterBedEdit.beds.find((b) => b.id === 'b-2')?.isEligible).toBe(
      true
    );

    // Editing room to MAINTENANCE excludes the room and all its beds
    fx.state.rooms[0] = {
      ...fx.state.rooms[0]!,
      status: 'MAINTENANCE',
    };
    const afterRoomEdit =
      await fx.admissionsService.getApplicationAllocationOptions('app-pend');
    expect(afterRoomEdit.hasAnyEligibleBed).toBe(false);
    expect(afterRoomEdit.rooms[0]?.isEligible).toBe(false);
  });
});
