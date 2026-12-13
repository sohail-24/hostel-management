import { AppError } from '@worker/types/errors';
import type {
  FeatureKey,
  FeatureLevel,
} from '@worker/modules/subscriptions/entitlements';
import {
  runWithTenantCapacityLock,
  type TenantEntitlementEnforcer,
} from '@worker/modules/subscriptions/subscription.service';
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
} from './billing.repository';
import type { TenantNotificationService } from './notification.service';
import type {
  CapturedPaymentRecord,
  PaymentAttemptRecord,
  PaymentRefundRecord,
} from './payment-gateway.service';
import {
  calculateProRata,
  daysBetweenInclusive,
  epochDayToIsoDate,
  parseIsoDateToEpochDay,
  resolveBillingPeriodBounds,
} from './proration';
import type {
  AdjustmentType,
  AllocationEventType,
  BillingCycle,
  InvoiceLineKind,
  LedgerDirection,
  PricingBasis,
  PricingScope,
} from './types';

function assertPositivePaise(amount: number, label = 'Amount'): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError(
      'INVALID_AMOUNT',
      `${label} must be a positive integer in minor units (paise).`,
      400
    );
  }
}

function assertNonNegativePaise(amount: number, label = 'Amount'): void {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new AppError(
      'INVALID_AMOUNT',
      `${label} must be a non-negative integer in minor units (paise).`,
      400
    );
  }
}

export interface EffectiveStudentRateSummary {
  readonly standardAmountPaise: number;
  readonly effectiveAmountPaise: number;
  readonly source: 'OVERRIDE' | 'PRICING_RULE' | 'ASSIGNMENT' | 'FEE_PLAN' | 'NONE';
  readonly currency: string;
  readonly billingCycle: BillingCycle;
  readonly activeOverride: FeeOverrideRecord | null;
  readonly pricingRule: PricingRuleRecord | null;
  readonly assignment: FeeAssignmentRecord | null;
}

export interface FinancialReportOverview {
  readonly totalStudents: number;
  readonly activeResidents: number;
  readonly totalInvoicedPaise: number;
  readonly totalCollectedPaise: number;
  readonly totalRefundedPaise: number;
  readonly netRevenuePaise: number;
  readonly totalDiscountsPaise: number;
  readonly totalCreditsPaise: number;
  readonly totalOutstandingPaise: number;
  readonly overdueInvoicesCount: number;
  readonly activeOverridesCount: number;
  readonly revenueByCycle: Record<BillingCycle, number>;
  readonly reportLevel?: FeatureLevel;
  readonly analyticsLevel?: FeatureLevel | null;
  readonly collectionRatePct?: number | null;
}

/**
 * Core Hostel Admin Financial Management, Pro-Rata Billing & Accommodations Service.
 * Operates exclusively inside a single resolved hostel's Neon database.
 */
export class HostelBillingService {
  constructor(
    private readonly store: HostelBillingStore,
    private readonly notifications: TenantNotificationService,
    private readonly options?: {
      readonly tenantId?: string;
      readonly entitlements?: TenantEntitlementEnforcer;
    }
  ) {}

  private async requireFeature(featureKey: FeatureKey): Promise<void> {
    const enforcer = this.options?.entitlements;
    const tenantId = this.options?.tenantId;
    if (enforcer && tenantId) {
      await enforcer.assertFeatureAllowed(tenantId, featureKey);
    }
  }

  private async resolveSnapshot() {
    const enforcer = this.options?.entitlements;
    const tenantId = this.options?.tenantId;
    if (enforcer && tenantId) {
      return enforcer.getTenantEntitlementSnapshot(tenantId);
    }
    return null;
  }

  async getCapacityUsageSummary(): Promise<{
    buildingsCount: number;
    activeStudentAccountsCount: number;
    checkedOutWithActiveAccountCount: number;
    pendingApplicantAccountsCount: number;
  }> {
    const [buildingsCount, activeStudentAccountsCount, students] =
      await Promise.all([
        this.store.countBuildings(),
        this.store.countActiveStudentAccounts(),
        this.store.listStudents(),
      ]);

    const checkedOutWithActiveAccountCount = students.filter(
      (s) => s.residencyStatus === 'CHECKED_OUT' && s.accountStatus === 'ACTIVE'
    ).length;
    const pendingApplicantAccountsCount = students.filter(
      (s) => s.accountStatus === 'INVITED'
    ).length;

    return {
      buildingsCount,
      activeStudentAccountsCount,
      checkedOutWithActiveAccountCount,
      pendingApplicantAccountsCount,
    };
  }

  async listBuildings(): Promise<BuildingRecord[]> {
    return this.store.listBuildings();
  }

  async getAccommodationsOverview(): Promise<{
    buildings: BuildingRecord[];
    rooms: RoomRecord[];
    beds: BedRecord[];
    summary: {
      totalBuildings: number;
      activeBuildings: number;
      totalRooms: number;
      availableRooms: number;
      reservedRooms: number;
      occupiedRooms: number;
      maintenanceRooms: number;
      totalBeds: number;
      vacantBeds: number;
      reservedBeds: number;
      occupiedBeds: number;
      maintenanceBeds: number;
      occupancyPct: number;
      unassignedRoomsCount: number;
    };
  }> {
    const now = new Date();
    const [buildings, rooms, beds, activeReservations] = await Promise.all([
      this.store.listBuildings(),
      this.store.listRooms(),
      this.store.listBeds(),
      this.store.listActiveBedReservations
        ? this.store.listActiveBedReservations(now)
        : Promise.resolve([]),
    ]);

    const activeReservedBedIds = new Set(
      activeReservations
        .filter((r) => r.status === 'ACTIVE' && r.expiresAt > now)
        .map((r) => r.bedId)
    );

    const activeBuildingsList = buildings.filter((b) => b.isActive);
    const activeBuildingIds = new Set(activeBuildingsList.map((b) => b.id));
    const activeRooms = rooms.filter(
      (r) =>
        r.buildingId !== null &&
        activeBuildingIds.has(r.buildingId) &&
        r.status !== 'INACTIVE'
    );
    const activeRoomIds = new Set(activeRooms.map((r) => r.id));
    const activeBeds = beds.filter((b) => activeRoomIds.has(b.roomId));

    const bedsByRoomId = new Map<string, BedRecord[]>();
    for (const bed of activeBeds) {
      const list = bedsByRoomId.get(bed.roomId) ?? [];
      list.push(bed);
      bedsByRoomId.set(bed.roomId, list);
    }

    const isReservedBed = (bed: BedRecord) =>
      bed.status !== 'OCCUPIED' &&
      bed.status !== 'MAINTENANCE' &&
      (bed.status === 'RESERVED' || activeReservedBedIds.has(bed.id));

    const occupiedBeds = activeBeds.filter(
      (b) => b.status === 'OCCUPIED'
    ).length;
    const maintenanceBeds = activeBeds.filter(
      (b) => b.status === 'MAINTENANCE'
    ).length;
    const reservedBeds = activeBeds.filter(isReservedBed).length;
    const vacantBeds = activeBeds.filter(
      (b) =>
        b.status === 'VACANT' &&
        b.assignedStudentId === null &&
        !activeReservedBedIds.has(b.id)
    ).length;
    const totalBeds = activeBeds.length;
    const occupancyPct =
      totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

    const availableRooms = activeRooms.filter(
      (r) => r.status === 'AVAILABLE'
    ).length;
    const maintenanceRooms = activeRooms.filter(
      (r) => r.status === 'MAINTENANCE'
    ).length;
    const reservedRooms = activeRooms.filter((r) =>
      (bedsByRoomId.get(r.id) ?? []).some(isReservedBed)
    ).length;
    const occupiedRooms = activeRooms.filter((r) =>
      (bedsByRoomId.get(r.id) ?? []).some((b) => b.status === 'OCCUPIED')
    ).length;

    return {
      buildings,
      rooms,
      beds,
      summary: {
        totalBuildings: buildings.length,
        activeBuildings: activeBuildingsList.length,
        totalRooms: activeRooms.length,
        availableRooms,
        reservedRooms,
        occupiedRooms,
        maintenanceRooms,
        totalBeds,
        vacantBeds,
        reservedBeds,
        occupiedBeds,
        maintenanceBeds,
        occupancyPct,
        unassignedRoomsCount: rooms.filter((r) => r.buildingId === null).length,
      },
    };
  }

  async createBuilding(input: {
    actorUserId: string;
    code: string;
    name: string;
    description?: string | null;
    totalFloors?: number;
    addressNotes?: string | null;
    requestId?: string | null;
  }): Promise<BuildingRecord> {
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!/^[A-Z0-9_-]{2,32}$/.test(code)) {
      throw new AppError(
        'INVALID_INPUT',
        'Building code must be 2-32 uppercase letters, digits, hyphens, or underscores.',
        400
      );
    }
    if (name.length < 2 || name.length > 140) {
      throw new AppError(
        'INVALID_INPUT',
        'Building name must be between 2 and 140 characters.',
        400
      );
    }
    const totalFloors =
      Number.isInteger(input.totalFloors) && (input.totalFloors ?? 0) >= 1
        ? input.totalFloors!
        : 1;

    const existingBuildings = await this.store.listBuildings();
    if (existingBuildings.some((b) => b.code.trim().toUpperCase() === code)) {
      throw new AppError(
        'DUPLICATE_BUILDING_CODE',
        `A building with code "${code}" already exists.`,
        409
      );
    }

    const executeInsert = async () => {
      const enforcer = this.options?.entitlements;
      const tenantId = this.options?.tenantId;
      if (tenantId && !enforcer) {
        throw new AppError(
          'SUBSCRIPTION_REQUIRED',
          'Active subscription entitlements are required to create buildings.',
          403
        );
      }
      let maxBuildingsLimit: number | null = null;
      if (enforcer && tenantId) {
        const currentCount = await this.store.countBuildings();
        const snap = await enforcer.assertCanCreateBuilding(
          tenantId,
          currentCount
        );
        maxBuildingsLimit = snap.maxBuildings;
      }

      const bld = await this.store.createBuilding({
        code,
        name,
        description: input.description?.trim() || null,
        totalFloors,
        addressNotes: input.addressNotes?.trim() || null,
      });

      // Multi-isolate post-insert verification guard
      if (maxBuildingsLimit !== null) {
        const postCount = await this.store.countBuildings();
        if (postCount > maxBuildingsLimit) {
          await this.store.deleteBuildingById(bld.id);
          throw new AppError(
            'ENTITLEMENT_LIMIT_EXCEEDED',
            `Building limit exceeded (${maxBuildingsLimit} maximum).`,
            403
          );
        }
      }

      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: 'BUILDING_CREATED',
        entityType: 'buildings',
        entityId: bld.id,
        newValueJson: { code: bld.code, name: bld.name, totalFloors },
        requestId: input.requestId ?? null,
      });
      return bld;
    };

    const tenantId = this.options?.tenantId;
    if (tenantId) {
      return runWithTenantCapacityLock(tenantId, 'BUILDINGS', executeInsert);
    }
    return executeInsert();
  }

  async updateBuilding(input: {
    actorUserId: string;
    buildingId: string;
    code?: string;
    name?: string;
    description?: string | null;
    totalFloors?: number;
    addressNotes?: string | null;
    isActive?: boolean;
    requestId?: string | null;
  }): Promise<BuildingRecord> {
    await this.requireFeature('BUILDING_MANAGEMENT');
    const existing = await this.store.findBuildingById(input.buildingId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Building not found.', 404);
    }
    if (!this.store.updateBuilding) {
      throw new AppError('UNSUPPORTED', 'Building updates unsupported.', 501);
    }
    const patch: Record<string, unknown> = {};
    if (typeof input.code === 'string') {
      const code = input.code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{2,32}$/.test(code)) {
        throw new AppError('INVALID_INPUT', 'Invalid building code.', 400);
      }
      patch.code = code;
    }
    if (typeof input.name === 'string') {
      const name = input.name.trim();
      if (name.length < 2 || name.length > 140) {
        throw new AppError('INVALID_INPUT', 'Invalid building name.', 400);
      }
      patch.name = name;
    }
    if (input.description !== undefined) {
      patch.description = input.description?.trim() || null;
    }
    if (typeof input.totalFloors === 'number') {
      if (!Number.isInteger(input.totalFloors) || input.totalFloors < 1) {
        throw new AppError(
          'INVALID_INPUT',
          'Total floors must be at least 1.',
          400
        );
      }
      patch.totalFloors = input.totalFloors;
    }
    if (input.addressNotes !== undefined) {
      patch.addressNotes = input.addressNotes?.trim() || null;
    }
    if (typeof input.isActive === 'boolean') {
      patch.isActive = input.isActive;
    }
    const updated = await this.store.updateBuilding(existing.id, patch);
    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'BUILDING_UPDATED',
      entityType: 'buildings',
      entityId: existing.id,
      previousValueJson: {
        name: existing.name,
        isActive: existing.isActive,
      },
      newValueJson: patch,
      requestId: input.requestId ?? null,
    });
    return updated;
  }

  async deleteBuilding(input: {
    actorUserId: string;
    buildingId: string;
    requestId?: string | null;
  }): Promise<{ deletedBuildingId: string }> {
    await this.requireFeature('BUILDING_MANAGEMENT');
    const existing = await this.store.findBuildingById(input.buildingId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Building not found.', 404);
    }

    let auditRecorded = false;
    if (this.store.deleteBuildingSafe) {
      const result = await this.store.deleteBuildingSafe(existing.id, {
        actorUserId: input.actorUserId,
        requestId: input.requestId ?? null,
      });
      if (!result.deleted) {
        throw new AppError(result.code, result.message, result.statusCode);
      }
      auditRecorded = Boolean(result.auditRecorded);
    } else {
      const allRooms = await this.store.listRooms();
      const attachedRooms = allRooms.filter((r) => r.buildingId === existing.id);
      if (attachedRooms.length > 0) {
        throw new AppError(
          'BUILDING_HAS_ROOMS',
          `Cannot delete building ${existing.name} because it still contains ${attachedRooms.length} room(s). Delete or reassign those rooms first, or deactivate/archive the building instead.`,
          409
        );
      }
      const allocs = this.store.listAllocationEvents
        ? await this.store.listAllocationEvents()
        : [];
      if (allocs.some((a) => a.buildingId === existing.id)) {
        throw new AppError(
          'BUILDING_HAS_HISTORY',
          `Cannot permanently delete building ${existing.name} because it has historical or active student allocation record(s). Deactivate/archive the building instead to preserve resident history.`,
          409
        );
      }
      const rules = await this.store.listPricingRules();
      if (rules.some((r) => r.buildingId === existing.id)) {
        throw new AppError(
          'BUILDING_HAS_PRICING_HISTORY',
          `Cannot permanently delete building ${existing.name} because it has pricing rule(s). Remove unused rules or deactivate/archive the building instead.`,
          409
        );
      }
      await this.store.deleteBuildingById(existing.id);
    }

    if (!auditRecorded) {
      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: 'BUILDING_DELETED',
        entityType: 'buildings',
        entityId: existing.id,
        previousValueJson: {
          code: existing.code,
          name: existing.name,
          totalFloors: existing.totalFloors,
          isActive: existing.isActive,
        },
        requestId: input.requestId ?? null,
      });
    }

    return { deletedBuildingId: existing.id };
  }

  private assertValidFloorForBuilding(
    floorLabel: string | null | undefined,
    totalFloors: number,
    buildingName: string
  ): string {
    const maxFloors = Math.max(1, totalFloors || 1);
    const trimmed = floorLabel?.trim() ?? '';
    const match = /^floor\s+(\d+)$/i.exec(trimmed);
    const parsedFloor = match ? Number.parseInt(match[1]!, 10) : Number.NaN;
    if (!Number.isInteger(parsedFloor) || parsedFloor < 1 || parsedFloor > maxFloors) {
      throw new AppError(
        'INVALID_FLOOR',
        `Please select a valid floor for ${buildingName} (Floor 1 to Floor ${maxFloors}).`,
        400
      );
    }
    return `Floor ${parsedFloor}`;
  }

  async listRooms(): Promise<RoomRecord[]> {
    return this.store.listRooms();
  }

  async createRoom(input: {
    actorUserId: string;
    buildingId?: string | null;
    blockName?: string;
    roomNumber: string;
    floorLabel?: string | null;
    capacity: number;
    roomType: string;
    pricingBasis?: PricingBasis;
    occupancyPolicy?: string;
    genderRestriction?: string | null;
    notes?: string | null;
    initialBedCount?: number;
    roomPricing?: Array<{
      billingCycle: BillingCycle;
      amountPaise: number;
      effectiveFrom?: string;
    }>;
    bedPricing?: Array<{
      bedIndex: number;
      billingCycle: BillingCycle;
      amountPaise: number;
      effectiveFrom?: string;
    }>;
    requestId?: string | null;
  }): Promise<RoomRecord> {
    const { room } = await this.createRoomWithBeds(input);
    return room;
  }

  async createRoomWithBeds(input: {
    actorUserId: string;
    buildingId?: string | null;
    blockName?: string;
    roomNumber: string;
    floorLabel?: string | null;
    capacity: number;
    roomType: string;
    pricingBasis?: PricingBasis;
    occupancyPolicy?: string;
    genderRestriction?: string | null;
    notes?: string | null;
    initialBedCount?: number;
    roomPricing?: Array<{
      billingCycle: BillingCycle;
      amountPaise: number;
      effectiveFrom?: string;
    }>;
    bedPricing?: Array<{
      bedIndex: number;
      billingCycle: BillingCycle;
      amountPaise: number;
      effectiveFrom?: string;
    }>;
    requestId?: string | null;
  }): Promise<{ room: RoomRecord; beds: BedRecord[]; pricingRules: PricingRuleRecord[] }> {
    await this.requireFeature('ROOMS_AND_BEDS');
    const buildingId = input.buildingId?.trim() || '';
    if (!buildingId) {
      throw new AppError(
        'BUILDING_REQUIRED',
        'Please select an active building before creating a room.',
        400
      );
    }
    const bld = await this.store.findBuildingById(buildingId);
    if (!bld) {
      throw new AppError('NOT_FOUND', 'Selected building not found.', 404);
    }
    if (!bld.isActive) {
      throw new AppError(
        'BUILDING_INACTIVE',
        `Cannot create rooms in inactive building "${bld.name}".`,
        400
      );
    }
    const blockName = bld.name;
    const floorLabel = this.assertValidFloorForBuilding(
      input.floorLabel,
      bld.totalFloors ?? 1,
      bld.name
    );

    const roomNumber = input.roomNumber.trim();
    const roomType = input.roomType.trim().toUpperCase() || 'SHARED';
    // Never infer CO_LIVING from capacity > 1; require explicit occupancyPolicy setting.
    const occupancyPolicy =
      input.occupancyPolicy?.trim().toUpperCase() || 'SINGLE_GENDER';
    if (!roomNumber || !Number.isInteger(input.capacity) || input.capacity < 1) {
      throw new AppError(
        'INVALID_INPUT',
        'Room number and positive integer capacity are required.',
        400
      );
    }

    const initialBedCount = input.initialBedCount ?? 0;
    if (
      !Number.isInteger(initialBedCount) ||
      initialBedCount < 0 ||
      initialBedCount > input.capacity
    ) {
      throw new AppError(
        'INVALID_BED_COUNT',
        `Initial bed count must be an integer between 0 and room capacity (${input.capacity}).`,
        400
      );
    }

    const existingRooms = await this.store.listRooms();
    if (
      existingRooms.some(
        (r) =>
          r.buildingId === bld.id &&
          r.roomNumber.trim().toLowerCase() === roomNumber.toLowerCase()
      )
    ) {
      throw new AppError(
        'DUPLICATE_ROOM_NUMBER',
        `Room "${roomNumber}" already exists in building "${bld.name}".`,
        409
      );
    }

    const pricingBasis: PricingBasis = input.pricingBasis ?? 'PER_BED';
    const roomPricingItems = input.roomPricing ?? [];
    const bedPricingItems = input.bedPricing ?? [];

    if (pricingBasis === 'PER_ROOM' && bedPricingItems.length > 0) {
      throw new AppError(
        'PER_ROOM_BED_PRICING_FORBIDDEN',
        'Individual bed pricing is not allowed for Per Room accommodations.',
        400
      );
    }

    const defaultEff = new Date().toISOString().slice(0, 10);
    const seenRoomCycles = new Set<string>();
    for (const rp of roomPricingItems) {
      assertNonNegativePaise(rp.amountPaise, `Room ${rp.billingCycle} price`);
      parseIsoDateToEpochDay(rp.effectiveFrom ?? defaultEff);
      if (seenRoomCycles.has(rp.billingCycle)) {
        throw new AppError(
          'DUPLICATE_PRICING_CYCLE',
          `Duplicate room pricing entry for ${rp.billingCycle}.`,
          400
        );
      }
      seenRoomCycles.add(rp.billingCycle);
    }

    const seenBedCycles = new Set<string>();
    for (const bp of bedPricingItems) {
      if (
        !Number.isInteger(bp.bedIndex) ||
        bp.bedIndex < 0 ||
        bp.bedIndex >= initialBedCount
      ) {
        throw new AppError(
          'INVALID_BED_INDEX',
          `Bed pricing index ${bp.bedIndex} is out of range for ${initialBedCount} initial beds.`,
          400
        );
      }
      assertNonNegativePaise(bp.amountPaise, `Bed ${bp.bedIndex + 1} ${bp.billingCycle} price`);
      parseIsoDateToEpochDay(bp.effectiveFrom ?? defaultEff);
      const key = `${bp.bedIndex}:${bp.billingCycle}`;
      if (seenBedCycles.has(key)) {
        throw new AppError(
          'DUPLICATE_PRICING_CYCLE',
          `Duplicate bed pricing entry for bed #${bp.bedIndex + 1} (${bp.billingCycle}).`,
          400
        );
      }
      seenBedCycles.add(key);
    }

    // Room capacity & occupancy policy are stored cleanly without determining price automatically.
    const room = await this.store.createRoom({
      buildingId: bld.id,
      blockName,
      roomNumber,
      floorLabel,
      capacity: input.capacity,
      roomType,
      pricingBasis,
      occupancyPolicy,
      genderRestriction: input.genderRestriction?.trim() || null,
      notes: input.notes?.trim() || null,
    });

    const createdBeds: BedRecord[] = [];
    const createdRules: PricingRuleRecord[] = [];
    try {
      if (initialBedCount > 0) {
        const sanitizedPrefix = roomNumber.replace(/\s+/g, '');
        for (let i = 1; i <= initialBedCount; i += 1) {
          const bedCode = `${sanitizedPrefix}-B${i}`;
          const bed = await this.store.createBed({
            roomId: room.id,
            bedCode,
            notes: null,
          });
          createdBeds.push(bed);
        }
      }

      for (const rp of roomPricingItems) {
        const rule = await this.createPricingRule({
          actorUserId: input.actorUserId,
          scope: 'ROOM',
          roomId: room.id,
          billingCycle: rp.billingCycle,
          amountPaise: rp.amountPaise,
          effectiveFrom: rp.effectiveFrom ?? defaultEff,
          notes: `Initial ${pricingBasis === 'PER_ROOM' ? 'Per Room' : 'Room'} tariff`,
          requestId: input.requestId ?? null,
        });
        createdRules.push(rule);
      }

      for (const bp of bedPricingItems) {
        const targetBed = createdBeds[bp.bedIndex];
        if (!targetBed) continue;
        const rule = await this.createPricingRule({
          actorUserId: input.actorUserId,
          scope: 'BED',
          bedId: targetBed.id,
          billingCycle: bp.billingCycle,
          amountPaise: bp.amountPaise,
          effectiveFrom: bp.effectiveFrom ?? defaultEff,
          notes: `Initial bed tariff for ${targetBed.bedCode}`,
          requestId: input.requestId ?? null,
        });
        createdRules.push(rule);
      }
    } catch (err) {
      for (const r of createdRules) {
        await this.store.deletePricingRuleById?.(r.id);
      }
      await this.store.deleteRoomById?.(room.id);
      throw err;
    }

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'ROOM_CREATED',
      entityType: 'rooms',
      entityId: room.id,
      newValueJson: {
        buildingId: bld.id,
        floorLabel,
        roomNumber: room.roomNumber,
        roomType: room.roomType,
        pricingBasis,
        capacity: room.capacity,
        occupancyPolicy,
        initialBedCount,
        createdBedCodes: createdBeds.map((b) => b.bedCode),
        createdPricingRuleIds: createdRules.map((r) => r.id),
      },
      requestId: input.requestId ?? null,
    });
    return { room, beds: createdBeds, pricingRules: createdRules };
  }

  async updateRoom(input: {
    actorUserId: string;
    roomId: string;
    buildingId?: string | null;
    blockName?: string;
    roomNumber?: string;
    floorLabel?: string | null;
    capacity?: number;
    roomType?: string;
    pricingBasis?: PricingBasis;
    occupancyPolicy?: string;
    genderRestriction?: string | null;
    notes?: string | null;
    status?: 'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE';
    requestId?: string | null;
  }): Promise<RoomRecord> {
    await this.requireFeature('ROOMS_AND_BEDS');
    const existing = await this.store.findRoomById(input.roomId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Room not found.', 404);
    }
    if (!this.store.updateRoom) {
      throw new AppError('UNSUPPORTED', 'Room updates unsupported.', 501);
    }
    const patch: Record<string, unknown> = {};
    let targetBuilding = existing.buildingId
      ? await this.store.findBuildingById(existing.buildingId)
      : null;

    if (input.buildingId !== undefined) {
      const bId = input.buildingId?.trim() || null;
      if (!bId) {
        throw new AppError(
          'BUILDING_REQUIRED',
          'A room must be assigned to an active building.',
          400
        );
      }
      const bld = await this.store.findBuildingById(bId);
      if (!bld) throw new AppError('NOT_FOUND', 'Building not found.', 404);
      if (!bld.isActive) {
        throw new AppError(
          'BUILDING_INACTIVE',
          `Cannot assign room to inactive building "${bld.name}".`,
          400
        );
      }
      targetBuilding = bld;
      patch.buildingId = bld.id;
      patch.blockName = bld.name;
    } else if (typeof input.blockName === 'string' && input.blockName.trim()) {
      patch.blockName = input.blockName.trim();
    }

    const nextRoomNumber =
      typeof input.roomNumber === 'string' && input.roomNumber.trim()
        ? input.roomNumber.trim()
        : existing.roomNumber;
    if (typeof input.roomNumber === 'string' && input.roomNumber.trim()) {
      patch.roomNumber = nextRoomNumber;
    }

    if (targetBuilding && (input.buildingId !== undefined || input.floorLabel !== undefined)) {
      const candidateFloor =
        input.floorLabel !== undefined ? input.floorLabel : existing.floorLabel;
      patch.floorLabel = this.assertValidFloorForBuilding(
        candidateFloor,
        targetBuilding.totalFloors ?? 1,
        targetBuilding.name
      );
    } else if (input.floorLabel !== undefined) {
      patch.floorLabel = input.floorLabel?.trim() || null;
    }

    if (targetBuilding && (input.buildingId !== undefined || input.roomNumber !== undefined)) {
      const allRooms = await this.store.listRooms();
      if (
        allRooms.some(
          (r) =>
            r.id !== existing.id &&
            r.buildingId === targetBuilding.id &&
            r.roomNumber.trim().toLowerCase() === nextRoomNumber.toLowerCase()
        )
      ) {
        throw new AppError(
          'DUPLICATE_ROOM_NUMBER',
          `Room "${nextRoomNumber}" already exists in building "${targetBuilding.name}".`,
          409
        );
      }
    }
    if (typeof input.capacity === 'number') {
      if (!Number.isInteger(input.capacity) || input.capacity < 1) {
        throw new AppError(
          'INVALID_INPUT',
          'Capacity must be a positive integer.',
          400
        );
      }
      const roomBeds = (await this.store.listBeds()).filter(
        (b) => b.roomId === existing.id
      );
      const assignedCount = roomBeds.filter(
        (b) => b.status === 'OCCUPIED' || b.status === 'RESERVED'
      ).length;
      if (input.capacity < assignedCount) {
        throw new AppError(
          'CAPACITY_CONFLICT',
          `Cannot reduce room capacity below active occupied/reserved beds (${assignedCount}).`,
          409
        );
      }
      patch.capacity = input.capacity;
    }
    if (typeof input.roomType === 'string' && input.roomType.trim()) {
      patch.roomType = input.roomType.trim().toUpperCase();
    }
    const currentBasis: PricingBasis = existing.pricingBasis ?? 'PER_BED';
    let convertedBasis = false;
    if (input.pricingBasis && input.pricingBasis !== currentBasis) {
      const occupancyState = this.store.hasActiveRoomAllocationsOrReservations
        ? await this.store.hasActiveRoomAllocationsOrReservations(existing.id)
        : (() => {
            return Promise.resolve({
              hasActiveAllocations: false,
              hasActiveReservations: false,
            });
          })();
      const resolvedOcc = await occupancyState;
      const roomBeds = (await this.store.listBeds()).filter(
        (b) => b.roomId === existing.id
      );
      const hasOccupiedOrReservedBed = roomBeds.some(
        (b) =>
          b.status === 'OCCUPIED' ||
          b.status === 'RESERVED' ||
          b.assignedStudentId !== null
      );
      if (
        resolvedOcc.hasActiveAllocations ||
        resolvedOcc.hasActiveReservations ||
        hasOccupiedOrReservedBed
      ) {
        throw new AppError(
          'PRICING_BASIS_CONVERSION_BLOCKED',
          `Cannot convert Room ${existing.roomNumber} pricing basis from ${currentBasis} to ${input.pricingBasis} while active student allocations, reservations, or bed holds exist.`,
          409
        );
      }
      patch.pricingBasis = input.pricingBasis;
      convertedBasis = true;
    }
    if (
      typeof input.occupancyPolicy === 'string' &&
      input.occupancyPolicy.trim()
    ) {
      patch.occupancyPolicy = input.occupancyPolicy.trim().toUpperCase();
    }
    if (input.genderRestriction !== undefined) {
      patch.genderRestriction = input.genderRestriction?.trim() || null;
    }
    if (input.notes !== undefined) {
      patch.notes = input.notes?.trim() || null;
    }
    if (input.status) {
      patch.status = input.status;
    }

    const updated = await this.store.updateRoom(existing.id, patch);
    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: convertedBasis ? 'ROOM_PRICING_BASIS_CONVERTED' : 'ROOM_UPDATED',
      entityType: 'rooms',
      entityId: existing.id,
      previousValueJson: convertedBasis
        ? { pricingBasis: currentBasis }
        : undefined,
      newValueJson: patch,
      requestId: input.requestId ?? null,
    });
    return updated;
  }

  async deleteRoom(input: {
    actorUserId: string;
    roomId: string;
    requestId?: string | null;
  }): Promise<{ deletedRoomId: string }> {
    await this.requireFeature('ROOMS_AND_BEDS');
    const existing = await this.store.findRoomById(input.roomId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Room not found.', 404);
    }

    let auditRecorded = false;
    let removedPricingRules: PricingRuleRecord[] = [];
    if (this.store.deleteRoomSafe) {
      const result = await this.store.deleteRoomSafe(existing.id, {
        actorUserId: input.actorUserId,
        requestId: input.requestId ?? null,
      });
      if (!result.deleted) {
        throw new AppError(result.code, result.message, result.statusCode);
      }
      auditRecorded = Boolean(result.auditRecorded);
    } else {
      if (!this.store.deleteRoomById) {
        throw new AppError('UNSUPPORTED', 'Room deletion unsupported.', 501);
      }
      const allBeds = await this.store.listBeds();
      const roomBeds = allBeds.filter((b) => b.roomId === existing.id);
      const bedIds = new Set(roomBeds.map((b) => b.id));
      if (
        roomBeds.some(
          (b) => b.status === 'OCCUPIED' || b.assignedStudentId !== null
        )
      ) {
        throw new AppError(
          'ROOM_OCCUPIED',
          `Cannot delete room ${existing.roomNumber} because one or more beds are currently occupied. Process checkout or transfer residents first.`,
          409
        );
      }
      if (roomBeds.some((b) => b.status === 'RESERVED')) {
        throw new AppError(
          'ROOM_HAS_ACTIVE_RESERVATION',
          `Cannot delete room ${existing.roomNumber} because a bed has an active reservation or hold. Release or expire the reservation first.`,
          409
        );
      }
      if (this.store.hasActiveRoomAllocationsOrReservations) {
        const active = await this.store.hasActiveRoomAllocationsOrReservations(
          existing.id
        );
        if (active.hasActiveAllocations) {
          throw new AppError(
            'ROOM_OCCUPIED',
            `Cannot delete room ${existing.roomNumber} because one or more beds are currently occupied.`,
            409
          );
        }
        if (active.hasActiveReservations) {
          throw new AppError(
            'ROOM_HAS_ACTIVE_RESERVATION',
            `Cannot delete room ${existing.roomNumber} because a bed has an active reservation or hold.`,
            409
          );
        }
      }
      const allocs = this.store.listAllocationEvents
        ? await this.store.listAllocationEvents()
        : [];
      if (
        allocs.some(
          (a) => a.roomId === existing.id || (a.bedId && bedIds.has(a.bedId))
        )
      ) {
        throw new AppError(
          'ROOM_HAS_ALLOCATION_HISTORY',
          `Cannot permanently delete room ${existing.roomNumber} because it has historical student allocation records. Set room status to INACTIVE (archive) instead to preserve resident and billing history.`,
          409
        );
      }
      const rules = await this.store.listPricingRules();
      removedPricingRules = rules.filter(
        (r) =>
          (r.scope === 'ROOM' && r.roomId === existing.id) ||
          (r.scope === 'BED' && r.bedId !== null && bedIds.has(r.bedId))
      );
      if (removedPricingRules.length > 0 && this.store.deletePricingRuleById) {
        for (const r of removedPricingRules) {
          await this.store.deletePricingRuleById(r.id);
        }
      }
      await this.store.deleteRoomById(existing.id);
    }

    if (!auditRecorded) {
      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: 'ROOM_DELETED',
        entityType: 'rooms',
        entityId: existing.id,
        previousValueJson: {
          buildingId: existing.buildingId,
          roomNumber: existing.roomNumber,
          blockName: existing.blockName,
          capacity: existing.capacity,
          roomType: existing.roomType,
          pricingBasis: existing.pricingBasis ?? 'PER_BED',
          removedPricingRulesCount: removedPricingRules.length,
          removedPricingRules: removedPricingRules.map((r) => ({
            id: r.id,
            scope: r.scope,
            roomId: r.roomId,
            bedId: r.bedId,
            billingCycle: r.billingCycle,
            amountPaise: r.amountPaise,
            currency: r.currency,
            effectiveFrom: r.effectiveFrom,
            effectiveTo: r.effectiveTo,
            isActive: r.isActive,
            notes: r.notes,
          })),
        },
        requestId: input.requestId ?? null,
      });
    }

    return { deletedRoomId: existing.id };
  }

  async listBeds(): Promise<BedRecord[]> {
    return this.store.listBeds();
  }

  async createBed(input: {
    actorUserId: string;
    roomId: string;
    buildingId?: string | null;
    floorLabel?: string | null;
    bedCode: string;
    notes?: string | null;
    bedPricing?: Array<{
      billingCycle: BillingCycle;
      amountPaise: number;
      effectiveFrom?: string;
    }>;
    requestId?: string | null;
  }): Promise<BedRecord> {
    await this.requireFeature('ROOMS_AND_BEDS');
    const room = await this.store.findRoomById(input.roomId);
    if (!room) {
      throw new AppError('NOT_FOUND', 'Room not found.', 404);
    }
    const bedPricingItems = input.bedPricing ?? [];
    if ((room.pricingBasis ?? 'PER_BED') === 'PER_ROOM' && bedPricingItems.length > 0) {
      throw new AppError(
        'PER_ROOM_BED_PRICING_FORBIDDEN',
        `Room ${room.roomNumber} uses Per Room pricing; individual bed pricing is not allowed.`,
        400
      );
    }
    const defaultEff = new Date().toISOString().slice(0, 10);
    const seenCycles = new Set<string>();
    for (const bp of bedPricingItems) {
      assertNonNegativePaise(bp.amountPaise, `Bed ${bp.billingCycle} price`);
      parseIsoDateToEpochDay(bp.effectiveFrom ?? defaultEff);
      if (seenCycles.has(bp.billingCycle)) {
        throw new AppError(
          'DUPLICATE_PRICING_CYCLE',
          `Duplicate bed pricing entry for ${bp.billingCycle}.`,
          400
        );
      }
      seenCycles.add(bp.billingCycle);
    }
    if (
      input.buildingId &&
      room.buildingId &&
      input.buildingId.trim() !== room.buildingId
    ) {
      throw new AppError(
        'ROOM_BUILDING_MISMATCH',
        `Room ${room.roomNumber} does not belong to the selected building.`,
        400
      );
    }
    if (
      input.floorLabel &&
      room.floorLabel &&
      input.floorLabel.trim().toLowerCase() !== room.floorLabel.trim().toLowerCase()
    ) {
      throw new AppError(
        'ROOM_FLOOR_MISMATCH',
        `Room ${room.roomNumber} is on ${room.floorLabel}, not ${input.floorLabel}.`,
        400
      );
    }
    const existingBeds = (await this.store.listBeds()).filter(
      (b) => b.roomId === room.id
    );
    if (existingBeds.length >= room.capacity) {
      throw new AppError(
        'ROOM_CAPACITY_FULL',
        `Room ${room.roomNumber} has reached its configured capacity (${room.capacity} beds). Increase capacity or add beds to another room.`,
        409
      );
    }
    const bedCode = input.bedCode.trim();
    if (!bedCode) {
      throw new AppError('INVALID_INPUT', 'Bed code is required.', 400);
    }
    if (
      existingBeds.some(
        (b) => b.bedCode.trim().toLowerCase() === bedCode.toLowerCase()
      )
    ) {
      throw new AppError(
        'DUPLICATE_BED_CODE',
        `Bed code "${bedCode}" already exists in room ${room.roomNumber}.`,
        409
      );
    }
    const createdBed = await this.store.createBed({
      roomId: room.id,
      bedCode,
      notes: input.notes?.trim() || null,
    });
    const createdRules: PricingRuleRecord[] = [];
    try {
      for (const bp of bedPricingItems) {
        const rule = await this.createPricingRule({
          actorUserId: input.actorUserId,
          scope: 'BED',
          bedId: createdBed.id,
          billingCycle: bp.billingCycle,
          amountPaise: bp.amountPaise,
          effectiveFrom: bp.effectiveFrom ?? defaultEff,
          notes: `Initial bed tariff for ${createdBed.bedCode}`,
          requestId: input.requestId ?? null,
        });
        createdRules.push(rule);
      }
    } catch (err) {
      for (const r of createdRules) {
        await this.store.deletePricingRuleById?.(r.id);
      }
      await this.store.deleteBedById?.(createdBed.id);
      throw err;
    }
    return createdBed;
  }

  async updateBed(input: {
    actorUserId: string;
    bedId: string;
    bedCode?: string;
    status?: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
    notes?: string | null;
    requestId?: string | null;
  }): Promise<BedRecord> {
    await this.requireFeature('ROOMS_AND_BEDS');
    const bed = await this.store.findBedById(input.bedId);
    if (!bed) {
      throw new AppError('NOT_FOUND', 'Bed not found.', 404);
    }
    if (!this.store.updateBed) {
      throw new AppError('UNSUPPORTED', 'Bed updates unsupported.', 501);
    }
    if (
      input.status &&
      input.status !== bed.status &&
      bed.assignedStudentId &&
      bed.status === 'OCCUPIED'
    ) {
      throw new AppError(
        'BED_CURRENTLY_OCCUPIED',
        'Cannot manually change status of an occupied bed while a resident is assigned. Process checkout or bed transfer first.',
        409
      );
    }
    const patch: Record<string, unknown> = {};
    if (typeof input.bedCode === 'string' && input.bedCode.trim()) {
      patch.bedCode = input.bedCode.trim();
    }
    if (input.status) {
      patch.status = input.status;
    }
    if (input.notes !== undefined) {
      patch.notes = input.notes?.trim() || null;
    }
    return this.store.updateBed(bed.id, patch);
  }

  async deleteBed(input: {
    actorUserId: string;
    bedId: string;
    requestId?: string | null;
  }): Promise<{ deletedBedId: string }> {
    await this.requireFeature('ROOMS_AND_BEDS');
    const bed = await this.store.findBedById(input.bedId);
    if (!bed) {
      throw new AppError('NOT_FOUND', 'Bed not found.', 404);
    }

    let auditRecorded = false;
    let removedPricingRules: PricingRuleRecord[] = [];
    if (this.store.deleteBedSafe) {
      const result = await this.store.deleteBedSafe(bed.id, {
        actorUserId: input.actorUserId,
        requestId: input.requestId ?? null,
      });
      if (!result.deleted) {
        throw new AppError(result.code, result.message, result.statusCode);
      }
      auditRecorded = Boolean(result.auditRecorded);
    } else {
      if (!this.store.deleteBedById) {
        throw new AppError('UNSUPPORTED', 'Bed deletion unsupported.', 501);
      }
      if (bed.status === 'OCCUPIED' || bed.assignedStudentId !== null) {
        throw new AppError(
          'BED_OCCUPIED',
          `Cannot delete bed ${bed.bedCode} because it is currently assigned to a student. Process checkout or bed transfer first.`,
          409
        );
      }
      if (bed.status === 'RESERVED') {
        throw new AppError(
          'BED_RESERVED',
          `Cannot delete bed ${bed.bedCode} because it has an active reservation or hold. Release or expire the reservation first.`,
          409
        );
      }
      const allocs = this.store.listAllocationEvents
        ? await this.store.listAllocationEvents()
        : [];
      if (allocs.some((a) => a.bedId === bed.id)) {
        throw new AppError(
          'BED_HAS_ALLOCATION_HISTORY',
          `Cannot permanently delete bed ${bed.bedCode} because it has historical student allocation records. Set bed status to MAINTENANCE instead to preserve resident history.`,
          409
        );
      }
      const rules = await this.store.listPricingRules();
      removedPricingRules = rules.filter(
        (r) => r.scope === 'BED' && r.bedId === bed.id
      );
      if (removedPricingRules.length > 0 && this.store.deletePricingRuleById) {
        for (const r of removedPricingRules) {
          await this.store.deletePricingRuleById(r.id);
        }
      }
      await this.store.deleteBedById(bed.id);
    }

    if (!auditRecorded) {
      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: 'BED_DELETED',
        entityType: 'beds',
        entityId: bed.id,
        previousValueJson: {
          roomId: bed.roomId,
          bedCode: bed.bedCode,
          status: bed.status,
          removedPricingRulesCount: removedPricingRules.length,
          removedPricingRules: removedPricingRules.map((r) => ({
            id: r.id,
            scope: r.scope,
            roomId: r.roomId,
            bedId: r.bedId,
            billingCycle: r.billingCycle,
            amountPaise: r.amountPaise,
            currency: r.currency,
            effectiveFrom: r.effectiveFrom,
            effectiveTo: r.effectiveTo,
            isActive: r.isActive,
            notes: r.notes,
          })),
        },
        requestId: input.requestId ?? null,
      });
    }

    return { deletedBedId: bed.id };
  }

  async listStudents(): Promise<StudentSummaryRecord[]> {
    return this.store.listStudents();
  }

  async createStudent(input: {
    actorUserId: string;
    fullName: string;
    email: string;
    phone?: string | null;
    studentCode: string;
    temporaryPassword: string;
    checkInDate?: string | null;
    activateAccount?: boolean;
    requestId?: string | null;
  }): Promise<StudentSummaryRecord> {
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    const studentCode = input.studentCode.trim().toUpperCase();
    if (!email.includes('@') || fullName.length < 2 || studentCode.length < 2) {
      throw new AppError(
        'INVALID_INPUT',
        'Valid full name, email, and student code are required.',
        400
      );
    }
    if (input.temporaryPassword.length < 8) {
      throw new AppError(
        'INVALID_INPUT',
        'Temporary password must be at least 8 characters.',
        400
      );
    }
    if (input.checkInDate) {
      parseIsoDateToEpochDay(input.checkInDate);
    }

    const willActivate = input.activateAccount !== false;

    const executeCreate = async () => {
      const enforcer = this.options?.entitlements;
      const tenantId = this.options?.tenantId;
      let maxStudentsLimit: number | null = null;
      if (enforcer && tenantId) {
        if (willActivate) {
          const activeCount = await this.store.countActiveStudentAccounts();
          const snap = await enforcer.assertCanActivateStudentAccount(
            tenantId,
            activeCount
          );
          maxStudentsLimit = snap.maxStudents;
        } else {
          await enforcer.assertFeatureAllowed(tenantId, 'ADMISSIONS');
        }
      }

      const student = await this.store.createStudentAccount({
        fullName,
        email,
        phone: input.phone?.trim() || null,
        studentCode,
        temporaryPassword: input.temporaryPassword,
        checkInDate: input.checkInDate ?? null,
        activateAccount: willActivate,
      });

      if (willActivate && maxStudentsLimit !== null) {
        const postCount = await this.store.countActiveStudentAccounts();
        if (postCount > maxStudentsLimit) {
          await this.store.setStudentAccountStatus({
            studentId: student.studentId,
            status: 'SUSPENDED',
            now: new Date(),
          });
          throw new AppError(
            'ENTITLEMENT_LIMIT_EXCEEDED',
            `Active student account limit exceeded (${maxStudentsLimit} maximum).`,
            403
          );
        }
      }

      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: willActivate ? 'STUDENT_CREATED_ACTIVE' : 'STUDENT_CREATED_PENDING',
        entityType: 'student_profiles',
        entityId: student.studentId,
        newValueJson: {
          studentCode: student.studentCode,
          accountStatus: student.accountStatus,
        },
        requestId: input.requestId ?? null,
      });
      return student;
    };

    const tenantId = this.options?.tenantId;
    if (willActivate && tenantId) {
      return runWithTenantCapacityLock(
        tenantId,
        'ACTIVE_STUDENTS',
        executeCreate
      );
    }
    return executeCreate();
  }

  async activateStudentAccount(input: {
    actorUserId: string;
    studentId: string;
    requestId?: string | null;
  }): Promise<StudentSummaryRecord> {
    const tenantId = this.options?.tenantId;
    const executeActivate = async () => {
      const existing = await this.store.findStudentById(input.studentId);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Student not found.', 404);
      }
      if (existing.accountStatus === 'ACTIVE') {
        return existing;
      }

      const enforcer = this.options?.entitlements;
      let maxStudentsLimit: number | null = null;
      if (enforcer && tenantId) {
        const activeCount = await this.store.countActiveStudentAccounts();
        const snap = await enforcer.assertCanActivateStudentAccount(
          tenantId,
          activeCount
        );
        maxStudentsLimit = snap.maxStudents;
      }

      const updated = await this.store.setStudentAccountStatus({
        studentId: existing.studentId,
        status: 'ACTIVE',
        now: new Date(),
      });

      if (maxStudentsLimit !== null) {
        const postCount = await this.store.countActiveStudentAccounts();
        if (postCount > maxStudentsLimit) {
          await this.store.setStudentAccountStatus({
            studentId: existing.studentId,
            status: 'SUSPENDED',
            now: new Date(),
          });
          throw new AppError(
            'ENTITLEMENT_LIMIT_EXCEEDED',
            `Active student account limit exceeded (${maxStudentsLimit} maximum).`,
            403
          );
        }
      }

      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: 'STUDENT_ACCOUNT_ACTIVATED',
        entityType: 'hostel_users',
        entityId: updated.userId,
        previousValueJson: { accountStatus: existing.accountStatus },
        newValueJson: { accountStatus: 'ACTIVE', studentCode: updated.studentCode },
        requestId: input.requestId ?? null,
      });

      return updated;
    };

    if (tenantId) {
      return runWithTenantCapacityLock(
        tenantId,
        'ACTIVE_STUDENTS',
        executeActivate
      );
    }
    return executeActivate();
  }

  async deactivateStudentAccount(input: {
    actorUserId: string;
    studentId: string;
    reason?: string | null;
    requestId?: string | null;
  }): Promise<StudentSummaryRecord> {
    await this.requireFeature('STUDENT_MANAGEMENT');
    const existing = await this.store.findStudentById(input.studentId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }
    if (existing.accountStatus === 'SUSPENDED') {
      return existing;
    }

    const updated = await this.store.setStudentAccountStatus({
      studentId: existing.studentId,
      status: 'SUSPENDED',
      now: new Date(),
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'STUDENT_ACCOUNT_DEACTIVATED',
      entityType: 'hostel_users',
      entityId: updated.userId,
      previousValueJson: { accountStatus: existing.accountStatus },
      newValueJson: {
        accountStatus: 'SUSPENDED',
        residencyStatus: updated.residencyStatus,
      },
      reason: input.reason?.trim() || 'Admin deactivated student account.',
      requestId: input.requestId ?? null,
    });

    return updated;
  }

  async listStudentAllocations(
    studentId: string
  ): Promise<AllocationHistoryRecord[]> {
    return this.store.listAllocationsForStudent(studentId);
  }

  async createFeePlan(input: {
    actorUserId: string;
    name: string;
    description?: string | null;
    billingCycle: BillingCycle;
    currency?: string;
    defaultAmountPaise: number;
    defaultDiscountPaise?: number;
    lateFeePaise?: number;
    gracePeriodDays?: number;
    requestId?: string | null;
  }): Promise<FeePlanRecord> {
    await this.requireFeature('FEE_MANAGEMENT');
    const name = input.name.trim();
    if (name.length < 2 || name.length > 140) {
      throw new AppError(
        'INVALID_INPUT',
        'Fee plan name must be between 2 and 140 characters.',
        400
      );
    }
    assertNonNegativePaise(input.defaultAmountPaise, 'Default fee amount');
    assertNonNegativePaise(
      input.defaultDiscountPaise ?? 0,
      'Default discount'
    );
    assertNonNegativePaise(input.lateFeePaise ?? 0, 'Late fee');

    const plan = await this.store.createFeePlan({
      name,
      description: input.description?.trim() || null,
      billingCycle: input.billingCycle,
      currency: (input.currency ?? 'INR').trim().toUpperCase(),
      defaultAmountPaise: input.defaultAmountPaise,
      defaultDiscountPaise: input.defaultDiscountPaise ?? 0,
      lateFeePaise: input.lateFeePaise ?? 0,
      gracePeriodDays: input.gracePeriodDays ?? 5,
      actorUserId: input.actorUserId,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'FEE_PLAN_CREATED',
      entityType: 'fee_plans',
      entityId: plan.id,
      newValueJson: {
        name: plan.name,
        billingCycle: plan.billingCycle,
        defaultAmountPaise: plan.defaultAmountPaise,
      },
      requestId: input.requestId ?? null,
    });
    return plan;
  }

  async listFeePlans(): Promise<FeePlanRecord[]> {
    return this.store.listFeePlans();
  }

  private isSamePricingRuleTarget(
    a: PricingRuleRecord,
    b: {
      scope: PricingScope;
      buildingId: string | null;
      roomType: string | null;
      roomId: string | null;
      bedId: string | null;
      billingCycle: BillingCycle;
    }
  ): boolean {
    if (a.scope !== b.scope || a.billingCycle !== b.billingCycle) return false;
    switch (b.scope) {
      case 'BED':
        return a.bedId === b.bedId;
      case 'ROOM':
        return a.roomId === b.roomId;
      case 'ROOM_TYPE':
        return (
          (a.roomType ?? '').toUpperCase() === (b.roomType ?? '').toUpperCase() &&
          (a.buildingId ?? null) === (b.buildingId ?? null)
        );
      case 'BUILDING':
        return a.buildingId === b.buildingId;
      case 'HOSTEL_DEFAULT':
        return true;
    }
  }

  async createPricingRule(input: {
    actorUserId: string;
    feePlanId?: string | null;
    scope: PricingScope;
    buildingId?: string | null;
    roomType?: string | null;
    roomId?: string | null;
    bedId?: string | null;
    billingCycle: BillingCycle;
    amountPaise: number;
    currency?: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    notes?: string | null;
    autoClosePrevious?: boolean;
    requestId?: string | null;
  }): Promise<PricingRuleRecord> {
    assertNonNegativePaise(input.amountPaise, 'Pricing amount');
    const newStartDay = parseIsoDateToEpochDay(input.effectiveFrom);
    const newEndDay = input.effectiveTo
      ? parseIsoDateToEpochDay(input.effectiveTo)
      : Number.MAX_SAFE_INTEGER;
    if (newEndDay < newStartDay) {
      throw new AppError(
        'INVALID_DATE_RANGE',
        'Pricing effectiveTo must be on or after effectiveFrom.',
        400
      );
    }

    if (input.scope === 'BED') {
      if (!input.bedId) {
        throw new AppError(
          'INVALID_INPUT',
          'bedId is required for BED pricing rules.',
          400
        );
      }
      const bed = await this.store.findBedById(input.bedId);
      if (!bed) {
        throw new AppError('NOT_FOUND', 'Target bed not found.', 404);
      }
      const parentRoom = await this.store.findRoomById(bed.roomId);
      if (parentRoom && (parentRoom.pricingBasis ?? 'PER_BED') === 'PER_ROOM') {
        throw new AppError(
          'PER_ROOM_BED_PRICING_FORBIDDEN',
          `Room ${parentRoom.roomNumber} uses Per Room pricing; individual bed pricing rules are disabled.`,
          400
        );
      }
    }
    if (input.scope === 'ROOM') {
      if (!input.roomId) {
        throw new AppError(
          'INVALID_INPUT',
          'roomId is required for ROOM pricing rules.',
          400
        );
      }
      const rm = await this.store.findRoomById(input.roomId);
      if (!rm) {
        throw new AppError('NOT_FOUND', 'Target room not found.', 404);
      }
    }
    if (input.scope === 'BUILDING') {
      if (!input.buildingId) {
        throw new AppError(
          'INVALID_INPUT',
          'buildingId is required for BUILDING pricing rules.',
          400
        );
      }
      const bld = await this.store.findBuildingById(input.buildingId);
      if (!bld) {
        throw new AppError('NOT_FOUND', 'Target building not found.', 404);
      }
    }
    if (input.scope === 'ROOM_TYPE' && !input.roomType?.trim()) {
      throw new AppError(
        'INVALID_INPUT',
        'roomType is required for ROOM_TYPE pricing rules.',
        400
      );
    }

    const normalizedTarget = {
      scope: input.scope,
      buildingId: input.buildingId ?? null,
      roomType: input.roomType?.trim().toUpperCase() || null,
      roomId: input.roomId ?? null,
      bedId: input.bedId ?? null,
      billingCycle: input.billingCycle,
    };

    const existingRules = await this.store.listPricingRules();
    const matchingActive = existingRules.filter(
      (r) => r.isActive && this.isSamePricingRuleTarget(r, normalizedTarget)
    );

    for (const prev of matchingActive) {
      const prevStartDay = parseIsoDateToEpochDay(prev.effectiveFrom);
      const prevEndDay = prev.effectiveTo
        ? parseIsoDateToEpochDay(prev.effectiveTo)
        : Number.MAX_SAFE_INTEGER;
      const overlaps = newStartDay <= prevEndDay && prevStartDay <= newEndDay;
      if (overlaps) {
        if (
          input.autoClosePrevious &&
          prev.effectiveTo === null &&
          prevStartDay < newStartDay &&
          this.store.updatePricingRule
        ) {
          const closeDate = epochDayToIsoDate(newStartDay - 1);
          await this.store.updatePricingRule(prev.id, {
            effectiveTo: closeDate,
          });
          await this.store.recordAudit({
            actorUserId: input.actorUserId,
            action: 'ACCOMMODATION_PRICING_SUPERSEDED',
            entityType: 'accommodation_pricing_rules',
            entityId: prev.id,
            previousValueJson: { effectiveTo: null },
            newValueJson: { effectiveTo: closeDate },
            reason: `Superseded by new rule effective ${input.effectiveFrom}`,
            requestId: input.requestId ?? null,
          });
          continue;
        }
        throw new AppError(
          'OVERLAPPING_PRICING_RULE',
          `An active ${input.scope} pricing rule for ${input.billingCycle} already covers overlapping dates (${prev.effectiveFrom} to ${prev.effectiveTo ?? 'ongoing'}). End-date or deactivate the existing rule first.`,
          409
        );
      }
    }

    const rule = await this.store.createPricingRule({
      feePlanId: input.feePlanId ?? null,
      scope: input.scope,
      buildingId: normalizedTarget.buildingId,
      roomType: normalizedTarget.roomType,
      roomId: normalizedTarget.roomId,
      bedId: normalizedTarget.bedId,
      billingCycle: input.billingCycle,
      amountPaise: input.amountPaise,
      currency: (input.currency ?? 'INR').trim().toUpperCase(),
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo ?? null,
      notes: input.notes?.trim() || null,
      actorUserId: input.actorUserId,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'ACCOMMODATION_PRICING_CREATED',
      entityType: 'accommodation_pricing_rules',
      entityId: rule.id,
      newValueJson: {
        scope: rule.scope,
        billingCycle: rule.billingCycle,
        amountPaise: rule.amountPaise,
        effectiveFrom: rule.effectiveFrom,
        effectiveTo: rule.effectiveTo,
      },
      requestId: input.requestId ?? null,
    });

    return rule;
  }

  async updatePricingRule(input: {
    actorUserId: string;
    ruleId: string;
    amountPaise?: number;
    effectiveFrom?: string;
    effectiveTo?: string | null;
    notes?: string | null;
    isActive?: boolean;
    requestId?: string | null;
  }): Promise<PricingRuleRecord> {
    if (!this.store.updatePricingRule) {
      throw new AppError('UNSUPPORTED', 'Pricing rule updates unsupported.', 501);
    }
    const allRules = await this.store.listPricingRules();
    const existing = allRules.find((r) => r.id === input.ruleId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Pricing rule not found.', 404);
    }

    const nextAmount =
      input.amountPaise !== undefined ? input.amountPaise : existing.amountPaise;
    assertNonNegativePaise(nextAmount, 'Pricing amount');

    const nextFrom = input.effectiveFrom ?? existing.effectiveFrom;
    const nextTo =
      input.effectiveTo !== undefined ? input.effectiveTo : existing.effectiveTo;
    const fromDay = parseIsoDateToEpochDay(nextFrom);
    const toDay = nextTo
      ? parseIsoDateToEpochDay(nextTo)
      : Number.MAX_SAFE_INTEGER;
    if (toDay < fromDay) {
      throw new AppError(
        'INVALID_DATE_RANGE',
        'Pricing effectiveTo must be on or after effectiveFrom.',
        400
      );
    }

    const nextIsActive =
      input.isActive !== undefined ? input.isActive : existing.isActive;
    if (nextIsActive) {
      const conflicts = allRules.filter(
        (r) =>
          r.id !== existing.id &&
          r.isActive &&
          this.isSamePricingRuleTarget(r, existing)
      );
      for (const other of conflicts) {
        const oStart = parseIsoDateToEpochDay(other.effectiveFrom);
        const oEnd = other.effectiveTo
          ? parseIsoDateToEpochDay(other.effectiveTo)
          : Number.MAX_SAFE_INTEGER;
        if (fromDay <= oEnd && oStart <= toDay) {
          throw new AppError(
            'OVERLAPPING_PRICING_RULE',
            `Updated date range overlaps with active rule (${other.effectiveFrom} to ${other.effectiveTo ?? 'ongoing'}).`,
            409
          );
        }
      }
    }

    const patch: Partial<{
      amountPaise: number;
      effectiveFrom: string;
      effectiveTo: string | null;
      notes: string | null;
      isActive: boolean;
    }> = {};
    if (input.amountPaise !== undefined) patch.amountPaise = input.amountPaise;
    if (input.effectiveFrom !== undefined) patch.effectiveFrom = nextFrom;
    if (input.effectiveTo !== undefined) patch.effectiveTo = nextTo;
    if (input.notes !== undefined) patch.notes = input.notes?.trim() || null;
    if (input.isActive !== undefined) patch.isActive = input.isActive;

    const updated = await this.store.updatePricingRule(existing.id, patch);
    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action:
        input.isActive === false
          ? 'ACCOMMODATION_PRICING_DEACTIVATED'
          : 'ACCOMMODATION_PRICING_UPDATED',
      entityType: 'accommodation_pricing_rules',
      entityId: existing.id,
      previousValueJson: {
        amountPaise: existing.amountPaise,
        effectiveFrom: existing.effectiveFrom,
        effectiveTo: existing.effectiveTo,
        isActive: existing.isActive,
      },
      newValueJson: patch,
      requestId: input.requestId ?? null,
    });
    return updated;
  }

  async listPricingRules(): Promise<PricingRuleRecord[]> {
    return this.store.listPricingRules();
  }

  /**
   * Resolves the applicable accommodation pricing rule for a location on `onDate`.
   * For PER_BED: BED -> ROOM -> ROOM_TYPE -> BUILDING -> HOSTEL_DEFAULT.
   * For PER_ROOM: ROOM -> ROOM_TYPE -> BUILDING -> HOSTEL_DEFAULT (BED rules excluded).
   */
  async resolveAccommodationPricing(input: {
    billingCycle: BillingCycle;
    onDate: string;
    buildingId?: string | null;
    roomType?: string | null;
    roomId?: string | null;
    bedId?: string | null;
    pricingBasis?: PricingBasis;
  }): Promise<PricingRuleRecord | null> {
    const targetDay = parseIsoDateToEpochDay(input.onDate);
    let basis = input.pricingBasis;
    if (!basis && input.roomId) {
      const rm = await this.store.findRoomById(input.roomId);
      basis = rm?.pricingBasis ?? 'PER_BED';
    }
    basis = basis ?? 'PER_BED';

    const rules = await this.store.listPricingRules();
    const activeForCycleAndDate = rules.filter((r) => {
      if (!r.isActive || r.billingCycle !== input.billingCycle) return false;
      const fromDay = parseIsoDateToEpochDay(r.effectiveFrom);
      const toDay = r.effectiveTo
        ? parseIsoDateToEpochDay(r.effectiveTo)
        : Number.MAX_SAFE_INTEGER;
      return targetDay >= fromDay && targetDay <= toDay;
    });

    const matchers: Array<{
      scope: PricingScope;
      pred: (r: PricingRuleRecord) => boolean;
    }> = [
      ...(basis === 'PER_BED'
        ? [
            {
              scope: 'BED' as const,
              pred: (r: PricingRuleRecord) =>
                Boolean(input.bedId && r.bedId === input.bedId),
            },
          ]
        : []),
      {
        scope: 'ROOM',
        pred: (r) => Boolean(input.roomId && r.roomId === input.roomId),
      },
      {
        scope: 'ROOM_TYPE',
        pred: (r) =>
          Boolean(
            input.roomType &&
              r.roomType === input.roomType.toUpperCase() &&
              (!r.buildingId || r.buildingId === input.buildingId)
          ),
      },
      {
        scope: 'BUILDING',
        pred: (r) =>
          Boolean(input.buildingId && r.buildingId === input.buildingId),
      },
      { scope: 'HOSTEL_DEFAULT', pred: () => true },
    ];

    for (const m of matchers) {
      const matched = activeForCycleAndDate
        .filter((r) => r.scope === m.scope && m.pred(r))
        .sort((a, b) =>
          b.effectiveFrom.localeCompare(a.effectiveFrom)
        )[0];
      if (matched) return matched;
    }

    return null;
  }

  async resolveAccommodationPricingBreakdown(input: {
    roomId: string;
    bedId?: string | null;
    billingCycle: BillingCycle;
    onDate: string;
  }): Promise<{
    roomId: string;
    bedId: string | null;
    pricingBasis: PricingBasis;
    billingCycle: BillingCycle;
    onDate: string;
    roomTypeDefaultRule: PricingRuleRecord | null;
    buildingRule: PricingRuleRecord | null;
    hostelDefaultRule: PricingRuleRecord | null;
    roomOverrideRule: PricingRuleRecord | null;
    bedOverrideRule: PricingRuleRecord | null;
    resolvedRule: PricingRuleRecord | null;
    resolvedAmountPaise: number | null;
    resolvedSource: PricingScope | 'NONE';
    history: PricingRuleRecord[];
  }> {
    const room = await this.store.findRoomById(input.roomId);
    if (!room) {
      throw new AppError('NOT_FOUND', 'Room not found.', 404);
    }
    const basis: PricingBasis = room.pricingBasis ?? 'PER_BED';
    const targetDay = parseIsoDateToEpochDay(input.onDate);
    const allRules = await this.store.listPricingRules();

    const activeOnDate = allRules.filter((r) => {
      if (!r.isActive || r.billingCycle !== input.billingCycle) return false;
      const fromDay = parseIsoDateToEpochDay(r.effectiveFrom);
      const toDay = r.effectiveTo
        ? parseIsoDateToEpochDay(r.effectiveTo)
        : Number.MAX_SAFE_INTEGER;
      return targetDay >= fromDay && targetDay <= toDay;
    });

    const latest = (arr: PricingRuleRecord[]) =>
      arr.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ??
      null;

    const bedOverrideRule =
      basis === 'PER_BED' && input.bedId
        ? latest(
            activeOnDate.filter(
              (r) => r.scope === 'BED' && r.bedId === input.bedId
            )
          )
        : null;
    const roomOverrideRule = latest(
      activeOnDate.filter((r) => r.scope === 'ROOM' && r.roomId === room.id)
    );
    const roomTypeDefaultRule = latest(
      activeOnDate.filter(
        (r) =>
          r.scope === 'ROOM_TYPE' &&
          r.roomType === room.roomType.toUpperCase() &&
          (!r.buildingId || r.buildingId === room.buildingId)
      )
    );
    const buildingRule = room.buildingId
      ? latest(
          activeOnDate.filter(
            (r) => r.scope === 'BUILDING' && r.buildingId === room.buildingId
          )
        )
      : null;
    const hostelDefaultRule = latest(
      activeOnDate.filter((r) => r.scope === 'HOSTEL_DEFAULT')
    );

    const resolvedRule =
      bedOverrideRule ??
      roomOverrideRule ??
      roomTypeDefaultRule ??
      buildingRule ??
      hostelDefaultRule ??
      null;

    const history = allRules.filter(
      (r) =>
        (input.bedId && r.scope === 'BED' && r.bedId === input.bedId) ||
        (r.scope === 'ROOM' && r.roomId === room.id) ||
        (r.scope === 'ROOM_TYPE' &&
          r.roomType === room.roomType.toUpperCase() &&
          (!r.buildingId || r.buildingId === room.buildingId)) ||
        (room.buildingId &&
          r.scope === 'BUILDING' &&
          r.buildingId === room.buildingId) ||
        r.scope === 'HOSTEL_DEFAULT'
    );

    return {
      roomId: room.id,
      bedId: input.bedId ?? null,
      pricingBasis: basis,
      billingCycle: input.billingCycle,
      onDate: input.onDate,
      roomTypeDefaultRule,
      buildingRule,
      hostelDefaultRule,
      roomOverrideRule,
      bedOverrideRule,
      resolvedRule,
      resolvedAmountPaise: resolvedRule?.amountPaise ?? null,
      resolvedSource: resolvedRule?.scope ?? 'NONE',
      history,
    };
  }

  async previewBulkPricing(input: {
    targetScope: 'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED';
    targetIds: string[];
    roomTypes?: string[];
    billingCycle: BillingCycle;
    mode: 'INCREASE' | 'DECREASE' | 'SET';
    amountPaise: number;
    effectiveFrom: string;
  }): Promise<{
    billingCycle: BillingCycle;
    effectiveFrom: string;
    items: Array<{
      scope: PricingScope;
      targetId: string;
      label: string;
      currentAmountPaise: number | null;
      proposedAmountPaise: number;
      deltaPaise: number;
    }>;
  }> {
    assertNonNegativePaise(input.amountPaise, 'Bulk pricing amount');
    parseIsoDateToEpochDay(input.effectiveFrom);

    const [buildings, rooms, beds] = await Promise.all([
      this.store.listBuildings(),
      this.store.listRooms(),
      this.store.listBeds(),
    ]);

    const items: Array<{
      scope: PricingScope;
      targetId: string;
      label: string;
      currentAmountPaise: number | null;
      proposedAmountPaise: number;
      deltaPaise: number;
    }> = [];

    const computeProposed = (current: number | null): number => {
      const base = current ?? 0;
      if (input.mode === 'SET') return input.amountPaise;
      if (input.mode === 'INCREASE') return base + input.amountPaise;
      const decreased = base - input.amountPaise;
      if (decreased < 0) {
        throw new AppError(
          'INVALID_AMOUNT',
          'Decreased tariff cannot be negative.',
          400
        );
      }
      return decreased;
    };

    if (input.targetScope === 'ROOM_TYPE') {
      const types = input.roomTypes ?? input.targetIds;
      for (const rt of types) {
        const norm = rt.trim().toUpperCase();
        if (!norm) continue;
        const currentRule = await this.resolveAccommodationPricing({
          billingCycle: input.billingCycle,
          onDate: input.effectiveFrom,
          roomType: norm,
        });
        const cur = currentRule?.scope === 'ROOM_TYPE' ? currentRule.amountPaise : null;
        const next = computeProposed(cur);
        items.push({
          scope: 'ROOM_TYPE',
          targetId: norm,
          label: `Room Type: ${norm}`,
          currentAmountPaise: cur,
          proposedAmountPaise: next,
          deltaPaise: next - (cur ?? 0),
        });
      }
    } else if (input.targetScope === 'BUILDING') {
      for (const id of input.targetIds) {
        const b = buildings.find((x) => x.id === id);
        if (!b) throw new AppError('NOT_FOUND', `Building ${id} not found.`, 404);
        const currentRule = await this.resolveAccommodationPricing({
          billingCycle: input.billingCycle,
          onDate: input.effectiveFrom,
          buildingId: b.id,
        });
        const cur = currentRule?.scope === 'BUILDING' ? currentRule.amountPaise : null;
        const next = computeProposed(cur);
        items.push({
          scope: 'BUILDING',
          targetId: b.id,
          label: `Building: ${b.name} (${b.code})`,
          currentAmountPaise: cur,
          proposedAmountPaise: next,
          deltaPaise: next - (cur ?? 0),
        });
      }
    } else if (input.targetScope === 'ROOM') {
      for (const id of input.targetIds) {
        const r = rooms.find((x) => x.id === id);
        if (!r) throw new AppError('NOT_FOUND', `Room ${id} not found.`, 404);
        const currentRule = await this.resolveAccommodationPricing({
          billingCycle: input.billingCycle,
          onDate: input.effectiveFrom,
          buildingId: r.buildingId,
          roomType: r.roomType,
          roomId: r.id,
          pricingBasis: r.pricingBasis ?? 'PER_BED',
        });
        const cur = currentRule?.amountPaise ?? null;
        const next = computeProposed(cur);
        items.push({
          scope: 'ROOM',
          targetId: r.id,
          label: `${r.blockName} · Room ${r.roomNumber} (${r.pricingBasis ?? 'PER_BED'})`,
          currentAmountPaise: cur,
          proposedAmountPaise: next,
          deltaPaise: next - (cur ?? 0),
        });
      }
    } else if (input.targetScope === 'BED') {
      for (const id of input.targetIds) {
        const bed = beds.find((x) => x.id === id);
        if (!bed) throw new AppError('NOT_FOUND', `Bed ${id} not found.`, 404);
        const r = rooms.find((x) => x.id === bed.roomId);
        if (r && (r.pricingBasis ?? 'PER_BED') === 'PER_ROOM') {
          throw new AppError(
            'PER_ROOM_BED_PRICING_FORBIDDEN',
            `Bed ${bed.bedCode} belongs to Per Room accommodation ${r.roomNumber} and cannot receive bed-level pricing.`,
            400
          );
        }
        const currentRule = await this.resolveAccommodationPricing({
          billingCycle: input.billingCycle,
          onDate: input.effectiveFrom,
          buildingId: r?.buildingId ?? null,
          roomType: r?.roomType ?? null,
          roomId: r?.id ?? null,
          bedId: bed.id,
          pricingBasis: 'PER_BED',
        });
        const cur = currentRule?.amountPaise ?? null;
        const next = computeProposed(cur);
        items.push({
          scope: 'BED',
          targetId: bed.id,
          label: `Room ${r?.roomNumber ?? '?'} · Bed ${bed.bedCode}`,
          currentAmountPaise: cur,
          proposedAmountPaise: next,
          deltaPaise: next - (cur ?? 0),
        });
      }
    }

    return {
      billingCycle: input.billingCycle,
      effectiveFrom: input.effectiveFrom,
      items,
    };
  }

  async applyBulkPricing(input: {
    actorUserId: string;
    targetScope: 'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED';
    targetIds: string[];
    roomTypes?: string[];
    billingCycle: BillingCycle;
    mode: 'INCREASE' | 'DECREASE' | 'SET';
    amountPaise: number;
    effectiveFrom: string;
    confirmExplicit: boolean;
    notes?: string | null;
    requestId?: string | null;
  }): Promise<{ createdRules: PricingRuleRecord[] }> {
    if (!input.confirmExplicit) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Explicit confirmation is required before applying bulk pricing.',
        400
      );
    }
    const preview = await this.previewBulkPricing(input);
    if (preview.items.length === 0) {
      throw new AppError(
        'INVALID_INPUT',
        'No valid targets selected for bulk pricing.',
        400
      );
    }

    const createdRules: PricingRuleRecord[] = [];
    try {
      for (const item of preview.items) {
        const rule = await this.createPricingRule({
          actorUserId: input.actorUserId,
          scope: item.scope,
          buildingId: item.scope === 'BUILDING' ? item.targetId : null,
          roomType: item.scope === 'ROOM_TYPE' ? item.targetId : null,
          roomId: item.scope === 'ROOM' ? item.targetId : null,
          bedId: item.scope === 'BED' ? item.targetId : null,
          billingCycle: input.billingCycle,
          amountPaise: item.proposedAmountPaise,
          effectiveFrom: input.effectiveFrom,
          notes:
            input.notes?.trim() ||
            `Bulk ${input.mode.toLowerCase()} (${input.billingCycle})`,
          autoClosePrevious: true,
          requestId: input.requestId ?? null,
        });
        createdRules.push(rule);
      }
    } catch (err) {
      for (const r of createdRules) {
        await this.store.deletePricingRuleById?.(r.id);
      }
      throw err;
    }

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'BULK_PRICING_APPLIED',
      entityType: 'accommodation_pricing_rules',
      entityId: createdRules[0]?.id ?? null,
      newValueJson: {
        targetScope: input.targetScope,
        billingCycle: input.billingCycle,
        mode: input.mode,
        effectiveFrom: input.effectiveFrom,
        affectedCount: createdRules.length,
        ruleIds: createdRules.map((r) => r.id),
      },
      requestId: input.requestId ?? null,
    });

    return { createdRules };
  }

  async resolveEffectiveStudentRate(
    studentId: string,
    billingCycle: BillingCycle,
    onDate: string
  ): Promise<EffectiveStudentRateSummary> {
    const student = await this.store.findStudentById(studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }

    const activeOverride = await this.store.findActiveOverride(
      studentId,
      onDate
    );
    const assignments = await this.store.listAssignments(studentId);
    const matchingCycleAssignment =
      assignments.find(
        (a) => a.isActive && a.billingCycle === billingCycle
      ) ?? null;
    const anyActiveAssignment =
      matchingCycleAssignment ?? assignments.find((a) => a.isActive) ?? null;

    const alloc = student.currentAllocation;
    const pricingRule = await this.resolveAccommodationPricing({
      billingCycle,
      onDate,
      buildingId: alloc?.buildingId ?? null,
      roomType: alloc?.roomType ?? null,
      roomId: alloc?.roomId ?? null,
      bedId: alloc?.bedId ?? null,
    });

    const plan = anyActiveAssignment?.feePlanId
      ? await this.store.findFeePlanById(anyActiveAssignment.feePlanId)
      : null;

    const standardAmountPaise =
      matchingCycleAssignment?.standardAmountPaise ??
      pricingRule?.amountPaise ??
      anyActiveAssignment?.standardAmountPaise ??
      plan?.defaultAmountPaise ??
      0;

    if (activeOverride) {
      return {
        standardAmountPaise,
        effectiveAmountPaise: activeOverride.adjustedAmountPaise,
        source: 'OVERRIDE',
        currency: activeOverride.currency,
        billingCycle,
        activeOverride,
        pricingRule,
        assignment: anyActiveAssignment,
      };
    }

    if (matchingCycleAssignment) {
      return {
        standardAmountPaise: matchingCycleAssignment.standardAmountPaise,
        effectiveAmountPaise: matchingCycleAssignment.standardAmountPaise,
        source: 'ASSIGNMENT',
        currency: matchingCycleAssignment.currency,
        billingCycle: matchingCycleAssignment.billingCycle,
        activeOverride: null,
        pricingRule,
        assignment: matchingCycleAssignment,
      };
    }

    if (pricingRule) {
      return {
        standardAmountPaise: pricingRule.amountPaise,
        effectiveAmountPaise: pricingRule.amountPaise,
        source: 'PRICING_RULE',
        currency: pricingRule.currency,
        billingCycle,
        activeOverride: null,
        pricingRule,
        assignment: anyActiveAssignment,
      };
    }

    if (anyActiveAssignment) {
      return {
        standardAmountPaise: anyActiveAssignment.standardAmountPaise,
        effectiveAmountPaise: anyActiveAssignment.standardAmountPaise,
        source: 'ASSIGNMENT',
        currency: anyActiveAssignment.currency,
        billingCycle: anyActiveAssignment.billingCycle,
        activeOverride: null,
        pricingRule: null,
        assignment: anyActiveAssignment,
      };
    }

    if (plan) {
      return {
        standardAmountPaise: plan.defaultAmountPaise,
        effectiveAmountPaise: plan.defaultAmountPaise,
        source: 'ASSIGNMENT',
        currency: plan.currency,
        billingCycle: plan.billingCycle,
        activeOverride: null,
        pricingRule: null,
        assignment: null,
      };
    }

    return {
      standardAmountPaise: 0,
      effectiveAmountPaise: 0,
      source: 'NONE',
      currency: 'INR',
      billingCycle,
      activeOverride: null,
      pricingRule: null,
      assignment: null,
    };
  }

  async assignFeePlanToStudent(input: {
    actorUserId: string;
    studentId: string;
    feePlanId: string;
    billingCycle?: BillingCycle;
    effectiveFrom: string;
    requestId?: string | null;
  }): Promise<FeeAssignmentRecord> {
    parseIsoDateToEpochDay(input.effectiveFrom);
    const student = await this.store.findStudentById(input.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }
    const plan = await this.store.findFeePlanById(input.feePlanId);
    if (!plan) {
      throw new AppError('NOT_FOUND', 'Fee plan not found.', 404);
    }

    const cycle = input.billingCycle ?? plan.billingCycle;
    const alloc = student.currentAllocation;
    const roomPrice = await this.resolveAccommodationPricing({
      billingCycle: cycle,
      onDate: input.effectiveFrom,
      buildingId: alloc?.buildingId ?? null,
      roomType: alloc?.roomType ?? null,
      roomId: alloc?.roomId ?? null,
      bedId: alloc?.bedId ?? null,
    });

    const standardAmountPaise =
      roomPrice?.amountPaise ?? plan.defaultAmountPaise;
    const assignment = await this.store.upsertStudentAssignment({
      studentId: student.studentId,
      feePlanId: plan.id,
      billingCycle: cycle,
      standardAmountPaise,
      currency: plan.currency,
      effectiveFrom: input.effectiveFrom,
      actorUserId: input.actorUserId,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'STUDENT_FEE_ASSIGNED',
      entityType: 'student_fee_assignments',
      entityId: assignment.id,
      newValueJson: {
        studentId: student.studentId,
        feePlanId: plan.id,
        billingCycle: cycle,
        standardAmountPaise,
      },
      requestId: input.requestId ?? null,
    });

    return assignment;
  }

  async assignAgreedRateToStudent(input: {
    actorUserId: string;
    studentId: string;
    feePlanId?: string | null;
    billingCycle: BillingCycle;
    standardAmountPaise: number;
    calculatedAmountPaise: number;
    currency?: string;
    effectiveFrom: string;
    priceAdjustmentReason?: string | null;
    requestId?: string | null;
  }): Promise<FeeAssignmentRecord> {
    parseIsoDateToEpochDay(input.effectiveFrom);
    assertNonNegativePaise(input.standardAmountPaise, 'Final agreed price');
    if (input.standardAmountPaise > 100_000_000) {
      throw new AppError(
        'INVALID_INPUT',
        'Final price exceeds maximum allowed limit.',
        400
      );
    }
    const student = await this.store.findStudentById(input.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }

    const assignment = await this.store.upsertStudentAssignment({
      studentId: student.studentId,
      feePlanId: input.feePlanId ?? null,
      billingCycle: input.billingCycle,
      standardAmountPaise: input.standardAmountPaise,
      currency: input.currency ?? 'INR',
      effectiveFrom: input.effectiveFrom,
      actorUserId: input.actorUserId,
    });

    const isCustomAdjusted =
      input.standardAmountPaise !== input.calculatedAmountPaise ||
      Boolean(input.priceAdjustmentReason?.trim());

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: isCustomAdjusted
        ? 'STUDENT_AGREED_PRICE_ADJUSTED'
        : 'STUDENT_FEE_ASSIGNED',
      entityType: 'student_fee_assignments',
      entityId: assignment.id,
      previousValueJson: isCustomAdjusted
        ? { calculatedAmountPaise: input.calculatedAmountPaise }
        : undefined,
      newValueJson: {
        studentId: student.studentId,
        feePlanId: input.feePlanId ?? null,
        billingCycle: input.billingCycle,
        calculatedAmountPaise: input.calculatedAmountPaise,
        finalAgreedAmountPaise: input.standardAmountPaise,
        currency: input.currency ?? 'INR',
        effectiveFrom: input.effectiveFrom,
      },
      reason: input.priceAdjustmentReason?.trim() || null,
      requestId: input.requestId ?? null,
    });

    return assignment;
  }

  async listAssignments(studentId?: string): Promise<FeeAssignmentRecord[]> {
    return this.store.listAssignments(studentId);
  }

  /**
   * Creates an individual student fee override while NEVER altering the original
   * standard fee rules/plan and maintaining full previous override chain + audit trail.
   */
  async createStudentFeeOverride(input: {
    actorUserId: string;
    studentId: string;
    adjustedAmountPaise: number;
    reason: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    requestId?: string | null;
  }): Promise<FeeOverrideRecord> {
    assertNonNegativePaise(input.adjustedAmountPaise, 'Adjusted fee');
    parseIsoDateToEpochDay(input.effectiveFrom);
    if (input.effectiveTo) {
      if (
        parseIsoDateToEpochDay(input.effectiveTo) <
        parseIsoDateToEpochDay(input.effectiveFrom)
      ) {
        throw new AppError(
          'INVALID_DATE_RANGE',
          'Override expiry date must be on or after effectiveFrom.',
          400
        );
      }
    }

    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'A clear reason is required for every student fee override.',
        400
      );
    }

    const student = await this.store.findStudentById(input.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }

    const assignments = await this.store.listAssignments(input.studentId);
    const activeAssignment = assignments.find((a) => a.isActive) ?? null;
    const cycle: BillingCycle = activeAssignment?.billingCycle ?? 'MONTHLY';

    const baselineRate = await this.resolveEffectiveStudentRate(
      input.studentId,
      cycle,
      input.effectiveFrom
    );

    const existingOverrides = await this.store.listOverrides(input.studentId);
    const currentActiveOverride =
      existingOverrides.find((o) => o.isActive) ?? null;

    const originalStandardAmountPaise =
      baselineRate.standardAmountPaise > 0
        ? baselineRate.standardAmountPaise
        : (activeAssignment?.standardAmountPaise ?? 0);

    const created = await this.store.createFeeOverride({
      studentId: input.studentId,
      assignmentId: activeAssignment?.id ?? null,
      originalStandardAmountPaise,
      adjustedAmountPaise: input.adjustedAmountPaise,
      currency: activeAssignment?.currency ?? 'INR',
      reason,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo ?? null,
      previousOverrideId: currentActiveOverride?.id ?? null,
      actorUserId: input.actorUserId,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'STUDENT_FEE_OVERRIDE_CREATED',
      entityType: 'student_fee_overrides',
      entityId: created.id,
      previousValueJson: {
        originalStandardAmountPaise,
        previousOverrideAmountPaise:
          currentActiveOverride?.adjustedAmountPaise ?? null,
      },
      newValueJson: {
        adjustedAmountPaise: created.adjustedAmountPaise,
        effectiveFrom: created.effectiveFrom,
        effectiveTo: created.effectiveTo,
      },
      reason,
      requestId: input.requestId ?? null,
    });

    return created;
  }

  async listOverrides(studentId?: string): Promise<FeeOverrideRecord[]> {
    return this.store.listOverrides(studentId);
  }

  /**
   * Transitions a student's accommodation (admission, room change, bed change,
   * building transfer, or checkout) and optionally generates a deterministic pro-rata preview.
   */
  async recordAllocationAndPreviewProRata(input: {
    actorUserId: string;
    studentId: string;
    eventType: AllocationEventType;
    effectiveDate: string;
    newRoomId?: string | null;
    newBedId?: string | null;
    billingCycle?: BillingCycle;
    notes?: string | null;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }): Promise<{
    allocation: AllocationHistoryRecord;
    proRataPreview: ProRataCalculationRecord | null;
  }> {
    parseIsoDateToEpochDay(input.effectiveDate);

    if (input.idempotencyKey) {
      const existingAlloc = await this.store.findAllocationByIdempotencyKey(
        input.idempotencyKey
      );
      if (existingAlloc) {
        const existingProRata =
          await this.store.findProRataByIdempotencyKey(
            `event:${existingAlloc.id}`
          );
        return {
          allocation: existingAlloc,
          proRataPreview: existingProRata,
        };
      }
    }

    const student = await this.store.findStudentById(input.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }

    const prevAlloc = student.currentAllocation;
    const assignments = await this.store.listAssignments(student.studentId);
    const activeAssignment = assignments.find((a) => a.isActive) ?? null;
    const cycle: BillingCycle =
      input.billingCycle ?? activeAssignment?.billingCycle ?? 'MONTHLY';

    // Capture previous rate before mutating bed allocation
    const prevRateSummary = await this.resolveEffectiveStudentRate(
      student.studentId,
      cycle,
      input.effectiveDate
    );
    const prevLabel = prevAlloc
      ? `${prevAlloc.buildingName ?? 'Main'} · Room ${prevAlloc.roomNumber ?? 'N/A'} · Bed ${prevAlloc.bedCode ?? 'N/A'}`
      : null;

    let targetBuildingId: string | null = null;
    let targetRoomId: string | null = null;
    let targetBedId: string | null = null;
    let newLabel: string | null = null;
    let newRatePaise = 0;

    if (input.eventType !== 'CHECKOUT') {
      if (!input.newBedId) {
        throw new AppError(
          'INVALID_INPUT',
          'newBedId is required for admissions, room changes, bed changes, and transfers.',
          400
        );
      }
      const bed = await this.store.findBedById(input.newBedId);
      if (!bed) {
        throw new AppError('NOT_FOUND', 'Target bed not found.', 404);
      }
      if (
        bed.status === 'OCCUPIED' &&
        bed.assignedStudentId &&
        bed.assignedStudentId !== student.studentId
      ) {
        throw new AppError(
          'BED_ALREADY_OCCUPIED',
          'Selected bed is already assigned to another student.',
          409
        );
      }
      const room = await this.store.findRoomById(bed.roomId);
      if (!room) {
        throw new AppError('NOT_FOUND', 'Target room not found.', 404);
      }
      if (input.newRoomId && input.newRoomId !== room.id) {
        throw new AppError(
          'INVALID_INPUT',
          'Target bed does not belong to the specified room.',
          400
        );
      }

      targetBedId = bed.id;
      targetRoomId = room.id;
      targetBuildingId = room.buildingId;
      const bld = room.buildingId
        ? await this.store.findBuildingById(room.buildingId)
        : null;
      newLabel = `${bld?.name ?? room.blockName} · Room ${room.roomNumber} · Bed ${bed.bedCode}`;

      // Active student fee override takes precedence if active; otherwise look up new accommodation pricing rule
      if (prevRateSummary.activeOverride) {
        newRatePaise = prevRateSummary.activeOverride.adjustedAmountPaise;
      } else {
        const nextPrice = await this.resolveAccommodationPricing({
          billingCycle: cycle,
          onDate: input.effectiveDate,
          buildingId: targetBuildingId,
          roomType: room.roomType,
          roomId: targetRoomId,
          bedId: targetBedId,
        });
        newRatePaise =
          nextPrice?.amountPaise ?? prevRateSummary.standardAmountPaise;
      }
    }

    const allocation = await this.store.applyAllocationTransition({
      studentId: student.studentId,
      eventType: input.eventType,
      effectiveFrom: input.effectiveDate,
      newBuildingId: targetBuildingId,
      newRoomId: targetRoomId,
      newBedId: targetBedId,
      previousAllocationId: prevAlloc?.allocationId ?? null,
      previousBedId: prevAlloc?.bedId ?? null,
      notes: input.notes?.trim() || null,
      idempotencyKey: input.idempotencyKey ?? null,
      actorUserId: input.actorUserId,
    });

    const period = resolveBillingPeriodBounds(cycle, input.effectiveDate);
    const existingPeriodInvoice =
      await this.store.findLatestInvoiceForPeriod(
        student.studentId,
        period.periodStart,
        period.periodEnd
      );

    const baselineBilledPaise =
      input.eventType === 'ADMISSION'
        ? 0
        : existingPeriodInvoice
          ? existingPeriodInvoice.subtotalPaise
          : prevRateSummary.effectiveAmountPaise;

    const breakdown = calculateProRata({
      eventType: input.eventType,
      billingCycle: cycle,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      effectiveDate: input.effectiveDate,
      previousAccommodationLabel: prevLabel,
      previousRatePaise: prevRateSummary.effectiveAmountPaise,
      newAccommodationLabel: newLabel,
      newRatePaise,
      baselineBilledPaise,
    });

    const proRataPreview = await this.store.saveProRataCalculation({
      studentId: student.studentId,
      allocationId: allocation.id,
      feeRecordId: existingPeriodInvoice?.id ?? null,
      breakdown,
      mode: 'AUTOMATIC',
      status: 'PREVIEWED',
      idempotencyKey: `event:${allocation.id}`,
      postedByUserId: null,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: `ALLOCATION_${input.eventType}`,
      entityType: 'student_bed_allocations',
      entityId: allocation.id,
      newValueJson: {
        studentId: student.studentId,
        effectiveDate: input.effectiveDate,
        newAccommodation: newLabel,
        netAdjustmentPaise: breakdown.netAdjustmentPaise,
      },
      requestId: input.requestId ?? null,
    });

    return { allocation, proRataPreview };
  }

  /**
   * Computes an automatic pro-rata calculation preview on demand without changing balances.
   */
  async previewProRataCalculation(input: {
    actorUserId: string;
    studentId: string;
    eventType: AllocationEventType;
    billingCycle: BillingCycle;
    periodStart: string;
    periodEnd: string;
    effectiveDate: string;
    previousAccommodationLabel?: string | null;
    previousRatePaise: number;
    newAccommodationLabel?: string | null;
    newRatePaise: number;
    baselineBilledPaise?: number;
    idempotencyKey?: string | null;
  }): Promise<ProRataCalculationRecord> {
    const key =
      input.idempotencyKey?.trim() ||
      `preview:${input.studentId}:${input.eventType}:${input.effectiveDate}:${input.periodStart}:${input.periodEnd}:${input.previousRatePaise}:${input.newRatePaise}`;

    const existing = await this.store.findProRataByIdempotencyKey(key);
    if (existing) {
      return existing;
    }

    const breakdown = calculateProRata({
      eventType: input.eventType,
      billingCycle: input.billingCycle,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      effectiveDate: input.effectiveDate,
      previousAccommodationLabel: input.previousAccommodationLabel ?? null,
      previousRatePaise: input.previousRatePaise,
      newAccommodationLabel: input.newAccommodationLabel ?? null,
      newRatePaise: input.newRatePaise,
      baselineBilledPaise: input.baselineBilledPaise,
    });

    const existingPeriodInvoice =
      await this.store.findLatestInvoiceForPeriod(
        input.studentId,
        input.periodStart,
        input.periodEnd
      );

    return this.store.saveProRataCalculation({
      studentId: input.studentId,
      allocationId: null,
      feeRecordId: existingPeriodInvoice?.id ?? null,
      breakdown,
      mode: 'AUTOMATIC',
      status: 'PREVIEWED',
      idempotencyKey: key,
      postedByUserId: null,
    });
  }

  /**
   * Confirms & posts a previewed Automatic Pro-Rata calculation as an immutable adjustment
   * without overwriting previously issued base line items or successful payments.
   * Rejects duplicate posting for the same calculation or linked allocation event.
   */
  async confirmAndPostProRata(input: {
    actorUserId: string;
    proRataCalculationId: string;
    feeRecordId?: string | null;
    dueDate?: string;
    requestId?: string | null;
  }): Promise<{
    proRata: ProRataCalculationRecord;
    adjustment: BillingAdjustmentRecord | null;
    invoice: InvoiceRecord;
  }> {
    const proRata = await this.store.findProRataById(
      input.proRataCalculationId
    );
    if (!proRata) {
      throw new AppError(
        'NOT_FOUND',
        'Pro-rata calculation record not found.',
        404
      );
    }

    const existingAdj = await this.store.findAdjustmentByProRataId(proRata.id);
    if (proRata.status === 'POSTED' || existingAdj) {
      throw new AppError(
        'DUPLICATE_PRO_RATA_POST',
        'This pro-rata event has already been posted to billing.',
        409
      );
    }

    if (proRata.allocationId) {
      const manualDup = await this.store.findAdjustmentByIdempotencyKey(
        `event:${proRata.allocationId}`
      );
      if (manualDup) {
        throw new AppError(
          'DUPLICATE_EVENT_ADJUSTMENT',
          'A manual adjustment already exists for this accommodation event.',
          409
        );
      }
    }

    const student = await this.store.findStudentById(proRata.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }

    const b = proRata.breakdownJson;
    let targetInvoice =
      (input.feeRecordId
        ? await this.store.findInvoiceById(input.feeRecordId)
        : null) ??
      (proRata.feeRecordId
        ? await this.store.findInvoiceById(proRata.feeRecordId)
        : null) ??
      (await this.store.findLatestInvoiceForPeriod(
        proRata.studentId,
        b.periodStart,
        b.periodEnd
      ));

    // For mid-cycle admission (or when no period invoice exists yet), issue a fresh pro-rated invoice cleanly
    if (!targetInvoice) {
      const netDue = Math.max(0, b.recomputedTotalPaise);
      targetInvoice = await this.store.createInvoiceWithLineItems({
        studentId: student.studentId,
        feePlanId: null,
        invoiceNumber: `INV-${proRata.billingCycle.slice(0, 3)}-${proRata.effectiveDate.replace(/-/g, '')}-${proRata.id.slice(0, 4).toUpperCase()}`,
        billingCycle: proRata.billingCycle,
        periodStart: b.periodStart,
        periodEnd: b.periodEnd,
        currency: 'INR',
        billingPeriodLabel: `${b.periodStart} to ${b.periodEnd}`,
        subtotalPaise: netDue,
        discountPaise: 0,
        lateFeePaise: 0,
        creditPaise: 0,
        amountDuePaise: netDue,
        dueDate: input.dueDate ?? b.periodEnd,
        idempotencyKey: `prorata-inv:${proRata.id}`,
        actorUserId: input.actorUserId,
        lines: [
          {
            kind: 'PRO_RATA_CHARGE',
            direction: 'DEBIT',
            description: `Pro-rated ${proRata.eventType.toLowerCase().replace('_', ' ')} charge (${b.newDaysCharged || b.previousDaysCharged}/${b.daysInPeriod} days)`,
            quantityDays:
              b.newDaysCharged > 0 ? b.newDaysCharged : b.previousDaysCharged,
            totalPeriodDays: b.daysInPeriod,
            unitRatePaise:
              b.newRatePaise > 0 ? b.newRatePaise : b.previousRatePaise,
            amountPaise: netDue,
            metadataJson: b as unknown as Record<string, unknown>,
          },
        ],
      });

      const posted = await this.store.markProRataPosted({
        id: proRata.id,
        feeRecordId: targetInvoice.id,
        postedByUserId: input.actorUserId,
        now: new Date(),
      });

      await this.store.recordAudit({
        actorUserId: input.actorUserId,
        action: 'PRO_RATA_INVOICE_POSTED',
        entityType: 'pro_rata_calculations',
        entityId: posted.id,
        newValueJson: {
          feeRecordId: targetInvoice.id,
          amountDuePaise: targetInvoice.amountDuePaise,
        },
        requestId: input.requestId ?? null,
      });

      await this.notifications.dispatchEvent({
        eventType: 'INVOICE_GENERATED',
        eventEntityKey: `invoice:${targetInvoice.id}`,
        studentId: student.studentId,
        recipientEmail: student.email,
        variables: {
          studentName: student.fullName,
          invoiceNumber: targetInvoice.invoiceNumber ?? targetInvoice.id,
          amount: `${targetInvoice.currency} ${(targetInvoice.amountDuePaise / 100).toFixed(2)}`,
          dueDate: targetInvoice.dueDate,
        },
      });

      return { proRata: posted, adjustment: null, invoice: targetInvoice };
    }

    let adjustment: BillingAdjustmentRecord | null = null;
    if (b.netAdjustmentPaise !== 0) {
      const direction: LedgerDirection =
        b.netAdjustmentPaise > 0 ? 'DEBIT' : 'CREDIT';
      const lineKind: InvoiceLineKind =
        direction === 'DEBIT' ? 'PRO_RATA_CHARGE' : 'PRO_RATA_CREDIT';
      const absPaise = Math.abs(b.netAdjustmentPaise);
      const reason = `Automatic pro-rata ${proRata.eventType.toLowerCase().replace(/_/g, ' ')} effective ${b.effectiveDate} (${b.previousDaysCharged}d old + ${b.newDaysCharged}d new of ${b.daysInPeriod}d)`;

      adjustment = await this.store.applyBillingAdjustment({
        studentId: student.studentId,
        feeRecordId: targetInvoice.id,
        proRataCalculationId: proRata.id,
        adjustmentType: 'TRANSFER_CHECKOUT_ADJUSTMENT',
        mode: 'AUTOMATIC',
        direction,
        amountPaise: absPaise,
        reason,
        lineKind,
        lineDescription: reason,
        idempotencyKey: proRata.allocationId
          ? `event:${proRata.allocationId}`
          : `prorata:${proRata.id}`,
        performedByUserId: input.actorUserId,
      });

      if (direction === 'CREDIT') {
        await this.notifications.dispatchEvent({
          eventType: 'REFUND_OR_CREDIT',
          eventEntityKey: `adj:${adjustment.id}`,
          studentId: student.studentId,
          recipientEmail: student.email,
          variables: {
            studentName: student.fullName,
            amount: `${targetInvoice.currency} ${(absPaise / 100).toFixed(2)}`,
            reason,
          },
        });
      }
    }

    const posted = await this.store.markProRataPosted({
      id: proRata.id,
      feeRecordId: targetInvoice.id,
      postedByUserId: input.actorUserId,
      now: new Date(),
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'PRO_RATA_ADJUSTMENT_POSTED',
      entityType: 'pro_rata_calculations',
      entityId: posted.id,
      newValueJson: {
        feeRecordId: targetInvoice.id,
        netAdjustmentPaise: b.netAdjustmentPaise,
      },
      requestId: input.requestId ?? null,
    });

    const refreshed =
      (await this.store.findInvoiceById(targetInvoice.id)) ?? targetInvoice;
    return { proRata: posted, adjustment, invoice: refreshed };
  }

  /**
   * Manual Adjustment Mode: allows Admin to apply additional charge, discount,
   * credit adjustment, billing correction, or manual transfer/checkout adjustment
   * with mandatory reason and immutable audit log. Prevents duplicate posting
   * if tied to an allocation event already billed via Automatic Mode.
   */
  async createManualAdjustment(input: {
    actorUserId: string;
    studentId: string;
    feeRecordId: string;
    adjustmentType: AdjustmentType;
    direction: LedgerDirection;
    amountPaise: number;
    reason: string;
    relatedAllocationId?: string | null;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }): Promise<{
    adjustment: BillingAdjustmentRecord;
    invoice: InvoiceRecord;
  }> {
    await this.requireFeature('INVOICES_AND_PAYMENTS');
    assertPositivePaise(input.amountPaise, 'Adjustment amount');
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'A clear reason is required for every manual billing adjustment.',
        400
      );
    }

    const effectiveKey = input.relatedAllocationId
      ? `event:${input.relatedAllocationId}`
      : (input.idempotencyKey?.trim() ?? null);

    if (effectiveKey) {
      const existingAdj =
        await this.store.findAdjustmentByIdempotencyKey(effectiveKey);
      if (existingAdj) {
        throw new AppError(
          'DUPLICATE_EVENT_ADJUSTMENT',
          'An adjustment for this event or idempotency key has already been recorded.',
          409
        );
      }
    }

    if (input.relatedAllocationId) {
      const autoProRata = await this.store.findProRataByIdempotencyKey(
        `event:${input.relatedAllocationId}`
      );
      if (autoProRata?.status === 'POSTED') {
        throw new AppError(
          'DUPLICATE_EVENT_ADJUSTMENT',
          'Automatic pro-rata adjustment has already been posted for this event.',
          409
        );
      }
    }

    const student = await this.store.findStudentById(input.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }
    const inv = await this.store.findInvoiceById(input.feeRecordId);
    if (!inv || inv.studentId !== student.studentId) {
      throw new AppError(
        'NOT_FOUND',
        'Invoice not found for this student.',
        404
      );
    }

    const kindMap: Record<AdjustmentType, InvoiceLineKind> = {
      ADDITIONAL_CHARGE: 'MANUAL_CHARGE',
      DISCOUNT: 'DISCOUNT',
      CREDIT_ADJUSTMENT: 'CREDIT_ADJUSTMENT',
      BILLING_CORRECTION: 'CORRECTION',
      TRANSFER_CHECKOUT_ADJUSTMENT:
        input.direction === 'DEBIT' ? 'PRO_RATA_CHARGE' : 'PRO_RATA_CREDIT',
    };

    const adjustment = await this.store.applyBillingAdjustment({
      studentId: student.studentId,
      feeRecordId: inv.id,
      proRataCalculationId: null,
      adjustmentType: input.adjustmentType,
      mode: 'MANUAL',
      direction: input.direction,
      amountPaise: input.amountPaise,
      reason,
      lineKind: kindMap[input.adjustmentType],
      lineDescription: `${input.adjustmentType.replace(/_/g, ' ')}: ${reason}`,
      idempotencyKey: effectiveKey,
      performedByUserId: input.actorUserId,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'MANUAL_BILLING_ADJUSTMENT',
      entityType: 'billing_adjustments',
      entityId: adjustment.id,
      previousValueJson: {
        outstandingPaise: adjustment.previousOutstandingPaise,
      },
      newValueJson: {
        outstandingPaise: adjustment.newOutstandingPaise,
        adjustmentType: adjustment.adjustmentType,
        direction: adjustment.direction,
        amountPaise: adjustment.amountPaise,
      },
      reason,
      requestId: input.requestId ?? null,
    });

    if (input.direction === 'CREDIT') {
      await this.notifications.dispatchEvent({
        eventType: 'REFUND_OR_CREDIT',
        eventEntityKey: `adj:${adjustment.id}`,
        studentId: student.studentId,
        recipientEmail: student.email,
        variables: {
          studentName: student.fullName,
          amount: `${inv.currency} ${(input.amountPaise / 100).toFixed(2)}`,
          reason,
        },
      });
    }

    const updated = (await this.store.findInvoiceById(inv.id)) ?? inv;
    return { adjustment, invoice: updated };
  }

  /**
   * Generates a billing invoice for a period using active student override OR room/bed pricing.
   * Prevents duplicate invoices for the same `(studentId, cycle, periodStart)` via idempotency key.
   */
  async generateStudentInvoice(input: {
    actorUserId: string;
    studentId: string;
    billingCycle: BillingCycle;
    periodAnchorDate: string;
    dueDate: string;
    applyLateFee?: boolean;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }): Promise<InvoiceRecord> {
    await this.requireFeature('INVOICES_AND_PAYMENTS');
    parseIsoDateToEpochDay(input.periodAnchorDate);
    parseIsoDateToEpochDay(input.dueDate);

    const period = resolveBillingPeriodBounds(
      input.billingCycle,
      input.periodAnchorDate
    );
    const idempKey =
      input.idempotencyKey?.trim() ||
      `inv:${input.studentId}:${input.billingCycle}:${period.periodStart}`;

    const existing = await this.store.findInvoiceByIdempotencyKey(idempKey);
    if (existing) {
      return existing;
    }

    const student = await this.store.findStudentById(input.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student not found.', 404);
    }

    const rate = await this.resolveEffectiveStudentRate(
      student.studentId,
      input.billingCycle,
      period.periodStart
    );
    const plan = rate.assignment?.feePlanId
      ? await this.store.findFeePlanById(rate.assignment.feePlanId)
      : null;

    // Respect actual residency dates inside period bounds (never charge outside residency window)
    const periodDays = daysBetweenInclusive(
      period.periodStart,
      period.periodEnd
    );
    const stayStart =
      student.checkInDate &&
      parseIsoDateToEpochDay(student.checkInDate) >
        parseIsoDateToEpochDay(period.periodStart)
        ? student.checkInDate
        : period.periodStart;
    const stayEnd =
      student.checkOutDate &&
      parseIsoDateToEpochDay(student.checkOutDate) <
        parseIsoDateToEpochDay(period.periodEnd)
        ? student.checkOutDate
        : period.periodEnd;

    const stayDays = daysBetweenInclusive(stayStart, stayEnd);
    const baseChargePaise =
      stayDays >= periodDays
        ? rate.effectiveAmountPaise
        : Math.round((rate.effectiveAmountPaise * stayDays) / periodDays);

    const discountPaise =
      !rate.activeOverride && plan ? plan.defaultDiscountPaise : 0;
    const lateFeePaise = input.applyLateFee && plan ? plan.lateFeePaise : 0;
    const netDuePaise = Math.max(
      0,
      baseChargePaise - discountPaise + lateFeePaise
    );

    const lines: Array<{
      kind: InvoiceLineKind;
      direction: LedgerDirection;
      description: string;
      quantityDays?: number | null;
      totalPeriodDays?: number | null;
      unitRatePaise?: number | null;
      amountPaise: number;
    }> = [
      {
        kind: stayDays < periodDays ? 'PRO_RATA_CHARGE' : 'BASE_FEE',
        direction: 'DEBIT',
        description: rate.activeOverride
          ? `Student override rate (${period.label})`
          : `Accommodation ${input.billingCycle.toLowerCase()} fee (${period.label})`,
        quantityDays: stayDays,
        totalPeriodDays: periodDays,
        unitRatePaise: rate.effectiveAmountPaise,
        amountPaise: baseChargePaise,
      },
    ];

    if (discountPaise > 0) {
      lines.push({
        kind: 'DISCOUNT',
        direction: 'CREDIT',
        description: 'Plan default discount',
        amountPaise: discountPaise,
      });
    }
    if (lateFeePaise > 0) {
      lines.push({
        kind: 'LATE_FEE',
        direction: 'DEBIT',
        description: 'Late payment fee',
        amountPaise: lateFeePaise,
      });
    }

    const inv = await this.store.createInvoiceWithLineItems({
      studentId: student.studentId,
      feePlanId: plan?.id ?? null,
      invoiceNumber: `INV-${period.label}-${student.studentCode}`,
      billingCycle: input.billingCycle,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      currency: rate.currency,
      billingPeriodLabel: period.label,
      subtotalPaise: baseChargePaise,
      discountPaise,
      lateFeePaise,
      creditPaise: 0,
      amountDuePaise: netDuePaise,
      dueDate: input.dueDate,
      idempotencyKey: idempKey,
      actorUserId: input.actorUserId,
      lines,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'INVOICE_GENERATED',
      entityType: 'student_fee_records',
      entityId: inv.id,
      newValueJson: {
        invoiceNumber: inv.invoiceNumber,
        amountDuePaise: inv.amountDuePaise,
        source: rate.source,
      },
      requestId: input.requestId ?? null,
    });

    await this.notifications.dispatchEvent({
      eventType: 'INVOICE_GENERATED',
      eventEntityKey: `invoice:${inv.id}`,
      studentId: student.studentId,
      recipientEmail: student.email,
      variables: {
        studentName: student.fullName,
        invoiceNumber: inv.invoiceNumber ?? inv.billingPeriodLabel,
        amount: `${inv.currency} ${(inv.amountDuePaise / 100).toFixed(2)}`,
        dueDate: inv.dueDate,
      },
    });

    return inv;
  }

  async listInvoices(studentId?: string): Promise<InvoiceRecord[]> {
    return this.store.listInvoices(studentId);
  }

  async getInvoiceDetails(feeRecordId: string): Promise<{
    invoice: InvoiceRecord;
    lines: InvoiceLineItemRecord[];
    payments: CapturedPaymentRecord[];
    attempts: PaymentAttemptRecord[];
    adjustments: BillingAdjustmentRecord[];
  }> {
    const invoice = await this.store.findInvoiceById(feeRecordId);
    if (!invoice) {
      throw new AppError('NOT_FOUND', 'Invoice not found.', 404);
    }
    const [lines, allPayments, allAttempts, allAdjustments] = await Promise.all([
      this.store.listInvoiceLineItems(invoice.id),
      this.store.listPayments(invoice.studentId),
      this.store.listPaymentAttempts(invoice.studentId),
      this.store.listAdjustments(invoice.studentId),
    ]);
    return {
      invoice,
      lines,
      payments: allPayments.filter((p) => p.feeRecordId === invoice.id),
      attempts: allAttempts.filter((a) => a.feeRecordId === invoice.id),
      adjustments: allAdjustments.filter((a) => a.feeRecordId === invoice.id),
    };
  }

  async listProRataCalculations(
    studentId?: string
  ): Promise<ProRataCalculationRecord[]> {
    return this.store.listProRataCalculations(studentId);
  }

  async listAdjustments(
    studentId?: string
  ): Promise<BillingAdjustmentRecord[]> {
    return this.store.listAdjustments(studentId);
  }

  async listPayments(studentId?: string): Promise<CapturedPaymentRecord[]> {
    return this.store.listPayments(studentId);
  }

  async listRefunds(studentId?: string): Promise<PaymentRefundRecord[]> {
    return this.store.listRefunds(studentId);
  }

  async listAuditLogs(limit = 100): Promise<FinancialAuditRecord[]> {
    return this.store.listAuditLogs(limit);
  }

  async dispatchDueDateReminders(asOfIsoDate: string): Promise<{
    upcomingSent: number;
    overdueSent: number;
  }> {
    const asOfDay = parseIsoDateToEpochDay(asOfIsoDate);
    const invoices = await this.store.listInvoices();
    let upcomingSent = 0;
    let overdueSent = 0;

    for (const inv of invoices) {
      const outstanding = inv.amountDuePaise - inv.amountPaidPaise;
      if (outstanding <= 0 || inv.status === 'WAIVED') continue;

      const dueDay = parseIsoDateToEpochDay(inv.dueDate);
      const student = await this.store.findStudentById(inv.studentId);
      if (!student) continue;

      if (asOfDay > dueDay) {
        const res = await this.notifications.dispatchEvent({
          eventType: 'OVERDUE_PAYMENT',
          eventEntityKey: `overdue:${inv.id}:${asOfIsoDate}`,
          studentId: student.studentId,
          recipientEmail: student.email,
          variables: {
            studentName: student.fullName,
            invoiceNumber: inv.invoiceNumber ?? inv.billingPeriodLabel,
            amount: `${inv.currency} ${(outstanding / 100).toFixed(2)}`,
            dueDate: inv.dueDate,
          },
        });
        overdueSent += res.sentCount;
      } else if (dueDay - asOfDay <= 5) {
        const res = await this.notifications.dispatchEvent({
          eventType: 'UPCOMING_DUE_DATE',
          eventEntityKey: `due:${inv.id}:${inv.dueDate}`,
          studentId: student.studentId,
          recipientEmail: student.email,
          variables: {
            studentName: student.fullName,
            invoiceNumber: inv.invoiceNumber ?? inv.billingPeriodLabel,
            amount: `${inv.currency} ${(outstanding / 100).toFixed(2)}`,
            dueDate: inv.dueDate,
          },
        });
        upcomingSent += res.sentCount;
      }
    }

    return { upcomingSent, overdueSent };
  }

  async getFinancialOverviewReport(
    asOfIsoDate: string = new Date().toISOString().slice(0, 10)
  ): Promise<FinancialReportOverview> {
    await this.requireFeature('FINANCIAL_REPORTS');
    const asOfDay = parseIsoDateToEpochDay(asOfIsoDate);
    const [students, invoices, payments, refunds, overrides] =
      await Promise.all([
        this.store.listStudents(),
        this.store.listInvoices(),
        this.store.listPayments(),
        this.store.listRefunds(),
        this.store.listOverrides(),
      ]);

    const revenueByCycle: Record<BillingCycle, number> = {
      MONTHLY: 0,
      QUARTERLY: 0,
      HALF_YEARLY: 0,
      ANNUAL: 0,
    };

    let totalInvoicedPaise = 0;
    let totalDiscountsPaise = 0;
    let totalCreditsPaise = 0;
    let totalOutstandingPaise = 0;
    let overdueInvoicesCount = 0;

    for (const inv of invoices) {
      totalInvoicedPaise += inv.amountDuePaise;
      totalDiscountsPaise += inv.discountPaise;
      totalCreditsPaise += inv.creditPaise;
      const outstanding = Math.max(0, inv.amountDuePaise - inv.amountPaidPaise);
      totalOutstandingPaise += outstanding;

      if (inv.billingCycle) {
        revenueByCycle[inv.billingCycle] += inv.amountPaidPaise;
      }
      if (
        outstanding > 0 &&
        inv.status !== 'WAIVED' &&
        parseIsoDateToEpochDay(inv.dueDate) < asOfDay
      ) {
        overdueInvoicesCount += 1;
      }
    }

    const totalCollectedPaise = payments
      .filter((p) => p.status === 'CAPTURED')
      .reduce((acc, p) => acc + p.amountPaise, 0);
    const totalRefundedPaise = refunds
      .filter((r) => r.status === 'PROCESSED')
      .reduce((acc, r) => acc + r.amountPaise, 0);

    const snap = await this.resolveSnapshot();
    const reportLevel: FeatureLevel = snap
      ? (snap.featureLevels.FINANCIAL_REPORTS ?? 'BASIC')
      : 'PREMIUM';
    const analyticsLevel: FeatureLevel | null = snap
      ? snap.features.ADVANCED_ANALYTICS
        ? (snap.featureLevels.ADVANCED_ANALYTICS ?? 'BASIC')
        : null
      : 'PREMIUM';
    const collectionRatePct =
      analyticsLevel && totalInvoicedPaise > 0
        ? Math.min(100, Math.round((totalCollectedPaise / totalInvoicedPaise) * 100))
        : analyticsLevel
          ? 0
          : null;

    return {
      totalStudents: students.length,
      activeResidents: students.filter((s) => s.residencyStatus === 'ACTIVE')
        .length,
      totalInvoicedPaise,
      totalCollectedPaise,
      totalRefundedPaise: reportLevel === 'BASIC' ? 0 : totalRefundedPaise,
      netRevenuePaise: Math.max(0, totalCollectedPaise - totalRefundedPaise),
      totalDiscountsPaise: reportLevel === 'BASIC' ? 0 : totalDiscountsPaise,
      totalCreditsPaise: reportLevel === 'PREMIUM' ? totalCreditsPaise : 0,
      totalOutstandingPaise,
      overdueInvoicesCount,
      activeOverridesCount:
        reportLevel === 'BASIC' ? 0 : overrides.filter((o) => o.isActive).length,
      revenueByCycle,
      reportLevel,
      analyticsLevel,
      collectionRatePct,
    };
  }

  async getStudentFinancialPortalSummary(userId: string) {
    const student = await this.store.findStudentByUserId(userId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student profile not found.', 404);
    }

    const [
      assignments,
      overrides,
      invoices,
      payments,
      paymentAttempts,
      cashRequests,
    ] = await Promise.all([
      this.store.listAssignments(student.studentId),
      this.store.listOverrides(student.studentId),
      this.store.listInvoices(student.studentId),
      this.store.listPayments(student.studentId),
      this.store.listPaymentAttempts(student.studentId),
      this.store.listCashPaymentRequests
        ? this.store.listCashPaymentRequests(student.studentId)
        : Promise.resolve([]),
    ]);

    const nonWaived = invoices.filter((i) => i.status !== 'WAIVED');
    const totalOutstandingPaise = nonWaived.reduce(
      (sum, inv) => sum + Math.max(0, inv.amountDuePaise - inv.amountPaidPaise),
      0
    );
    const totalPaidPaise = payments
      .filter((p) => p.status === 'CAPTURED')
      .reduce((sum, p) => sum + p.amountPaise, 0);
    const pendingRequestsCount = cashRequests.filter(
      (r) => r.status === 'PENDING_VERIFICATION'
    ).length;
    const unpaidSorted = nonWaived
      .filter((inv) => inv.amountDuePaise - inv.amountPaidPaise > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const nextDueDate = unpaidSorted[0]?.dueDate ?? null;

    return {
      student,
      activeAssignment: assignments.find((a) => a.isActive) ?? null,
      activeOverride: overrides.find((o) => o.isActive) ?? null,
      invoices,
      payments,
      paymentAttempts,
      cashRequests,
      summary: {
        totalOutstandingPaise,
        totalPaidPaise,
        pendingRequestsCount,
        nextDueDate,
      },
    };
  }

  async submitStudentCashPaymentRequest(input: {
    userId: string;
    feeRecordId: string;
    amountPaise: number;
    paymentDate: string;
    notes?: string | null;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }) {
    const student = await this.store.findStudentByUserId(input.userId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student profile not found.', 404);
    }

    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new AppError(
        'INVALID_AMOUNT',
        'Cash payment amount must be greater than zero.',
        400
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate.trim())) {
      throw new AppError(
        'INVALID_DATE',
        'Payment date must be in YYYY-MM-DD format.',
        400
      );
    }

    if (
      input.idempotencyKey &&
      this.store.findCashPaymentRequestByIdempotencyKey
    ) {
      const existing = await this.store.findCashPaymentRequestByIdempotencyKey(
        student.studentId,
        input.idempotencyKey
      );
      if (existing) {
        return existing;
      }
    }

    const invoices = await this.store.listInvoices(student.studentId);
    const invoice = invoices.find((i) => i.id === input.feeRecordId);
    if (!invoice || invoice.studentId !== student.studentId) {
      throw new AppError('NOT_FOUND', 'Invoice not found.', 404);
    }
    if (invoice.status === 'WAIVED') {
      throw new AppError(
        'INVOICE_WAIVED',
        'Cannot submit payment for a waived invoice.',
        409
      );
    }
    const outstanding = Math.max(
      0,
      invoice.amountDuePaise - invoice.amountPaidPaise
    );
    if (outstanding <= 0) {
      throw new AppError(
        'INVOICE_ALREADY_PAID',
        'This invoice is already paid in full.',
        409
      );
    }
    if (input.amountPaise > outstanding) {
      throw new AppError(
        'PAYMENT_EXCEEDS_BALANCE',
        'Cash request amount exceeds the remaining invoice balance.',
        400
      );
    }

    const existingRequests = this.store.listCashPaymentRequests
      ? await this.store.listCashPaymentRequests(student.studentId)
      : [];
    const duplicatePending = existingRequests.some(
      (r) =>
        r.feeRecordId === invoice.id && r.status === 'PENDING_VERIFICATION'
    );
    if (duplicatePending) {
      throw new AppError(
        'DUPLICATE_CASH_REQUEST',
        'A cash payment request for this invoice is already pending Hostel Admin verification.',
        409
      );
    }

    if (!this.store.createCashPaymentRequest) {
      throw new AppError(
        'NOT_SUPPORTED',
        'Cash payment requests are not supported on this store.',
        501
      );
    }

    const now = new Date();
    const created = await this.store.createCashPaymentRequest({
      feeRecordId: invoice.id,
      studentId: student.studentId,
      amountPaise: input.amountPaise,
      currency: invoice.currency,
      paymentDate: input.paymentDate.trim(),
      notes: input.notes?.trim() || null,
      idempotencyKey: input.idempotencyKey?.trim() || null,
      now,
    });

    await this.store.recordAudit({
      actorUserId: input.userId,
      action: 'STUDENT_CASH_PAYMENT_REQUEST_SUBMITTED',
      entityType: 'student_cash_payment_requests',
      entityId: created.id,
      newValueJson: {
        feeRecordId: invoice.id,
        studentId: student.studentId,
        amountPaise: created.amountPaise,
        paymentDate: created.paymentDate,
        status: created.status,
      },
      requestId: input.requestId ?? null,
    });

    return created;
  }

  async listAdminCashPaymentRequests(statusFilter?: string) {
    const [requests, students, invoices] = await Promise.all([
      this.store.listCashPaymentRequests
        ? this.store.listCashPaymentRequests()
        : Promise.resolve([]),
      this.store.listStudents(),
      this.store.listInvoices(),
    ]);

    const studentById = new Map(students.map((s) => [s.studentId, s]));
    const invoiceById = new Map(invoices.map((i) => [i.id, i]));

    const filtered = statusFilter
      ? requests.filter((r) => r.status === statusFilter)
      : requests;

    return filtered.map((req) => {
      const stu = studentById.get(req.studentId);
      const inv = invoiceById.get(req.feeRecordId);
      return {
        ...req,
        studentName: stu?.fullName ?? 'Student',
        studentCode: stu?.studentCode ?? '',
        invoiceNumber: inv?.invoiceNumber ?? inv?.billingPeriodLabel ?? req.feeRecordId,
        billingPeriodLabel: inv?.billingPeriodLabel ?? '',
        invoiceOutstandingPaise: inv
          ? Math.max(0, inv.amountDuePaise - inv.amountPaidPaise)
          : 0,
      };
    });
  }

  async reviewStudentCashPaymentRequest(input: {
    actorUserId: string;
    requestId: string;
    decision: 'APPROVE' | 'REJECT';
    rejectionReason?: string | null;
    resultingPaymentId?: string | null;
    requestIdHeader?: string | null;
  }) {
    if (
      !this.store.findCashPaymentRequestById ||
      !this.store.updateCashPaymentRequestReview
    ) {
      throw new AppError(
        'NOT_SUPPORTED',
        'Cash payment request review is not supported on this store.',
        501
      );
    }

    const req = await this.store.findCashPaymentRequestById(input.requestId);
    if (!req) {
      throw new AppError('NOT_FOUND', 'Cash payment request not found.', 404);
    }
    if (req.status !== 'PENDING_VERIFICATION') {
      throw new AppError(
        'ALREADY_REVIEWED',
        `This cash payment request has already been ${req.status.toLowerCase()}.`,
        409
      );
    }

    const now = new Date();
    const updated = await this.store.updateCashPaymentRequestReview({
      requestId: req.id,
      status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      reviewedByUserId: input.actorUserId,
      rejectionReason:
        input.decision === 'REJECT'
          ? input.rejectionReason?.trim() || 'Rejected by Hostel Admin.'
          : null,
      resultingPaymentId:
        input.decision === 'APPROVE' ? input.resultingPaymentId ?? null : null,
      now,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action:
        input.decision === 'APPROVE'
          ? 'STUDENT_CASH_PAYMENT_REQUEST_APPROVED'
          : 'STUDENT_CASH_PAYMENT_REQUEST_REJECTED',
      entityType: 'student_cash_payment_requests',
      entityId: updated.id,
      newValueJson: {
        status: updated.status,
        resultingPaymentId: updated.resultingPaymentId,
        rejectionReason: updated.rejectionReason,
      },
      requestId: input.requestIdHeader ?? null,
    });

    return updated;
  }

  /**
   * Read-only Student Management Dashboard aggregation from authoritative tenant tables.
   */
  async getStudentManagementDashboard() {
    const [
      buildings,
      rooms,
      beds,
      students,
      feePlans,
      assignments,
      overrides,
      invoices,
      payments,
    ] = await Promise.all([
      this.store.listBuildings(),
      this.store.listRooms(),
      this.store.listBeds(),
      this.store.listStudents(),
      this.store.listFeePlans(),
      this.store.listAssignments(),
      this.store.listOverrides(),
      this.store.listInvoices(),
      this.store.listPayments(),
    ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const activeBuildings = buildings.filter((b) => b.isActive);
    const activeBuildingIds = new Set(activeBuildings.map((b) => b.id));
    const buildingById = new Map(activeBuildings.map((b) => [b.id, b]));
    const activeRooms = rooms.filter(
      (r) =>
        r.buildingId !== null &&
        activeBuildingIds.has(r.buildingId) &&
        r.status !== 'INACTIVE'
    );
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const planById = new Map(feePlans.map((p) => [p.id, p]));
    const studentById = new Map(students.map((s) => [s.studentId, s]));

    const activeRoomIds = new Set(activeRooms.map((r) => r.id));
    const activeRoomBeds = beds.filter((b) => activeRoomIds.has(b.roomId));

    const totalOccupiedBeds = activeRoomBeds.filter(
      (b) => b.status === 'OCCUPIED'
    ).length;
    const totalVacantBeds = activeRoomBeds.filter(
      (b) => b.status === 'VACANT' && b.assignedStudentId === null
    ).length;

    const succeededPayments = payments.filter((p) => p.status === 'CAPTURED');
    const paymentsReceivedPaise = succeededPayments.reduce(
      (sum, p) => sum + p.amountPaise,
      0
    );

    const nonWaivedInvoices = invoices.filter((i) => i.status !== 'WAIVED');
    const outstandingAmountPaise = nonWaivedInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.amountDuePaise - inv.amountPaidPaise),
      0
    );

    const directory = students.map((student) => {
      const assignedBeds = beds.filter(
        (b) => b.assignedStudentId === student.studentId
      );
      const primaryBed = assignedBeds[0] ?? null;
      const resolvedRoom = primaryBed
        ? (roomById.get(primaryBed.roomId) ?? null)
        : student.currentAllocation?.roomId
          ? (roomById.get(student.currentAllocation.roomId) ?? null)
          : null;
      const resolvedBuilding =
        resolvedRoom?.buildingId
          ? (buildingById.get(resolvedRoom.buildingId) ?? null)
          : student.currentAllocation?.buildingId
            ? (buildingById.get(student.currentAllocation.buildingId) ?? null)
            : null;

      const activeAssignment =
        assignments.find((a) => a.studentId === student.studentId && a.isActive) ??
        null;
      const activeOverride =
        overrides.find((o) => o.studentId === student.studentId && o.isActive) ??
        null;
      const feePlan = activeAssignment?.feePlanId
        ? (planById.get(activeAssignment.feePlanId) ?? null)
        : null;

      const effectiveMonthlyFeePaise =
        activeOverride?.adjustedAmountPaise ??
        activeAssignment?.standardAmountPaise ??
        0;

      const studentInvoices = nonWaivedInvoices.filter(
        (inv) => inv.studentId === student.studentId
      );
      const studentPayments = succeededPayments.filter(
        (p) => p.studentId === student.studentId
      );
      const totalInvoicedPaise = studentInvoices.reduce(
        (sum, inv) => sum + inv.amountDuePaise,
        0
      );
      const totalPaidPaise = studentPayments.reduce(
        (sum, p) => sum + p.amountPaise,
        0
      );
      const outstandingPaise = studentInvoices.reduce(
        (sum, inv) =>
          sum + Math.max(0, inv.amountDuePaise - inv.amountPaidPaise),
        0
      );

      const unpaidInvoices = studentInvoices
        .filter((inv) => inv.amountDuePaise > inv.amountPaidPaise)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const nextDueDate = unpaidInvoices[0]?.dueDate ?? null;

      const hasOverdue = unpaidInvoices.some(
        (inv) => inv.status === 'OVERDUE' || inv.dueDate < todayIso
      );
      const paymentStatus: 'PAID' | 'PARTIAL' | 'PENDING' | 'OVERDUE' =
        hasOverdue
          ? 'OVERDUE'
          : outstandingPaise > 0 && totalPaidPaise > 0
            ? 'PARTIAL'
            : outstandingPaise > 0
              ? 'PENDING'
              : 'PAID';

      return {
        studentId: student.studentId,
        userId: student.userId,
        studentCode: student.studentCode,
        fullName: student.fullName,
        email: student.email,
        phone: student.phone,
        residencyStatus: student.residencyStatus,
        accountStatus: student.accountStatus,
        admissionDate: student.checkInDate,
        checkOutDate: student.checkOutDate,
        buildingId: resolvedBuilding?.id ?? null,
        buildingName:
          resolvedBuilding?.name ??
          student.currentAllocation?.buildingName ??
          null,
        floorLabel: resolvedRoom?.floorLabel ?? null,
        roomId: resolvedRoom?.id ?? null,
        roomNumber:
          resolvedRoom?.roomNumber ??
          student.currentAllocation?.roomNumber ??
          null,
        roomType:
          resolvedRoom?.roomType ??
          student.currentAllocation?.roomType ??
          null,
        bedCodes:
          assignedBeds.length > 0
            ? assignedBeds.map((b) => b.bedCode)
            : student.currentAllocation?.bedCode
              ? [student.currentAllocation.bedCode]
              : [],
        feePlanId: activeAssignment?.feePlanId ?? null,
        feePlanName:
          feePlan?.name ??
          (activeAssignment ? 'Agreed Room/Bed Rate' : null),
        billingCycle: activeAssignment?.billingCycle ?? null,
        pricingBasis: resolvedRoom?.pricingBasis ?? null,
        effectiveMonthlyFeePaise,
        hasActiveOverride: Boolean(activeOverride),
        totalInvoicedPaise,
        totalPaidPaise,
        outstandingPaise,
        nextDueDate,
        paymentStatus,
      };
    });

    const buildingOccupancy = activeBuildings.map((b) => {
      const bRooms = activeRooms.filter((r) => r.buildingId === b.id);
      const bRoomIds = new Set(bRooms.map((r) => r.id));
      const bBeds = beds.filter((bed) => bRoomIds.has(bed.roomId));
      const occupiedBeds = bBeds.filter((bed) => bed.status === 'OCCUPIED').length;
      const vacantBeds = bBeds.filter(
        (bed) => bed.status === 'VACANT' && bed.assignedStudentId === null
      ).length;
      const reservedBeds = bBeds.filter((bed) => bed.status === 'RESERVED').length;
      const maintenanceBeds = bBeds.filter(
        (bed) => bed.status === 'MAINTENANCE'
      ).length;
      const totalBeds = bBeds.length;
      const occupancyPercent =
        totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

      return {
        buildingId: b.id,
        buildingName: b.name,
        buildingCode: b.code,
        totalRooms: bRooms.length,
        totalBeds,
        occupiedBeds,
        vacantBeds,
        reservedBeds,
        maintenanceBeds,
        occupancyPercent,
        rooms: bRooms.map((r) => {
          const rBeds = beds.filter((bed) => bed.roomId === r.id);
          return {
            roomId: r.id,
            roomNumber: r.roomNumber,
            floorLabel: r.floorLabel || 'Ground',
            roomType: r.roomType,
            capacity: r.capacity,
            status: r.status,
            occupiedBeds: rBeds.filter((bed) => bed.status === 'OCCUPIED').length,
            vacantBeds: rBeds.filter(
              (bed) => bed.status === 'VACANT' && bed.assignedStudentId === null
            ).length,
            reservedBeds: rBeds.filter((bed) => bed.status === 'RESERVED').length,
            beds: rBeds.map((bed) => ({
              id: bed.id,
              bedCode: bed.bedCode,
              status: bed.status,
              assignedStudentId: bed.assignedStudentId,
              assignedStudentName: bed.assignedStudentId
                ? (studentById.get(bed.assignedStudentId)?.fullName ?? null)
                : null,
              assignedStudentCode: bed.assignedStudentId
                ? (studentById.get(bed.assignedStudentId)?.studentCode ?? null)
                : null,
            })),
          };
        }),
      };
    });

    return {
      summary: {
        totalStudents: students.length,
        activeResidents: students.filter((s) => s.residencyStatus === 'ACTIVE')
          .length,
        checkedOutStudents: students.filter(
          (s) => s.residencyStatus === 'CHECKED_OUT'
        ).length,
        totalOccupiedBeds,
        totalVacantBeds,
        paymentsReceivedPaise,
        outstandingAmountPaise,
      },
      students: directory,
      buildingOccupancy,
    };
  }

  /**
   * Read-only full student profile, accommodation, invoices/payments, and allocation/audit history.
   */
  async getStudentManagementDetail(studentId: string) {
    const student = await this.store.findStudentById(studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student profile not found.', 404);
    }

    const [
      buildings,
      rooms,
      beds,
      feePlans,
      assignments,
      overrides,
      invoices,
      payments,
      allocations,
      auditLogs,
    ] = await Promise.all([
      this.store.listBuildings(),
      this.store.listRooms(),
      this.store.listBeds(),
      this.store.listFeePlans(),
      this.store.listAssignments(studentId),
      this.store.listOverrides(studentId),
      this.store.listInvoices(studentId),
      this.store.listPayments(studentId),
      this.store.listAllocationsForStudent(studentId),
      this.store.listAuditLogs(200),
    ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const buildingById = new Map(buildings.map((b) => [b.id, b]));
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const planById = new Map(feePlans.map((p) => [p.id, p]));

    const assignedBeds = beds
      .filter((b) => b.assignedStudentId === studentId)
      .map((b) => {
        const rm = roomById.get(b.roomId) ?? null;
        const bld = rm?.buildingId
          ? (buildingById.get(rm.buildingId) ?? null)
          : null;
        return {
          bedId: b.id,
          bedCode: b.bedCode,
          status: b.status,
          roomId: rm?.id ?? null,
          roomNumber: rm?.roomNumber ?? null,
          floorLabel: rm?.floorLabel ?? null,
          roomType: rm?.roomType ?? null,
          pricingBasis: rm?.pricingBasis ?? null,
          buildingId: bld?.id ?? null,
          buildingName: bld?.name ?? null,
        };
      });

    const activeAssignment = assignments.find((a) => a.isActive) ?? null;
    const activeOverride = overrides.find((o) => o.isActive) ?? null;
    const feePlan = activeAssignment?.feePlanId
      ? (planById.get(activeAssignment.feePlanId) ?? null)
      : null;

    const nonWaivedInvoices = invoices.filter((i) => i.status !== 'WAIVED');
    const succeededPayments = payments.filter((p) => p.status === 'CAPTURED');
    const totalInvoicedPaise = nonWaivedInvoices.reduce(
      (sum, inv) => sum + inv.amountDuePaise,
      0
    );
    const totalPaidPaise = succeededPayments.reduce(
      (sum, p) => sum + p.amountPaise,
      0
    );
    const outstandingPaise = nonWaivedInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.amountDuePaise - inv.amountPaidPaise),
      0
    );
    const unpaidInvoices = nonWaivedInvoices
      .filter((inv) => inv.amountDuePaise > inv.amountPaidPaise)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const nextDueDate = unpaidInvoices[0]?.dueDate ?? null;

    const relevantEntityIds = new Set<string>([
      studentId,
      ...allocations.map((a) => a.id),
      ...assignments.map((a) => a.id),
      ...overrides.map((o) => o.id),
      ...invoices.map((i) => i.id),
    ]);
    const relatedAudits = auditLogs.filter(
      (log) =>
        (log.entityId && relevantEntityIds.has(log.entityId)) ||
        (log.newValueJson && log.newValueJson.studentId === studentId)
    );

    return {
      student,
      assignedBeds,
      feeInfo: {
        feePlanName:
          feePlan?.name ??
          (activeAssignment ? 'Agreed Room/Bed Rate' : null),
        billingCycle: activeAssignment?.billingCycle ?? null,
        pricingBasis: assignedBeds[0]?.pricingBasis ?? null,
        standardAmountPaise: activeAssignment?.standardAmountPaise ?? 0,
        effectiveAgreedRatePaise:
          activeOverride?.adjustedAmountPaise ??
          activeAssignment?.standardAmountPaise ??
          0,
        activeOverride,
        overridesHistory: overrides,
      },
      financialSummary: {
        totalInvoicedPaise,
        totalPaidPaise,
        outstandingPaise,
        nextDueDate,
        paymentStatus: unpaidInvoices.some(
          (i) => i.status === 'OVERDUE' || i.dueDate < todayIso
        )
          ? 'OVERDUE'
          : outstandingPaise > 0 && totalPaidPaise > 0
            ? 'PARTIAL'
            : outstandingPaise > 0
              ? 'PENDING'
              : 'PAID',
      },
      invoices: invoices.map((inv) => ({
        ...inv,
        remainingPaise: Math.max(0, inv.amountDuePaise - inv.amountPaidPaise),
        payments: payments.filter((p) => p.feeRecordId === inv.id),
      })),
      allocations: allocations.map((a) => {
        const rm = a.roomId ? (roomById.get(a.roomId) ?? null) : null;
        const bld = a.buildingId
          ? (buildingById.get(a.buildingId) ?? null)
          : null;
        const bed = a.bedId
          ? (beds.find((b) => b.id === a.bedId) ?? null)
          : null;
        return {
          ...a,
          buildingName: bld?.name ?? null,
          roomNumber: rm?.roomNumber ?? null,
          bedCode: bed?.bedCode ?? null,
        };
      }),
      auditLogs: relatedAudits,
    };
  }
}
