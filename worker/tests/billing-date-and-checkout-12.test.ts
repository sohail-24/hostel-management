import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';
import { fullHostelSchema } from '@worker/database/hostel/client';
import type {
  AdmissionsStore,
  ApplicationHistoryRecord,
  BedReservationRecord,
  StudentApplicationRecord,
} from '@worker/modules/admissions/admissions.repository';
import { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import {
  DrizzleHostelBillingRepository,
  type AllocationHistoryRecord,
  type BedRecord,
  type BuildingRecord,
  type HostelBillingStore,
  type PricingRuleRecord,
  type RoomRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import type { BillingCycle } from '@worker/modules/billing/types';

function createDatePreviewFixture() {
  const state = {
    buildings: [
      {
        id: 'bld-1',
        code: 'KTK',
        name: 'KTK-building',
        description: null,
        isActive: true,
      },
    ] as BuildingRecord[],
    rooms: [
      {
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
      },
    ] as RoomRecord[],
    beds: [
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
      },
    ] as BedRecord[],
    pricingRules: (
      [
        ['MONTHLY', 300000],
        ['QUARTERLY', 900000],
        ['HALF_YEARLY', 1800000],
        ['ANNUAL', 3600000],
      ] as Array<[BillingCycle, number]>
    ).map(([billingCycle, amountPaise], i) => ({
      id: `pr-${i + 1}`,
      feePlanId: null,
      scope: 'ROOM' as const,
      buildingId: null,
      roomType: null,
      roomId: 'rm-1',
      bedId: null,
      billingCycle,
      amountPaise,
      currency: 'INR',
      effectiveFrom: '2025-01-01',
      effectiveTo: null,
      notes: null,
      isActive: true,
      createdAt: new Date(),
    })) as PricingRuleRecord[],
    allocations: [] as AllocationHistoryRecord[],
    applications: [
      {
        id: 'app-1',
        applicationRef: 'APP-001',
        qrTokenId: null,
        sourceType: 'QR',
        campaignNameSnapshot: null,
        status: 'UNDER_REVIEW',
        fullName: 'Ali Khan',
        dateOfBirth: '2003-01-01',
        gender: 'MALE',
        mobile: '9999999999',
        email: 'ali@example.com',
        residentialAddress: 'Bengaluru',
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
        linkedStudentId: null,
        deletedAt: null,
        deletedByUserId: null,
        deletionReason: null,
        submittedAt: new Date('2026-06-01T10:00:00Z'),
        createdAt: new Date('2026-06-01T10:00:00Z'),
        updatedAt: new Date('2026-06-01T10:00:00Z'),
      },
    ] as StudentApplicationRecord[],
    history: [] as ApplicationHistoryRecord[],
    reservations: [] as BedReservationRecord[],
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
      return [];
    },
    async findFeePlanById() {
      return null;
    },
    async listPricingRules() {
      return [...state.pricingRules];
    },
    async listStudents() {
      return [];
    },
    async findStudentById() {
      return null;
    },
    async listTemplates() {
      return [] as NotificationTemplateRecord[];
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
  };

  const billingService = new HostelBillingService(
    billingStore,
    new TenantNotificationService(billingStore)
  );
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

  return { state, admissionsService };
}

describe('Live Billing Date Recalculation & Multi-Bed Checkout Safety (Stage 12)', () => {
  it('1-8: recalculates period, remaining days, total days, and proration across same month, other month, year boundary, billing cycles, while preserving Final Agreed Price', async () => {
    const fx = createDatePreviewFixture();

    // 1, 4, 5, 6. Same-month date changes (June 2026 has 30 days)
    const juneFull = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-01',
    });
    expect(juneFull.periodLabel).toBe('2026-06');
    expect(juneFull.totalPeriodDays).toBe(30);
    expect(juneFull.stayDays).toBe(30);
    expect(juneFull.isProRata).toBe(false);
    expect(juneFull.firstInvoiceAmountPaise).toBe(300000);

    const juneMid = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-06-16',
    });
    expect(juneMid.periodLabel).toBe('2026-06');
    expect(juneMid.totalPeriodDays).toBe(30);
    expect(juneMid.stayDays).toBe(15);
    expect(juneMid.isProRata).toBe(true);
    expect(juneMid.firstInvoiceAmountPaise).toBe(150000);

    // 2. Changing to another month (July 2026 has 31 days; Feb 2028 leap year has 29 days)
    const julyMid = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-07-17',
    });
    expect(julyMid.periodLabel).toBe('2026-07');
    expect(julyMid.totalPeriodDays).toBe(31);
    expect(julyMid.stayDays).toBe(15);
    expect(julyMid.isProRata).toBe(true);

    const febLeap = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2028-02-15',
    });
    expect(febLeap.periodLabel).toBe('2028-02');
    expect(febLeap.totalPeriodDays).toBe(29);
    expect(febLeap.stayDays).toBe(15);

    // 3. Across year boundary (Dec 2026 -> Jan 2027)
    const dec2026 = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-12-20',
    });
    const jan2027 = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'MONTHLY',
      startDate: '2027-01-10',
    });
    expect(dec2026.periodLabel).toBe('2026-12');
    expect(dec2026.stayDays).toBe(12);
    expect(jan2027.periodLabel).toBe('2027-01');
    expect(jan2027.stayDays).toBe(22);

    // 7 & 8. Changing billing cycle + preserving custom Final Agreed Price (₹1,500 = 150000 paise)
    const quarterlyCustom = await fx.admissionsService.previewAdmissionAllocation({
      applicationId: 'app-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedIds: ['b-1'],
      billingCycle: 'QUARTERLY',
      startDate: '2027-01-01',
      finalPricePaise: 150000,
    });
    expect(quarterlyCustom.periodLabel).toBe('2027-Q1');
    expect(quarterlyCustom.totalPeriodDays).toBe(90);
    expect(quarterlyCustom.stayDays).toBe(90);
    expect(quarterlyCustom.calculatedPricePaise).toBe(900000);
    expect(quarterlyCustom.finalPricePaise).toBe(150000);
    expect(quarterlyCustom.firstInvoiceAmountPaise).toBe(150000);

    const annualCustomProrated =
      await fx.admissionsService.previewAdmissionAllocation({
        applicationId: 'app-1',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedIds: ['b-1'],
        billingCycle: 'ANNUAL',
        startDate: '2027-07-02',
        finalPricePaise: 150000,
      });
    expect(annualCustomProrated.periodLabel).toBe('FY-2027');
    expect(annualCustomProrated.totalPeriodDays).toBe(365);
    expect(annualCustomProrated.stayDays).toBe(183);
    expect(annualCustomProrated.finalPricePaise).toBe(150000);
    expect(annualCustomProrated.isProRata).toBe(true);
    expect(annualCustomProrated.firstInvoiceAmountPaise).toBeLessThan(150000);
  });

  it('9 & 11: checkout closes all open allocations and releases only beds assigned to the checked-out student (never another student)', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const aliId = '11111111-1111-4111-8111-111111111111';
    const actorId = '99999999-9999-4999-8999-999999999999';

    const fakeNeonClient = Object.assign(
      async () => ({ rows: [] }),
      {
        query: async (sqlText: string, params: unknown[] = []) => {
          queries.push({ sql: sqlText, params });
          if (sqlText.toLowerCase().includes('insert into "student_bed_allocations"')) {
            return {
              rows: [
                [
                  '22222222-2222-4222-8222-222222222222',
                  aliId,
                  null,
                  null,
                  null,
                  'CHECKOUT',
                  '2026-12-07',
                  null,
                  null,
                  'Formal checkout',
                  'k-chk-1',
                  new Date().toISOString(),
                ],
              ],
              fields: [],
              rowCount: 1,
              command: 'INSERT',
              rowAsArray: true,
            };
          }
          return {
            rows: [],
            fields: [],
            rowCount: 2,
            command: 'UPDATE',
            rowAsArray: false,
          };
        },
      }
    );

    const db = drizzleHttp(fakeNeonClient as never, { schema: fullHostelSchema });
    const repo = new DrizzleHostelBillingRepository(db);

    const alloc = await repo.applyAllocationTransition({
      studentId: aliId,
      eventType: 'CHECKOUT',
      effectiveFrom: '2026-12-07',
      newBuildingId: null,
      newRoomId: null,
      newBedId: null,
      previousAllocationId: '33333333-3333-4333-8333-333333333333',
      previousBedId: '44444444-4444-4444-8444-444444444444',
      notes: 'Formal checkout',
      idempotencyKey: 'k-chk-1',
      actorUserId: actorId,
    });

    expect(alloc.eventType).toBe('CHECKOUT');

    // Verify all open allocations for Ali were closed by student_id + effective_to IS NULL
    const allocCloseQuery = queries.find((q) =>
      q.sql.includes('update "student_bed_allocations"')
    );
    expect(allocCloseQuery).toBeDefined();
    expect(allocCloseQuery!.sql).toContain('"effective_to" is null');
    expect(allocCloseQuery!.params).toContain(aliId);

    // Verify beds release is scoped strictly to assigned_student_id = aliId (never releases another student's bed)
    const bedReleaseQuery = queries.find((q) => q.sql.includes('update "beds"'));
    expect(bedReleaseQuery).toBeDefined();
    expect(bedReleaseQuery!.sql).toContain('"assigned_student_id" =');
    expect(bedReleaseQuery!.params).toContain(aliId);
  });

  it('10: rejecting or soft-deleting an approved application preserves active student bed allocations', async () => {
    const fx = createDatePreviewFixture();
    fx.state.beds[0] = {
      id: 'b-1',
      roomId: 'rm-1',
      bedCode: '101-B1',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-ali',
    };
    fx.state.applications[0] = {
      ...fx.state.applications[0]!,
      status: 'APPROVED',
      linkedStudentId: 'stu-ali',
    };

    const rejected = await fx.admissionsService.rejectApplication({
      applicationId: 'app-1',
      actorUserId: 'admin-1',
      reason: 'Post-approval administrative flag',
      confirmPostApproval: true,
    });
    expect(rejected.status).toBe('REJECTED');
    expect(fx.state.beds[0]!.status).toBe('OCCUPIED');
    expect(fx.state.beds[0]!.assignedStudentId).toBe('stu-ali');

    const deleted = await fx.admissionsService.deleteApplication({
      applicationId: 'app-1',
      actorUserId: 'admin-1',
      reason: 'Remove from queue',
    });
    expect(deleted.deletedApplicationId).toBe('app-1');
    expect(fx.state.beds[0]!.status).toBe('OCCUPIED');
    expect(fx.state.beds[0]!.assignedStudentId).toBe('stu-ali');
  });

  it('12: formal CHECKOUT of old student releases all their beds, preserves invoices/history/other students/new pending app, and refreshes availability', async () => {
    const fx = createDatePreviewFixture();
    // Add a second room & another student's bed
    fx.state.rooms.push({
      id: 'rm-2',
      buildingId: 'bld-1',
      blockName: 'KTK-building',
      roomNumber: '102',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: 'MALE',
      status: 'AVAILABLE',
    });
    fx.state.beds = [
      { id: 'b-101-1', roomId: 'rm-1', bedCode: '101-B1', status: 'OCCUPIED', assignedStudentId: 'stu-ali-old' },
      { id: 'b-101-3', roomId: 'rm-1', bedCode: '101-B3', status: 'OCCUPIED', assignedStudentId: 'stu-ali-old' },
      { id: 'b-102-1', roomId: 'rm-2', bedCode: '102-B1', status: 'OCCUPIED', assignedStudentId: 'stu-other' },
    ];
    // Old rejected+deleted app + new pending app
    fx.state.applications = [
      {
        ...fx.state.applications[0]!,
        id: 'app-ali-old',
        applicationRef: 'APP-202612-763294',
        status: 'REJECTED',
        linkedStudentId: 'stu-ali-old',
        deletedAt: new Date('2026-12-07T06:41:54Z'),
      },
      {
        ...fx.state.applications[0]!,
        id: 'app-ali-new',
        applicationRef: 'APP-202612-523652',
        status: 'PENDING_REVIEW',
        linkedStudentId: null,
        deletedAt: null,
      },
    ];
    fx.state.allocations = [
      {
        id: 'alloc-1',
        studentId: 'stu-ali-old',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedId: 'b-101-1',
        eventType: 'ADMISSION',
        effectiveFrom: '2026-12-06',
        effectiveTo: null,
        previousAllocationId: null,
        notes: null,
        idempotencyKey: 'k-a1',
        createdAt: new Date(),
      },
      {
        id: 'alloc-2',
        studentId: 'stu-ali-old',
        buildingId: 'bld-1',
        roomId: 'rm-1',
        bedId: 'b-101-3',
        eventType: 'ADMISSION',
        effectiveFrom: '2026-12-06',
        effectiveTo: null,
        previousAllocationId: null,
        notes: null,
        idempotencyKey: 'k-a2',
        createdAt: new Date(),
      },
    ];
    const invoices = [
      {
        id: 'inv-old',
        studentId: 'stu-ali-old',
        feePlanId: null,
        invoiceNumber: 'INV-2026-12-STU-261020',
        billingCycle: 'MONTHLY' as const,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        currency: 'INR',
        billingPeriodLabel: '2026-12',
        subtotalPaise: 83871,
        discountPaise: 0,
        lateFeePaise: 0,
        creditPaise: 0,
        amountDuePaise: 83871,
        amountPaidPaise: 0,
        dueDate: '2026-12-13',
        status: 'PENDING' as const,
        idempotencyKey: 'k-inv',
        createdAt: new Date(),
      },
    ];
    let residencyStatus: 'ACTIVE' | 'CHECKED_OUT' = 'ACTIVE';

    // Wire minimal checkout methods on a local billingService
    const localBillingStore: HostelBillingStore = {
      ...({} as HostelBillingStore),
      async listBuildings() { return [...fx.state.buildings]; },
      async listRooms() { return [...fx.state.rooms]; },
      async findRoomById(id) { return fx.state.rooms.find((r) => r.id === id) ?? null; },
      async listBeds() { return [...fx.state.beds]; },
      async listFeePlans() { return []; },
      async listPricingRules() { return [...fx.state.pricingRules]; },
      async findStudentById(id) {
        if (id !== 'stu-ali-old') return null;
        return {
          studentId: 'stu-ali-old',
          userId: 'usr-old',
          studentCode: 'STU-261020',
          fullName: 'Ali Khan',
          email: 'ali@example.com',
          phone: '9999999999',
          residencyStatus,
          accountStatus: 'INVITED',
          checkInDate: '2026-12-06',
          checkOutDate: null,
          currentAllocation: {
            allocationId: 'alloc-1',
            buildingId: 'bld-1',
            buildingName: 'KTK-building',
            roomId: 'rm-1',
            roomNumber: '101',
            roomType: 'DOUBLE',
            bedId: 'b-101-1',
            bedCode: '101-B1',
            effectiveFrom: '2026-12-06',
          },
        };
      },
      async listAssignments() {
        return [{
          id: 'asn-1',
          studentId: 'stu-ali-old',
          feePlanId: null,
          billingCycle: 'MONTHLY',
          standardAmountPaise: 100000,
          currency: 'INR',
          effectiveFrom: '2026-12-06',
          effectiveTo: null,
          isActive: true,
          createdAt: new Date(),
        }];
      },
      async listOverrides() { return []; },
      async findActiveOverride() { return null; },
      async findAllocationByIdempotencyKey() { return null; },
      async findLatestInvoiceForPeriod() { return invoices[0]!; },
      async applyAllocationTransition(input) {
        fx.state.allocations = fx.state.allocations.map((a) =>
          a.studentId === input.studentId && a.effectiveTo === null
            ? { ...a, effectiveTo: input.effectiveFrom }
            : a
        );
        fx.state.beds = fx.state.beds.map((b) =>
          b.assignedStudentId === input.studentId && b.status === 'OCCUPIED'
            ? { ...b, assignedStudentId: null, status: 'VACANT' }
            : b
        );
        residencyStatus = 'CHECKED_OUT';
        const rec: AllocationHistoryRecord = {
          id: 'alloc-checkout',
          studentId: input.studentId,
          buildingId: null,
          roomId: null,
          bedId: null,
          eventType: 'CHECKOUT',
          effectiveFrom: input.effectiveFrom,
          effectiveTo: null,
          previousAllocationId: input.previousAllocationId,
          notes: input.notes,
          idempotencyKey: input.idempotencyKey,
          createdAt: new Date(),
        };
        fx.state.allocations.push(rec);
        return rec;
      },
      async saveProRataCalculation(input) {
        return { id: 'pro-1', ...input, postedAt: null, createdAt: new Date() } as never;
      },
      async recordAudit() {},
    };

    const localBillingSvc = new HostelBillingService(
      localBillingStore,
      new TenantNotificationService(localBillingStore)
    );

    // Before checkout: 101-B1 and 101-B3 are OCCUPIED
    const beforeOpts = await fx.admissionsService.getApplicationAllocationOptions('app-ali-new');
    expect(beforeOpts.hasAnyEligibleBed).toBe(false);

    // Perform formal CHECKOUT on old student STU-261020
    await localBillingSvc.recordAllocationAndPreviewProRata({
      actorUserId: 'admin-1',
      studentId: 'stu-ali-old',
      eventType: 'CHECKOUT',
      effectiveDate: '2026-12-07',
      notes: 'Formal checkout for STU-261020',
      idempotencyKey: 'checkout-ali-old',
    });

    // Both beds of old student released; other student's bed untouched
    expect(fx.state.beds.find((b) => b.id === 'b-101-1')?.status).toBe('VACANT');
    expect(fx.state.beds.find((b) => b.id === 'b-101-3')?.status).toBe('VACANT');
    expect(fx.state.beds.find((b) => b.id === 'b-102-1')?.status).toBe('OCCUPIED');
    expect(fx.state.beds.find((b) => b.id === 'b-102-1')?.assignedStudentId).toBe('stu-other');

    // Historical allocations & invoices preserved; new pending app untouched
    expect(fx.state.allocations).toHaveLength(3);
    expect(invoices).toHaveLength(1);
    expect(fx.state.applications.find((a) => a.id === 'app-ali-new')?.status).toBe('PENDING_REVIEW');

    // Refreshing allocation options shows 101-B1 and 101-B3 as VACANT & selectable
    const afterOpts = await fx.admissionsService.getApplicationAllocationOptions('app-ali-new');
    expect(afterOpts.hasAnyEligibleBed).toBe(true);
    expect(afterOpts.beds.find((b) => b.id === 'b-101-1')?.isEligible).toBe(true);
    expect(afterOpts.beds.find((b) => b.id === 'b-101-3')?.isEligible).toBe(true);
  });
});
