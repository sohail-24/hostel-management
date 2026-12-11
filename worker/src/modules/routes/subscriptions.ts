import type { Context } from 'hono';
import { Hono } from 'hono';
import {
  createRequirePlatformCsrf,
  createRequirePlatformSession,
  type PlatformAuthServiceProvider,
} from '@worker/middleware/auth-session';
import type { DurationUnit, PlanLifecycleStatus } from '@worker/modules/subscriptions/entitlements';
import type { PlatformSubscriptionService } from '@worker/modules/subscriptions/subscription.service';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

export type SubscriptionServiceProvider = (
  c: Context<AppEnv>
) => Promise<PlatformSubscriptionService>;

export type HostelCapacityUsageProvider = (
  c: Context<AppEnv>,
  hostelId: string
) => Promise<{
  buildingsCount: number;
  activeStudentAccountsCount: number;
  checkedOutWithActiveAccountCount: number;
  pendingApplicantAccountsCount: number;
} | null>;

const DURATION_UNITS = new Set<DurationUnit>([
  'DAYS',
  'MONTHS',
  'YEARS',
  'CUSTOM',
]);
const LIFECYCLE_STATUSES = new Set<PlanLifecycleStatus>([
  'ACTIVE',
  'INACTIVE',
  'ARCHIVED',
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
  label: string,
  fallback?: T
): T {
  if (raw === undefined && fallback !== undefined) return fallback;
  const val = typeof raw === 'string' ? (raw.trim().toUpperCase() as T) : ('' as T);
  if (!allowed.has(val)) {
    throw new AppError('INVALID_INPUT', `Invalid ${label}.`, 400);
  }
  return val;
}

function asInt(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  return fallback;
}

/**
 * Super Master Subscription Management API (`/api/platform/subscriptions/*`).
 */
export function createPlatformSubscriptionRoutes(
  getAuthService: PlatformAuthServiceProvider,
  getSubscriptionService: SubscriptionServiceProvider,
  getHostelUsage?: HostelCapacityUsageProvider
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const requireSession = createRequirePlatformSession(getAuthService);
  const requireCsrf = createRequirePlatformCsrf();

  routes.use('*', requireSession, requireCsrf);

  routes.get('/overview', async (c) => {
    const subService = await getSubscriptionService(c);
    const dashboard = await subService.getSuperMasterDashboard();

    const enrichedSubscriptions = await Promise.all(
      dashboard.subscriptions.map(async (sub) => {
        const usage = getHostelUsage
          ? await getHostelUsage(c, sub.hostelId).catch(() => null)
          : null;
        return {
          ...sub,
          usage,
        };
      })
    );

    return c.json({
      ...dashboard,
      subscriptions: enrichedSubscriptions,
    });
  });

  routes.get('/hostels/:hostelId/usage', async (c) => {
    const hostelId = c.req.param('hostelId');
    const subService = await getSubscriptionService(c);
    const [entitlement, usage] = await Promise.all([
      subService.getTenantEntitlementSnapshot(hostelId),
      getHostelUsage ? getHostelUsage(c, hostelId).catch(() => null) : Promise.resolve(null),
    ]);
    return c.json({ entitlement, usage });
  });

  routes.get('/plans/:planId', async (c) => {
    const subService = await getSubscriptionService(c);
    const result = await subService.getPlanDetails(c.req.param('planId'));
    return c.json(result);
  });

  routes.post('/plans', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const created = await subService.createPlan({
      actorUserId: session.userId,
      code: typeof body.code === 'string' ? body.code : '',
      name: typeof body.name === 'string' ? body.name : '',
      subtitle:
        typeof body.subtitle === 'string' ? body.subtitle : null,
      description:
        typeof body.description === 'string' ? body.description : null,
      recommendedLabel:
        typeof body.recommendedLabel === 'string'
          ? body.recommendedLabel
          : null,
      isRecommended: Boolean(body.isRecommended),
      durationValue: asInt(body.durationValue, 1),
      durationUnit: asEnum(
        body.durationUnit,
        DURATION_UNITS,
        'durationUnit',
        'MONTHS'
      ),
      pricePaise: asInt(body.pricePaise, -1),
      currency: typeof body.currency === 'string' ? body.currency : 'INR',
      maxBuildings: asInt(body.maxBuildings, 1),
      maxStudents: asInt(body.maxStudents, 30),
      defaultGracePeriodDays: asInt(body.defaultGracePeriodDays, 7),
      policy:
        body.policy && typeof body.policy === 'object'
          ? (body.policy as Record<string, unknown>)
          : undefined,
      storageQuotaBytes:
        typeof body.storageQuotaBytes === 'number'
          ? Math.round(body.storageQuotaBytes)
          : undefined,
      displayOrder: asInt(body.displayOrder, 100),
      features:
        body.features && typeof body.features === 'object'
          ? (body.features as Record<string, unknown>)
          : undefined,
      featureLevels:
        body.featureLevels && typeof body.featureLevels === 'object'
          ? (body.featureLevels as Record<string, unknown>)
          : undefined,
    });
    return c.json(created, 201);
  });

  routes.put('/plans/:planId', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const updated = await subService.updatePlanAsNewVersion({
      actorUserId: session.userId,
      planId: c.req.param('planId'),
      name: typeof body.name === 'string' ? body.name : undefined,
      subtitle:
        typeof body.subtitle === 'string' || body.subtitle === null
          ? (body.subtitle as string | null)
          : undefined,
      description:
        typeof body.description === 'string' || body.description === null
          ? (body.description as string | null)
          : undefined,
      recommendedLabel:
        typeof body.recommendedLabel === 'string' || body.recommendedLabel === null
          ? (body.recommendedLabel as string | null)
          : undefined,
      isRecommended:
        typeof body.isRecommended === 'boolean' ? body.isRecommended : undefined,
      durationValue:
        typeof body.durationValue === 'number'
          ? asInt(body.durationValue)
          : undefined,
      durationUnit: body.durationUnit
        ? asEnum(body.durationUnit, DURATION_UNITS, 'durationUnit')
        : undefined,
      pricePaise:
        typeof body.pricePaise === 'number' ? asInt(body.pricePaise) : undefined,
      currency: typeof body.currency === 'string' ? body.currency : undefined,
      maxBuildings:
        typeof body.maxBuildings === 'number'
          ? asInt(body.maxBuildings)
          : undefined,
      maxStudents:
        typeof body.maxStudents === 'number'
          ? asInt(body.maxStudents)
          : undefined,
      defaultGracePeriodDays:
        typeof body.defaultGracePeriodDays === 'number'
          ? asInt(body.defaultGracePeriodDays)
          : undefined,
      policy:
        body.policy && typeof body.policy === 'object'
          ? (body.policy as Record<string, unknown>)
          : undefined,
      displayOrder:
        typeof body.displayOrder === 'number'
          ? asInt(body.displayOrder)
          : undefined,
      features:
        body.features && typeof body.features === 'object'
          ? (body.features as Record<string, unknown>)
          : undefined,
      featureLevels:
        body.featureLevels && typeof body.featureLevels === 'object'
          ? (body.featureLevels as Record<string, unknown>)
          : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    });
    return c.json(updated);
  });

  routes.post('/plans/:planId/lifecycle', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const plan = await subService.setPlanLifecycleStatus({
      actorUserId: session.userId,
      planId: c.req.param('planId'),
      lifecycleStatus: asEnum(
        body.lifecycleStatus,
        LIFECYCLE_STATUSES,
        'lifecycleStatus'
      ),
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    });
    return c.json({ plan });
  });

  routes.post('/assign', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const result = await subService.assignOrUpdateSubscription({
      actorUserId: session.userId,
      hostelId: typeof body.hostelId === 'string' ? body.hostelId : '',
      planId: typeof body.planId === 'string' ? body.planId : '',
      planVersionId:
        typeof body.planVersionId === 'string' ? body.planVersionId : null,
      durationValue:
        typeof body.durationValue === 'number'
          ? asInt(body.durationValue)
          : undefined,
      durationUnit: body.durationUnit
        ? asEnum(body.durationUnit, DURATION_UNITS, 'durationUnit')
        : undefined,
      customStartDate:
        typeof body.customStartDate === 'string' ? body.customStartDate : null,
      customEndDate:
        typeof body.customEndDate === 'string' ? body.customEndDate : null,
      agreedPricePaise:
        typeof body.agreedPricePaise === 'number'
          ? asInt(body.agreedPricePaise)
          : undefined,
      gracePeriodDays:
        typeof body.gracePeriodDays === 'number'
          ? asInt(body.gracePeriodDays)
          : undefined,
      paymentReference:
        typeof body.paymentReference === 'string'
          ? body.paymentReference
          : undefined,
      verificationReason:
        typeof body.verificationReason === 'string'
          ? body.verificationReason
          : undefined,
      actionType: asEnum(
        body.actionType,
        new Set([
          'ASSIGNED',
          'UPGRADED',
          'DOWNGRADED',
          'RENEWED',
          'VERSION_MIGRATED',
        ] as const),
        'actionType',
        'ASSIGNED'
      ),
      notes: typeof body.notes === 'string' ? body.notes : null,
    });
    return c.json(result, 201);
  });

  routes.post('/:subscriptionId/suspend', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const subscription = await subService.suspendOrRestoreSubscription({
      actorUserId: session.userId,
      subscriptionId: c.req.param('subscriptionId'),
      action: 'SUSPEND',
      reason: typeof body.reason === 'string' ? body.reason : '',
    });
    return c.json({ subscription });
  });

  routes.post('/:subscriptionId/restore', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const subscription = await subService.suspendOrRestoreSubscription({
      actorUserId: session.userId,
      subscriptionId: c.req.param('subscriptionId'),
      action: 'RESTORE',
      reason: typeof body.reason === 'string' ? body.reason : '',
    });
    return c.json({ subscription });
  });

  routes.post('/requests/:requestId/review', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const request = await subService.reviewUpgradeRequest({
      actorUserId: session.userId,
      requestId: c.req.param('requestId'),
      decision: asEnum(
        body.decision,
        new Set(['APPROVE', 'REJECT'] as const),
        'decision'
      ),
      confirmedPricePaise:
        typeof body.confirmedPricePaise === 'number'
          ? asInt(body.confirmedPricePaise)
          : undefined,
      durationValue:
        typeof body.durationValue === 'number'
          ? asInt(body.durationValue)
          : undefined,
      durationUnit: body.durationUnit
        ? asEnum(body.durationUnit, DURATION_UNITS, 'durationUnit')
        : undefined,
      customStartDate:
        typeof body.customStartDate === 'string' ? body.customStartDate : null,
      customEndDate:
        typeof body.customEndDate === 'string' ? body.customEndDate : null,
      reviewNotes:
        typeof body.reviewNotes === 'string' ? body.reviewNotes : null,
      rejectionReason:
        typeof body.rejectionReason === 'string' ? body.rejectionReason : null,
    });
    return c.json({ request });
  });

  routes.post('/requests/:requestId/payment-order', async (c) => {
    const session = c.get('platformSession')!;
    const body: Record<string, unknown> = await readJsonBody(c.req.raw).catch(
      () => ({})
    );
    const subService = await getSubscriptionService(c);
    const result = await subService.createRequestPaymentOrder({
      actorUserId: session.userId,
      requestId: c.req.param('requestId'),
      idempotencyKey:
        typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
    });
    return c.json(result, 201);
  });

  routes.post('/requests/:requestId/verify-manual-payment', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const result = await subService.verifyManualSubscriptionPayment({
      actorUserId: session.userId,
      requestId: c.req.param('requestId'),
      paymentReference:
        typeof body.paymentReference === 'string' ? body.paymentReference : '',
      reason: typeof body.reason === 'string' ? body.reason : '',
      amountPaise:
        typeof body.amountPaise === 'number'
          ? asInt(body.amountPaise)
          : undefined,
      idempotencyKey:
        typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
    });
    return c.json(result);
  });

  routes.post('/requests/:requestId/activate', async (c) => {
    const session = c.get('platformSession')!;
    const body: Record<string, unknown> = await readJsonBody(c.req.raw).catch(
      () => ({})
    );
    const subService = await getSubscriptionService(c);
    const result = await subService.activateVerifiedRequest({
      actorUserId: session.userId,
      requestId: c.req.param('requestId'),
      notes: typeof body.notes === 'string' ? body.notes : null,
    });
    return c.json(result);
  });

  routes.post('/payments/confirm-redirect', async (c) => {
    const subService = await getSubscriptionService(c);
    subService.rejectClientRedirectPaymentConfirmation();
  });

  routes.get('/gateway', async (c) => {
    const subService = await getSubscriptionService(c);
    const gateway = await subService.getPlatformBillingGatewaySummary();
    return c.json({ gateway });
  });

  routes.put('/gateway', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonBody(c.req.raw);
    const subService = await getSubscriptionService(c);
    const gateway = await subService.savePlatformBillingGatewayConfig({
      actorUserId: session.userId,
      mode: body.mode === 'LIVE' ? 'LIVE' : 'TEST',
      keyId: typeof body.keyId === 'string' ? body.keyId : '',
      keySecret: typeof body.keySecret === 'string' ? body.keySecret : '',
      webhookSecret:
        typeof body.webhookSecret === 'string' ? body.webhookSecret : '',
    });
    return c.json({ gateway });
  });

  return routes;
}

/**
 * Unauthenticated server-to-server Razorpay Platform Billing Webhook endpoint.
 * Authenticated strictly via HMAC-SHA256 signature verification.
 */
export function createPlatformWebhookRoutes(
  getSubscriptionService: SubscriptionServiceProvider
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.post('/', async (c) => {
    const rawBody = await c.req.text();
    const signatureHeader =
      c.req.header('x-razorpay-signature') ??
      c.req.header('x-webhook-signature');
    const eventIdHeader =
      c.req.header('x-razorpay-event-id') ?? c.req.header('x-webhook-event-id');

    const subService = await getSubscriptionService(c);
    const result = await subService.processPlatformPaymentWebhook({
      rawBody,
      signatureHeader,
      eventIdHeader,
    });
    return c.json(result);
  });

  return routes;
}
