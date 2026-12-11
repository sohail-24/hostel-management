import { Hono } from 'hono';
import {
  createRequirePlatformCsrf,
  createRequirePlatformSession,
  type PlatformAuthServiceProvider,
} from '@worker/middleware/auth-session';
import { requireControlPlane } from '@worker/middleware/tenant-context';
import {
  createPlatformDatabaseRoutes,
  type DatabaseRegistryServiceProvider,
} from '@worker/modules/routes/databases';
import {
  createPlatformHostelRoutes,
  type DomainVerificationServiceProvider,
  type HostelAdminBootstrapServiceProvider,
  type HostelIntegrationServiceProvider,
  type HostelRegistryServiceProvider,
  type TenantDatabaseServiceProvider,
} from '@worker/modules/routes/hostels';
import {
  createPlatformSubscriptionRoutes,
  createPlatformWebhookRoutes,
  type HostelCapacityUsageProvider,
  type SubscriptionServiceProvider,
} from '@worker/modules/routes/subscriptions';
import {
  applyNoStoreHeaders,
  assertSameOriginIfPresent,
  clearSessionCookie,
  PLATFORM_SESSION_COOKIE,
  readSessionCookie,
  writeSessionCookie,
} from '@worker/security/session';
import type { AppEnv } from '@worker/types/context';
import { AppError, UnauthenticatedError } from '@worker/types/errors';

const PLATFORM_COOKIE_PATH = '/api/platform';

async function readJsonBody(
  req: Request
): Promise<Record<string, unknown>> {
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

/**
 * Super Master Control Plane route group.
 * Strictly isolated from tenant custom domains via `requireControlPlane`.
 */
export function createPlatformRoutes(
  getAuthService: PlatformAuthServiceProvider,
  getDbService: DatabaseRegistryServiceProvider,
  getHostelService?: HostelRegistryServiceProvider,
  hostelExtraProviders?: {
    getTenantDbService?: TenantDatabaseServiceProvider;
    getAdminBootstrapService?: HostelAdminBootstrapServiceProvider;
    getIntegrationService?: HostelIntegrationServiceProvider;
    getDomainVerificationService?: DomainVerificationServiceProvider;
    getSubscriptionService?: SubscriptionServiceProvider;
    getHostelUsage?: HostelCapacityUsageProvider;
  }
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const requireSession = createRequirePlatformSession(getAuthService);
  const requireCsrf = createRequirePlatformCsrf();

  routes.use('*', requireControlPlane, async (c, next) => {
    applyNoStoreHeaders(c);
    await next();
  });

  routes.post('/auth/login', async (c) => {
    const platformContext = c.get('platformContext')!;
    assertSameOriginIfPresent(c, platformContext.canonicalHost);

    const body = await readJsonBody(c.req.raw);
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const authService = await getAuthService(c);
    const result = await authService.login({
      email,
      password,
      issuedHost: platformContext.canonicalHost,
      requestId: c.get('requestId'),
      userAgent: c.req.header('user-agent') ?? null,
      ipAddress: c.req.header('cf-connecting-ip') ?? null,
    });

    writeSessionCookie(
      c,
      PLATFORM_SESSION_COOKIE,
      PLATFORM_COOKIE_PATH,
      result.rawSessionToken
    );

    return c.json({
      authenticated: true,
      user: {
        id: result.session.userId,
        email: result.session.email,
        fullName: result.session.fullName,
        role: result.session.role,
      },
      csrfToken: result.csrfToken,
      expiresAt: result.session.expiresAt,
    });
  });

  routes.get('/auth/session', async (c) => {
    const platformContext = c.get('platformContext')!;
    const rawToken = readSessionCookie(c, PLATFORM_SESSION_COOKIE);
    if (!rawToken) {
      throw new UnauthenticatedError();
    }

    const authService = await getAuthService(c);
    const { session, csrfToken } = await authService.verifySession(
      rawToken,
      platformContext.canonicalHost
    );

    return c.json({
      authenticated: true,
      user: {
        id: session.userId,
        email: session.email,
        fullName: session.fullName,
        role: session.role,
      },
      csrfToken,
      expiresAt: session.expiresAt,
    });
  });

  routes.post('/auth/logout', requireSession, requireCsrf, async (c) => {
    const session = c.get('platformSession')!;
    const authService = await getAuthService(c);

    await authService.logout({
      sessionId: session.sessionId,
      userId: session.userId,
      requestId: c.get('requestId'),
      userAgent: c.req.header('user-agent') ?? null,
      ipAddress: c.req.header('cf-connecting-ip') ?? null,
    });

    clearSessionCookie(c, PLATFORM_SESSION_COOKIE, PLATFORM_COOKIE_PATH);
    return c.json({ authenticated: false });
  });

  routes.get('/status', requireSession, (c) => {
    const platformContext = c.get('platformContext')!;
    const session = c.get('platformSession')!;

    return c.json({
      plane: 'CONTROL_PLANE',
      canonicalHost: platformContext.canonicalHost,
      authImplemented: true,
      user: {
        id: session.userId,
        email: session.email,
        role: session.role,
      },
      stage: '03C.2-hostel-onboarding',
      requestId: c.get('requestId'),
    });
  });

  routes.route(
    '/databases',
    createPlatformDatabaseRoutes(getAuthService, getDbService)
  );

  if (getHostelService) {
    routes.route(
      '/hostels',
      createPlatformHostelRoutes(
        getAuthService,
        getHostelService,
        hostelExtraProviders
      )
    );
  }

  if (hostelExtraProviders?.getSubscriptionService) {
    routes.route(
      '/subscriptions',
      createPlatformSubscriptionRoutes(
        getAuthService,
        hostelExtraProviders.getSubscriptionService,
        hostelExtraProviders.getHostelUsage
      )
    );
    routes.route(
      '/webhooks/subscription-payment',
      createPlatformWebhookRoutes(hostelExtraProviders.getSubscriptionService)
    );
  }

  return routes;
}
