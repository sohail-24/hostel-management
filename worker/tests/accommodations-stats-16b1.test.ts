import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import type {
  BedRecord,
  BuildingRecord,
  FeePlanRecord,
  HostelBillingStore,
  PricingRuleRecord,
  RoomRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import { TenantNotificationService } from '@worker/modules/billing/notification.service';
import { registerTenantBillingRoutes } from '@worker/modules/routes/tenant-billing';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

function createStatsMemoryStore() {
  const state = {
    buildings: [] as BuildingRecord[],
    rooms: [] as RoomRecord[],
    beds: [] as BedRecord[],
    reservations: [] as Array<{
      id: string;
      bedId: string;
      status: string;
      expiresAt: Date;
    }>,
    feePlans: [] as FeePlanRecord[],
    pricingRules: [] as PricingRuleRecord[],
    audits: [] as Array<{ action: string; entityId: string | null }>,
  };

  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  const store: Partial<HostelBillingStore> = {
    listBuildings: async () => [...state.buildings],
    countBuildings: async () => state.buildings.length,
    findBuildingById: async (id) =>
      state.buildings.find((b) => b.id === id) ?? null,
    createBuilding: async (input) => {
      const b: BuildingRecord = {
        id: nextId('bld'),
        code: input.code,
        name: input.name,
        description: input.description,
        totalFloors: input.totalFloors ?? 1,
        addressNotes: input.addressNotes ?? null,
        isActive: true,
      };
      state.buildings.push(b);
      return b;
    },
    deleteBuildingSafe: async (id) => {
      const hasRooms = state.rooms.some((r) => r.buildingId === id);
      if (hasRooms) {
        return {
          deleted: false,
          code: 'BUILDING_HAS_ROOMS',
          message: 'Building still has rooms.',
          statusCode: 409,
        };
      }
      state.buildings = state.buildings.filter((b) => b.id !== id);
      return { deleted: true, deletedPricingRules: 0, deletedBeds: 0 };
    },

    listRooms: async () => [...state.rooms],
    findRoomById: async (id) => state.rooms.find((r) => r.id === id) ?? null,
    createRoom: async (input) => {
      const r: RoomRecord = {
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
      state.rooms.push(r);
      return r;
    },
    deleteRoomSafe: async (id) => {
      const roomBeds = state.beds.filter((b) => b.roomId === id);
      if (
        roomBeds.some((b) => b.status === 'OCCUPIED' || b.status === 'RESERVED')
      ) {
        return {
          deleted: false,
          code: 'ROOM_HAS_ACTIVE_BEDS',
          message: 'Room has occupied or reserved beds.',
          statusCode: 409,
        };
      }
      state.beds = state.beds.filter((b) => b.roomId !== id);
      state.rooms = state.rooms.filter((r) => r.id !== id);
      return {
        deleted: true,
        deletedPricingRules: 0,
        deletedBeds: roomBeds.length,
      };
    },

    listBeds: async () => [...state.beds],
    listActiveBedReservations: async (now = new Date()) =>
      state.reservations.filter(
        (r) => r.status === 'ACTIVE' && r.expiresAt > now
      ),
    findBedById: async (id) => state.beds.find((b) => b.id === id) ?? null,
    createBed: async (input) => {
      const bed: BedRecord = {
        id: nextId('bed'),
        roomId: input.roomId,
        bedCode: input.bedCode,
        assignedStudentId: null,
        notes: input.notes ?? null,
        status: 'VACANT',
      };
      state.beds.push(bed);
      return bed;
    },
    deleteBedSafe: async (id) => {
      const bed = state.beds.find((b) => b.id === id);
      if (!bed) {
        return {
          deleted: false,
          code: 'NOT_FOUND',
          message: 'Not found',
          statusCode: 404,
        };
      }
      if (bed.status === 'OCCUPIED' || bed.status === 'RESERVED') {
        return {
          deleted: false,
          code: 'BED_IN_USE',
          message: 'Bed is in use.',
          statusCode: 409,
        };
      }
      state.beds = state.beds.filter((b) => b.id !== id);
      return { deleted: true, deletedPricingRules: 0, deletedBeds: 1 };
    },

    listFeePlans: async () => [...state.feePlans],
    findFeePlanById: async (id) =>
      state.feePlans.find((p) => p.id === id) ?? null,
    createFeePlan: async (input) => {
      const plan: FeePlanRecord = {
        id: nextId('fp'),
        name: input.name,
        description: input.description,
        billingCycle: input.billingCycle,
        currency: input.currency,
        defaultAmountPaise: input.defaultAmountPaise,
        defaultDiscountPaise: input.defaultDiscountPaise,
        lateFeePaise: input.lateFeePaise,
        gracePeriodDays: input.gracePeriodDays,
        prorationConvention: 'ACTUAL_DAYS_IN_MONTH',
        isActive: true,
        createdAt: new Date(),
      };
      state.feePlans.push(plan);
      return plan;
    },
    listPricingRules: async () => [...state.pricingRules],
    createPricingRule: async (input) => {
      const rule: PricingRuleRecord = {
        id: nextId('pr'),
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
      state.pricingRules.push(rule);
      return rule;
    },

    listStudents: async () => [],
    listAssignments: async () => [],
    listOverrides: async () => [],
    listInvoices: async () => [],
    listPayments: async () => [],
    listRefunds: async () => [],
    listAdjustments: async () => [],
    listProRataCalculations: async () => [],
    listAuditLogs: async () => [],
    recordAudit: async (entry) => {
      state.audits.push({ action: entry.action, entityId: entry.entityId });
    },
  };

  return { state, store: store as HostelBillingStore };
}

function createTenantTestApp(storesBySlug: Record<string, HostelBillingStore>) {
  const app = new Hono<AppEnv>();
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.statusCode as 400
      );
    }
    return c.json(
      { error: { code: 'INTERNAL_ERROR', message: err.message } },
      500
    );
  });

  const subRoutes = new Hono<AppEnv>();
  registerTenantBillingRoutes(subRoutes, {
    requireAdminSession: async (c, next) => {
      const slug = c.req.param('hostelSlug') ?? 'hostel-a';
      c.set('tenantSession', {
        sessionId: 'sess-1',
        tenantId: `tenant-${slug}`,
        userId: 'admin-1',
        boundDomain: `${slug}.localhost`,
        role: 'HOSTEL_ADMIN',
        email: 'admin@test.local',
        fullName: 'Admin',
        csrfTokenHash: 'csrf-hash',
        mustResetPassword: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
      await next();
    },
    requireStudentSession: async (_c, next) => next(),
    requireCsrf: async (_c, next) => next(),
    runWithTenantBilling: async (c, fn) => {
      const slug = c.req.param('hostelSlug') ?? 'hostel-a';
      const store = storesBySlug[slug];
      if (!store) throw new AppError('NOT_FOUND', 'Unknown tenant', 404);
      const notifications = new TenantNotificationService(store);
      const billing = new HostelBillingService(store, notifications);
      return fn({
        billing,
        gateways: {} as never,
        notifications,
      });
    },
  });

  app.route('/api/dev/hostels/:hostelSlug', subRoutes);
  return app;
}

describe('Stage 16B.1 — Live Accommodation Statistics & Pricing Consolidation', () => {
  let viteServer: ViteDevServer;

  beforeAll(async () => {
    viteServer = await createServer({
      root: REPO_ROOT,
      configFile: path.resolve(REPO_ROOT, 'vite.config.ts'),
      server: { middlewareMode: true, hmr: false },
      appType: 'custom',
      logLevel: 'silent',
      ssr: {
        external: [
          'react',
          'react-dom',
          'react-dom/server',
          'react-router',
          'react-router-dom',
          'lucide-react',
          'clsx',
          'tailwind-merge',
        ],
      },
    });
  });

  afterAll(async () => {
    await viteServer?.close();
  });

  it('computes active, reserved, occupied, vacant, and occupancy stats excluding unassigned/inactive/deleted records and isolates tenants', async () => {
    const tenantA = createStatsMemoryStore();
    const tenantB = createStatsMemoryStore();

    const activeBld: BuildingRecord = {
      id: 'bld-a1',
      code: 'KTK-001',
      name: 'KTK-building',
      description: null,
      totalFloors: 2,
      addressNotes: null,
      isActive: true,
    };
    const inactiveBld: BuildingRecord = {
      id: 'bld-a2',
      code: 'OLD-001',
      name: 'Old Block',
      description: null,
      totalFloors: 1,
      addressNotes: null,
      isActive: false,
    };
    tenantA.state.buildings.push(activeBld, inactiveBld);

    tenantA.state.rooms.push(
      {
        id: 'rm-101',
        buildingId: activeBld.id,
        blockName: 'KTK-building',
        roomNumber: '101',
        floorLabel: 'Floor 1',
        capacity: 3,
        roomType: 'TRIPLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'AVAILABLE',
      },
      {
        id: 'rm-102',
        buildingId: activeBld.id,
        blockName: 'KTK-building',
        roomNumber: '102',
        floorLabel: 'Floor 1',
        capacity: 2,
        roomType: 'DOUBLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'AVAILABLE',
      },
      {
        id: 'rm-201',
        buildingId: activeBld.id,
        blockName: 'KTK-building',
        roomNumber: '201',
        floorLabel: 'Floor 2',
        capacity: 3,
        roomType: 'TRIPLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'AVAILABLE',
      },
      {
        id: 'rm-202',
        buildingId: activeBld.id,
        blockName: 'KTK-building',
        roomNumber: '202',
        floorLabel: 'Floor 2',
        capacity: 1,
        roomType: 'SINGLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'AVAILABLE',
      },
      {
        id: 'rm-legacy-1',
        buildingId: null,
        blockName: 'Main Block',
        roomNumber: '101',
        floorLabel: 'Floor 1',
        capacity: 1,
        roomType: 'SINGLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'AVAILABLE',
      },
      {
        id: 'rm-inactive',
        buildingId: activeBld.id,
        blockName: 'KTK-building',
        roomNumber: '999',
        floorLabel: 'Floor 1',
        capacity: 2,
        roomType: 'DOUBLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'INACTIVE',
      },
      {
        id: 'rm-old-bld',
        buildingId: inactiveBld.id,
        blockName: 'Old Block',
        roomNumber: '001',
        floorLabel: 'Ground',
        capacity: 2,
        roomType: 'DOUBLE',
        pricingBasis: 'PER_BED',
        occupancyPolicy: 'SINGLE_GENDER',
        genderRestriction: null,
        notes: null,
        status: 'AVAILABLE',
      }
    );

    tenantA.state.beds.push(
      { id: 'b-1', roomId: 'rm-101', bedCode: '101-B1', assignedStudentId: 'stu-1', notes: null, status: 'OCCUPIED' },
      { id: 'b-2', roomId: 'rm-101', bedCode: '101-B2', assignedStudentId: 'stu-1', notes: null, status: 'OCCUPIED' },
      { id: 'b-3', roomId: 'rm-101', bedCode: '101-B3', assignedStudentId: null, notes: null, status: 'VACANT' },
      { id: 'b-4', roomId: 'rm-102', bedCode: '102-B1', assignedStudentId: null, notes: null, status: 'RESERVED' },
      { id: 'b-5', roomId: 'rm-102', bedCode: '102-B2', assignedStudentId: null, notes: null, status: 'VACANT' },
      { id: 'b-6', roomId: 'rm-201', bedCode: '201-B1', assignedStudentId: 'stu-2', notes: null, status: 'OCCUPIED' },
      { id: 'b-7', roomId: 'rm-201', bedCode: '201-B2', assignedStudentId: null, notes: null, status: 'VACANT' },
      { id: 'b-8', roomId: 'rm-201', bedCode: '201-B3', assignedStudentId: 'stu-2', notes: null, status: 'OCCUPIED' },
      { id: 'b-9', roomId: 'rm-202', bedCode: '202-B1', assignedStudentId: null, notes: null, status: 'VACANT' },
      { id: 'b-leg', roomId: 'rm-legacy-1', bedCode: 'B1', assignedStudentId: null, notes: null, status: 'VACANT' },
      { id: 'b-inact', roomId: 'rm-inactive', bedCode: '999-B1', assignedStudentId: null, notes: null, status: 'VACANT' },
      { id: 'b-old', roomId: 'rm-old-bld', bedCode: '001-B1', assignedStudentId: null, notes: null, status: 'VACANT' }
    );

    tenantA.state.reservations.push(
      {
        id: 'res-active',
        bedId: 'b-9',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
      {
        id: 'res-expired',
        bedId: 'b-3',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 3_600_000),
      }
    );

    tenantB.state.buildings.push({
      id: 'bld-b1',
      code: 'BETA-1',
      name: 'Beta Building',
      description: null,
      totalFloors: 1,
      addressNotes: null,
      isActive: true,
    });
    tenantB.state.rooms.push({
      id: 'rm-b1',
      buildingId: 'bld-b1',
      blockName: 'Beta Building',
      roomNumber: 'B101',
      floorLabel: 'Floor 1',
      capacity: 1,
      roomType: 'SINGLE',
      pricingBasis: 'PER_BED',
      occupancyPolicy: 'SINGLE_GENDER',
      genderRestriction: null,
      notes: null,
      status: 'AVAILABLE',
    });
    tenantB.state.beds.push({
      id: 'bed-b1',
      roomId: 'rm-b1',
      bedCode: 'B101-1',
      assignedStudentId: null,
      notes: null,
      status: 'VACANT',
    });

    const app = createTenantTestApp({
      'hostel-a': tenantA.store,
      'hostel-b': tenantB.store,
    });

    const resA = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/accommodations'
    );
    expect(resA.status).toBe(200);
    const bodyA = (await resA.json()) as {
      summary: {
        totalBuildings: number;
        activeBuildings: number;
        totalRooms: number;
        availableRooms: number;
        reservedRooms: number;
        occupiedRooms: number;
        totalBeds: number;
        vacantBeds: number;
        reservedBeds: number;
        occupiedBeds: number;
        occupancyPct: number;
        unassignedRoomsCount: number;
      };
    };

    expect(bodyA.summary).toMatchObject({
      totalBuildings: 2,
      activeBuildings: 1,
      totalRooms: 4,
      availableRooms: 4,
      reservedRooms: 2,
      occupiedRooms: 2,
      totalBeds: 9,
      occupiedBeds: 4,
      reservedBeds: 2,
      vacantBeds: 3,
      occupancyPct: 44,
      unassignedRoomsCount: 1,
    });

    const resB = await app.request(
      'http://localhost/api/dev/hostels/hostel-b/admin/accommodations'
    );
    expect(resB.status).toBe(200);
    const bodyB = (await resB.json()) as { summary: typeof bodyA.summary };
    expect(bodyB.summary).toMatchObject({
      activeBuildings: 1,
      totalRooms: 1,
      totalBeds: 1,
      vacantBeds: 1,
      occupiedBeds: 0,
      reservedBeds: 0,
      occupancyPct: 0,
    });

    const createRoomRes = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/accommodations/rooms',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          buildingId: 'bld-a1',
          roomNumber: '203',
          floorLabel: 'Floor 2',
          capacity: 2,
          roomType: 'DOUBLE',
          initialBedCount: 2,
        }),
      }
    );
    expect(createRoomRes.status).toBe(201);
    const createdRoom = (await createRoomRes.json()) as {
      room: RoomRecord;
      beds: BedRecord[];
    };

    const afterCreate = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/accommodations'
    );
    const afterCreateBody = (await afterCreate.json()) as {
      summary: typeof bodyA.summary;
    };
    expect(afterCreateBody.summary.totalRooms).toBe(5);
    expect(afterCreateBody.summary.totalBeds).toBe(11);

    const delBedRes = await app.request(
      `http://localhost/api/dev/hostels/hostel-a/admin/accommodations/beds/${createdRoom.beds[0]!.id}`,
      { method: 'DELETE' }
    );
    expect(delBedRes.status).toBe(200);

    const afterBedDel = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/accommodations'
    );
    const afterBedDelBody = (await afterBedDel.json()) as {
      summary: typeof bodyA.summary;
    };
    expect(afterBedDelBody.summary.totalBeds).toBe(10);

    const delRoomRes = await app.request(
      `http://localhost/api/dev/hostels/hostel-a/admin/accommodations/rooms/${createdRoom.room.id}`,
      { method: 'DELETE' }
    );
    expect(delRoomRes.status).toBe(200);

    const afterRoomDel = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/accommodations'
    );
    const afterRoomDelBody = (await afterRoomDel.json()) as {
      summary: typeof bodyA.summary;
    };
    expect(afterRoomDelBody.summary.totalRooms).toBe(4);
    expect(afterRoomDelBody.summary.totalBeds).toBe(9);

    const fpRes = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/fee-plans',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Standard Monthly',
          billingCycle: 'MONTHLY',
          defaultAmountPaise: 500000,
        }),
      }
    );
    expect(fpRes.status).toBe(201);

    const prRes = await app.request(
      'http://localhost/api/dev/hostels/hostel-a/admin/pricing-rules',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scope: 'BUILDING',
          buildingId: 'bld-a1',
          billingCycle: 'MONTHLY',
          amountPaise: 450000,
          effectiveFrom: '2026-01-01',
        }),
      }
    );
    expect(prRes.status).toBe(201);
  });

  it('renders single Buildings, Rooms & Beds tab, collapsible Fee Plans & Pricing section, and live summary metrics', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { AccommodationsPricingPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/accommodations-pricing-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(AccommodationsPricingPanel, {
        api: {} as never,
        buildings: [
          {
            id: 'bld-1',
            code: 'KTK-001',
            name: 'KTK-building',
            description: null,
            totalFloors: 2,
            addressNotes: null,
            isActive: true,
          },
        ],
        rooms: [],
        beds: [],
        accommodationSummary: {
          totalBuildings: 1,
          activeBuildings: 1,
          totalRooms: 4,
          availableRooms: 4,
          reservedRooms: 1,
          occupiedRooms: 2,
          maintenanceRooms: 0,
          totalBeds: 9,
          vacantBeds: 4,
          reservedBeds: 1,
          occupiedBeds: 4,
          maintenanceBeds: 0,
          occupancyPct: 44,
          unassignedRoomsCount: 2,
        },
        feePlans: [],
        pricingRules: [],
        onChanged: async () => {},
      })
    );

    expect(html).toContain('Buildings, Rooms &amp; Beds');
    expect(html).not.toContain('Fee Plans &amp; Pricing Rules');
    expect(html).toContain('Fee Plans &amp; Pricing');
    expect(html).toContain('4 available · 1 reserved');
    expect(html).toContain('4 vacant · 1 reserved');
    expect(html).toContain('44%');
    expect(html).toContain('4 of 9 occupied');
  });
});
