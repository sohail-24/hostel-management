import type { Context, MiddlewareHandler } from 'hono';
import { Hono } from 'hono';
import type { HostelBillingService } from '@worker/modules/billing/billing.service';
import type { TenantNotificationService } from '@worker/modules/billing/notification.service';
import type { TenantPaymentGatewayService } from '@worker/modules/billing/payment-gateway.service';
import type { PlatformSubscriptionService } from '@worker/modules/subscriptions/subscription.service';
import {
  FEATURE_ENTITLEMENTS,
  type DurationUnit,
  type TenantEntitlementSnapshot,
} from '@worker/modules/subscriptions/entitlements';
import type {
  AdjustmentType,
  AllocationEventType,
  BillingCycle,
  LedgerDirection,
  NotificationEventType,
  PaymentGatewayProvider,
  PricingScope,
} from '@worker/modules/billing/types';
import type { HostelFinanceService } from '@worker/modules/finance/finance.service';
import type { AppEnv, AuthenticatedTenantSession } from '@worker/types/context';
import { AppError } from '@worker/types/errors';
import { registerTenantFinanceRoutes } from './tenant-finance';

export interface TenantBillingServices {
  readonly billing: HostelBillingService;
  readonly gateways: TenantPaymentGatewayService;
  readonly notifications: TenantNotificationService;
  readonly finance?: HostelFinanceService;
  readonly subscriptions?: PlatformSubscriptionService;
  readonly getSafeIntegrationStatus?: () => Promise<Record<string, unknown> | null>;
}

export type TenantBillingServiceRunner = <T>(
  c: Context<AppEnv>,
  fn: (services: TenantBillingServices) => Promise<T>
) => Promise<T>;

const BILLING_CYCLES = new Set<BillingCycle>([
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'ANNUAL',
]);

const PRICING_SCOPES = new Set<PricingScope>([
  'HOSTEL_DEFAULT',
  'BUILDING',
  'ROOM_TYPE',
  'ROOM',
  'BED',
]);

const ALLOCATION_EVENTS = new Set<AllocationEventType>([
  'ADMISSION',
  'ROOM_CHANGE',
  'BED_CHANGE',
  'BUILDING_TRANSFER',
  'CHECKOUT',
]);

const ADJUSTMENT_TYPES = new Set<AdjustmentType>([
  'ADDITIONAL_CHARGE',
  'DISCOUNT',
  'CREDIT_ADJUSTMENT',
  'BILLING_CORRECTION',
  'TRANSFER_CHECKOUT_ADJUSTMENT',
]);

const GATEWAY_PROVIDERS = new Set<PaymentGatewayProvider>([
  'RAZORPAY',
  'STRIPE',
  'MANUAL_OFFLINE',
]);

const NOTIFICATION_EVENTS = new Set<NotificationEventType>([
  'INVOICE_GENERATED',
  'UPCOMING_DUE_DATE',
  'OVERDUE_PAYMENT',
  'PAYMENT_SUCCEEDED',
  'PAYMENT_FAILED',
  'REFUND_OR_CREDIT',
]);

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
  }
}

function asEnum<T extends string>(
  raw: unknown,
  allowed: ReadonlySet<T>,
  label: string
): T {
  const value = typeof raw === 'string' ? (raw.trim().toUpperCase() as T) : ('' as T);
  if (!allowed.has(value)) {
    throw new AppError('INVALID_INPUT', `Invalid ${label}.`, 400);
  }
  return value;
}

function asInt(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  return fallback;
}

function assertResetCompleted(session: AuthenticatedTenantSession): void {
  if (session.mustResetPassword) {
    throw new AppError(
      'PASSWORD_RESET_REQUIRED',
      'First-login password reset is required before accessing hostel operations.',
      403
    );
  }
}

export function registerTenantBillingRoutes(
  routes: Hono<AppEnv>,
  deps: {
    requireAdminSession: MiddlewareHandler<AppEnv>;
    requireStudentSession: MiddlewareHandler<AppEnv>;
    requireCsrf: MiddlewareHandler<AppEnv>;
    runWithTenantBilling: TenantBillingServiceRunner;
  }
): void {
  const {
    requireAdminSession,
    requireStudentSession,
    requireCsrf,
    runWithTenantBilling,
  } = deps;

  const adminGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
    await requireAdminSession(c, async () => {
      assertResetCompleted(c.get('tenantSession')!);
      await next();
    });
  };

  // --- Admin Financial Overview & Reports ---
  routes.get('/admin/billing/overview', adminGuard, async (c) => {
    const asOf = c.req.query('asOf');
    const overview = await runWithTenantBilling(c, ({ billing }) =>
      billing.getFinancialOverviewReport(asOf || undefined)
    );
    return c.json({ overview });
  });

  // --- Buildings, Rooms, Beds ---
  routes.get('/admin/accommodations', adminGuard, async (c) => {
    const data = await runWithTenantBilling(c, ({ billing }) =>
      billing.getAccommodationsOverview()
    );
    return c.json(data);
  });

  routes.post(
    '/admin/accommodations/buildings',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const building = await runWithTenantBilling(c, ({ billing }) =>
        billing.createBuilding({
          actorUserId: session.userId,
          code: typeof body.code === 'string' ? body.code : '',
          name: typeof body.name === 'string' ? body.name : '',
          description:
            typeof body.description === 'string' ? body.description : null,
          totalFloors:
            typeof body.totalFloors === 'number'
              ? asInt(body.totalFloors, 1)
              : undefined,
          addressNotes:
            typeof body.addressNotes === 'string' ? body.addressNotes : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ building }, 201);
    }
  );

  routes.put(
    '/admin/accommodations/buildings/:buildingId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const buildingId = c.req.param('buildingId');
      const body = await readJsonBody(c.req.raw);
      const building = await runWithTenantBilling(c, ({ billing }) =>
        billing.updateBuilding({
          actorUserId: session.userId,
          buildingId,
          code: typeof body.code === 'string' ? body.code : undefined,
          name: typeof body.name === 'string' ? body.name : undefined,
          description:
            typeof body.description === 'string' || body.description === null
              ? (body.description as string | null)
              : undefined,
          totalFloors:
            typeof body.totalFloors === 'number'
              ? asInt(body.totalFloors, 1)
              : undefined,
          addressNotes:
            typeof body.addressNotes === 'string' || body.addressNotes === null
              ? (body.addressNotes as string | null)
              : undefined,
          isActive:
            typeof body.isActive === 'boolean' ? body.isActive : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ building });
    }
  );

  routes.delete(
    '/admin/accommodations/buildings/:buildingId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const buildingId = c.req.param('buildingId');
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.deleteBuilding({
          actorUserId: session.userId,
          buildingId,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result);
    }
  );

  routes.post(
    '/admin/accommodations/rooms',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.createRoomWithBeds({
          actorUserId: session.userId,
          buildingId:
            typeof body.buildingId === 'string' ? body.buildingId : null,
          blockName:
            typeof body.blockName === 'string' ? body.blockName : undefined,
          roomNumber:
            typeof body.roomNumber === 'string' ? body.roomNumber : '',
          floorLabel:
            typeof body.floorLabel === 'string' ? body.floorLabel : null,
          capacity: asInt(body.capacity, 1),
          initialBedCount:
            typeof body.initialBedCount === 'number'
              ? asInt(body.initialBedCount, 0)
              : 0,
          roomType: typeof body.roomType === 'string' ? body.roomType : 'SHARED',
          pricingBasis:
            typeof body.pricingBasis === 'string'
              ? asEnum(
                  body.pricingBasis,
                  new Set<'PER_BED' | 'PER_ROOM'>(['PER_BED', 'PER_ROOM']),
                  'pricingBasis'
                )
              : undefined,
          occupancyPolicy:
            typeof body.occupancyPolicy === 'string'
              ? body.occupancyPolicy
              : undefined,
          genderRestriction:
            typeof body.genderRestriction === 'string'
              ? body.genderRestriction
              : null,
          notes: typeof body.notes === 'string' ? body.notes : null,
          roomPricing: Array.isArray(body.roomPricing)
            ? body.roomPricing.map((raw) => {
                const item = (raw ?? {}) as Record<string, unknown>;
                return {
                  billingCycle: asEnum(
                    item.billingCycle,
                    BILLING_CYCLES,
                    'billingCycle'
                  ),
                  amountPaise: asInt(item.amountPaise, -1),
                  effectiveFrom:
                    typeof item.effectiveFrom === 'string'
                      ? item.effectiveFrom
                      : undefined,
                };
              })
            : undefined,
          bedPricing: Array.isArray(body.bedPricing)
            ? body.bedPricing.map((raw) => {
                const item = (raw ?? {}) as Record<string, unknown>;
                return {
                  bedIndex: asInt(item.bedIndex, -1),
                  billingCycle: asEnum(
                    item.billingCycle,
                    BILLING_CYCLES,
                    'billingCycle'
                  ),
                  amountPaise: asInt(item.amountPaise, -1),
                  effectiveFrom:
                    typeof item.effectiveFrom === 'string'
                      ? item.effectiveFrom
                      : undefined,
                };
              })
            : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.put(
    '/admin/accommodations/rooms/:roomId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const roomId = c.req.param('roomId');
      const body = await readJsonBody(c.req.raw);
      const room = await runWithTenantBilling(c, ({ billing }) =>
        billing.updateRoom({
          actorUserId: session.userId,
          roomId,
          buildingId:
            typeof body.buildingId === 'string' || body.buildingId === null
              ? (body.buildingId as string | null)
              : undefined,
          blockName:
            typeof body.blockName === 'string' ? body.blockName : undefined,
          roomNumber:
            typeof body.roomNumber === 'string' ? body.roomNumber : undefined,
          floorLabel:
            typeof body.floorLabel === 'string' || body.floorLabel === null
              ? (body.floorLabel as string | null)
              : undefined,
          capacity:
            typeof body.capacity === 'number'
              ? asInt(body.capacity, 1)
              : undefined,
          roomType:
            typeof body.roomType === 'string' ? body.roomType : undefined,
          pricingBasis:
            typeof body.pricingBasis === 'string'
              ? asEnum(
                  body.pricingBasis,
                  new Set<'PER_BED' | 'PER_ROOM'>(['PER_BED', 'PER_ROOM']),
                  'pricingBasis'
                )
              : undefined,
          occupancyPolicy:
            typeof body.occupancyPolicy === 'string'
              ? body.occupancyPolicy
              : undefined,
          genderRestriction:
            typeof body.genderRestriction === 'string' ||
            body.genderRestriction === null
              ? (body.genderRestriction as string | null)
              : undefined,
          notes:
            typeof body.notes === 'string' || body.notes === null
              ? (body.notes as string | null)
              : undefined,
          status:
            typeof body.status === 'string'
              ? asEnum(
                  body.status,
                  new Set<'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE'>([
                    'AVAILABLE',
                    'FULL',
                    'MAINTENANCE',
                    'INACTIVE',
                  ]),
                  'status'
                )
              : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ room });
    }
  );

  routes.delete(
    '/admin/accommodations/rooms/:roomId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const roomId = c.req.param('roomId');
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.deleteRoom({
          actorUserId: session.userId,
          roomId,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result);
    }
  );

  routes.post(
    '/admin/accommodations/beds',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const bed = await runWithTenantBilling(c, ({ billing }) =>
        billing.createBed({
          actorUserId: session.userId,
          roomId: typeof body.roomId === 'string' ? body.roomId : '',
          buildingId:
            typeof body.buildingId === 'string' ? body.buildingId : null,
          floorLabel:
            typeof body.floorLabel === 'string' ? body.floorLabel : null,
          bedCode: typeof body.bedCode === 'string' ? body.bedCode : '',
          notes: typeof body.notes === 'string' ? body.notes : null,
          bedPricing: Array.isArray(body.bedPricing)
            ? body.bedPricing.map((raw) => {
                const item = (raw ?? {}) as Record<string, unknown>;
                return {
                  billingCycle: asEnum(
                    item.billingCycle,
                    BILLING_CYCLES,
                    'billingCycle'
                  ),
                  amountPaise: asInt(item.amountPaise, -1),
                  effectiveFrom:
                    typeof item.effectiveFrom === 'string'
                      ? item.effectiveFrom
                      : undefined,
                };
              })
            : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ bed }, 201);
    }
  );

  routes.put(
    '/admin/accommodations/beds/:bedId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const bedId = c.req.param('bedId');
      const body = await readJsonBody(c.req.raw);
      const bed = await runWithTenantBilling(c, ({ billing }) =>
        billing.updateBed({
          actorUserId: session.userId,
          bedId,
          bedCode:
            typeof body.bedCode === 'string' ? body.bedCode : undefined,
          status:
            typeof body.status === 'string'
              ? asEnum(
                  body.status,
                  new Set<'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE'>([
                    'VACANT',
                    'OCCUPIED',
                    'RESERVED',
                    'MAINTENANCE',
                  ]),
                  'status'
                )
              : undefined,
          notes:
            typeof body.notes === 'string' || body.notes === null
              ? (body.notes as string | null)
              : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ bed });
    }
  );

  routes.delete(
    '/admin/accommodations/beds/:bedId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const bedId = c.req.param('bedId');
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.deleteBed({
          actorUserId: session.userId,
          bedId,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result);
    }
  );

  // --- Students & Accommodation Transitions ---
  routes.get('/admin/students', adminGuard, async (c) => {
    const data = await runWithTenantBilling(c, async ({ billing }) => {
      const [students, assignments, overrides] = await Promise.all([
        billing.listStudents(),
        billing.listAssignments(),
        billing.listOverrides(),
      ]);
      return { students, assignments, overrides };
    });
    return c.json(data);
  });

  routes.get('/admin/students/dashboard', adminGuard, async (c) => {
    const dashboard = await runWithTenantBilling(c, ({ billing }) =>
      billing.getStudentManagementDashboard()
    );
    c.header('Cache-Control', 'no-store');
    return c.json(dashboard);
  });

  routes.get('/admin/students/:studentId/detail', adminGuard, async (c) => {
    const studentId = c.req.param('studentId');
    const detail = await runWithTenantBilling(c, ({ billing }) =>
      billing.getStudentManagementDetail(studentId)
    );
    c.header('Cache-Control', 'no-store');
    return c.json(detail);
  });

  routes.post('/admin/students', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const student = await runWithTenantBilling(c, ({ billing }) =>
      billing.createStudent({
        actorUserId: session.userId,
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        email: typeof body.email === 'string' ? body.email : '',
        phone: typeof body.phone === 'string' ? body.phone : null,
        studentCode:
          typeof body.studentCode === 'string' ? body.studentCode : '',
        temporaryPassword:
          typeof body.temporaryPassword === 'string'
            ? body.temporaryPassword
            : '',
        checkInDate:
          typeof body.checkInDate === 'string' ? body.checkInDate : null,
        activateAccount: body.activateAccount !== false,
        requestId: c.get('requestId'),
      })
    );
    return c.json({ student }, 201);
  });

  routes.post(
    '/admin/students/:studentId/activate',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const student = await runWithTenantBilling(c, ({ billing }) =>
        billing.activateStudentAccount({
          actorUserId: session.userId,
          studentId: c.req.param('studentId'),
          requestId: c.get('requestId'),
        })
      );
      return c.json({ student });
    }
  );

  routes.post(
    '/admin/students/:studentId/deactivate',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body: Record<string, unknown> = await readJsonBody(
        c.req.raw
      ).catch(() => ({}));
      const student = await runWithTenantBilling(c, ({ billing }) =>
        billing.deactivateStudentAccount({
          actorUserId: session.userId,
          studentId: c.req.param('studentId'),
          reason: typeof body.reason === 'string' ? body.reason : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ student });
    }
  );

  routes.post('/admin/allocations', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const result = await runWithTenantBilling(c, ({ billing }) =>
      billing.recordAllocationAndPreviewProRata({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        eventType: asEnum(body.eventType, ALLOCATION_EVENTS, 'eventType'),
        effectiveDate:
          typeof body.effectiveDate === 'string' ? body.effectiveDate : '',
        newRoomId: typeof body.newRoomId === 'string' ? body.newRoomId : null,
        newBedId: typeof body.newBedId === 'string' ? body.newBedId : null,
        billingCycle: body.billingCycle
          ? asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle')
          : undefined,
        notes: typeof body.notes === 'string' ? body.notes : null,
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
        requestId: c.get('requestId'),
      })
    );
    return c.json(result, 201);
  });

  routes.get('/admin/students/:studentId/effective-rate', adminGuard, async (c) => {
    const studentId = c.req.param('studentId');
    const cycle = asEnum(
      c.req.query('billingCycle') ?? 'MONTHLY',
      BILLING_CYCLES,
      'billingCycle'
    );
    const onDate =
      c.req.query('onDate') ?? new Date().toISOString().slice(0, 10);
    const rate = await runWithTenantBilling(c, ({ billing }) =>
      billing.resolveEffectiveStudentRate(studentId, cycle, onDate)
    );
    return c.json({ rate });
  });

  // --- Fee Plans, Pricing Rules, Assignments & Overrides ---
  routes.get('/admin/fee-plans', adminGuard, async (c) => {
    const data = await runWithTenantBilling(c, async ({ billing }) => {
      const [feePlans, pricingRules] = await Promise.all([
        billing.listFeePlans(),
        billing.listPricingRules(),
      ]);
      return { feePlans, pricingRules };
    });
    return c.json(data);
  });

  routes.post('/admin/fee-plans', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const feePlan = await runWithTenantBilling(c, ({ billing }) =>
      billing.createFeePlan({
        actorUserId: session.userId,
        name: typeof body.name === 'string' ? body.name : '',
        description:
          typeof body.description === 'string' ? body.description : null,
        billingCycle: asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle'),
        currency: typeof body.currency === 'string' ? body.currency : 'INR',
        defaultAmountPaise: asInt(body.defaultAmountPaise, -1),
        defaultDiscountPaise: asInt(body.defaultDiscountPaise, 0),
        lateFeePaise: asInt(body.lateFeePaise, 0),
        gracePeriodDays: asInt(body.gracePeriodDays, 5),
        requestId: c.get('requestId'),
      })
    );
    return c.json({ feePlan }, 201);
  });

  routes.post('/admin/pricing-rules', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const pricingRule = await runWithTenantBilling(c, ({ billing }) =>
      billing.createPricingRule({
        actorUserId: session.userId,
        feePlanId: typeof body.feePlanId === 'string' ? body.feePlanId : null,
        scope: asEnum(body.scope, PRICING_SCOPES, 'scope'),
        buildingId:
          typeof body.buildingId === 'string' ? body.buildingId : null,
        roomType: typeof body.roomType === 'string' ? body.roomType : null,
        roomId: typeof body.roomId === 'string' ? body.roomId : null,
        bedId: typeof body.bedId === 'string' ? body.bedId : null,
        billingCycle: asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle'),
        amountPaise: asInt(body.amountPaise, -1),
        currency: typeof body.currency === 'string' ? body.currency : 'INR',
        effectiveFrom:
          typeof body.effectiveFrom === 'string' ? body.effectiveFrom : '',
        effectiveTo:
          typeof body.effectiveTo === 'string' ? body.effectiveTo : null,
        notes: typeof body.notes === 'string' ? body.notes : null,
        autoClosePrevious: body.autoClosePrevious === true,
        requestId: c.get('requestId'),
      })
    );
    return c.json({ pricingRule }, 201);
  });

  routes.put(
    '/admin/pricing-rules/:ruleId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const ruleId = c.req.param('ruleId');
      const body = await readJsonBody(c.req.raw);
      const pricingRule = await runWithTenantBilling(c, ({ billing }) =>
        billing.updatePricingRule({
          actorUserId: session.userId,
          ruleId,
          amountPaise:
            typeof body.amountPaise === 'number'
              ? asInt(body.amountPaise, -1)
              : undefined,
          effectiveFrom:
            typeof body.effectiveFrom === 'string'
              ? body.effectiveFrom
              : undefined,
          effectiveTo:
            typeof body.effectiveTo === 'string' || body.effectiveTo === null
              ? (body.effectiveTo as string | null)
              : undefined,
          notes:
            typeof body.notes === 'string' || body.notes === null
              ? (body.notes as string | null)
              : undefined,
          isActive:
            typeof body.isActive === 'boolean' ? body.isActive : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ pricingRule });
    }
  );

  routes.get(
    '/admin/accommodations/pricing-preview',
    adminGuard,
    async (c) => {
      const roomId = c.req.query('roomId') ?? '';
      const bedId = c.req.query('bedId') || null;
      const billingCycle = asEnum(
        c.req.query('billingCycle') ?? 'MONTHLY',
        BILLING_CYCLES,
        'billingCycle'
      );
      const onDate =
        c.req.query('onDate') ?? new Date().toISOString().slice(0, 10);
      const breakdown = await runWithTenantBilling(c, ({ billing }) =>
        billing.resolveAccommodationPricingBreakdown({
          roomId,
          bedId,
          billingCycle,
          onDate,
        })
      );
      return c.json({ breakdown });
    }
  );

  routes.post(
    '/admin/pricing-rules/bulk-preview',
    adminGuard,
    requireCsrf,
    async (c) => {
      const body = await readJsonBody(c.req.raw);
      const preview = await runWithTenantBilling(c, ({ billing }) =>
        billing.previewBulkPricing({
          targetScope: asEnum(
            body.targetScope,
            new Set<'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED'>([
              'ROOM_TYPE',
              'BUILDING',
              'ROOM',
              'BED',
            ]),
            'targetScope'
          ),
          targetIds: Array.isArray(body.targetIds)
            ? (body.targetIds as string[])
            : [],
          roomTypes: Array.isArray(body.roomTypes)
            ? (body.roomTypes as string[])
            : undefined,
          billingCycle: asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle'),
          mode: asEnum(
            body.mode,
            new Set<'INCREASE' | 'DECREASE' | 'SET'>([
              'INCREASE',
              'DECREASE',
              'SET',
            ]),
            'mode'
          ),
          amountPaise: asInt(body.amountPaise, -1),
          effectiveFrom:
            typeof body.effectiveFrom === 'string' ? body.effectiveFrom : '',
        })
      );
      return c.json({ preview });
    }
  );

  routes.post(
    '/admin/pricing-rules/bulk-apply',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.applyBulkPricing({
          actorUserId: session.userId,
          targetScope: asEnum(
            body.targetScope,
            new Set<'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED'>([
              'ROOM_TYPE',
              'BUILDING',
              'ROOM',
              'BED',
            ]),
            'targetScope'
          ),
          targetIds: Array.isArray(body.targetIds)
            ? (body.targetIds as string[])
            : [],
          roomTypes: Array.isArray(body.roomTypes)
            ? (body.roomTypes as string[])
            : undefined,
          billingCycle: asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle'),
          mode: asEnum(
            body.mode,
            new Set<'INCREASE' | 'DECREASE' | 'SET'>([
              'INCREASE',
              'DECREASE',
              'SET',
            ]),
            'mode'
          ),
          amountPaise: asInt(body.amountPaise, -1),
          effectiveFrom:
            typeof body.effectiveFrom === 'string' ? body.effectiveFrom : '',
          confirmExplicit: body.confirmExplicit === true,
          notes: typeof body.notes === 'string' ? body.notes : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post('/admin/assignments', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const assignment = await runWithTenantBilling(c, ({ billing }) =>
      billing.assignFeePlanToStudent({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        feePlanId: typeof body.feePlanId === 'string' ? body.feePlanId : '',
        effectiveFrom:
          typeof body.effectiveFrom === 'string' ? body.effectiveFrom : '',
        requestId: c.get('requestId'),
      })
    );
    return c.json({ assignment }, 201);
  });

  routes.post('/admin/overrides', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const override = await runWithTenantBilling(c, ({ billing }) =>
      billing.createStudentFeeOverride({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        adjustedAmountPaise: asInt(body.adjustedAmountPaise, -1),
        reason: typeof body.reason === 'string' ? body.reason : '',
        effectiveFrom:
          typeof body.effectiveFrom === 'string' ? body.effectiveFrom : '',
        effectiveTo:
          typeof body.effectiveTo === 'string' ? body.effectiveTo : null,
        requestId: c.get('requestId'),
      })
    );
    return c.json({ override }, 201);
  });

  // --- Invoices, Pro-Rata Previews/Posts & Manual Adjustments ---
  routes.get('/admin/invoices', adminGuard, async (c) => {
    const studentId = c.req.query('studentId') || undefined;
    const data = await runWithTenantBilling(c, async ({ billing }) => {
      const [
        invoices,
        adjustments,
        proRataCalculations,
        payments,
        refunds,
        auditLogs,
      ] = await Promise.all([
        billing.listInvoices(studentId),
        billing.listAdjustments(studentId),
        billing.listProRataCalculations(studentId),
        billing.listPayments(studentId),
        billing.listRefunds(studentId),
        billing.listAuditLogs(80),
      ]);
      return {
        invoices,
        adjustments,
        proRataCalculations,
        payments,
        refunds,
        auditLogs,
      };
    });
    return c.json(data);
  });

  routes.post('/admin/invoices', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const invoice = await runWithTenantBilling(c, ({ billing }) =>
      billing.generateStudentInvoice({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        billingCycle: asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle'),
        periodAnchorDate:
          typeof body.periodAnchorDate === 'string'
            ? body.periodAnchorDate
            : '',
        dueDate: typeof body.dueDate === 'string' ? body.dueDate : '',
        applyLateFee: Boolean(body.applyLateFee),
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
        requestId: c.get('requestId'),
      })
    );
    return c.json({ invoice }, 201);
  });

  routes.get('/admin/invoices/:feeRecordId', adminGuard, async (c) => {
    const feeRecordId = c.req.param('feeRecordId');
    const details = await runWithTenantBilling(c, ({ billing }) =>
      billing.getInvoiceDetails(feeRecordId)
    );
    return c.json(details);
  });

  routes.post('/admin/pro-rata/preview', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const preview = await runWithTenantBilling(c, ({ billing }) =>
      billing.previewProRataCalculation({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        eventType: asEnum(body.eventType, ALLOCATION_EVENTS, 'eventType'),
        billingCycle: asEnum(body.billingCycle, BILLING_CYCLES, 'billingCycle'),
        periodStart:
          typeof body.periodStart === 'string' ? body.periodStart : '',
        periodEnd: typeof body.periodEnd === 'string' ? body.periodEnd : '',
        effectiveDate:
          typeof body.effectiveDate === 'string' ? body.effectiveDate : '',
        previousAccommodationLabel:
          typeof body.previousAccommodationLabel === 'string'
            ? body.previousAccommodationLabel
            : null,
        previousRatePaise: asInt(body.previousRatePaise, 0),
        newAccommodationLabel:
          typeof body.newAccommodationLabel === 'string'
            ? body.newAccommodationLabel
            : null,
        newRatePaise: asInt(body.newRatePaise, 0),
        baselineBilledPaise:
          typeof body.baselineBilledPaise === 'number'
            ? asInt(body.baselineBilledPaise, 0)
            : undefined,
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
      })
    );
    return c.json({ proRata: preview }, 201);
  });

  routes.post(
    '/admin/pro-rata/:proRataId/confirm',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.confirmAndPostProRata({
          actorUserId: session.userId,
          proRataCalculationId: c.req.param('proRataId'),
          feeRecordId:
            typeof body.feeRecordId === 'string' ? body.feeRecordId : null,
          dueDate: typeof body.dueDate === 'string' ? body.dueDate : undefined,
          requestId: c.get('requestId'),
        })
      );
      return c.json(result);
    }
  );

  routes.post('/admin/adjustments', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const direction = asEnum(
      body.direction,
      new Set<LedgerDirection>(['DEBIT', 'CREDIT']),
      'direction'
    );
    const result = await runWithTenantBilling(c, ({ billing }) =>
      billing.createManualAdjustment({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        feeRecordId:
          typeof body.feeRecordId === 'string' ? body.feeRecordId : '',
        adjustmentType: asEnum(
          body.adjustmentType,
          ADJUSTMENT_TYPES,
          'adjustmentType'
        ),
        direction,
        amountPaise: asInt(body.amountPaise, -1),
        reason: typeof body.reason === 'string' ? body.reason : '',
        relatedAllocationId:
          typeof body.relatedAllocationId === 'string'
            ? body.relatedAllocationId
            : null,
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
        requestId: c.get('requestId'),
      })
    );
    return c.json(result, 201);
  });

  // --- Centralized Platform Integration Status (Read-Only) & Subscription Self-View ---
  // Hostel Admin cannot enter, view secrets, or modify payment gateway credentials.
  routes.get('/admin/integration-status', adminGuard, async (c) => {
    const integrationStatus = await runWithTenantBilling(
      c,
      async ({ getSafeIntegrationStatus }) =>
        getSafeIntegrationStatus ? getSafeIntegrationStatus() : null
    );
    return c.json({ integrationStatus, managedBy: 'SUPER_MASTER' });
  });

  routes.put('/admin/gateways', adminGuard, requireCsrf, async () => {
    throw new AppError(
      'PLATFORM_OWNED_INTEGRATION',
      'Payment gateway and third-party integrations are managed centrally by Super Master.',
      403
    );
  });

  routes.get('/admin/subscription', adminGuard, async (c) => {
    const tenant = c.get('tenantContext')!;
    const data = await runWithTenantBilling(
      c,
      async ({ billing, subscriptions, getSafeIntegrationStatus }) => {
        const usage = await billing.getCapacityUsageSummary();
        if (!subscriptions) {
          return {
            subscription: null as TenantEntitlementSnapshot | null,
            usage,
            availablePlans: [],
            requests: [],
            renewals: [],
            integrationStatus: getSafeIntegrationStatus
              ? await getSafeIntegrationStatus()
              : null,
          };
        }

        const [
          subscription,
          allPlans,
          requests,
          renewals,
          integrationStatus,
        ] = await Promise.all([
          subscriptions.getTenantEntitlementSnapshot(tenant.tenantId),
          subscriptions.listPlans(true),
          subscriptions.listRequestsForHostel(tenant.tenantId),
          subscriptions.listRenewals(tenant.tenantId),
          getSafeIntegrationStatus
            ? getSafeIntegrationStatus()
            : Promise.resolve(null),
        ]);

        const availablePlans = allPlans
          .filter((p) => p.lifecycleStatus === 'ACTIVE')
          .map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            subtitle: p.subtitle,
            description: p.description,
            recommendedLabel: p.recommendedLabel,
            isRecommended: p.isRecommended,
            pricePaise: p.pricePaise,
            currency: p.currency,
            durationValue: p.durationValue,
            durationUnit: p.durationUnit,
            maxBuildings: p.maxBuildings,
            maxStudents: p.maxStudents ?? 0,
            defaultGracePeriodDays: p.defaultGracePeriodDays,
            upgradeEligible: p.upgradeEligible,
            downgradeEligible: p.downgradeEligible,
            acceptNewSubscriptions: p.acceptNewSubscriptions,
            acceptUpgradeRequests: p.acceptUpgradeRequests,
            currentVersionNumber: p.currentVersionNumber,
            features: p.versions[0]?.featureEntitlementsJson ?? {},
            featureLevels: p.versions[0]?.featureLevelsJson ?? {},
          }));

        return {
          subscription,
          usage,
          availablePlans,
          featureCatalog: FEATURE_ENTITLEMENTS,
          requests,
          renewals,
          integrationStatus,
        };
      }
    );
    return c.json(data);
  });

  routes.post(
    '/admin/subscription/requests',
    adminGuard,
    requireCsrf,
    async (c) => {
      const tenant = c.get('tenantContext')!;
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const request = await runWithTenantBilling(c, async ({ subscriptions }) => {
        if (!subscriptions) {
          throw new AppError(
            'SUBSCRIPTIONS_UNCONFIGURED',
            'Platform subscription service is unavailable.',
            503
          );
        }
        return subscriptions.submitUpgradeRequest({
          hostelId: tenant.tenantId,
          hostelUserId: session.userId,
          actorEmail: session.email,
          requestedPlanId:
            typeof body.requestedPlanId === 'string'
              ? body.requestedPlanId
              : '',
          durationValue:
            typeof body.durationValue === 'number'
              ? asInt(body.durationValue)
              : undefined,
          durationUnit: body.durationUnit
            ? asEnum(
                body.durationUnit,
                new Set<DurationUnit>(['DAYS', 'MONTHS', 'YEARS', 'CUSTOM']),
                'durationUnit'
              )
            : undefined,
          requestNotes:
            typeof body.requestNotes === 'string' ? body.requestNotes : null,
          idempotencyKey:
            typeof body.idempotencyKey === 'string'
              ? body.idempotencyKey
              : null,
        });
      });
      return c.json({ request }, 201);
    }
  );

  routes.post(
    '/admin/subscription/requests/:requestId/cancel',
    adminGuard,
    requireCsrf,
    async (c) => {
      const tenant = c.get('tenantContext')!;
      const session = c.get('tenantSession')!;
      const requestId = c.req.param('requestId');
      const updated = await runWithTenantBilling(c, async ({ subscriptions }) => {
        if (!subscriptions) {
          throw new AppError(
            'SUBSCRIPTIONS_UNCONFIGURED',
            'Platform subscription service is unavailable.',
            503
          );
        }
        return subscriptions.cancelRequestByHostelAdmin({
          hostelId: tenant.tenantId,
          hostelUserId: session.userId,
          requestId,
          reason: 'Cancelled by Hostel Admin.',
        });
      });
      return c.json({ request: updated });
    }
  );

  routes.post('/admin/payments/attempts', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const attempt = await runWithTenantBilling(c, ({ gateways }) =>
      gateways.createPaymentAttempt({
        actorUserId: session.userId,
        feeRecordId:
          typeof body.feeRecordId === 'string' ? body.feeRecordId : '',
        provider: asEnum(body.provider, GATEWAY_PROVIDERS, 'provider'),
        amountPaise: asInt(body.amountPaise, -1),
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
      })
    );
    return c.json({ attempt }, 201);
  });

  routes.post(
    '/admin/payments/confirm-redirect',
    adminGuard,
    requireCsrf,
    async (c) => {
      return runWithTenantBilling(c, async ({ gateways }) => {
        gateways.rejectBrowserRedirectConfirmation();
      });
    }
  );

  routes.post('/admin/payments/offline', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const method = asEnum(
      body.paymentMethod,
      new Set<'UPI_MANUAL' | 'BANK_TRANSFER' | 'CASH'>([
        'UPI_MANUAL',
        'BANK_TRANSFER',
        'CASH',
      ]),
      'paymentMethod'
    );
    const payment = await runWithTenantBilling(c, async ({ gateways, finance }) => {
      const feeRecordId =
        typeof body.feeRecordId === 'string' ? body.feeRecordId : '';
      const amountPaise = asInt(body.amountPaise, -1);
      const paymentDate =
        typeof body.paymentDate === 'string' && body.paymentDate.trim()
          ? body.paymentDate.trim()
          : new Date().toISOString().slice(0, 10);
      const referenceCode =
        typeof body.referenceCode === 'string' ? body.referenceCode : null;
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null;

      if (finance) {
        await finance.assertStudentInvoiceEligible(feeRecordId);
      }

      const targetAccount = finance
        ? await finance.resolveAccountForStudentPayment({
            actorUserId: session.userId,
            paymentMethod: method,
            accountId: typeof body.accountId === 'string' ? body.accountId : null,
            requestId: c.get('requestId'),
          })
        : null;

      const recorded = await gateways.recordOfflinePayment({
        actorUserId: session.userId,
        feeRecordId,
        amountPaise,
        paymentMethod: method,
        referenceCode,
        paymentDate,
        idempotencyKey,
        requestId: c.get('requestId'),
      });

      if (finance && targetAccount) {
        await finance.creditStudentPaymentToAccount({
          actorUserId: session.userId,
          accountId: targetAccount.id,
          paymentId: recorded.id,
          amountPaise: recorded.amountPaise,
          transactionDate: paymentDate,
          studentName: null,
          invoiceLabel: feeRecordId,
          referenceCode,
        });
      }

      return recorded;
    });
    return c.json({ payment }, 201);
  });

  routes.post(
    '/admin/payments/:paymentId/refund',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const refund = await runWithTenantBilling(c, ({ gateways }) =>
        gateways.issueRefund({
          actorUserId: session.userId,
          paymentId: c.req.param('paymentId'),
          amountPaise: asInt(body.amountPaise, -1),
          reason: typeof body.reason === 'string' ? body.reason : '',
          idempotencyKey:
            typeof body.idempotencyKey === 'string'
              ? body.idempotencyKey
              : null,
          requestId: c.get('requestId'),
        })
      );
      return c.json({ refund }, 201);
    }
  );

  // Server-to-server Payment Gateway Webhook (authenticated ONLY via HMAC signature, never cookies)
  routes.post('/webhooks/payment/:provider', async (c) => {
    const provider = asEnum(
      c.req.param('provider'),
      GATEWAY_PROVIDERS,
      'provider'
    );
    const rawBody = await c.req.text();
    const signatureHeader =
      c.req.header('x-razorpay-signature') ??
      c.req.header('x-webhook-signature') ??
      c.req.header('stripe-signature');
    const eventIdHeader =
      c.req.header('x-razorpay-event-id') ?? c.req.header('x-webhook-event-id');

    const result = await runWithTenantBilling(c, ({ gateways }) =>
      gateways.processVerifiedWebhook({
        provider,
        rawBody,
        signatureHeader,
        eventIdHeader,
      })
    );
    return c.json(result);
  });

  // --- Notifications ---
  routes.get('/admin/notifications', adminGuard, async (c) => {
    const data = await runWithTenantBilling(c, async ({ notifications }) => {
      const [templates, logs] = await Promise.all([
        notifications.listTemplates(),
        notifications.listLogs(100),
      ]);
      return { templates, logs };
    });
    return c.json(data);
  });

  routes.put(
    '/admin/notifications/templates',
    adminGuard,
    requireCsrf,
    async (c) => {
      const tenant = c.get('tenantContext')!;
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);
      const template = await runWithTenantBilling(
        c,
        async ({ notifications, subscriptions }) => {
          if (subscriptions) {
            await subscriptions.assertFeatureAllowed(
              tenant.tenantId,
              'NOTIFICATIONS'
            );
            if (body.whatsappEnabled === true) {
              await subscriptions.assertFeatureAllowed(
                tenant.tenantId,
                'WHATSAPP_NOTIFICATIONS'
              );
              await subscriptions.assertFeatureLevelAtLeast(
                tenant.tenantId,
                'NOTIFICATIONS',
                'PREMIUM'
              );
            }
            if (body.smsEnabled === true) {
              await subscriptions.assertFeatureAllowed(
                tenant.tenantId,
                'SMS_NOTIFICATIONS'
              );
            }
          }
          return notifications.saveTemplate({
            actorUserId: session.userId,
            eventType: asEnum(
              body.eventType,
              NOTIFICATION_EVENTS,
              'eventType'
            ),
            emailEnabled: body.emailEnabled !== false,
            inAppEnabled: body.inAppEnabled !== false,
            smsEnabled: Boolean(body.smsEnabled),
            whatsappEnabled: Boolean(body.whatsappEnabled),
            subjectTemplate:
              typeof body.subjectTemplate === 'string'
                ? body.subjectTemplate
                : '',
            bodyTemplate:
              typeof body.bodyTemplate === 'string' ? body.bodyTemplate : '',
            isActive: body.isActive !== false,
          });
        }
      );
      return c.json({ template });
    }
  );

  routes.post(
    '/admin/notifications/reminders',
    adminGuard,
    requireCsrf,
    async (c) => {
      const body: Record<string, unknown> = await readJsonBody(
        c.req.raw
      ).catch(() => ({}));
      const asOfDate =
        typeof body.asOfDate === 'string'
          ? body.asOfDate
          : new Date().toISOString().slice(0, 10);
      const result = await runWithTenantBilling(c, ({ billing }) =>
        billing.dispatchDueDateReminders(asOfDate)
      );
      return c.json(result);
    }
  );

  // --- Student Self-Scoped Financial Summary & Payments ---
  routes.get('/student/fees', async (c) => {
    await requireStudentSession(c, async () => {
      const session = c.get('tenantSession')!;
      assertResetCompleted(session);
      const data = await runWithTenantBilling(
        c,
        async ({ billing, gateways }) => {
          const [summary, razorpayEnabled] = await Promise.all([
            billing.getStudentFinancialPortalSummary(session.userId),
            gateways.isRazorpayEnabled(),
          ]);
          return { ...summary, razorpayEnabled };
        }
      );
      c.res = c.json(data);
    });
    return c.res;
  });

  routes.post('/student/fees/razorpay/order', requireCsrf, async (c) => {
    await requireStudentSession(c, async () => {
      const session = c.get('tenantSession')!;
      assertResetCompleted(session);
      const body = await readJsonBody(c.req.raw);
      const feeRecordId =
        typeof body.feeRecordId === 'string' ? body.feeRecordId.trim() : '';
      const idempotencyKey =
        typeof body.idempotencyKey === 'string'
          ? body.idempotencyKey.trim()
          : null;

      const order = await runWithTenantBilling(
        c,
        async ({ billing, gateways }) => {
          const summary = await billing.getStudentFinancialPortalSummary(
            session.userId
          );
          return gateways.createStudentRazorpayOrder({
            actorUserId: session.userId,
            studentId: summary.student.studentId,
            feeRecordId,
            idempotencyKey,
          });
        }
      );
      c.res = c.json({ order }, 201);
    });
    return c.res;
  });

  routes.post('/student/fees/razorpay/verify', requireCsrf, async (c) => {
    await requireStudentSession(c, async () => {
      const session = c.get('tenantSession')!;
      assertResetCompleted(session);
      const body = await readJsonBody(c.req.raw);
      const feeRecordId =
        typeof body.feeRecordId === 'string' ? body.feeRecordId.trim() : '';
      const razorpayOrderId =
        typeof body.razorpayOrderId === 'string'
          ? body.razorpayOrderId.trim()
          : '';
      const razorpayPaymentId =
        typeof body.razorpayPaymentId === 'string'
          ? body.razorpayPaymentId.trim()
          : '';
      const razorpaySignature =
        typeof body.razorpaySignature === 'string'
          ? body.razorpaySignature.trim()
          : '';

      const result = await runWithTenantBilling(
        c,
        async ({ billing, gateways }) => {
          const summary = await billing.getStudentFinancialPortalSummary(
            session.userId
          );
          return gateways.verifyStudentRazorpayPayment({
            actorUserId: session.userId,
            studentId: summary.student.studentId,
            feeRecordId,
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
          });
        }
      );
      c.res = c.json(result);
    });
    return c.res;
  });

  routes.post('/student/fees/cash-requests', requireCsrf, async (c) => {
    await requireStudentSession(c, async () => {
      const session = c.get('tenantSession')!;
      assertResetCompleted(session);
      const body = await readJsonBody(c.req.raw);
      const feeRecordId =
        typeof body.feeRecordId === 'string' ? body.feeRecordId.trim() : '';
      const amountPaise = asInt(body.amountPaise, -1);
      const paymentDate =
        typeof body.paymentDate === 'string' && body.paymentDate.trim()
          ? body.paymentDate.trim()
          : new Date().toISOString().slice(0, 10);
      const notes =
        typeof body.notes === 'string' ? body.notes.trim() : null;
      const idempotencyKey =
        typeof body.idempotencyKey === 'string'
          ? body.idempotencyKey.trim()
          : null;

      const request = await runWithTenantBilling(c, ({ billing }) =>
        billing.submitStudentCashPaymentRequest({
          userId: session.userId,
          feeRecordId,
          amountPaise,
          paymentDate,
          notes,
          idempotencyKey,
          requestId: c.get('requestId'),
        })
      );
      c.res = c.json({ request }, 201);
    });
    return c.res;
  });

  // --- Admin Cash Payment Requests Review ---
  routes.get('/admin/payments/cash-requests', adminGuard, async (c) => {
    const status = c.req.query('status') || undefined;
    const requests = await runWithTenantBilling(c, ({ billing }) =>
      billing.listAdminCashPaymentRequests(status)
    );
    return c.json({ requests });
  });

  routes.post(
    '/admin/payments/cash-requests/:requestId/review',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const requestId = c.req.param('requestId');
      const body = await readJsonBody(c.req.raw);
      const decision = asEnum(
        body.decision,
        new Set<'APPROVE' | 'REJECT'>(['APPROVE', 'REJECT']),
        'decision'
      );
      const rejectionReason =
        typeof body.rejectionReason === 'string' ? body.rejectionReason : null;

      const result = await runWithTenantBilling(
        c,
        async ({ billing, gateways, finance }) => {
          const allRequests = await billing.listAdminCashPaymentRequests();
          const target = allRequests.find((r) => r.id === requestId);
          if (!target) {
            throw new AppError(
              'NOT_FOUND',
              'Cash payment request not found.',
              404
            );
          }
          if (target.status !== 'PENDING_VERIFICATION') {
            throw new AppError(
              'ALREADY_REVIEWED',
              `This cash payment request has already been ${target.status.toLowerCase()}.`,
              409
            );
          }

          if (decision === 'REJECT') {
            const updated = await billing.reviewStudentCashPaymentRequest({
              actorUserId: session.userId,
              requestId,
              decision: 'REJECT',
              rejectionReason,
              requestIdHeader: c.get('requestId'),
            });
            return { request: updated, payment: null };
          }

          if (finance) {
            await finance.assertStudentInvoiceEligible(target.feeRecordId);
          }
          const targetAccount = finance
            ? await finance.resolveAccountForStudentPayment({
                actorUserId: session.userId,
                paymentMethod: 'CASH',
                accountId:
                  typeof body.accountId === 'string' ? body.accountId : null,
                requestId: c.get('requestId'),
              })
            : null;

          const recorded = await gateways.recordOfflinePayment({
            actorUserId: session.userId,
            feeRecordId: target.feeRecordId,
            amountPaise: target.amountPaise,
            paymentMethod: 'CASH',
            referenceCode: 'Cash Request Verified',
            paymentDate: target.paymentDate,
            idempotencyKey: `cash-req-approve:${target.id}`,
            requestId: c.get('requestId'),
          });

          if (finance && targetAccount) {
            await finance.creditStudentPaymentToAccount({
              actorUserId: session.userId,
              accountId: targetAccount.id,
              paymentId: recorded.id,
              amountPaise: recorded.amountPaise,
              transactionDate: target.paymentDate,
              studentName: target.studentName,
              invoiceLabel: target.invoiceNumber,
              referenceCode: 'Cash Request Verified',
            });
          }

          const updated = await billing.reviewStudentCashPaymentRequest({
            actorUserId: session.userId,
            requestId,
            decision: 'APPROVE',
            resultingPaymentId: recorded.id,
            requestIdHeader: c.get('requestId'),
          });
          return { request: updated, payment: recorded };
        }
      );

      return c.json(result);
    }
  );

  registerTenantFinanceRoutes(routes, {
    adminGuard,
    requireCsrf,
    runWithTenantBilling,
  });
}
