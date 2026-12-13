import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { HostelDatabase } from '@worker/database/hostel/client';
import {
  accommodationPricingRules,
  bedReservations,
  beds,
  billingAdjustments,
  buildings,
  feePlans,
  financialAuditLogs,
  hostelNotificationLogs,
  hostelNotificationTemplates,
  hostelPaymentGateways,
  hostelUsers,
  invoiceLineItems,
  paymentAttempts,
  paymentRefunds,
  paymentWebhookEvents,
  proRataCalculations,
  rooms,
  studentBedAllocations,
  studentCashPaymentRequests,
  studentFeeAssignments,
  studentFeeOverrides,
  studentFeeRecords,
  studentPayments,
  studentProfiles,
} from '@worker/database/hostel/schema';
import { hashPassword } from '@worker/security/password';
import { AppError } from '@worker/types/errors';
import type {
  NotificationLogRecord,
  NotificationStore,
  NotificationTemplateRecord,
} from './notification.service';
import type {
  CapturedPaymentRecord,
  PaymentAttemptRecord,
  PaymentRefundRecord,
  PaymentStore,
  StoredPaymentGatewayRecord,
} from './payment-gateway.service';
import type {
  AdjustmentMode,
  AdjustmentType,
  AllocationEventType,
  BillingCycle,
  InvoiceLineKind,
  LedgerDirection,
  NotificationChannel,
  NotificationEventType,
  PaymentGatewayMode,
  PaymentGatewayProvider,
  PricingBasis,
  PricingScope,
  ProRataBreakdown,
} from './types';

export interface BuildingRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly totalFloors?: number;
  readonly addressNotes?: string | null;
  readonly isActive: boolean;
}

export interface RoomRecord {
  readonly id: string;
  readonly buildingId: string | null;
  readonly blockName: string;
  readonly roomNumber: string;
  readonly floorLabel: string | null;
  readonly capacity: number;
  readonly roomType: string;
  readonly pricingBasis?: PricingBasis;
  readonly occupancyPolicy?: string;
  readonly genderRestriction?: string | null;
  readonly notes?: string | null;
  readonly status: 'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE';
}

export interface BedRecord {
  readonly id: string;
  readonly roomId: string;
  readonly bedCode: string;
  readonly assignedStudentId: string | null;
  readonly notes?: string | null;
  readonly status: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
}

export interface StudentSummaryRecord {
  readonly studentId: string;
  readonly userId: string;
  readonly studentCode: string;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly residencyStatus: 'APPLICANT' | 'ACTIVE' | 'CHECKED_OUT' | 'SUSPENDED';
  readonly accountStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  readonly checkInDate: string | null;
  readonly checkOutDate: string | null;
  readonly currentAllocation: {
    readonly allocationId: string;
    readonly buildingId: string | null;
    readonly buildingName: string | null;
    readonly roomId: string | null;
    readonly roomNumber: string | null;
    readonly roomType: string | null;
    readonly bedId: string | null;
    readonly bedCode: string | null;
    readonly effectiveFrom: string;
  } | null;
}

export interface FeePlanRecord {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly billingCycle: BillingCycle;
  readonly currency: string;
  readonly defaultAmountPaise: number;
  readonly defaultDiscountPaise: number;
  readonly lateFeePaise: number;
  readonly gracePeriodDays: number;
  readonly prorationConvention: string;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

export interface PricingRuleRecord {
  readonly id: string;
  readonly feePlanId: string | null;
  readonly scope: PricingScope;
  readonly buildingId: string | null;
  readonly roomType: string | null;
  readonly roomId: string | null;
  readonly bedId: string | null;
  readonly billingCycle: BillingCycle;
  readonly amountPaise: number;
  readonly currency: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

export interface FeeAssignmentRecord {
  readonly id: string;
  readonly studentId: string;
  readonly feePlanId: string | null;
  readonly billingCycle: BillingCycle;
  readonly standardAmountPaise: number;
  readonly currency: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

export interface FeeOverrideRecord {
  readonly id: string;
  readonly studentId: string;
  readonly assignmentId: string | null;
  readonly originalStandardAmountPaise: number;
  readonly adjustedAmountPaise: number;
  readonly currency: string;
  readonly reason: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly previousOverrideId: string | null;
  readonly isActive: boolean;
  readonly adjustedByUserId: string | null;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface InvoiceRecord {
  readonly id: string;
  readonly studentId: string;
  readonly feePlanId: string | null;
  readonly invoiceNumber: string | null;
  readonly billingCycle: BillingCycle | null;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly currency: string;
  readonly billingPeriodLabel: string;
  readonly subtotalPaise: number;
  readonly discountPaise: number;
  readonly lateFeePaise: number;
  readonly creditPaise: number;
  readonly amountDuePaise: number;
  readonly amountPaidPaise: number;
  readonly dueDate: string;
  readonly status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'WAIVED';
  readonly idempotencyKey: string | null;
  readonly createdAt: Date;
}

export interface InvoiceLineItemRecord {
  readonly id: string;
  readonly feeRecordId: string;
  readonly kind: InvoiceLineKind;
  readonly direction: LedgerDirection;
  readonly description: string;
  readonly quantityDays: number | null;
  readonly totalPeriodDays: number | null;
  readonly unitRatePaise: number | null;
  readonly amountPaise: number;
  readonly createdAt: Date;
}

export interface ProRataCalculationRecord {
  readonly id: string;
  readonly studentId: string;
  readonly allocationId: string | null;
  readonly feeRecordId: string | null;
  readonly eventType: AllocationEventType;
  readonly billingCycle: BillingCycle;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly effectiveDate: string;
  readonly previousAccommodationLabel: string | null;
  readonly previousRatePaise: number | null;
  readonly newAccommodationLabel: string | null;
  readonly newRatePaise: number | null;
  readonly daysInPeriod: number;
  readonly previousDaysCharged: number;
  readonly newDaysCharged: number;
  readonly previousChargePaise: number;
  readonly newChargePaise: number;
  readonly netAdjustmentPaise: number;
  readonly dayCountConvention: string;
  readonly mode: AdjustmentMode;
  readonly status: 'PREVIEWED' | 'POSTED' | 'CANCELLED';
  readonly breakdownJson: ProRataBreakdown;
  readonly idempotencyKey: string;
  readonly postedAt: Date | null;
  readonly createdAt: Date;
}

export interface BillingAdjustmentRecord {
  readonly id: string;
  readonly studentId: string;
  readonly feeRecordId: string | null;
  readonly proRataCalculationId: string | null;
  readonly adjustmentType: AdjustmentType;
  readonly mode: AdjustmentMode;
  readonly direction: LedgerDirection;
  readonly amountPaise: number;
  readonly reason: string;
  readonly previousOutstandingPaise: number;
  readonly newOutstandingPaise: number;
  readonly idempotencyKey: string | null;
  readonly performedByUserId: string | null;
  readonly confirmedAt: Date;
  readonly createdAt: Date;
}

export interface FinancialAuditRecord {
  readonly id: string;
  readonly actorUserId: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly previousValueJson: Record<string, unknown> | null;
  readonly newValueJson: Record<string, unknown> | null;
  readonly reason: string | null;
  readonly createdAt: Date;
}

export interface AllocationHistoryRecord {
  readonly id: string;
  readonly studentId: string;
  readonly buildingId: string | null;
  readonly roomId: string | null;
  readonly bedId: string | null;
  readonly eventType: AllocationEventType;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly previousAllocationId: string | null;
  readonly notes: string | null;
  readonly idempotencyKey: string | null;
  readonly createdAt: Date;
}

export type SafeAccommodationDeleteResult =
  | { readonly deleted: true; readonly auditRecorded?: boolean }
  | {
      readonly deleted: false;
      readonly code: string;
      readonly message: string;
      readonly statusCode: 404 | 409;
      readonly canArchive?: boolean;
    };

export interface SafeDeleteAuditContext {
  readonly actorUserId: string;
  readonly requestId?: string | null;
}

export interface CashPaymentRequestRecord {
  id: string;
  feeRecordId: string;
  studentId: string;
  amountPaise: number;
  currency: string;
  paymentDate: string;
  notes: string | null;
  status: string;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  resultingPaymentId: string | null;
  idempotencyKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HostelBillingStore extends NotificationStore, PaymentStore {
  listCashPaymentRequests?(
    studentId?: string
  ): Promise<CashPaymentRequestRecord[]>;
  findCashPaymentRequestById?(
    requestId: string
  ): Promise<CashPaymentRequestRecord | null>;
  findCashPaymentRequestByIdempotencyKey?(
    studentId: string,
    idempotencyKey: string
  ): Promise<CashPaymentRequestRecord | null>;
  createCashPaymentRequest?(input: {
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    paymentDate: string;
    notes: string | null;
    idempotencyKey: string | null;
    now: Date;
  }): Promise<CashPaymentRequestRecord>;
  updateCashPaymentRequestReview?(input: {
    requestId: string;
    status: 'APPROVED' | 'REJECTED';
    reviewedByUserId: string;
    rejectionReason: string | null;
    resultingPaymentId: string | null;
    now: Date;
  }): Promise<CashPaymentRequestRecord>;
  // Accommodations & Students
  listBuildings(): Promise<BuildingRecord[]>;
  countBuildings(): Promise<number>;
  findBuildingById(id: string): Promise<BuildingRecord | null>;
  createBuilding(input: {
    code: string;
    name: string;
    description: string | null;
    totalFloors?: number;
    addressNotes?: string | null;
  }): Promise<BuildingRecord>;
  updateBuilding?(
    id: string,
    patch: Partial<{
      code: string;
      name: string;
      description: string | null;
      totalFloors: number;
      addressNotes: string | null;
      isActive: boolean;
    }>
  ): Promise<BuildingRecord>;
  deleteBuildingById(id: string): Promise<void>;
  deleteBuildingSafe?(
    id: string,
    audit?: SafeDeleteAuditContext
  ): Promise<SafeAccommodationDeleteResult>;

  listRooms(): Promise<RoomRecord[]>;
  findRoomById(id: string): Promise<RoomRecord | null>;
  createRoom(input: {
    buildingId: string | null;
    blockName: string;
    roomNumber: string;
    floorLabel: string | null;
    capacity: number;
    roomType: string;
    pricingBasis?: PricingBasis;
    occupancyPolicy?: string;
    genderRestriction?: string | null;
    notes?: string | null;
  }): Promise<RoomRecord>;
  updateRoom?(
    id: string,
    patch: Partial<{
      buildingId: string | null;
      blockName: string;
      roomNumber: string;
      floorLabel: string | null;
      capacity: number;
      roomType: string;
      pricingBasis: PricingBasis;
      occupancyPolicy: string;
      genderRestriction: string | null;
      notes: string | null;
      status: 'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE';
    }>
  ): Promise<RoomRecord>;
  deleteRoomById?(id: string): Promise<void>;
  deleteRoomSafe?(
    id: string,
    audit?: SafeDeleteAuditContext
  ): Promise<SafeAccommodationDeleteResult>;
  hasActiveRoomAllocationsOrReservations?(roomId: string): Promise<{
    hasActiveAllocations: boolean;
    hasActiveReservations: boolean;
  }>;

  listBeds(): Promise<BedRecord[]>;
  listActiveBedReservations?(
    now?: Date
  ): Promise<
    Array<{ id: string; bedId: string; status: string; expiresAt: Date }>
  >;
  findBedById(id: string): Promise<BedRecord | null>;
  createBed(input: {
    roomId: string;
    bedCode: string;
    notes?: string | null;
  }): Promise<BedRecord>;
  updateBed?(
    id: string,
    patch: Partial<{
      bedCode: string;
      status: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
      notes: string | null;
    }>
  ): Promise<BedRecord>;
  deleteBedById?(id: string): Promise<void>;
  deleteBedSafe?(
    id: string,
    audit?: SafeDeleteAuditContext
  ): Promise<SafeAccommodationDeleteResult>;
  listAllocationEvents?(): Promise<AllocationHistoryRecord[]>;

  listStudents(): Promise<StudentSummaryRecord[]>;
  countActiveStudentAccounts(): Promise<number>;
  findStudentById(studentId: string): Promise<StudentSummaryRecord | null>;
  findStudentByUserId(userId: string): Promise<StudentSummaryRecord | null>;
  createStudentAccount(input: {
    fullName: string;
    email: string;
    phone: string | null;
    studentCode: string;
    temporaryPassword: string;
    checkInDate: string | null;
    activateAccount?: boolean;
  }): Promise<StudentSummaryRecord>;
  setStudentAccountStatus(input: {
    studentId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    now: Date;
  }): Promise<StudentSummaryRecord>;

  listAllocationsForStudent(
    studentId: string
  ): Promise<AllocationHistoryRecord[]>;
  findAllocationByIdempotencyKey(
    key: string
  ): Promise<AllocationHistoryRecord | null>;
  applyAllocationTransition(input: {
    studentId: string;
    eventType: AllocationEventType;
    effectiveFrom: string;
    newBuildingId: string | null;
    newRoomId: string | null;
    newBedId: string | null;
    previousAllocationId: string | null;
    previousBedId: string | null;
    notes: string | null;
    idempotencyKey: string | null;
    actorUserId: string;
  }): Promise<AllocationHistoryRecord>;
  allocateMultipleBedsForAdmission?(input: {
    studentId: string;
    buildingId: string | null;
    roomId: string;
    bedIds: readonly string[];
    effectiveFrom: string;
    notes: string | null;
    idempotencyKeyPrefix: string;
    actorUserId: string;
  }): Promise<AllocationHistoryRecord[]>;

  // Fee Plans, Pricing & Overrides
  listFeePlans(): Promise<FeePlanRecord[]>;
  findFeePlanById(id: string): Promise<FeePlanRecord | null>;
  createFeePlan(input: {
    name: string;
    description: string | null;
    billingCycle: BillingCycle;
    currency: string;
    defaultAmountPaise: number;
    defaultDiscountPaise: number;
    lateFeePaise: number;
    gracePeriodDays: number;
    actorUserId: string;
  }): Promise<FeePlanRecord>;

  listPricingRules(): Promise<PricingRuleRecord[]>;
  createPricingRule(input: {
    feePlanId: string | null;
    scope: PricingScope;
    buildingId: string | null;
    roomType: string | null;
    roomId: string | null;
    bedId: string | null;
    billingCycle: BillingCycle;
    amountPaise: number;
    currency: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    notes: string | null;
    actorUserId: string;
  }): Promise<PricingRuleRecord>;
  updatePricingRule?(
    id: string,
    patch: Partial<{
      amountPaise: number;
      effectiveFrom: string;
      effectiveTo: string | null;
      notes: string | null;
      isActive: boolean;
    }>
  ): Promise<PricingRuleRecord>;
  deletePricingRuleById?(id: string): Promise<void>;

  listAssignments(studentId?: string): Promise<FeeAssignmentRecord[]>;
  upsertStudentAssignment(input: {
    studentId: string;
    feePlanId: string | null;
    billingCycle: BillingCycle;
    standardAmountPaise: number;
    currency: string;
    effectiveFrom: string;
    actorUserId: string;
  }): Promise<FeeAssignmentRecord>;

  listOverrides(studentId?: string): Promise<FeeOverrideRecord[]>;
  findActiveOverride(
    studentId: string,
    onDate: string
  ): Promise<FeeOverrideRecord | null>;
  createFeeOverride(input: {
    studentId: string;
    assignmentId: string | null;
    originalStandardAmountPaise: number;
    adjustedAmountPaise: number;
    currency: string;
    reason: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    previousOverrideId: string | null;
    actorUserId: string;
  }): Promise<FeeOverrideRecord>;

  // Invoices, Line Items, Pro-Rata & Adjustments
  listInvoices(studentId?: string): Promise<InvoiceRecord[]>;
  findInvoiceById(id: string): Promise<InvoiceRecord | null>;
  findInvoiceByIdempotencyKey(key: string): Promise<InvoiceRecord | null>;
  findLatestInvoiceForPeriod(
    studentId: string,
    periodStart: string,
    periodEnd: string
  ): Promise<InvoiceRecord | null>;
  createInvoiceWithLineItems(input: {
    studentId: string;
    feePlanId: string | null;
    invoiceNumber: string;
    billingCycle: BillingCycle;
    periodStart: string;
    periodEnd: string;
    currency: string;
    billingPeriodLabel: string;
    subtotalPaise: number;
    discountPaise: number;
    lateFeePaise: number;
    creditPaise: number;
    amountDuePaise: number;
    dueDate: string;
    idempotencyKey: string | null;
    actorUserId: string;
    lines: Array<{
      kind: InvoiceLineKind;
      direction: LedgerDirection;
      description: string;
      quantityDays?: number | null;
      totalPeriodDays?: number | null;
      unitRatePaise?: number | null;
      amountPaise: number;
      metadataJson?: Record<string, unknown>;
    }>;
  }): Promise<InvoiceRecord>;
  listInvoiceLineItems(feeRecordId: string): Promise<InvoiceLineItemRecord[]>;

  listProRataCalculations(
    studentId?: string
  ): Promise<ProRataCalculationRecord[]>;
  findProRataById(id: string): Promise<ProRataCalculationRecord | null>;
  findProRataByIdempotencyKey(
    key: string
  ): Promise<ProRataCalculationRecord | null>;
  saveProRataCalculation(input: {
    studentId: string;
    allocationId: string | null;
    feeRecordId: string | null;
    breakdown: ProRataBreakdown;
    mode: AdjustmentMode;
    status: 'PREVIEWED' | 'POSTED';
    idempotencyKey: string;
    postedByUserId: string | null;
  }): Promise<ProRataCalculationRecord>;
  markProRataPosted(input: {
    id: string;
    feeRecordId: string;
    postedByUserId: string;
    now: Date;
  }): Promise<ProRataCalculationRecord>;

  listAdjustments(studentId?: string): Promise<BillingAdjustmentRecord[]>;
  findAdjustmentByIdempotencyKey(
    key: string
  ): Promise<BillingAdjustmentRecord | null>;
  findAdjustmentByProRataId(
    proRataId: string
  ): Promise<BillingAdjustmentRecord | null>;
  applyBillingAdjustment(input: {
    studentId: string;
    feeRecordId: string;
    proRataCalculationId: string | null;
    adjustmentType: AdjustmentType;
    mode: AdjustmentMode;
    direction: LedgerDirection;
    amountPaise: number;
    reason: string;
    lineKind: InvoiceLineKind;
    lineDescription: string;
    idempotencyKey: string | null;
    performedByUserId: string;
  }): Promise<BillingAdjustmentRecord>;

  listPayments(studentId?: string): Promise<CapturedPaymentRecord[]>;
  listPaymentAttempts(studentId?: string): Promise<PaymentAttemptRecord[]>;
  listRefunds(studentId?: string): Promise<PaymentRefundRecord[]>;
  listAuditLogs(limit?: number): Promise<FinancialAuditRecord[]>;
}

/**
 * Isolated per-hostel PostgreSQL repository using Drizzle ORM.
 */
export class DrizzleHostelBillingRepository implements HostelBillingStore {
  constructor(private readonly db: HostelDatabase) {}

  async listBuildings(): Promise<BuildingRecord[]> {
    return this.db.select().from(buildings).orderBy(buildings.code);
  }

  async countBuildings(): Promise<number> {
    const rows = await this.db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(buildings);
    return rows[0]?.cnt ?? 0;
  }

  async findBuildingById(id: string): Promise<BuildingRecord | null> {
    const rows = await this.db
      .select()
      .from(buildings)
      .where(eq(buildings.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async createBuilding(input: {
    code: string;
    name: string;
    description: string | null;
    totalFloors?: number;
    addressNotes?: string | null;
  }): Promise<BuildingRecord> {
    const rows = await this.db
      .insert(buildings)
      .values({
        code: input.code,
        name: input.name,
        description: input.description,
        totalFloors: input.totalFloors ?? 1,
        addressNotes: input.addressNotes ?? null,
      })
      .returning();
    return rows[0]!;
  }


  async updateBuilding(
    id: string,
    patch: Partial<{
      code: string;
      name: string;
      description: string | null;
      totalFloors: number;
      addressNotes: string | null;
      isActive: boolean;
    }>
  ): Promise<BuildingRecord> {
    const rows = await this.db
      .update(buildings)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(buildings.id, id))
      .returning();
    return rows[0]!;
  }


  async deleteBuildingById(id: string): Promise<void> {
    await this.db.delete(buildings).where(eq(buildings.id, id));
  }

  async deleteBuildingSafe(
    id: string,
    audit?: SafeDeleteAuditContext
  ): Promise<SafeAccommodationDeleteResult> {
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(id)) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Building not found.',
        statusCode: 404,
      };
    }

    const actorId =
      audit?.actorUserId && uuidRe.test(audit.actorUserId)
        ? audit.actorUserId
        : null;
    const reqId = audit?.requestId ?? null;

    const res = await this.db.execute(sql`
      WITH target AS (
        SELECT id, code, name, total_floors, is_active
        FROM buildings
        WHERE id = ${id}::uuid
        FOR UPDATE
      ),
      room_cnt AS (
        SELECT count(*)::int AS cnt FROM rooms WHERE building_id = ${id}::uuid
      ),
      alloc_cnt AS (
        SELECT count(*)::int AS cnt FROM student_bed_allocations WHERE building_id = ${id}::uuid
      ),
      rule_cnt AS (
        SELECT count(*)::int AS cnt FROM accommodation_pricing_rules WHERE building_id = ${id}::uuid
      ),
      deleted AS (
        DELETE FROM buildings b
        USING target t, room_cnt rc, alloc_cnt ac, rule_cnt ruc
        WHERE b.id = t.id
          AND rc.cnt = 0
          AND ac.cnt = 0
          AND ruc.cnt = 0
        RETURNING t.id, t.code, t.name, t.total_floors, t.is_active
      ),
      audit_log AS (
        INSERT INTO financial_audit_logs (
          actor_user_id,
          action,
          entity_type,
          entity_id,
          previous_value_json,
          request_id
        )
        SELECT
          ${actorId}::uuid,
          'BUILDING_DELETED',
          'buildings',
          d.id,
          jsonb_build_object(
            'code', d.code,
            'name', d.name,
            'totalFloors', d.total_floors,
            'isActive', d.is_active
          ),
          ${reqId}
        FROM deleted d
        WHERE ${Boolean(audit)}
        RETURNING id
      )
      SELECT
        (SELECT id::text FROM target LIMIT 1) AS target_id,
        (SELECT name FROM target LIMIT 1) AS target_name,
        (SELECT cnt FROM room_cnt) AS room_count,
        (SELECT cnt FROM alloc_cnt) AS alloc_count,
        (SELECT cnt FROM rule_cnt) AS rule_count,
        (SELECT count(*)::int FROM deleted) AS deleted_count,
        (SELECT count(*)::int FROM audit_log) AS audit_count
    `);

    const row = (res.rows?.[0] ?? {}) as {
      target_id?: string | null;
      target_name?: string | null;
      room_count?: number;
      alloc_count?: number;
      rule_count?: number;
      deleted_count?: number;
      audit_count?: number;
    };

    if (!row.target_id) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Building not found.',
        statusCode: 404,
      };
    }

    const name = row.target_name ?? 'Building';
    if ((row.room_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'BUILDING_HAS_ROOMS',
        message: `Cannot delete building ${name} because it still contains ${row.room_count} room(s). Delete or reassign those rooms first, or deactivate/archive the building instead.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.alloc_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'BUILDING_HAS_HISTORY',
        message: `Cannot permanently delete building ${name} because it has ${row.alloc_count} historical or active student allocation record(s). Deactivate/archive the building instead to preserve resident history.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.rule_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'BUILDING_HAS_PRICING_HISTORY',
        message: `Cannot permanently delete building ${name} because it has ${row.rule_count} pricing rule(s). Remove unused rules or deactivate/archive the building instead.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.deleted_count ?? 0) === 0) {
      return {
        deleted: false,
        code: 'CONCURRENT_MODIFICATION',
        message: `Building ${name} was modified concurrently. Refresh and try again.`,
        statusCode: 409,
      };
    }

    return {
      deleted: true,
      auditRecorded: (row.audit_count ?? 0) > 0,
    };
  }

  async listRooms(): Promise<RoomRecord[]> {
    return this.db
      .select()
      .from(rooms)
      .orderBy(rooms.blockName, rooms.roomNumber);
  }

  async findRoomById(id: string): Promise<RoomRecord | null> {
    const rows = await this.db
      .select()
      .from(rooms)
      .where(eq(rooms.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async createRoom(input: {
    buildingId: string | null;
    blockName: string;
    roomNumber: string;
    floorLabel: string | null;
    capacity: number;
    roomType: string;
    pricingBasis?: PricingBasis;
    occupancyPolicy?: string;
    genderRestriction?: string | null;
    notes?: string | null;
  }): Promise<RoomRecord> {
    const rows = await this.db
      .insert(rooms)
      .values({
        buildingId: input.buildingId,
        blockName: input.blockName,
        roomNumber: input.roomNumber,
        floorLabel: input.floorLabel,
        capacity: input.capacity,
        roomType: input.roomType,
        pricingBasis: input.pricingBasis ?? 'PER_BED',
        occupancyPolicy: input.occupancyPolicy ?? 'SINGLE_GENDER',
        genderRestriction: input.genderRestriction ?? null,
        notes: input.notes ?? null,
      })
      .returning();
    return rows[0]!;
  }


  async deleteRoomById(id: string): Promise<void> {
    await this.db.delete(rooms).where(eq(rooms.id, id));
  }

  async deleteRoomSafe(
    id: string,
    audit?: SafeDeleteAuditContext
  ): Promise<SafeAccommodationDeleteResult> {
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(id)) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Room not found.',
        statusCode: 404,
      };
    }

    const actorId =
      audit?.actorUserId && uuidRe.test(audit.actorUserId)
        ? audit.actorUserId
        : null;
    const reqId = audit?.requestId ?? null;

    const res = await this.db.execute(sql`
      WITH target AS (
        SELECT
          id,
          building_id,
          room_number,
          block_name,
          capacity,
          room_type,
          pricing_basis
        FROM rooms
        WHERE id = ${id}::uuid
        FOR UPDATE
      ),
      room_beds AS (
        SELECT id, status, assigned_student_id
        FROM beds
        WHERE room_id = ${id}::uuid
        FOR UPDATE
      ),
      active_res AS (
        SELECT count(*)::int AS cnt
        FROM bed_reservations br
        JOIN room_beds rb ON rb.id = br.bed_id
        WHERE br.status = 'ACTIVE' AND br.expires_at > now()
      ),
      alloc_cnt AS (
        SELECT count(*)::int AS cnt
        FROM student_bed_allocations sba
        WHERE sba.room_id = ${id}::uuid
           OR sba.bed_id IN (SELECT id FROM room_beds)
      ),
      adm_cnt AS (
        SELECT count(*)::int AS cnt
        FROM student_admissions sa
        WHERE sa.assigned_bed_id IN (SELECT id FROM room_beds)
      ),
      complaint_cnt AS (
        SELECT count(*)::int AS cnt
        FROM complaints c
        WHERE c.room_id = ${id}::uuid
      ),
      owned_rules AS (
        SELECT
          apr.id,
          apr.scope,
          apr.room_id,
          apr.bed_id,
          apr.billing_cycle,
          apr.amount_paise,
          apr.currency,
          apr.effective_from,
          apr.effective_to,
          apr.is_active,
          apr.notes
        FROM accommodation_pricing_rules apr
        WHERE (apr.scope = 'ROOM' AND apr.room_id = ${id}::uuid)
           OR (apr.scope = 'BED' AND apr.bed_id IN (SELECT id FROM room_beds))
        FOR UPDATE
      ),
      flags AS (
        SELECT
          EXISTS(SELECT 1 FROM target) AS found,
          EXISTS(
            SELECT 1 FROM room_beds
            WHERE status = 'OCCUPIED' OR assigned_student_id IS NOT NULL
          ) AS has_occupied,
          (
            EXISTS(SELECT 1 FROM room_beds WHERE status = 'RESERVED')
            OR (SELECT cnt FROM active_res) > 0
          ) AS has_reserved,
          (SELECT cnt FROM alloc_cnt) AS alloc_count,
          (SELECT cnt FROM adm_cnt) AS adm_count,
          (SELECT cnt FROM complaint_cnt) AS complaint_count,
          (SELECT count(*)::int FROM room_beds) AS bed_count
      ),
      deleted_rules AS (
        DELETE FROM accommodation_pricing_rules apr
        USING owned_rules owr, flags f
        WHERE apr.id = owr.id
          AND f.found
          AND NOT f.has_occupied
          AND NOT f.has_reserved
          AND f.alloc_count = 0
          AND f.adm_count = 0
          AND f.complaint_count = 0
        RETURNING
          owr.id,
          owr.scope,
          owr.room_id,
          owr.bed_id,
          owr.billing_cycle,
          owr.amount_paise,
          owr.currency,
          owr.effective_from,
          owr.effective_to,
          owr.is_active,
          owr.notes
      ),
      deleted_beds AS (
        DELETE FROM beds b
        USING flags f
        WHERE b.room_id = ${id}::uuid
          AND f.found
          AND NOT f.has_occupied
          AND NOT f.has_reserved
          AND f.alloc_count = 0
          AND f.adm_count = 0
          AND f.complaint_count = 0
          AND b.status <> 'OCCUPIED'
          AND b.status <> 'RESERVED'
          AND b.assigned_student_id IS NULL
        RETURNING b.id
      ),
      deleted_room AS (
        DELETE FROM rooms r
        USING target t, flags f
        WHERE r.id = t.id
          AND f.found
          AND NOT f.has_occupied
          AND NOT f.has_reserved
          AND f.alloc_count = 0
          AND f.adm_count = 0
          AND f.complaint_count = 0
          AND (SELECT count(*)::int FROM deleted_beds) = f.bed_count
        RETURNING
          t.id,
          t.building_id,
          t.room_number,
          t.block_name,
          t.capacity,
          t.room_type,
          t.pricing_basis
      ),
      audit_log AS (
        INSERT INTO financial_audit_logs (
          actor_user_id,
          action,
          entity_type,
          entity_id,
          previous_value_json,
          request_id
        )
        SELECT
          ${actorId}::uuid,
          'ROOM_DELETED',
          'rooms',
          dr.id,
          jsonb_build_object(
            'buildingId', dr.building_id,
            'roomNumber', dr.room_number,
            'blockName', dr.block_name,
            'capacity', dr.capacity,
            'roomType', dr.room_type,
            'pricingBasis', dr.pricing_basis,
            'removedPricingRulesCount', (SELECT count(*)::int FROM deleted_rules),
            'removedPricingRules', COALESCE(
              (
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', r.id,
                    'scope', r.scope,
                    'roomId', r.room_id,
                    'bedId', r.bed_id,
                    'billingCycle', r.billing_cycle,
                    'amountPaise', r.amount_paise,
                    'currency', r.currency,
                    'effectiveFrom', r.effective_from,
                    'effectiveTo', r.effective_to,
                    'isActive', r.is_active,
                    'notes', r.notes
                  )
                )
                FROM deleted_rules r
              ),
              '[]'::jsonb
            )
          ),
          ${reqId}
        FROM deleted_room dr
        WHERE ${Boolean(audit)}
        RETURNING id
      )
      SELECT
        (SELECT id::text FROM target LIMIT 1) AS target_id,
        (SELECT room_number FROM target LIMIT 1) AS room_number,
        (SELECT has_occupied FROM flags) AS has_occupied,
        (SELECT has_reserved FROM flags) AS has_reserved,
        (SELECT alloc_count FROM flags) AS alloc_count,
        (SELECT adm_count FROM flags) AS adm_count,
        (SELECT complaint_count FROM flags) AS complaint_count,
        (SELECT count(*)::int FROM deleted_room) AS deleted_count,
        (SELECT count(*)::int FROM audit_log) AS audit_count
    `);

    const row = (res.rows?.[0] ?? {}) as {
      target_id?: string | null;
      room_number?: string | null;
      has_occupied?: boolean;
      has_reserved?: boolean;
      alloc_count?: number;
      adm_count?: number;
      complaint_count?: number;
      deleted_count?: number;
      audit_count?: number;
    };

    if (!row.target_id) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Room not found.',
        statusCode: 404,
      };
    }

    const roomNumber = row.room_number ?? '';
    if (row.has_occupied) {
      return {
        deleted: false,
        code: 'ROOM_OCCUPIED',
        message: `Cannot delete room ${roomNumber} because one or more beds are currently occupied. Process checkout or transfer residents first.`,
        statusCode: 409,
      };
    }
    if (row.has_reserved) {
      return {
        deleted: false,
        code: 'ROOM_HAS_ACTIVE_RESERVATION',
        message: `Cannot delete room ${roomNumber} because a bed has an active reservation or hold. Release or expire the reservation first.`,
        statusCode: 409,
      };
    }
    if ((row.alloc_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'ROOM_HAS_ALLOCATION_HISTORY',
        message: `Cannot permanently delete room ${roomNumber} because it has historical student allocation records. Set room status to INACTIVE (archive) instead to preserve resident and billing history.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.adm_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'ROOM_HAS_ADMISSION_HISTORY',
        message: `Cannot permanently delete room ${roomNumber} because its beds are referenced by admission records. Set room status to INACTIVE instead.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.complaint_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'ROOM_HAS_COMPLAINTS_HISTORY',
        message: `Cannot permanently delete room ${roomNumber} because it has historical maintenance or complaint records. Set room status to INACTIVE instead.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.deleted_count ?? 0) === 0) {
      return {
        deleted: false,
        code: 'CONCURRENT_MODIFICATION',
        message: `Room ${roomNumber} beds were modified concurrently. Refresh and try again.`,
        statusCode: 409,
      };
    }

    return {
      deleted: true,
      auditRecorded: (row.audit_count ?? 0) > 0,
    };
  }

  async hasActiveRoomAllocationsOrReservations(roomId: string): Promise<{
    hasActiveAllocations: boolean;
    hasActiveReservations: boolean;
  }> {
    const roomBeds = await this.db
      .select()
      .from(beds)
      .where(eq(beds.roomId, roomId));

    const hasActiveAllocations = roomBeds.some(
      (b) => b.status === 'OCCUPIED' || b.assignedStudentId !== null
    );
    let hasActiveReservations = roomBeds.some((b) => b.status === 'RESERVED');

    if (!hasActiveReservations && roomBeds.length > 0) {
      const now = new Date();
      const bedIds = roomBeds.map((b) => b.id);
      const activeRes = await this.db
        .select({ id: bedReservations.id, expiresAt: bedReservations.expiresAt })
        .from(bedReservations)
        .where(
          and(
            inArray(bedReservations.bedId, bedIds),
            eq(bedReservations.status, 'ACTIVE')
          )
        );
      hasActiveReservations = activeRes.some((r) => r.expiresAt > now);
    }

    return { hasActiveAllocations, hasActiveReservations };
  }

  async updateRoom(
    id: string,
    patch: Partial<{
      buildingId: string | null;
      blockName: string;
      roomNumber: string;
      floorLabel: string | null;
      capacity: number;
      roomType: string;
      pricingBasis: PricingBasis;
      occupancyPolicy: string;
      genderRestriction: string | null;
      notes: string | null;
      status: 'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE';
    }>
  ): Promise<RoomRecord> {
    const rows = await this.db
      .update(rooms)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(rooms.id, id))
      .returning();
    return rows[0]!;
  }


  async listBeds(): Promise<BedRecord[]> {
    return this.db.select().from(beds).orderBy(beds.bedCode);
  }

  async listActiveBedReservations(
    now = new Date()
  ): Promise<
    Array<{ id: string; bedId: string; status: string; expiresAt: Date }>
  > {
    return this.db
      .select({
        id: bedReservations.id,
        bedId: bedReservations.bedId,
        status: bedReservations.status,
        expiresAt: bedReservations.expiresAt,
      })
      .from(bedReservations)
      .where(
        and(
          eq(bedReservations.status, 'ACTIVE'),
          gt(bedReservations.expiresAt, now)
        )
      );
  }

  async findBedById(id: string): Promise<BedRecord | null> {
    const rows = await this.db
      .select()
      .from(beds)
      .where(eq(beds.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async createBed(input: {
    roomId: string;
    bedCode: string;
    notes?: string | null;
  }): Promise<BedRecord> {
    const rows = await this.db
      .insert(beds)
      .values({
        roomId: input.roomId,
        bedCode: input.bedCode,
        notes: input.notes ?? null,
      })
      .returning();
    return rows[0]!;
  }


  async deleteBedById(id: string): Promise<void> {
    await this.db.delete(beds).where(eq(beds.id, id));
  }

  async deleteBedSafe(
    id: string,
    audit?: SafeDeleteAuditContext
  ): Promise<SafeAccommodationDeleteResult> {
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(id)) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Bed not found.',
        statusCode: 404,
      };
    }

    const actorId =
      audit?.actorUserId && uuidRe.test(audit.actorUserId)
        ? audit.actorUserId
        : null;
    const reqId = audit?.requestId ?? null;

    const res = await this.db.execute(sql`
      WITH target AS (
        SELECT id, room_id, bed_code, status, assigned_student_id
        FROM beds
        WHERE id = ${id}::uuid
        FOR UPDATE
      ),
      active_res AS (
        SELECT count(*)::int AS cnt
        FROM bed_reservations br
        WHERE br.bed_id = ${id}::uuid
          AND br.status = 'ACTIVE'
          AND br.expires_at > now()
      ),
      alloc_cnt AS (
        SELECT count(*)::int AS cnt
        FROM student_bed_allocations sba
        WHERE sba.bed_id = ${id}::uuid
      ),
      adm_cnt AS (
        SELECT count(*)::int AS cnt
        FROM student_admissions sa
        WHERE sa.assigned_bed_id = ${id}::uuid
      ),
      owned_rules AS (
        SELECT
          apr.id,
          apr.scope,
          apr.room_id,
          apr.bed_id,
          apr.billing_cycle,
          apr.amount_paise,
          apr.currency,
          apr.effective_from,
          apr.effective_to,
          apr.is_active,
          apr.notes
        FROM accommodation_pricing_rules apr
        WHERE apr.scope = 'BED' AND apr.bed_id = ${id}::uuid
        FOR UPDATE
      ),
      flags AS (
        SELECT
          EXISTS(SELECT 1 FROM target) AS found,
          EXISTS(
            SELECT 1 FROM target
            WHERE status = 'OCCUPIED' OR assigned_student_id IS NOT NULL
          ) AS is_occupied,
          (
            EXISTS(SELECT 1 FROM target WHERE status = 'RESERVED')
            OR (SELECT cnt FROM active_res) > 0
          ) AS is_reserved,
          (SELECT cnt FROM alloc_cnt) AS alloc_count,
          (SELECT cnt FROM adm_cnt) AS adm_count
      ),
      deleted_rules AS (
        DELETE FROM accommodation_pricing_rules apr
        USING owned_rules owr, flags f
        WHERE apr.id = owr.id
          AND f.found
          AND NOT f.is_occupied
          AND NOT f.is_reserved
          AND f.alloc_count = 0
          AND f.adm_count = 0
        RETURNING
          owr.id,
          owr.scope,
          owr.room_id,
          owr.bed_id,
          owr.billing_cycle,
          owr.amount_paise,
          owr.currency,
          owr.effective_from,
          owr.effective_to,
          owr.is_active,
          owr.notes
      ),
      deleted_bed AS (
        DELETE FROM beds b
        USING target t, flags f
        WHERE b.id = t.id
          AND f.found
          AND NOT f.is_occupied
          AND NOT f.is_reserved
          AND f.alloc_count = 0
          AND f.adm_count = 0
          AND b.status <> 'OCCUPIED'
          AND b.status <> 'RESERVED'
          AND b.assigned_student_id IS NULL
        RETURNING t.id, t.room_id, t.bed_code, t.status
      ),
      audit_log AS (
        INSERT INTO financial_audit_logs (
          actor_user_id,
          action,
          entity_type,
          entity_id,
          previous_value_json,
          request_id
        )
        SELECT
          ${actorId}::uuid,
          'BED_DELETED',
          'beds',
          db.id,
          jsonb_build_object(
            'roomId', db.room_id,
            'bedCode', db.bed_code,
            'status', db.status,
            'removedPricingRulesCount', (SELECT count(*)::int FROM deleted_rules),
            'removedPricingRules', COALESCE(
              (
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', r.id,
                    'scope', r.scope,
                    'roomId', r.room_id,
                    'bedId', r.bed_id,
                    'billingCycle', r.billing_cycle,
                    'amountPaise', r.amount_paise,
                    'currency', r.currency,
                    'effectiveFrom', r.effective_from,
                    'effectiveTo', r.effective_to,
                    'isActive', r.is_active,
                    'notes', r.notes
                  )
                )
                FROM deleted_rules r
              ),
              '[]'::jsonb
            )
          ),
          ${reqId}
        FROM deleted_bed db
        WHERE ${Boolean(audit)}
        RETURNING id
      )
      SELECT
        (SELECT id::text FROM target LIMIT 1) AS target_id,
        (SELECT bed_code FROM target LIMIT 1) AS bed_code,
        (SELECT is_occupied FROM flags) AS is_occupied,
        (SELECT is_reserved FROM flags) AS is_reserved,
        (SELECT alloc_count FROM flags) AS alloc_count,
        (SELECT adm_count FROM flags) AS adm_count,
        (SELECT count(*)::int FROM deleted_bed) AS deleted_count,
        (SELECT count(*)::int FROM audit_log) AS audit_count
    `);

    const row = (res.rows?.[0] ?? {}) as {
      target_id?: string | null;
      bed_code?: string | null;
      is_occupied?: boolean;
      is_reserved?: boolean;
      alloc_count?: number;
      adm_count?: number;
      deleted_count?: number;
      audit_count?: number;
    };

    if (!row.target_id) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Bed not found.',
        statusCode: 404,
      };
    }

    const bedCode = row.bed_code ?? '';
    if (row.is_occupied) {
      return {
        deleted: false,
        code: 'BED_OCCUPIED',
        message: `Cannot delete bed ${bedCode} because it is currently assigned to a student. Process checkout or bed transfer first.`,
        statusCode: 409,
      };
    }
    if (row.is_reserved) {
      return {
        deleted: false,
        code: 'BED_RESERVED',
        message: `Cannot delete bed ${bedCode} because it has an active reservation or hold. Release or expire the reservation first.`,
        statusCode: 409,
      };
    }
    if ((row.alloc_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'BED_HAS_ALLOCATION_HISTORY',
        message: `Cannot permanently delete bed ${bedCode} because it has historical student allocation records. Set bed status to MAINTENANCE instead to preserve resident history.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.adm_count ?? 0) > 0) {
      return {
        deleted: false,
        code: 'BED_HAS_ADMISSION_HISTORY',
        message: `Cannot permanently delete bed ${bedCode} because it is referenced by student admission records. Set bed status to MAINTENANCE instead.`,
        statusCode: 409,
        canArchive: true,
      };
    }
    if ((row.deleted_count ?? 0) === 0) {
      return {
        deleted: false,
        code: 'CONCURRENT_MODIFICATION',
        message: `Bed ${bedCode} was modified concurrently (occupied or reserved). Refresh and try again.`,
        statusCode: 409,
      };
    }

    return {
      deleted: true,
      auditRecorded: (row.audit_count ?? 0) > 0,
    };
  }

  async updateBed(
    id: string,
    patch: Partial<{
      bedCode: string;
      status: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
      notes: string | null;
    }>
  ): Promise<BedRecord> {
    const rows = await this.db
      .update(beds)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(beds.id, id))
      .returning();
    return rows[0]!;
  }


  private async hydrateStudent(
    profile: typeof studentProfiles.$inferSelect,
    user: typeof hostelUsers.$inferSelect
  ): Promise<StudentSummaryRecord> {
    const allocRows = await this.db
      .select()
      .from(studentBedAllocations)
      .where(
        and(
          eq(studentBedAllocations.studentId, profile.id),
          isNull(studentBedAllocations.effectiveTo)
        )
      )
      .orderBy(desc(studentBedAllocations.createdAt))
      .limit(1);

    const activeAlloc = allocRows[0];
    let currentAllocation: StudentSummaryRecord['currentAllocation'] = null;
    if (activeAlloc && activeAlloc.eventType !== 'CHECKOUT') {
      const [bld, rm, bd] = await Promise.all([
        activeAlloc.buildingId
          ? this.findBuildingById(activeAlloc.buildingId)
          : Promise.resolve(null),
        activeAlloc.roomId
          ? this.findRoomById(activeAlloc.roomId)
          : Promise.resolve(null),
        activeAlloc.bedId
          ? this.findBedById(activeAlloc.bedId)
          : Promise.resolve(null),
      ]);
      currentAllocation = {
        allocationId: activeAlloc.id,
        buildingId: activeAlloc.buildingId,
        buildingName: bld?.name ?? rm?.blockName ?? null,
        roomId: activeAlloc.roomId,
        roomNumber: rm?.roomNumber ?? null,
        roomType: rm?.roomType ?? null,
        bedId: activeAlloc.bedId,
        bedCode: bd?.bedCode ?? null,
        effectiveFrom: activeAlloc.effectiveFrom,
      };
    }

    return {
      studentId: profile.id,
      userId: user.id,
      studentCode: profile.studentCode,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      residencyStatus: profile.residencyStatus,
      accountStatus: user.status,
      checkInDate: profile.checkInDate,
      checkOutDate: profile.checkOutDate,
      currentAllocation,
    };
  }

  async listStudents(): Promise<StudentSummaryRecord[]> {
    const rows = await this.db
      .select()
      .from(studentProfiles)
      .innerJoin(hostelUsers, eq(studentProfiles.userId, hostelUsers.id))
      .orderBy(studentProfiles.studentCode);

    return Promise.all(
      rows.map((r) => this.hydrateStudent(r.student_profiles, r.hostel_users))
    );
  }

  async countActiveStudentAccounts(): Promise<number> {
    const rows = await this.db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(hostelUsers)
      .where(
        and(eq(hostelUsers.role, 'STUDENT'), eq(hostelUsers.status, 'ACTIVE'))
      );
    return rows[0]?.cnt ?? 0;
  }

  async findStudentById(
    studentId: string
  ): Promise<StudentSummaryRecord | null> {
    const rows = await this.db
      .select()
      .from(studentProfiles)
      .innerJoin(hostelUsers, eq(studentProfiles.userId, hostelUsers.id))
      .where(eq(studentProfiles.id, studentId))
      .limit(1);
    const row = rows[0];
    return row
      ? this.hydrateStudent(row.student_profiles, row.hostel_users)
      : null;
  }

  async findStudentByUserId(
    userId: string
  ): Promise<StudentSummaryRecord | null> {
    const rows = await this.db
      .select()
      .from(studentProfiles)
      .innerJoin(hostelUsers, eq(studentProfiles.userId, hostelUsers.id))
      .where(eq(hostelUsers.id, userId))
      .limit(1);
    const row = rows[0];
    return row
      ? this.hydrateStudent(row.student_profiles, row.hostel_users)
      : null;
  }

  async createStudentAccount(input: {
    fullName: string;
    email: string;
    phone: string | null;
    studentCode: string;
    temporaryPassword: string;
    checkInDate: string | null;
    activateAccount?: boolean;
  }): Promise<StudentSummaryRecord> {
    const passwordHash = await hashPassword(input.temporaryPassword);
    const isActivated = input.activateAccount !== false;
    const [user] = await this.db
      .insert(hostelUsers)
      .values({
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        role: 'STUDENT',
        passwordHash,
        passwordAlgo: 'v2_pbkdf2_sha512',
        mustResetPassword: true,
        status: isActivated ? 'ACTIVE' : 'INVITED',
      })
      .returning();

    const [profile] = await this.db
      .insert(studentProfiles)
      .values({
        userId: user!.id,
        expectedRole: 'STUDENT',
        studentCode: input.studentCode,
        residencyStatus: input.checkInDate ? 'ACTIVE' : 'APPLICANT',
        checkInDate: input.checkInDate,
      })
      .returning();

    return this.hydrateStudent(profile!, user!);
  }

  async setStudentAccountStatus(input: {
    studentId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    now: Date;
  }): Promise<StudentSummaryRecord> {
    const rows = await this.db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.id, input.studentId))
      .limit(1);
    const profile = rows[0];
    if (!profile) {
      throw new Error('Student profile not found.');
    }
    const [updatedUser] = await this.db
      .update(hostelUsers)
      .set({ status: input.status, updatedAt: input.now })
      .where(eq(hostelUsers.id, profile.userId))
      .returning();
    return this.hydrateStudent(profile, updatedUser!);
  }

  async listAllocationsForStudent(
    studentId: string
  ): Promise<AllocationHistoryRecord[]> {
    return this.db
      .select()
      .from(studentBedAllocations)
      .where(eq(studentBedAllocations.studentId, studentId))
      .orderBy(desc(studentBedAllocations.createdAt));
  }

  async findAllocationByIdempotencyKey(
    key: string
  ): Promise<AllocationHistoryRecord | null> {
    const rows = await this.db
      .select()
      .from(studentBedAllocations)
      .where(eq(studentBedAllocations.idempotencyKey, key))
      .limit(1);
    return rows[0] ?? null;
  }

  async applyAllocationTransition(input: {
    studentId: string;
    eventType: AllocationEventType;
    effectiveFrom: string;
    newBuildingId: string | null;
    newRoomId: string | null;
    newBedId: string | null;
    previousAllocationId: string | null;
    previousBedId: string | null;
    notes: string | null;
    idempotencyKey: string | null;
    actorUserId: string;
  }): Promise<AllocationHistoryRecord> {
    const now = new Date();
    if (input.eventType === 'CHECKOUT') {
      await this.db
        .update(studentBedAllocations)
        .set({ effectiveTo: input.effectiveFrom })
        .where(
          and(
            eq(studentBedAllocations.studentId, input.studentId),
            isNull(studentBedAllocations.effectiveTo)
          )
        );
      await this.db
        .update(beds)
        .set({ assignedStudentId: null, status: 'VACANT', updatedAt: now })
        .where(
          and(
            eq(beds.assignedStudentId, input.studentId),
            eq(beds.status, 'OCCUPIED')
          )
        );
    } else {
      if (input.previousAllocationId) {
        await this.db
          .update(studentBedAllocations)
          .set({ effectiveTo: input.effectiveFrom })
          .where(eq(studentBedAllocations.id, input.previousAllocationId));
      }

      if (input.previousBedId) {
        await this.db
          .update(beds)
          .set({ assignedStudentId: null, status: 'VACANT', updatedAt: now })
          .where(
            and(
              eq(beds.id, input.previousBedId),
              eq(beds.assignedStudentId, input.studentId)
            )
          );
      }
    }

    if (input.eventType !== 'CHECKOUT' && input.newBedId) {
      const claimed = await this.db
        .update(beds)
        .set({
          assignedStudentId: input.studentId,
          status: 'OCCUPIED',
          updatedAt: now,
        })
        .where(
          and(
            eq(beds.id, input.newBedId),
            ne(beds.status, 'OCCUPIED'),
            ne(beds.status, 'MAINTENANCE')
          )
        )
        .returning();
      if (claimed.length === 0) {
        throw new AppError(
          'BED_ALREADY_OCCUPIED',
          'Selected bed is no longer available.',
          409
        );
      }
    }

    await this.db
      .update(studentProfiles)
      .set(
        input.eventType === 'CHECKOUT'
          ? {
              residencyStatus: 'CHECKED_OUT',
              checkOutDate: input.effectiveFrom,
              updatedAt: now,
            }
          : {
              residencyStatus: 'ACTIVE',
              ...(input.eventType === 'ADMISSION'
                ? { checkInDate: input.effectiveFrom }
                : {}),
              updatedAt: now,
            }
      )
      .where(eq(studentProfiles.id, input.studentId));

    const [created] = await this.db
      .insert(studentBedAllocations)
      .values({
        studentId: input.studentId,
        buildingId: input.newBuildingId,
        roomId: input.newRoomId,
        bedId: input.newBedId,
        eventType: input.eventType,
        effectiveFrom: input.effectiveFrom,
        previousAllocationId: input.previousAllocationId,
        notes: input.notes,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
      })
      .returning();

    return created!;
  }

  async listFeePlans(): Promise<FeePlanRecord[]> {
    return this.db.select().from(feePlans).orderBy(desc(feePlans.createdAt));
  }

  async findFeePlanById(id: string): Promise<FeePlanRecord | null> {
    const rows = await this.db
      .select()
      .from(feePlans)
      .where(eq(feePlans.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async createFeePlan(input: {
    name: string;
    description: string | null;
    billingCycle: BillingCycle;
    currency: string;
    defaultAmountPaise: number;
    defaultDiscountPaise: number;
    lateFeePaise: number;
    gracePeriodDays: number;
    actorUserId: string;
  }): Promise<FeePlanRecord> {
    const [row] = await this.db
      .insert(feePlans)
      .values({
        name: input.name,
        description: input.description,
        billingCycle: input.billingCycle,
        currency: input.currency,
        defaultAmountPaise: input.defaultAmountPaise,
        defaultDiscountPaise: input.defaultDiscountPaise,
        lateFeePaise: input.lateFeePaise,
        gracePeriodDays: input.gracePeriodDays,
        createdByUserId: input.actorUserId,
      })
      .returning();
    return row!;
  }

  async listPricingRules(): Promise<PricingRuleRecord[]> {
    return this.db
      .select()
      .from(accommodationPricingRules)
      .orderBy(desc(accommodationPricingRules.effectiveFrom));
  }

  async createPricingRule(input: {
    feePlanId: string | null;
    scope: PricingScope;
    buildingId: string | null;
    roomType: string | null;
    roomId: string | null;
    bedId: string | null;
    billingCycle: BillingCycle;
    amountPaise: number;
    currency: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    notes: string | null;
    actorUserId: string;
  }): Promise<PricingRuleRecord> {
    const [row] = await this.db
      .insert(accommodationPricingRules)
      .values({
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
        createdByUserId: input.actorUserId,
      })
      .returning();
    return row!;
  }

  async updatePricingRule(
    id: string,
    patch: Partial<{
      amountPaise: number;
      effectiveFrom: string;
      effectiveTo: string | null;
      notes: string | null;
      isActive: boolean;
    }>
  ): Promise<PricingRuleRecord> {
    const rows = await this.db
      .update(accommodationPricingRules)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(accommodationPricingRules.id, id))
      .returning();
    return rows[0]!;
  }

  async deletePricingRuleById(id: string): Promise<void> {
    await this.db
      .delete(accommodationPricingRules)
      .where(eq(accommodationPricingRules.id, id));
  }

  async listAssignments(studentId?: string): Promise<FeeAssignmentRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.studentId, studentId))
        .orderBy(desc(studentFeeAssignments.createdAt));
    }
    return this.db
      .select()
      .from(studentFeeAssignments)
      .orderBy(desc(studentFeeAssignments.createdAt));
  }

  async allocateMultipleBedsForAdmission(input: {
    studentId: string;
    buildingId: string | null;
    roomId: string;
    bedIds: readonly string[];
    effectiveFrom: string;
    notes: string | null;
    idempotencyKeyPrefix: string;
    actorUserId: string;
  }): Promise<AllocationHistoryRecord[]> {
    const uniqueBedIds = Array.from(new Set(input.bedIds));
    if (uniqueBedIds.length === 0) {
      throw new AppError('INVALID_INPUT', 'At least one bed must be selected.', 400);
    }
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      !uuidRe.test(input.studentId) ||
      !uuidRe.test(input.roomId) ||
      uniqueBedIds.some((id) => !uuidRe.test(id))
    ) {
      throw new AppError('INVALID_INPUT', 'Invalid bed or student identifier.', 400);
    }

    const nowIso = new Date().toISOString();
    const actorId = uuidRe.test(input.actorUserId) ? input.actorUserId : null;
    const bldId =
      input.buildingId && uuidRe.test(input.buildingId) ? input.buildingId : null;
    const bedArrayLiteral = `{${uniqueBedIds.join(',')}}`;

    const res = await this.db.execute(sql`
      WITH requested AS (
        SELECT unnest(${bedArrayLiteral}::uuid[]) AS bed_id
      ),
      locked_beds AS (
        SELECT b.id, b.room_id, b.status, b.assigned_student_id
        FROM beds b
        JOIN requested r ON r.bed_id = b.id
        FOR UPDATE
      ),
      eligible AS (
        SELECT
          (SELECT count(*)::int FROM requested) AS req_count,
          (SELECT count(*)::int FROM locked_beds) AS found_count,
          (SELECT count(*)::int FROM locked_beds WHERE room_id = ${input.roomId}::uuid) AS same_room_count,
          EXISTS(
            SELECT 1 FROM locked_beds
            WHERE status = 'OCCUPIED'
               OR status = 'MAINTENANCE'
               OR (assigned_student_id IS NOT NULL AND assigned_student_id <> ${input.studentId}::uuid)
          ) AS has_unavailable
      ),
      claimed_beds AS (
        UPDATE beds b
        SET
          assigned_student_id = ${input.studentId}::uuid,
          status = 'OCCUPIED',
          updated_at = ${nowIso}::timestamptz
        FROM locked_beds lb, eligible e
        WHERE b.id = lb.id
          AND e.found_count = e.req_count
          AND e.same_room_count = e.req_count
          AND NOT e.has_unavailable
          AND b.status <> 'OCCUPIED'
          AND b.status <> 'MAINTENANCE'
          AND (b.assigned_student_id IS NULL OR b.assigned_student_id = ${input.studentId}::uuid)
        RETURNING b.id
      ),
      updated_student AS (
        UPDATE student_profiles sp
        SET
          residency_status = 'ACTIVE',
          check_in_date = COALESCE(sp.check_in_date, ${input.effectiveFrom}::date),
          updated_at = ${nowIso}::timestamptz
        FROM eligible e
        WHERE sp.id = ${input.studentId}::uuid
          AND (SELECT count(*)::int FROM claimed_beds) = e.req_count
        RETURNING sp.id
      ),
      inserted_allocs AS (
        INSERT INTO student_bed_allocations (
          student_id,
          building_id,
          room_id,
          bed_id,
          event_type,
          effective_from,
          effective_to,
          previous_allocation_id,
          notes,
          idempotency_key,
          created_by_user_id,
          created_at
        )
        SELECT
          ${input.studentId}::uuid,
          ${bldId}::uuid,
          ${input.roomId}::uuid,
          cb.id,
          'ADMISSION',
          ${input.effectiveFrom}::date,
          NULL,
          NULL,
          ${input.notes}::text,
          (${input.idempotencyKeyPrefix}::text || ':' || cb.id::text),
          ${actorId}::uuid,
          ${nowIso}::timestamptz
        FROM claimed_beds cb
        JOIN updated_student us ON TRUE
        WHERE (SELECT count(*)::int FROM claimed_beds) = (SELECT req_count FROM eligible)
        RETURNING
          id,
          student_id,
          building_id,
          room_id,
          bed_id,
          event_type,
          effective_from,
          effective_to,
          previous_allocation_id,
          notes,
          idempotency_key,
          created_at
      )
      SELECT
        (SELECT req_count FROM eligible) AS req_count,
        (SELECT found_count FROM eligible) AS found_count,
        (SELECT same_room_count FROM eligible) AS same_room_count,
        (SELECT has_unavailable FROM eligible) AS has_unavailable,
        (SELECT count(*)::int FROM claimed_beds) AS claimed_count,
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', ia.id,
                'studentId', ia.student_id,
                'buildingId', ia.building_id,
                'roomId', ia.room_id,
                'bedId', ia.bed_id,
                'eventType', ia.event_type,
                'effectiveFrom', ia.effective_from::text,
                'effectiveTo', ia.effective_to,
                'previousAllocationId', ia.previous_allocation_id,
                'notes', ia.notes,
                'idempotencyKey', ia.idempotency_key,
                'createdAt', ia.created_at
              )
            )
            FROM inserted_allocs ia
          ),
          '[]'::jsonb
        ) AS allocations_json
    `);

    const row = (res.rows?.[0] ?? {}) as {
      req_count?: number;
      found_count?: number;
      same_room_count?: number;
      has_unavailable?: boolean;
      claimed_count?: number;
      allocations_json?: Array<{
        id: string;
        studentId: string;
        buildingId: string | null;
        roomId: string | null;
        bedId: string | null;
        eventType: AllocationEventType;
        effectiveFrom: string;
        effectiveTo: string | null;
        previousAllocationId: string | null;
        notes: string | null;
        idempotencyKey: string | null;
        createdAt: string | Date;
      }>;
    };

    if ((row.found_count ?? 0) !== (row.req_count ?? uniqueBedIds.length)) {
      throw new AppError('NOT_FOUND', 'One or more selected beds were not found.', 404);
    }
    if ((row.same_room_count ?? 0) !== (row.req_count ?? uniqueBedIds.length)) {
      throw new AppError(
        'BED_ROOM_MISMATCH',
        'All selected beds must belong to the same room.',
        400
      );
    }
    if (
      row.has_unavailable ||
      (row.claimed_count ?? 0) !== (row.req_count ?? uniqueBedIds.length)
    ) {
      throw new AppError(
        'BED_ALREADY_OCCUPIED',
        'One or more selected beds are no longer available (occupied or under maintenance).',
        409
      );
    }

    return (row.allocations_json ?? []).map((a) => ({
      ...a,
      createdAt: new Date(a.createdAt),
    }));
  }

  async upsertStudentAssignment(input: {
    studentId: string;
    feePlanId: string | null;
    billingCycle: BillingCycle;
    standardAmountPaise: number;
    currency: string;
    effectiveFrom: string;
    actorUserId: string;
  }): Promise<FeeAssignmentRecord> {
    await this.db
      .update(studentFeeAssignments)
      .set({ isActive: false, updatedAt: new Date() })
      .where(
        and(
          eq(studentFeeAssignments.studentId, input.studentId),
          eq(studentFeeAssignments.isActive, true)
        )
      );

    const [row] = await this.db
      .insert(studentFeeAssignments)
      .values({
        studentId: input.studentId,
        feePlanId: input.feePlanId,
        billingCycle: input.billingCycle,
        standardAmountPaise: input.standardAmountPaise,
        currency: input.currency,
        effectiveFrom: input.effectiveFrom,
        assignedByUserId: input.actorUserId,
      })
      .returning();
    return row!;
  }

  async listOverrides(studentId?: string): Promise<FeeOverrideRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(studentFeeOverrides)
        .where(eq(studentFeeOverrides.studentId, studentId))
        .orderBy(desc(studentFeeOverrides.createdAt));
    }
    return this.db
      .select()
      .from(studentFeeOverrides)
      .orderBy(desc(studentFeeOverrides.createdAt));
  }

  async findActiveOverride(
    studentId: string,
    onDate: string
  ): Promise<FeeOverrideRecord | null> {
    const rows = await this.db
      .select()
      .from(studentFeeOverrides)
      .where(
        and(
          eq(studentFeeOverrides.studentId, studentId),
          eq(studentFeeOverrides.isActive, true),
          lte(studentFeeOverrides.effectiveFrom, onDate),
          or(
            isNull(studentFeeOverrides.effectiveTo),
            gte(studentFeeOverrides.effectiveTo, onDate)
          )
        )
      )
      .orderBy(desc(studentFeeOverrides.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async createFeeOverride(input: {
    studentId: string;
    assignmentId: string | null;
    originalStandardAmountPaise: number;
    adjustedAmountPaise: number;
    currency: string;
    reason: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    previousOverrideId: string | null;
    actorUserId: string;
  }): Promise<FeeOverrideRecord> {
    if (input.previousOverrideId) {
      await this.db
        .update(studentFeeOverrides)
        .set({ isActive: false, revokedAt: new Date() })
        .where(eq(studentFeeOverrides.id, input.previousOverrideId));
    }

    const [row] = await this.db
      .insert(studentFeeOverrides)
      .values({
        studentId: input.studentId,
        assignmentId: input.assignmentId,
        originalStandardAmountPaise: input.originalStandardAmountPaise,
        adjustedAmountPaise: input.adjustedAmountPaise,
        currency: input.currency,
        reason: input.reason,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        previousOverrideId: input.previousOverrideId,
        adjustedByUserId: input.actorUserId,
      })
      .returning();
    return row!;
  }

  async listInvoices(studentId?: string): Promise<InvoiceRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(studentFeeRecords)
        .where(eq(studentFeeRecords.studentId, studentId))
        .orderBy(desc(studentFeeRecords.createdAt));
    }
    return this.db
      .select()
      .from(studentFeeRecords)
      .orderBy(desc(studentFeeRecords.createdAt));
  }

  async findInvoiceById(id: string): Promise<InvoiceRecord | null> {
    const rows = await this.db
      .select()
      .from(studentFeeRecords)
      .where(eq(studentFeeRecords.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findInvoiceByIdempotencyKey(
    key: string
  ): Promise<InvoiceRecord | null> {
    const rows = await this.db
      .select()
      .from(studentFeeRecords)
      .where(eq(studentFeeRecords.idempotencyKey, key))
      .limit(1);
    return rows[0] ?? null;
  }

  async findLatestInvoiceForPeriod(
    studentId: string,
    periodStart: string,
    periodEnd: string
  ): Promise<InvoiceRecord | null> {
    const rows = await this.db
      .select()
      .from(studentFeeRecords)
      .where(
        and(
          eq(studentFeeRecords.studentId, studentId),
          eq(studentFeeRecords.periodStart, periodStart),
          eq(studentFeeRecords.periodEnd, periodEnd)
        )
      )
      .orderBy(desc(studentFeeRecords.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async createInvoiceWithLineItems(input: {
    studentId: string;
    feePlanId: string | null;
    invoiceNumber: string;
    billingCycle: BillingCycle;
    periodStart: string;
    periodEnd: string;
    currency: string;
    billingPeriodLabel: string;
    subtotalPaise: number;
    discountPaise: number;
    lateFeePaise: number;
    creditPaise: number;
    amountDuePaise: number;
    dueDate: string;
    idempotencyKey: string | null;
    actorUserId: string;
    lines: Array<{
      kind: InvoiceLineKind;
      direction: LedgerDirection;
      description: string;
      quantityDays?: number | null;
      totalPeriodDays?: number | null;
      unitRatePaise?: number | null;
      amountPaise: number;
      metadataJson?: Record<string, unknown>;
    }>;
  }): Promise<InvoiceRecord> {
    const [inv] = await this.db
      .insert(studentFeeRecords)
      .values({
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
        dueDate: input.dueDate,
        status: input.amountDuePaise === 0 ? 'PAID' : 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.actorUserId,
      })
      .returning();

    if (input.lines.length > 0) {
      await this.db.insert(invoiceLineItems).values(
        input.lines.map((line) => ({
          feeRecordId: inv!.id,
          kind: line.kind,
          direction: line.direction,
          description: line.description,
          quantityDays: line.quantityDays ?? null,
          totalPeriodDays: line.totalPeriodDays ?? null,
          unitRatePaise: line.unitRatePaise ?? null,
          amountPaise: line.amountPaise,
          metadataJson: line.metadataJson ?? null,
        }))
      );
    }

    return inv!;
  }

  async listInvoiceLineItems(
    feeRecordId: string
  ): Promise<InvoiceLineItemRecord[]> {
    return this.db
      .select()
      .from(invoiceLineItems)
      .where(eq(invoiceLineItems.feeRecordId, feeRecordId))
      .orderBy(invoiceLineItems.createdAt);
  }

  async listProRataCalculations(
    studentId?: string
  ): Promise<ProRataCalculationRecord[]> {
    const rows = studentId
      ? await this.db
          .select()
          .from(proRataCalculations)
          .where(eq(proRataCalculations.studentId, studentId))
          .orderBy(desc(proRataCalculations.createdAt))
      : await this.db
          .select()
          .from(proRataCalculations)
          .orderBy(desc(proRataCalculations.createdAt));

    return rows.map((r) => ({
      ...r,
      breakdownJson: r.breakdownJson as unknown as ProRataBreakdown,
    }));
  }

  async findProRataById(id: string): Promise<ProRataCalculationRecord | null> {
    const rows = await this.db
      .select()
      .from(proRataCalculations)
      .where(eq(proRataCalculations.id, id))
      .limit(1);
    const r = rows[0];
    return r
      ? { ...r, breakdownJson: r.breakdownJson as unknown as ProRataBreakdown }
      : null;
  }

  async findProRataByIdempotencyKey(
    key: string
  ): Promise<ProRataCalculationRecord | null> {
    const rows = await this.db
      .select()
      .from(proRataCalculations)
      .where(eq(proRataCalculations.idempotencyKey, key))
      .limit(1);
    const r = rows[0];
    return r
      ? { ...r, breakdownJson: r.breakdownJson as unknown as ProRataBreakdown }
      : null;
  }

  async saveProRataCalculation(input: {
    studentId: string;
    allocationId: string | null;
    feeRecordId: string | null;
    breakdown: ProRataBreakdown;
    mode: AdjustmentMode;
    status: 'PREVIEWED' | 'POSTED';
    idempotencyKey: string;
    postedByUserId: string | null;
  }): Promise<ProRataCalculationRecord> {
    const b = input.breakdown;
    const [row] = await this.db
      .insert(proRataCalculations)
      .values({
        studentId: input.studentId,
        allocationId: input.allocationId,
        feeRecordId: input.feeRecordId,
        eventType: b.eventType,
        billingCycle: b.billingCycle,
        periodStart: b.periodStart,
        periodEnd: b.periodEnd,
        effectiveDate: b.effectiveDate,
        previousAccommodationLabel: b.previousAccommodationLabel,
        previousRatePaise: b.previousRatePaise,
        newAccommodationLabel: b.newAccommodationLabel,
        newRatePaise: b.newRatePaise,
        daysInPeriod: b.daysInPeriod,
        previousDaysCharged: b.previousDaysCharged,
        newDaysCharged: b.newDaysCharged,
        previousChargePaise: b.previousChargePaise,
        newChargePaise: b.newChargePaise,
        netAdjustmentPaise: b.netAdjustmentPaise,
        dayCountConvention: b.dayCountConvention,
        mode: input.mode,
        status: input.status,
        breakdownJson: b as unknown as Record<string, unknown>,
        idempotencyKey: input.idempotencyKey,
        postedByUserId: input.postedByUserId,
        postedAt: input.status === 'POSTED' ? new Date() : null,
      })
      .returning();

    return {
      ...row!,
      breakdownJson: row!.breakdownJson as unknown as ProRataBreakdown,
    };
  }

  async markProRataPosted(input: {
    id: string;
    feeRecordId: string;
    postedByUserId: string;
    now: Date;
  }): Promise<ProRataCalculationRecord> {
    const [row] = await this.db
      .update(proRataCalculations)
      .set({
        feeRecordId: input.feeRecordId,
        status: 'POSTED',
        postedByUserId: input.postedByUserId,
        postedAt: input.now,
      })
      .where(eq(proRataCalculations.id, input.id))
      .returning();
    return {
      ...row!,
      breakdownJson: row!.breakdownJson as unknown as ProRataBreakdown,
    };
  }

  async listAdjustments(
    studentId?: string
  ): Promise<BillingAdjustmentRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(billingAdjustments)
        .where(eq(billingAdjustments.studentId, studentId))
        .orderBy(desc(billingAdjustments.createdAt));
    }
    return this.db
      .select()
      .from(billingAdjustments)
      .orderBy(desc(billingAdjustments.createdAt));
  }

  async findAdjustmentByIdempotencyKey(
    key: string
  ): Promise<BillingAdjustmentRecord | null> {
    const rows = await this.db
      .select()
      .from(billingAdjustments)
      .where(eq(billingAdjustments.idempotencyKey, key))
      .limit(1);
    return rows[0] ?? null;
  }

  async findAdjustmentByProRataId(
    proRataId: string
  ): Promise<BillingAdjustmentRecord | null> {
    const rows = await this.db
      .select()
      .from(billingAdjustments)
      .where(eq(billingAdjustments.proRataCalculationId, proRataId))
      .limit(1);
    return rows[0] ?? null;
  }

  async applyBillingAdjustment(input: {
    studentId: string;
    feeRecordId: string;
    proRataCalculationId: string | null;
    adjustmentType: AdjustmentType;
    mode: AdjustmentMode;
    direction: LedgerDirection;
    amountPaise: number;
    reason: string;
    lineKind: InvoiceLineKind;
    lineDescription: string;
    idempotencyKey: string | null;
    performedByUserId: string;
  }): Promise<BillingAdjustmentRecord> {
    const inv = await this.findInvoiceById(input.feeRecordId);
    const prevDue = inv?.amountDuePaise ?? 0;
    const prevPaid = inv?.amountPaidPaise ?? 0;
    const prevOutstanding = Math.max(0, prevDue - prevPaid);

    const nextDue =
      input.direction === 'DEBIT'
        ? prevDue + input.amountPaise
        : Math.max(0, prevDue - input.amountPaise);
    const nextOutstanding = Math.max(0, nextDue - prevPaid);
    const nextCredit =
      input.direction === 'CREDIT'
        ? (inv?.creditPaise ?? 0) + input.amountPaise
        : (inv?.creditPaise ?? 0);

    const nextStatus =
      prevPaid >= nextDue
        ? 'PAID'
        : prevPaid > 0
          ? 'PARTIAL'
          : inv?.status === 'OVERDUE'
            ? 'OVERDUE'
            : 'PENDING';

    await this.db
      .update(studentFeeRecords)
      .set({
        amountDuePaise: nextDue,
        creditPaise: nextCredit,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(studentFeeRecords.id, input.feeRecordId));

    await this.db.insert(invoiceLineItems).values({
      feeRecordId: input.feeRecordId,
      kind: input.lineKind,
      direction: input.direction,
      description: input.lineDescription,
      amountPaise: input.amountPaise,
    });

    const [adj] = await this.db
      .insert(billingAdjustments)
      .values({
        studentId: input.studentId,
        feeRecordId: input.feeRecordId,
        proRataCalculationId: input.proRataCalculationId,
        adjustmentType: input.adjustmentType,
        mode: input.mode,
        direction: input.direction,
        amountPaise: input.amountPaise,
        reason: input.reason,
        previousOutstandingPaise: prevOutstanding,
        newOutstandingPaise: nextOutstanding,
        idempotencyKey: input.idempotencyKey,
        performedByUserId: input.performedByUserId,
      })
      .returning();

    return adj!;
  }

  async listPayments(studentId?: string): Promise<CapturedPaymentRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(studentPayments)
        .where(eq(studentPayments.studentId, studentId))
        .orderBy(desc(studentPayments.createdAt));
    }
    return this.db
      .select()
      .from(studentPayments)
      .orderBy(desc(studentPayments.createdAt));
  }

  async listPaymentAttempts(
    studentId?: string
  ): Promise<PaymentAttemptRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(paymentAttempts)
        .where(eq(paymentAttempts.studentId, studentId))
        .orderBy(desc(paymentAttempts.createdAt));
    }
    return this.db
      .select()
      .from(paymentAttempts)
      .orderBy(desc(paymentAttempts.createdAt));
  }

  async listCashPaymentRequests(studentId?: string) {
    try {
      if (studentId) {
        return await this.db
          .select()
          .from(studentCashPaymentRequests)
          .where(eq(studentCashPaymentRequests.studentId, studentId))
          .orderBy(desc(studentCashPaymentRequests.createdAt));
      }
      return await this.db
        .select()
        .from(studentCashPaymentRequests)
        .orderBy(desc(studentCashPaymentRequests.createdAt));
    } catch (err) {
      let cur: unknown = err;
      for (let depth = 0; depth < 5 && cur && typeof cur === 'object'; depth += 1) {
        if ((cur as { code?: string }).code === '42P01') {
          return [];
        }
        cur = (cur as { cause?: unknown }).cause;
      }
      throw err;
    }
  }

  async findCashPaymentRequestById(requestId: string) {
    const rows = await this.db
      .select()
      .from(studentCashPaymentRequests)
      .where(eq(studentCashPaymentRequests.id, requestId))
      .limit(1);
    return rows[0] ?? null;
  }

  async findCashPaymentRequestByIdempotencyKey(
    studentId: string,
    idempotencyKey: string
  ) {
    const rows = await this.db
      .select()
      .from(studentCashPaymentRequests)
      .where(
        and(
          eq(studentCashPaymentRequests.studentId, studentId),
          eq(studentCashPaymentRequests.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async createCashPaymentRequest(input: {
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    paymentDate: string;
    notes: string | null;
    idempotencyKey: string | null;
    now: Date;
  }) {
    const rows = await this.db
      .insert(studentCashPaymentRequests)
      .values({
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentDate: input.paymentDate,
        notes: input.notes,
        status: 'PENDING_VERIFICATION',
        idempotencyKey: input.idempotencyKey,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();
    return rows[0]!;
  }

  async updateCashPaymentRequestReview(input: {
    requestId: string;
    status: 'APPROVED' | 'REJECTED';
    reviewedByUserId: string;
    rejectionReason: string | null;
    resultingPaymentId: string | null;
    now: Date;
  }) {
    const rows = await this.db
      .update(studentCashPaymentRequests)
      .set({
        status: input.status,
        reviewedByUserId: input.reviewedByUserId,
        reviewedAt: input.now,
        rejectionReason: input.rejectionReason,
        resultingPaymentId: input.resultingPaymentId,
        updatedAt: input.now,
      })
      .where(eq(studentCashPaymentRequests.id, input.requestId))
      .returning();
    return rows[0]!;
  }

  async listRefunds(studentId?: string): Promise<PaymentRefundRecord[]> {
    if (studentId) {
      return this.db
        .select()
        .from(paymentRefunds)
        .where(eq(paymentRefunds.studentId, studentId))
        .orderBy(desc(paymentRefunds.createdAt));
    }
    return this.db
      .select()
      .from(paymentRefunds)
      .orderBy(desc(paymentRefunds.createdAt));
  }

  async listAuditLogs(limit = 100): Promise<FinancialAuditRecord[]> {
    return this.db
      .select()
      .from(financialAuditLogs)
      .orderBy(desc(financialAuditLogs.createdAt))
      .limit(limit);
  }

  // NotificationStore implementation
  async listTemplates(): Promise<NotificationTemplateRecord[]> {
    return this.db.select().from(hostelNotificationTemplates);
  }

  async findTemplateByEvent(
    eventType: NotificationEventType
  ): Promise<NotificationTemplateRecord | null> {
    const rows = await this.db
      .select()
      .from(hostelNotificationTemplates)
      .where(eq(hostelNotificationTemplates.eventType, eventType))
      .limit(1);
    return rows[0] ?? null;
  }

  async upsertTemplate(input: {
    eventType: NotificationEventType;
    emailEnabled: boolean;
    inAppEnabled: boolean;
    smsEnabled: boolean;
    whatsappEnabled: boolean;
    subjectTemplate: string;
    bodyTemplate: string;
    isActive: boolean;
    updatedByUserId: string;
    now: Date;
  }): Promise<NotificationTemplateRecord> {
    const existing = await this.findTemplateByEvent(input.eventType);
    if (existing) {
      const [row] = await this.db
        .update(hostelNotificationTemplates)
        .set({
          emailEnabled: input.emailEnabled,
          inAppEnabled: input.inAppEnabled,
          smsEnabled: input.smsEnabled,
          whatsappEnabled: input.whatsappEnabled,
          subjectTemplate: input.subjectTemplate,
          bodyTemplate: input.bodyTemplate,
          isActive: input.isActive,
          updatedByUserId: input.updatedByUserId,
          updatedAt: input.now,
        })
        .where(eq(hostelNotificationTemplates.id, existing.id))
        .returning();
      return row!;
    }

    const [row] = await this.db
      .insert(hostelNotificationTemplates)
      .values({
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
      })
      .returning();
    return row!;
  }

  async findLogByIdempotencyKey(
    idempotencyKey: string
  ): Promise<NotificationLogRecord | null> {
    const rows = await this.db
      .select()
      .from(hostelNotificationLogs)
      .where(eq(hostelNotificationLogs.idempotencyKey, idempotencyKey))
      .limit(1);
    return rows[0] ?? null;
  }

  async insertLog(input: {
    studentId: string | null;
    eventType: NotificationEventType;
    channel: NotificationChannel;
    recipient: string;
    subject: string;
    bodyRendered: string;
    status: 'PENDING' | 'SENT' | 'SKIPPED' | 'FAILED';
    idempotencyKey: string;
    errorMessageSafe: string | null;
    sentAt: Date | null;
  }): Promise<NotificationLogRecord> {
    const [row] = await this.db
      .insert(hostelNotificationLogs)
      .values(input)
      .returning();
    return row!;
  }

  async listLogs(limit = 100): Promise<NotificationLogRecord[]> {
    return this.db
      .select()
      .from(hostelNotificationLogs)
      .orderBy(desc(hostelNotificationLogs.createdAt))
      .limit(limit);
  }

  // PaymentStore implementation
  async listGateways(): Promise<StoredPaymentGatewayRecord[]> {
    return this.db.select().from(hostelPaymentGateways);
  }

  async findGatewayByProviderMode(
    provider: PaymentGatewayProvider,
    mode: PaymentGatewayMode
  ): Promise<StoredPaymentGatewayRecord | null> {
    const rows = await this.db
      .select()
      .from(hostelPaymentGateways)
      .where(
        and(
          eq(hostelPaymentGateways.provider, provider),
          eq(hostelPaymentGateways.mode, mode)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async findActiveGatewayByProvider(
    provider: PaymentGatewayProvider
  ): Promise<StoredPaymentGatewayRecord | null> {
    const rows = await this.db
      .select()
      .from(hostelPaymentGateways)
      .where(
        and(
          eq(hostelPaymentGateways.provider, provider),
          eq(hostelPaymentGateways.isActive, true)
        )
      )
      .orderBy(desc(hostelPaymentGateways.updatedAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async upsertGateway(input: {
    provider: PaymentGatewayProvider;
    mode: PaymentGatewayMode;
    displayName: string;
    keyIdMasked: string;
    encryptedCredentialsEnvelope: string;
    keyVersion: string;
    hasWebhookSecret: boolean;
    isActive: boolean;
    configuredByUserId: string;
    now: Date;
  }): Promise<StoredPaymentGatewayRecord> {
    const existing = await this.findGatewayByProviderMode(
      input.provider,
      input.mode
    );
    if (existing) {
      const [row] = await this.db
        .update(hostelPaymentGateways)
        .set({
          displayName: input.displayName,
          keyIdMasked: input.keyIdMasked,
          encryptedCredentialsEnvelope: input.encryptedCredentialsEnvelope,
          keyVersion: input.keyVersion,
          hasWebhookSecret: input.hasWebhookSecret,
          isActive: input.isActive,
          configuredByUserId: input.configuredByUserId,
          updatedAt: input.now,
        })
        .where(eq(hostelPaymentGateways.id, existing.id))
        .returning();
      return row!;
    }

    const [row] = await this.db
      .insert(hostelPaymentGateways)
      .values({
        provider: input.provider,
        mode: input.mode,
        displayName: input.displayName,
        keyIdMasked: input.keyIdMasked,
        encryptedCredentialsEnvelope: input.encryptedCredentialsEnvelope,
        keyVersion: input.keyVersion,
        hasWebhookSecret: input.hasWebhookSecret,
        isActive: input.isActive,
        configuredByUserId: input.configuredByUserId,
        updatedAt: input.now,
      })
      .returning();
    return row!;
  }

  async findFeeRecordSummary(feeRecordId: string) {
    const rows = await this.db
      .select()
      .from(studentFeeRecords)
      .innerJoin(
        studentProfiles,
        eq(studentFeeRecords.studentId, studentProfiles.id)
      )
      .innerJoin(hostelUsers, eq(studentProfiles.userId, hostelUsers.id))
      .where(eq(studentFeeRecords.id, feeRecordId))
      .limit(1);
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.student_fee_records.id,
      studentId: r.student_fee_records.studentId,
      invoiceNumber: r.student_fee_records.invoiceNumber,
      billingPeriodLabel: r.student_fee_records.billingPeriodLabel,
      amountDuePaise: r.student_fee_records.amountDuePaise,
      amountPaidPaise: r.student_fee_records.amountPaidPaise,
      dueDate: r.student_fee_records.dueDate,
      currency: r.student_fee_records.currency,
      studentEmail: r.hostel_users.email,
      studentName: r.hostel_users.fullName,
    };
  }

  async findAttemptByOrderId(
    gatewayOrderId: string
  ): Promise<PaymentAttemptRecord | null> {
    const rows = await this.db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.gatewayOrderId, gatewayOrderId))
      .limit(1);
    return rows[0] ?? null;
  }

  async findAttemptByIdempotencyKey(
    idempotencyKey: string
  ): Promise<PaymentAttemptRecord | null> {
    const rows = await this.db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.idempotencyKey, idempotencyKey))
      .limit(1);
    return rows[0] ?? null;
  }

  async createAttempt(input: {
    feeRecordId: string;
    studentId: string;
    gatewayId: string | null;
    provider: PaymentGatewayProvider;
    amountPaise: number;
    currency: string;
    gatewayOrderId: string;
    idempotencyKey: string | null;
    initiatedByUserId: string;
  }): Promise<PaymentAttemptRecord> {
    const [row] = await this.db
      .insert(paymentAttempts)
      .values({
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        gatewayId: input.gatewayId,
        provider: input.provider,
        amountPaise: input.amountPaise,
        currency: input.currency,
        gatewayOrderId: input.gatewayOrderId,
        idempotencyKey: input.idempotencyKey,
        initiatedByUserId: input.initiatedByUserId,
      })
      .returning();
    return row!;
  }

  async updateAttemptStatus(input: {
    attemptId: string;
    status: 'PENDING_WEBHOOK' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED';
    failureReason: string | null;
    now: Date;
  }): Promise<void> {
    await this.db
      .update(paymentAttempts)
      .set({
        status: input.status,
        failureReason: input.failureReason,
        updatedAt: input.now,
      })
      .where(eq(paymentAttempts.id, input.attemptId));
  }

  async findWebhookEvent(
    provider: PaymentGatewayProvider,
    eventId: string
  ): Promise<{ id: string; resultStatus: string } | null> {
    const rows = await this.db
      .select()
      .from(paymentWebhookEvents)
      .where(
        and(
          eq(paymentWebhookEvents.provider, provider),
          eq(paymentWebhookEvents.eventId, eventId)
        )
      )
      .limit(1);
    const r = rows[0];
    return r ? { id: r.id, resultStatus: r.resultStatus } : null;
  }

  async recordWebhookEvent(input: {
    provider: PaymentGatewayProvider;
    eventId: string;
    eventType: string;
    signatureVerified: boolean;
    payloadSha256: string;
    resultStatus: string;
    now: Date;
  }): Promise<void> {
    await this.db.insert(paymentWebhookEvents).values({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      signatureVerified: input.signatureVerified,
      payloadSha256: input.payloadSha256,
      resultStatus: input.resultStatus,
      processedAt: input.now,
    });
  }

  async findPaymentById(
    paymentId: string
  ): Promise<CapturedPaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(studentPayments)
      .where(eq(studentPayments.id, paymentId))
      .limit(1);
    return rows[0] ?? null;
  }

  async findPaymentByGatewayPaymentId(
    gatewayPaymentId: string
  ): Promise<CapturedPaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(studentPayments)
      .where(eq(studentPayments.gatewayPaymentId, gatewayPaymentId))
      .limit(1);
    return rows[0] ?? null;
  }

  async insertCapturedPaymentAndUpdateInvoice(input: {
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    paymentMethod: 'RAZORPAY' | 'UPI_MANUAL' | 'BANK_TRANSFER' | 'CASH';
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    recordedByUserId: string | null;
    now: Date;
  }): Promise<CapturedPaymentRecord> {
    const [payment] = await this.db
      .insert(studentPayments)
      .values({
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        status: 'CAPTURED',
        paidAt: input.now,
        recordedByUserId: input.recordedByUserId,
      })
      .returning();

    const inv = await this.findInvoiceById(input.feeRecordId);
    if (inv) {
      const nextPaid = inv.amountPaidPaise + input.amountPaise;
      const nextStatus = nextPaid >= inv.amountDuePaise ? 'PAID' : 'PARTIAL';
      await this.db
        .update(studentFeeRecords)
        .set({
          amountPaidPaise: nextPaid,
          status: nextStatus,
          updatedAt: input.now,
        })
        .where(eq(studentFeeRecords.id, inv.id));
    }

    return payment!;
  }

  async sumRefundedPaiseForPayment(paymentId: string): Promise<number> {
    const rows = await this.db
      .select({
        total: sql<number>`coalesce(sum(${paymentRefunds.amountPaise}), 0)::int`,
      })
      .from(paymentRefunds)
      .where(eq(paymentRefunds.paymentId, paymentId));
    return rows[0]?.total ?? 0;
  }

  async insertRefund(input: {
    paymentId: string;
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    reason: string;
    gatewayRefundId: string | null;
    idempotencyKey: string | null;
    processedByUserId: string;
    now: Date;
  }): Promise<PaymentRefundRecord> {
    const [row] = await this.db
      .insert(paymentRefunds)
      .values({
        paymentId: input.paymentId,
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        reason: input.reason,
        gatewayRefundId: input.gatewayRefundId,
        status: 'PROCESSED',
        idempotencyKey: input.idempotencyKey,
        processedByUserId: input.processedByUserId,
        processedAt: input.now,
      })
      .returning();
    return row!;
  }

  async recordAudit(input: {
    actorUserId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    previousValueJson?: Record<string, unknown>;
    newValueJson?: Record<string, unknown>;
    reason?: string | null;
    requestId?: string | null;
  }): Promise<void> {
    await this.db.insert(financialAuditLogs).values({
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      previousValueJson: input.previousValueJson ?? null,
      newValueJson: input.newValueJson ?? null,
      reason: input.reason ?? null,
      requestId: input.requestId ?? null,
    });
  }
}
