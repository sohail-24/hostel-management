import { describe, expect, it } from 'vitest';
import type {
  AllocationHistoryRecord,
  BedRecord,
  BuildingRecord,
  FeeAssignmentRecord,
  FeeOverrideRecord,
  FeePlanRecord,
  FinancialAuditRecord,
  HostelBillingStore,
  InvoiceRecord,
  RoomRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import type { CapturedPaymentRecord } from '@worker/modules/billing/payment-gateway.service';

function createDashboardTestFixture() {
  const buildings: BuildingRecord[] = [
    {
      id: 'bld-1',
      code: 'KTK',
      name: 'KTK-building',
      description: null,
      isActive: true,
    },
    {
      id: 'bld-inact',
      code: 'OLD',
      name: 'Old Block',
      description: null,
      isActive: false,
    },
  ];
  const rooms: RoomRecord[] = [
    {
      id: 'rm-1',
      buildingId: 'bld-1',
      blockName: 'KTK-building',
      roomNumber: '101',
      floorLabel: 'Floor 1',
      capacity: 3,
      roomType: 'TRIPLE',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: 'MALE',
      status: 'AVAILABLE',
    },
    {
      id: 'rm-2',
      buildingId: 'bld-1',
      blockName: 'KTK-building',
      roomNumber: '102',
      floorLabel: 'Floor 2',
      capacity: 2,
      roomType: 'DOUBLE',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: 'MALE',
      status: 'AVAILABLE',
    },
    {
      id: 'rm-inact',
      buildingId: 'bld-inact',
      blockName: 'Old Block',
      roomNumber: '901',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: 'MALE',
      status: 'AVAILABLE',
    },
  ];
  const beds: BedRecord[] = [
    {
      id: 'b-1',
      roomId: 'rm-1',
      bedCode: '101-B1',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-1',
    },
    {
      id: 'b-2',
      roomId: 'rm-1',
      bedCode: '101-B2',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-1',
    },
    {
      id: 'b-3',
      roomId: 'rm-1',
      bedCode: '101-B3',
      status: 'RESERVED',
      assignedStudentId: null,
    },
    {
      id: 'b-4',
      roomId: 'rm-2',
      bedCode: '102-B1',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-2',
    },
    {
      id: 'b-5',
      roomId: 'rm-2',
      bedCode: '102-B2',
      status: 'VACANT',
      assignedStudentId: null,
    },
    {
      id: 'b-inact',
      roomId: 'rm-inact',
      bedCode: '901-B1',
      status: 'VACANT',
      assignedStudentId: null,
    },
  ];
  const students: StudentSummaryRecord[] = [
    {
      studentId: 'stu-1',
      userId: 'u-1',
      studentCode: 'STU-001',
      fullName: 'Aarav Patel',
      email: 'aarav@example.com',
      phone: '9000000001',
      residencyStatus: 'ACTIVE',
      accountStatus: 'ACTIVE',
      checkInDate: '2026-06-01',
      checkOutDate: null,
      currentAllocation: null,
    },
    {
      studentId: 'stu-2',
      userId: 'u-2',
      studentCode: 'STU-002',
      fullName: 'Zoya Khan',
      email: 'zoya@example.com',
      phone: '9000000002',
      residencyStatus: 'ACTIVE',
      accountStatus: 'ACTIVE',
      checkInDate: '2026-06-05',
      checkOutDate: null,
      currentAllocation: null,
    },
    {
      studentId: 'stu-3',
      userId: 'u-3',
      studentCode: 'STU-003',
      fullName: 'Kabir Verma',
      email: 'kabir@example.com',
      phone: '9000000003',
      residencyStatus: 'CHECKED_OUT',
      accountStatus: 'ARCHIVED',
      checkInDate: '2026-01-10',
      checkOutDate: '2026-05-31',
      currentAllocation: null,
    },
  ];
  const feePlans: FeePlanRecord[] = [
    {
      id: 'fp-1',
      name: 'Standard Monthly',
      description: null,
      billingCycle: 'MONTHLY',
      currency: 'INR',
      defaultAmountPaise: 500000,
      defaultDiscountPaise: 0,
      lateFeePaise: 0,
      gracePeriodDays: 5,
      prorationConvention: 'ACTUAL_DAYS',
      isActive: true,
      createdAt: new Date(),
    },
  ];
  const assignments: FeeAssignmentRecord[] = [
    {
      id: 'asn-1',
      studentId: 'stu-1',
      feePlanId: null,
      billingCycle: 'MONTHLY',
      standardAmountPaise: 800000,
      currency: 'INR',
      effectiveFrom: '2026-06-01',
      effectiveTo: null,
      isActive: true,
      createdAt: new Date(),
    },
    {
      id: 'asn-2',
      studentId: 'stu-2',
      feePlanId: 'fp-1',
      billingCycle: 'MONTHLY',
      standardAmountPaise: 500000,
      currency: 'INR',
      effectiveFrom: '2026-06-05',
      effectiveTo: null,
      isActive: true,
      createdAt: new Date(),
    },
  ];
  const overrides: FeeOverrideRecord[] = [
    {
      id: 'ov-1',
      studentId: 'stu-2',
      assignmentId: 'asn-2',
      originalStandardAmountPaise: 500000,
      adjustedAmountPaise: 400000,
      currency: 'INR',
      reason: 'Sibling concession',
      effectiveFrom: '2026-06-05',
      effectiveTo: null,
      previousOverrideId: null,
      isActive: true,
      adjustedByUserId: 'admin-1',
      revokedAt: null,
      createdAt: new Date(),
    },
  ];
  const invoices: InvoiceRecord[] = [
    {
      id: 'inv-1',
      studentId: 'stu-1',
      feePlanId: null,
      invoiceNumber: 'INV-001',
      billingCycle: 'MONTHLY',
      periodStart: '2026-06-01',
      periodEnd: '2026-06-30',
      currency: 'INR',
      billingPeriodLabel: '2026-06',
      subtotalPaise: 800000,
      discountPaise: 0,
      lateFeePaise: 0,
      creditPaise: 0,
      amountDuePaise: 800000,
      amountPaidPaise: 300000,
      dueDate: '2099-06-10',
      status: 'PARTIAL',
      idempotencyKey: 'k-inv-1',
      createdAt: new Date(),
    },
    {
      id: 'inv-2',
      studentId: 'stu-2',
      feePlanId: 'fp-1',
      invoiceNumber: 'INV-002',
      billingCycle: 'MONTHLY',
      periodStart: '2026-06-01',
      periodEnd: '2026-06-30',
      currency: 'INR',
      billingPeriodLabel: '2026-06',
      subtotalPaise: 400000,
      discountPaise: 0,
      lateFeePaise: 0,
      creditPaise: 0,
      amountDuePaise: 400000,
      amountPaidPaise: 0,
      dueDate: '2020-01-05',
      status: 'PENDING',
      idempotencyKey: 'k-inv-2',
      createdAt: new Date(),
    },
    {
      id: 'inv-3',
      studentId: 'stu-3',
      feePlanId: 'fp-1',
      invoiceNumber: 'INV-003',
      billingCycle: 'MONTHLY',
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      currency: 'INR',
      billingPeriodLabel: '2026-05',
      subtotalPaise: 500000,
      discountPaise: 0,
      lateFeePaise: 0,
      creditPaise: 0,
      amountDuePaise: 500000,
      amountPaidPaise: 500000,
      dueDate: '2026-05-10',
      status: 'PAID',
      idempotencyKey: 'k-inv-3',
      createdAt: new Date(),
    },
  ];
  const payments: CapturedPaymentRecord[] = [
    {
      id: 'pay-1',
      studentId: 'stu-1',
      feeRecordId: 'inv-1',
      paymentMethod: 'UPI_MANUAL',
      gatewayOrderId: null,
      gatewayPaymentId: 'UPI-123',
      amountPaise: 300000,
      currency: 'INR',
      status: 'CAPTURED',
      paidAt: new Date(),
      createdAt: new Date(),
    },
    {
      id: 'pay-failed',
      studentId: 'stu-2',
      feeRecordId: 'inv-2',
      paymentMethod: 'RAZORPAY',
      gatewayOrderId: 'ORD-FAIL',
      gatewayPaymentId: 'RZP-FAIL',
      amountPaise: 400000,
      currency: 'INR',
      status: 'FAILED',
      paidAt: null,
      createdAt: new Date(),
    },
    {
      id: 'pay-3',
      studentId: 'stu-3',
      feeRecordId: 'inv-3',
      paymentMethod: 'CASH',
      gatewayOrderId: null,
      gatewayPaymentId: 'CASH-3',
      amountPaise: 500000,
      currency: 'INR',
      status: 'CAPTURED',
      paidAt: new Date(),
      createdAt: new Date(),
    },
  ];
  const allocations: AllocationHistoryRecord[] = [
    {
      id: 'al-1',
      studentId: 'stu-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedId: 'b-1',
      eventType: 'ADMISSION',
      effectiveFrom: '2026-06-01',
      effectiveTo: null,
      previousAllocationId: null,
      notes: 'Multi-bed admission',
      idempotencyKey: 'k-al-1',
      createdAt: new Date(),
    },
    {
      id: 'al-2',
      studentId: 'stu-1',
      buildingId: 'bld-1',
      roomId: 'rm-1',
      bedId: 'b-2',
      eventType: 'ADMISSION',
      effectiveFrom: '2026-06-01',
      effectiveTo: null,
      previousAllocationId: null,
      notes: 'Multi-bed admission',
      idempotencyKey: 'k-al-2',
      createdAt: new Date(),
    },
  ];
  const audits: FinancialAuditRecord[] = [
    {
      id: 'aud-1',
      actorUserId: 'admin-1',
      action: 'STUDENT_FEE_ASSIGNED',
      entityType: 'student_fee_assignments',
      entityId: 'asn-1',
      previousValueJson: null,
      newValueJson: { studentId: 'stu-1', standardAmountPaise: 800000 },
      reason: 'Agreed multi-bed rate',
      createdAt: new Date(),
    },
  ];

  const store: HostelBillingStore = {
    ...({} as HostelBillingStore),
    async listBuildings() {
      return buildings;
    },
    async listRooms() {
      return rooms;
    },
    async listBeds() {
      return beds;
    },
    async listStudents() {
      return students;
    },
    async findStudentById(id) {
      return students.find((s) => s.studentId === id) ?? null;
    },
    async listFeePlans() {
      return feePlans;
    },
    async listAssignments(studentId) {
      return studentId
        ? assignments.filter((a) => a.studentId === studentId)
        : assignments;
    },
    async listOverrides(studentId) {
      return studentId
        ? overrides.filter((o) => o.studentId === studentId)
        : overrides;
    },
    async listInvoices(studentId) {
      return studentId
        ? invoices.filter((i) => i.studentId === studentId)
        : invoices;
    },
    async listPayments(studentId) {
      return studentId
        ? payments.filter((p) => p.studentId === studentId)
        : payments;
    },
    async listAllocationsForStudent(studentId) {
      return allocations.filter((a) => a.studentId === studentId);
    },
    async listAuditLogs() {
      return audits;
    },
    async listTemplates() {
      return [] as NotificationTemplateRecord[];
    },
  };

  const billingService = new HostelBillingService(
    store,
    new TenantNotificationService(store)
  );
  return { billingService };
}

describe('Student Management Dashboard Read Model (Stage 13)', () => {
  it('computes accurate summary cards, excludes failed payments, and aggregates multi-bed students without duplicating rows', async () => {
    const { billingService } = createDashboardTestFixture();
    const dash = await billingService.getStudentManagementDashboard();

    // Summary cards
    expect(dash.summary).toEqual({
      totalStudents: 3,
      activeResidents: 2,
      checkedOutStudents: 1,
      totalOccupiedBeds: 3,
      totalVacantBeds: 1, // b-inact excluded because bld-inact is inactive
      paymentsReceivedPaise: 800000, // 300000 + 500000; pay-failed (400000) excluded!
      outstandingAmountPaise: 900000, // (800000-300000) + (400000-0)
    });

    // Multi-bed student appears once with both bed codes
    expect(dash.students).toHaveLength(3);
    const aarav = dash.students.find((s) => s.studentId === 'stu-1')!;
    expect(aarav.bedCodes).toEqual(['101-B1', '101-B2']);
    expect(aarav.buildingName).toBe('KTK-building');
    expect(aarav.floorLabel).toBe('Floor 1');
    expect(aarav.paymentStatus).toBe('PARTIAL');
    expect(aarav.outstandingPaise).toBe(500000);
    expect(aarav.nextDueDate).toBe('2099-06-10');

    // Overdue student with active override
    const zoya = dash.students.find((s) => s.studentId === 'stu-2')!;
    expect(zoya.effectiveMonthlyFeePaise).toBe(400000);
    expect(zoya.hasActiveOverride).toBe(true);
    expect(zoya.totalPaidPaise).toBe(0);
    expect(zoya.paymentStatus).toBe('OVERDUE');

    // Checked-out student
    const kabir = dash.students.find((s) => s.studentId === 'stu-3')!;
    expect(kabir.residencyStatus).toBe('CHECKED_OUT');
    expect(kabir.paymentStatus).toBe('PAID');
    expect(kabir.outstandingPaise).toBe(0);
  });

  it('computes building and room occupancy from active buildings/rooms only', async () => {
    const { billingService } = createDashboardTestFixture();
    const dash = await billingService.getStudentManagementDashboard();

    expect(dash.buildingOccupancy).toHaveLength(1);
    const ktk = dash.buildingOccupancy[0]!;
    expect(ktk.buildingName).toBe('KTK-building');
    expect(ktk.totalRooms).toBe(2);
    expect(ktk.totalBeds).toBe(5);
    expect(ktk.occupiedBeds).toBe(3);
    expect(ktk.vacantBeds).toBe(1);
    expect(ktk.reservedBeds).toBe(1);
    expect(ktk.occupancyPercent).toBe(60);
    expect(ktk.rooms[0]!.beds[0]!.assignedStudentName).toBe('Aarav Patel');
  });

  it('returns full student detail with assigned beds, invoices/payments, allocations, audits, and 404 for unknown student', async () => {
    const { billingService } = createDashboardTestFixture();
    const detail = await billingService.getStudentManagementDetail('stu-1');

    expect(detail.student.studentCode).toBe('STU-001');
    expect(detail.assignedBeds).toHaveLength(2);
    expect(detail.feeInfo.effectiveAgreedRatePaise).toBe(800000);
    expect(detail.financialSummary.totalInvoicedPaise).toBe(800000);
    expect(detail.financialSummary.totalPaidPaise).toBe(300000);
    expect(detail.financialSummary.outstandingPaise).toBe(500000);
    expect(detail.invoices[0]!.payments).toHaveLength(1);
    expect(detail.allocations).toHaveLength(2);
    expect(detail.auditLogs).toHaveLength(1);

    await expect(
      billingService.getStudentManagementDetail('stu-nonexistent')
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });
});
