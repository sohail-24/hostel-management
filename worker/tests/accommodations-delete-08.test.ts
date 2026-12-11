import { Hono } from 'hono';
import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';
import { fullHostelSchema } from '@worker/database/hostel/client';
import {
  DrizzleHostelBillingRepository,
  type AllocationHistoryRecord,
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
  SafeAccommodationDeleteResult,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationLogRecord,
  type NotificationStore,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import type {
  CapturedPaymentRecord,
  PaymentAttemptRecord,
  PaymentRefundRecord,
  PaymentStore,
  StoredPaymentGatewayRecord,
} from '@worker/modules/billing/payment-gateway.service';
import { registerTenantBillingRoutes } from '@worker/modules/routes/tenant-billing';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

function createMemoryDeleteStore() {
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
    payments: [] as CapturedPaymentRecord[],
    attempts: [] as PaymentAttemptRecord[],
    refunds: [] as PaymentRefundRecord[],
    gateways: [] as StoredPaymentGatewayRecord[],
    templates: [] as NotificationTemplateRecord[],
    logs: [] as NotificationLogRecord[],
    audits: [] as FinancialAuditRecord[],
    activeReservationsByBedId: new Set<string>(),
    simulateConcurrentBedOccupiedOnDelete: false,
  };

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const store: HostelBillingStore = {
    ...({} as PaymentStore),
    ...({} as NotificationStore),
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
      const rec: RoomRecord = {
        id: nextId('rm'),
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
    async hasActiveRoomAllocationsOrReservations(roomId) {
      const roomBeds = state.beds.filter((b) => b.roomId === roomId);
      return {
        hasActiveAllocations: roomBeds.some(
          (b) => b.status === 'OCCUPIED' || b.assignedStudentId !== null
        ),
        hasActiveReservations: roomBeds.some(
          (b) =>
            b.status === 'RESERVED' || state.activeReservationsByBedId.has(b.id)
        ),
      };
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
    async deleteBedById(id) {
      state.beds = state.beds.filter((b) => b.id !== id);
    },
    async deleteBedSafe(id): Promise<SafeAccommodationDeleteResult> {
      const bed = state.beds.find((b) => b.id === id);
      if (!bed) {
        return {
          deleted: false,
          code: 'NOT_FOUND',
          message: 'Bed not found.',
          statusCode: 404,
        };
      }
      if (bed.status === 'OCCUPIED' || bed.assignedStudentId !== null) {
        return {
          deleted: false,
          code: 'BED_OCCUPIED',
          message: `Cannot delete bed ${bed.bedCode} because it is currently assigned to a student.`,
          statusCode: 409,
        };
      }
      if (bed.status === 'RESERVED' || state.activeReservationsByBedId.has(id)) {
        return {
          deleted: false,
          code: 'BED_RESERVED',
          message: `Cannot delete bed ${bed.bedCode} because it has an active reservation or hold.`,
          statusCode: 409,
        };
      }
      if (state.allocations.some((a) => a.bedId === id)) {
        return {
          deleted: false,
          code: 'BED_HAS_ALLOCATION_HISTORY',
          message: `Cannot permanently delete bed ${bed.bedCode} because it has historical student allocation records.`,
          statusCode: 409,
          canArchive: true,
        };
      }
      if (state.simulateConcurrentBedOccupiedOnDelete) {
        return {
          deleted: false,
          code: 'CONCURRENT_MODIFICATION',
          message: `Bed ${bed.bedCode} was modified concurrently (occupied or reserved). Refresh and try again.`,
          statusCode: 409,
        };
      }
      state.pricingRules = state.pricingRules.filter(
        (r) => !(r.scope === 'BED' && r.bedId === id)
      );
      state.beds = state.beds.filter((b) => b.id !== id);
      return { deleted: true };
    },

    async listStudents() {
      return [...state.students];
    },
    async countActiveStudentAccounts() {
      return state.students.length;
    },
    async findStudentById(studentId) {
      return state.students.find((s) => s.studentId === studentId) ?? null;
    },
    async findStudentByUserId(userId) {
      return state.students.find((s) => s.userId === userId) ?? null;
    },
    async createStudentAccount() {
      throw new Error('unused');
    },
    async setStudentAccountStatus() {
      throw new Error('unused');
    },
    async listFeePlans() {
      return [...state.feePlans];
    },
    async findFeePlanById(id) {
      return state.feePlans.find((p) => p.id === id) ?? null;
    },
    async createFeePlan() {
      throw new Error('unused');
    },
    async listPricingRules() {
      return [...state.pricingRules];
    },
    async createPricingRule(input) {
      const rec: PricingRuleRecord = {
        id: nextId('rule'),
        feePlanId: input.feePlanId ?? null,
        scope: input.scope,
        buildingId: input.buildingId,
        roomType: input.roomType,
        roomId: input.roomId,
        bedId: input.bedId,
        billingCycle: input.billingCycle,
        amountPaise: input.amountPaise,
        currency: 'INR',
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        isActive: true,
        notes: input.notes,
        createdAt: new Date(),
      };
      state.pricingRules.push(rec);
      return rec;
    },
    async deletePricingRuleById(id) {
      state.pricingRules = state.pricingRules.filter((r) => r.id !== id);
    },
    async listAssignments() {
      return [...state.assignments];
    },
    async upsertStudentAssignment() {
      throw new Error('unused');
    },
    async listOverrides() {
      return [...state.overrides];
    },
    async findActiveOverride() {
      return null;
    },
    async createFeeOverride() {
      throw new Error('unused');
    },
    async listAllocationsForStudent() {
      return [...state.allocations];
    },
    async listAllocationEvents() {
      return [...state.allocations];
    },
    async findAllocationByIdempotencyKey() {
      return null;
    },
    async applyAllocationTransition() {
      throw new Error('unused');
    },
    async listInvoices() {
      return [...state.invoices];
    },
    async findInvoiceById() {
      return null;
    },
    async findInvoiceByIdempotencyKey() {
      return null;
    },
    async findLatestInvoiceForPeriod() {
      return null;
    },
    async createInvoiceWithLineItems() {
      throw new Error('unused');
    },
    async listInvoiceLineItems() {
      return [];
    },
    async listProRataCalculations() {
      return [...state.proRata];
    },
    async findProRataById() {
      return null;
    },
    async findProRataByIdempotencyKey() {
      return null;
    },
    async saveProRataCalculation() {
      throw new Error('unused');
    },
    async markProRataPosted() {
      throw new Error('unused');
    },
    async listAdjustments() {
      return [...state.adjustments];
    },
    async findAdjustmentByIdempotencyKey() {
      return null;
    },
    async findAdjustmentByProRataId() {
      return null;
    },
    async applyBillingAdjustment() {
      throw new Error('unused');
    },
    async listAuditLogs() {
      return [...state.audits];
    },
    async recordAudit(input) {
      const rec: FinancialAuditRecord = {
        id: nextId('audit'),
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
    async listPayments() {
      return [];
    },
    async listPaymentAttempts() {
      return [];
    },
    async listRefunds() {
      return [];
    },
  };

  return { state, store };
}

function createTenantHarness() {
  const tenants = new Map<string, ReturnType<typeof createMemoryDeleteStore>>();
  tenants.set('hostel-a', createMemoryDeleteStore());
  tenants.set('hostel-b', createMemoryDeleteStore());

  const app = new Hono<AppEnv>();
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.statusCode as 400
      );
    }
    return c.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } },
      500
    );
  });

  const subRoutes = new Hono<AppEnv>();
  registerTenantBillingRoutes(subRoutes, {
    requireAdminSession: async (c, next) => {
      const slug = c.req.header('x-tenant-slug') ?? 'hostel-a';
      c.set('tenantSession', {
        sessionId: 'sess-1',
        userId: `admin-${slug}`,
        tenantId: slug,
        boundDomain: `${slug}.localhost`,
        role: 'HOSTEL_ADMIN',
        email: 'admin@test.local',
        fullName: 'Admin',
        mustResetPassword: false,
        csrfTokenHash: 'csrf-hash',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      await next();
    },
    requireStudentSession: async (_c, next) => next(),
    requireCsrf: async (_c, next) => next(),
    runWithTenantBilling: async (c, fn) => {
      const slug = c.req.header('x-tenant-slug') ?? 'hostel-a';
      const t = tenants.get(slug)!;
      const notifications = new TenantNotificationService(t.store);
      const billing = new HostelBillingService(t.store, notifications, {
        tenantId: slug,
      });
      return fn({
        billing,
        gateways: {} as never,
        notifications,
      });
    },
  });

  app.route('/api/tenant', subRoutes);

  const req = (path: string, method = 'DELETE', slug = 'hostel-a') =>
    app.request(`http://localhost/api/tenant${path}`, {
      method,
      headers: { 'x-tenant-slug': slug },
    });

  return { tenants, req };
}

describe('Safe Accommodation Delete Operations (08)', () => {
  it('1 & 2. Deletes an empty building and blocks deletion when rooms exist', async () => {
    const { tenants, req } = createTenantHarness();
    const tA = tenants.get('hostel-a')!;

    const emptyBld = await tA.store.createBuilding({
      code: 'EMP',
      name: 'Empty Block',
      description: null,
      totalFloors: 1,
    });
    const occupiedBld = await tA.store.createBuilding({
      code: 'OCC',
      name: 'Occupied Block',
      description: null,
      totalFloors: 2,
    });
    await tA.store.createRoom({
      buildingId: occupiedBld.id,
      blockName: 'OCC',
      roomNumber: '101',
      floorLabel: 'Floor 1',
      capacity: 2,
      roomType: 'SHARED',
    });

    const blockedRes = await req(`/admin/accommodations/buildings/${occupiedBld.id}`);
    expect(blockedRes.status).toBe(409);
    const blockedBody = (await blockedRes.json()) as { error: { code: string } };
    expect(blockedBody.error.code).toBe('BUILDING_HAS_ROOMS');
    expect(tA.state.buildings).toHaveLength(2);

    const okRes = await req(`/admin/accommodations/buildings/${emptyBld.id}`);
    expect(okRes.status).toBe(200);
    expect(tA.state.buildings.map((b) => b.id)).toEqual([occupiedBld.id]);
    expect(tA.state.audits.some((a) => a.action === 'BUILDING_DELETED')).toBe(true);
  });

  it('3, 4 & 5. Deletes an eligible empty room and blocks occupied, reserved, or historical rooms', async () => {
    const { tenants, req } = createTenantHarness();
    const tA = tenants.get('hostel-a')!;
    const bld = await tA.store.createBuilding({
      code: 'B1',
      name: 'Block 1',
      description: null,
    });

    const cleanRoom = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '101',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
    });
    await tA.store.createBed({ roomId: cleanRoom.id, bedCode: '101-A' });

    const occRoom = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '102',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
    });
    const occBed = await tA.store.createBed({ roomId: occRoom.id, bedCode: '102-A' });
    await tA.store.updateBed!(occBed.id, { status: 'OCCUPIED' });

    const resRoom = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '103',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
    });
    const resBed = await tA.store.createBed({ roomId: resRoom.id, bedCode: '103-A' });
    tA.state.activeReservationsByBedId.add(resBed.id);

    const histRoom = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '104',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
    });
    tA.state.allocations.push({
      id: 'alloc-1',
      studentId: 'stu-1',
      buildingId: bld.id,
      roomId: histRoom.id,
      bedId: null,
      eventType: 'CHECKOUT',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-06-01',
      previousAllocationId: null,
      notes: null,
      idempotencyKey: null,
      createdAt: new Date(),
    });

    expect((await req(`/admin/accommodations/rooms/${occRoom.id}`)).status).toBe(409);
    expect((await req(`/admin/accommodations/rooms/${resRoom.id}`)).status).toBe(409);
    expect((await req(`/admin/accommodations/rooms/${histRoom.id}`)).status).toBe(409);

    const okRes = await req(`/admin/accommodations/rooms/${cleanRoom.id}`);
    expect(okRes.status).toBe(200);
    expect(tA.state.rooms.some((r) => r.id === cleanRoom.id)).toBe(false);
    expect(tA.state.audits.some((a) => a.action === 'ROOM_DELETED')).toBe(true);
  });

  it('6, 7 & 8. Deletes a vacant bed and blocks occupied or reserved/held beds', async () => {
    const { tenants, req } = createTenantHarness();
    const tA = tenants.get('hostel-a')!;
    const room = await tA.store.createRoom({
      buildingId: null,
      blockName: 'MAIN',
      roomNumber: '201',
      floorLabel: 'Floor 2',
      capacity: 3,
      roomType: 'SHARED',
    });

    const vacantBed = await tA.store.createBed({ roomId: room.id, bedCode: '201-A' });
    const occupiedBed = await tA.store.createBed({ roomId: room.id, bedCode: '201-B' });
    await tA.store.updateBed!(occupiedBed.id, { status: 'OCCUPIED' });
    const reservedBed = await tA.store.createBed({ roomId: room.id, bedCode: '201-C' });
    tA.state.activeReservationsByBedId.add(reservedBed.id);

    const occRes = await req(`/admin/accommodations/beds/${occupiedBed.id}`);
    expect(occRes.status).toBe(409);
    expect(((await occRes.json()) as { error: { code: string } }).error.code).toBe(
      'BED_OCCUPIED'
    );

    const heldRes = await req(`/admin/accommodations/beds/${reservedBed.id}`);
    expect(heldRes.status).toBe(409);
    expect(((await heldRes.json()) as { error: { code: string } }).error.code).toBe(
      'BED_RESERVED'
    );

    const okRes = await req(`/admin/accommodations/beds/${vacantBed.id}`);
    expect(okRes.status).toBe(200);
    expect(tA.state.beds.some((b) => b.id === vacantBed.id)).toBe(false);
    expect(tA.state.audits.some((a) => a.action === 'BED_DELETED')).toBe(true);
  });

  it('9 & 10. Blocks cross-tenant deletions and guards against concurrent allocation/modification', async () => {
    const { tenants, req } = createTenantHarness();
    const tA = tenants.get('hostel-a')!;

    const bldA = await tA.store.createBuilding({
      code: 'A1',
      name: 'Hostel A Building',
      description: null,
    });
    const roomA = await tA.store.createRoom({
      buildingId: bldA.id,
      blockName: 'A1',
      roomNumber: '301',
      floorLabel: 'Floor 3',
      capacity: 1,
      roomType: 'SINGLE',
    });
    const bedA = await tA.store.createBed({ roomId: roomA.id, bedCode: '301-A' });

    // Cross-tenant attempts from hostel-b must fail with 404 and leave hostel-a intact
    expect(
      (await req(`/admin/accommodations/buildings/${bldA.id}`, 'DELETE', 'hostel-b'))
        .status
    ).toBe(404);
    expect(
      (await req(`/admin/accommodations/rooms/${roomA.id}`, 'DELETE', 'hostel-b'))
        .status
    ).toBe(404);
    expect(
      (await req(`/admin/accommodations/beds/${bedA.id}`, 'DELETE', 'hostel-b'))
        .status
    ).toBe(404);
    expect(tA.state.beds).toHaveLength(1);

    // Concurrent allocation/modification during delete
    tA.state.simulateConcurrentBedOccupiedOnDelete = true;
    const raceRes = await req(`/admin/accommodations/beds/${bedA.id}`);
    expect(raceRes.status).toBe(409);
    expect(((await raceRes.json()) as { error: { code: string } }).error.code).toBe(
      'CONCURRENT_MODIFICATION'
    );
    expect(tA.state.beds).toHaveLength(1);
  });

  it('11, 12, 13 & 14. Cleans up exclusively owned ROOM/BED pricing rules with complete audit snapshots while preserving shared rules', async () => {
    const { tenants, req } = createTenantHarness();
    const tA = tenants.get('hostel-a')!;

    const bld = await tA.store.createBuilding({
      code: 'B1',
      name: 'Block 1',
      description: null,
    });
    const room203 = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '203',
      floorLabel: 'Floor 2',
      capacity: 1,
      roomType: 'SINGLE',
    });
    const room104 = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '104',
      floorLabel: 'Floor 1',
      capacity: 2,
      roomType: 'DOUBLE',
    });
    const bed104a = await tA.store.createBed({ roomId: room104.id, bedCode: '104-B1' });
    const bed104b = await tA.store.createBed({ roomId: room104.id, bedCode: '104-B2' });

    const room204 = await tA.store.createRoom({
      buildingId: bld.id,
      blockName: 'B1',
      roomNumber: '204',
      floorLabel: 'Floor 2',
      capacity: 2,
      roomType: 'DOUBLE',
    });
    const bed204a = await tA.store.createBed({ roomId: room204.id, bedCode: '204-B1' });

    // Shared rules that must NEVER be deleted
    const hostelDefaultRule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'HOSTEL_DEFAULT',
      buildingId: null,
      roomType: null,
      roomId: null,
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 500_000,
      currency: 'INR',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      notes: 'Hostel default',
      actorUserId: 'admin-hostel-a',
    });
    const buildingRule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'BUILDING',
      buildingId: bld.id,
      roomType: null,
      roomId: null,
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 550_000,
      currency: 'INR',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      notes: 'Building rule',
      actorUserId: 'admin-hostel-a',
    });
    const roomTypeRule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'ROOM_TYPE',
      buildingId: null,
      roomType: 'DOUBLE',
      roomId: null,
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 600_000,
      currency: 'INR',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      notes: 'Room type rule',
      actorUserId: 'admin-hostel-a',
    });

    // Room 203 exclusive ROOM rule
    const room203Rule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'ROOM',
      buildingId: null,
      roomType: null,
      roomId: room203.id,
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 680_000,
      currency: 'INR',
      effectiveFrom: '2026-08-01',
      effectiveTo: null,
      notes: 'Room 203 override',
      actorUserId: 'admin-hostel-a',
    });

    // Room 104 multiple BED rules across 2 beds
    const bed104aRule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'BED',
      buildingId: null,
      roomType: null,
      roomId: null,
      bedId: bed104a.id,
      billingCycle: 'MONTHLY',
      amountPaise: 500_000,
      currency: 'INR',
      effectiveFrom: '2026-08-01',
      effectiveTo: null,
      notes: 'Initial bed tariff for 104-B1',
      actorUserId: 'admin-hostel-a',
    });
    const bed104bRule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'BED',
      buildingId: null,
      roomType: null,
      roomId: null,
      bedId: bed104b.id,
      billingCycle: 'ANNUAL',
      amountPaise: 7_200_000,
      currency: 'INR',
      effectiveFrom: '2026-08-01',
      effectiveTo: null,
      notes: 'Initial bed tariff for 104-B2',
      actorUserId: 'admin-hostel-a',
    });

    // Room 204 room rule + bed 204-B1 bed rule (to test standalone bed delete)
    const room204Rule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'ROOM',
      buildingId: null,
      roomType: null,
      roomId: room204.id,
      bedId: null,
      billingCycle: 'MONTHLY',
      amountPaise: 650_000,
      currency: 'INR',
      effectiveFrom: '2026-08-01',
      effectiveTo: null,
      notes: 'Room 204 tariff',
      actorUserId: 'admin-hostel-a',
    });
    const bed204aRule = await tA.store.createPricingRule({
      feePlanId: null,
      scope: 'BED',
      buildingId: null,
      roomType: null,
      roomId: null,
      bedId: bed204a.id,
      billingCycle: 'MONTHLY',
      amountPaise: 700_000,
      currency: 'INR',
      effectiveFrom: '2026-08-01',
      effectiveTo: null,
      notes: 'Bed 204-B1 tariff',
      actorUserId: 'admin-hostel-a',
    });

    // 1. Delete Room 203 (ROOM pricing rule)
    expect((await req(`/admin/accommodations/rooms/${room203.id}`)).status).toBe(200);
    expect(tA.state.pricingRules.some((r) => r.id === room203Rule.id)).toBe(false);
    const audit203 = tA.state.audits.find(
      (a) => a.action === 'ROOM_DELETED' && a.entityId === room203.id
    );
    expect(audit203?.previousValueJson).toMatchObject({
      roomNumber: '203',
      removedPricingRulesCount: 1,
      removedPricingRules: [
        {
          id: room203Rule.id,
          scope: 'ROOM',
          billingCycle: 'MONTHLY',
          amountPaise: 680_000,
          currency: 'INR',
          effectiveFrom: '2026-08-01',
          notes: 'Room 203 override',
        },
      ],
    });

    // 2. Delete Room 104 (multiple BED pricing rules)
    expect((await req(`/admin/accommodations/rooms/${room104.id}`)).status).toBe(200);
    expect(tA.state.pricingRules.some((r) => r.id === bed104aRule.id)).toBe(false);
    expect(tA.state.pricingRules.some((r) => r.id === bed104bRule.id)).toBe(false);
    const audit104 = tA.state.audits.find(
      (a) => a.action === 'ROOM_DELETED' && a.entityId === room104.id
    );
    expect(audit104?.previousValueJson?.removedPricingRulesCount).toBe(2);

    // 3. Delete Bed 204-B1 (BED pricing rule) while preserving Room 204's ROOM rule
    expect((await req(`/admin/accommodations/beds/${bed204a.id}`)).status).toBe(200);
    expect(tA.state.pricingRules.some((r) => r.id === bed204aRule.id)).toBe(false);
    expect(tA.state.pricingRules.some((r) => r.id === room204Rule.id)).toBe(true);

    // 4. Shared HOSTEL_DEFAULT, BUILDING, and ROOM_TYPE rules remain untouched
    expect(tA.state.pricingRules.some((r) => r.id === hostelDefaultRule.id)).toBe(true);
    expect(tA.state.pricingRules.some((r) => r.id === buildingRule.id)).toBe(true);
    expect(tA.state.pricingRules.some((r) => r.id === roomTypeRule.id)).toBe(true);
  });
});

describe('DrizzleHostelBillingRepository with neon-http driver (08)', () => {
  it('11. Executes deleteBuildingSafe, deleteRoomSafe, and deleteBedSafe via single-statement CTEs without calling unsupported db.transaction()', async () => {
    const executedSql: string[] = [];
    let nextResultRows: Array<Record<string, unknown>> = [];

    const fakeNeonClient = Object.assign(
      async () => ({ rows: nextResultRows }),
      {
        query: async (sqlText: string) => {
          executedSql.push(sqlText);
          return {
            rows: nextResultRows,
            fields: [],
            rowCount: nextResultRows.length,
            command: 'SELECT',
            rowAsArray: false,
          };
        },
      }
    );

    const db = drizzleHttp(fakeNeonClient as never, { schema: fullHostelSchema });
    const repo = new DrizzleHostelBillingRepository(db);

    const bldId = '11111111-1111-4111-8111-111111111111';
    const roomId = '22222222-2222-4222-8222-222222222222';
    const bedId = '33333333-3333-4333-8333-333333333333';
    const actorId = '44444444-4444-4444-8444-444444444444';

    // Invalid UUID returns 404 without hitting DB
    expect(await repo.deleteRoomSafe('not-a-uuid')).toEqual({
      deleted: false,
      code: 'NOT_FOUND',
      message: 'Room not found.',
      statusCode: 404,
    });

    // Building with rooms returns 409
    nextResultRows = [
      {
        target_id: bldId,
        target_name: 'Main Block',
        room_count: 2,
        alloc_count: 0,
        rule_count: 0,
        deleted_count: 0,
        audit_count: 0,
      },
    ];
    const bldBlocked = await repo.deleteBuildingSafe(bldId, {
      actorUserId: actorId,
    });
    expect(bldBlocked.deleted).toBe(false);
    if (!bldBlocked.deleted) {
      expect(bldBlocked.code).toBe('BUILDING_HAS_ROOMS');
      expect(bldBlocked.statusCode).toBe(409);
    }

    // Room deletion succeeds atomically with audit log in single statement
    nextResultRows = [
      {
        target_id: roomId,
        room_number: '101',
        has_occupied: false,
        has_reserved: false,
        alloc_count: 0,
        adm_count: 0,
        rule_count: 0,
        complaint_count: 0,
        deleted_count: 1,
        audit_count: 1,
      },
    ];
    const roomOk = await repo.deleteRoomSafe(roomId, {
      actorUserId: actorId,
      requestId: 'req-1',
    });
    expect(roomOk).toEqual({ deleted: true, auditRecorded: true });

    // Bed with concurrent modification returns 409 CONCURRENT_MODIFICATION
    nextResultRows = [
      {
        target_id: bedId,
        bed_code: '101-A',
        is_occupied: false,
        is_reserved: false,
        alloc_count: 0,
        adm_count: 0,
        rule_count: 0,
        deleted_count: 0,
        audit_count: 0,
      },
    ];
    const bedRace = await repo.deleteBedSafe(bedId, {
      actorUserId: actorId,
    });
    expect(bedRace.deleted).toBe(false);
    if (!bedRace.deleted) {
      expect(bedRace.code).toBe('CONCURRENT_MODIFICATION');
      expect(bedRace.statusCode).toBe(409);
    }

    expect(executedSql).toHaveLength(3);
    expect(executedSql[0]).toContain('FOR UPDATE');
    expect(executedSql[1]).toContain('DELETE FROM accommodation_pricing_rules');
    expect(executedSql[1]).toContain('removedPricingRules');
    expect(executedSql[1]).toContain('INSERT INTO financial_audit_logs');
    expect(executedSql[2]).toContain('DELETE FROM beds');

    // Admission and complaint history remain strictly blocked in CTE
    nextResultRows = [
      {
        target_id: roomId,
        room_number: '101',
        has_occupied: false,
        has_reserved: false,
        alloc_count: 0,
        adm_count: 1,
        complaint_count: 0,
        deleted_count: 0,
        audit_count: 0,
      },
    ];
    const admBlocked = await repo.deleteRoomSafe(roomId, { actorUserId: actorId });
    expect(admBlocked.deleted).toBe(false);
    if (!admBlocked.deleted) {
      expect(admBlocked.code).toBe('ROOM_HAS_ADMISSION_HISTORY');
      expect(admBlocked.statusCode).toBe(409);
    }

    nextResultRows = [
      {
        target_id: roomId,
        room_number: '101',
        has_occupied: false,
        has_reserved: false,
        alloc_count: 0,
        adm_count: 0,
        complaint_count: 1,
        deleted_count: 0,
        audit_count: 0,
      },
    ];
    const compBlocked = await repo.deleteRoomSafe(roomId, { actorUserId: actorId });
    expect(compBlocked.deleted).toBe(false);
    if (!compBlocked.deleted) {
      expect(compBlocked.code).toBe('ROOM_HAS_COMPLAINTS_HISTORY');
      expect(compBlocked.statusCode).toBe(409);
    }
  });
});
