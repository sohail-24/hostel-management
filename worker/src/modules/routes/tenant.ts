import { Hono } from 'hono';
import {
  createRequireTenantCsrf,
  createRequireTenantSession,
  type TenantAuthServiceRunner,
} from '@worker/middleware/auth-session';
import { requireTenantContext } from '@worker/middleware/tenant-context';
import {
  applyNoStoreHeaders,
  assertSameOriginIfPresent,
  clearSessionCookie,
  getTenantCookiePath,
  readSessionCookie,
  TENANT_SESSION_COOKIE,
  writeSessionCookie,
} from '@worker/security/session';
import type {
  AppEnv,
  AuthenticatedTenantSession,
  TenantContext,
} from '@worker/types/context';
import { AppError, UnauthenticatedError } from '@worker/types/errors';
import {
  registerTenantAdmissionsRoutes,
  type TenantAdmissionsServiceRunner,
} from './tenant-admissions';
import {
  registerTenantBillingRoutes,
  type TenantBillingServiceRunner,
} from './tenant-billing';

function getTenantOriginHost(tenantContext: TenantContext): string {
  return tenantContext.originHost ?? tenantContext.canonicalDomain;
}

function formatTenantSummary(tenantContext: TenantContext) {
  return {
    tenantId: tenantContext.tenantId,
    tenantSlug: tenantContext.tenantSlug,
    displayName: tenantContext.displayName,
    canonicalDomain: tenantContext.canonicalDomain,
  };
}

function assertPasswordResetCompleted(
  session: AuthenticatedTenantSession
): void {
  if (session.mustResetPassword) {
    throw new AppError(
      'PASSWORD_RESET_REQUIRED',
      'First-login password reset is required before accessing hostel operations.',
      403
    );
  }
}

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
 * Tenant-scoped route group for individual hostels resolved by custom domain.
 * All login/session checks connect strictly to the resolved hostel's Neon DB.
 */
export function createTenantRoutes(
  runWithTenantAuth: TenantAuthServiceRunner,
  runWithTenantBilling?: TenantBillingServiceRunner,
  runWithTenantAdmissions?: TenantAdmissionsServiceRunner
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const requireAnyTenantSession = createRequireTenantSession(runWithTenantAuth);
  const requireAdminSession = createRequireTenantSession(runWithTenantAuth, [
    'HOSTEL_ADMIN',
  ]);
  const requireStudentSession = createRequireTenantSession(runWithTenantAuth, [
    'STUDENT',
  ]);
  const requireCsrf = createRequireTenantCsrf();

  routes.use('*', requireTenantContext, async (c, next) => {
    applyNoStoreHeaders(c);
    await next();
  });

  // Safe non-sensitive tenant availability probe for local dev path routing.
  routes.get('/status', (c) => {
    const tenantContext = c.get('tenantContext')!;
    if (tenantContext.resolutionMode !== 'DEV_SLUG') {
      throw new AppError('NOT_FOUND', 'Route not found.', 404);
    }
    return c.json({
      available: true,
      ...formatTenantSummary(tenantContext),
    });
  });

  routes.post('/auth/admin/login', async (c) => {
    const tenantContext = c.get('tenantContext')!;
    assertSameOriginIfPresent(c, getTenantOriginHost(tenantContext));

    const body = await readJsonBody(c.req.raw);
    const email =
      typeof body.email === 'string'
        ? body.email
        : typeof body.identifier === 'string'
          ? body.identifier
          : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const result = await runWithTenantAuth(c, (service) =>
      service.loginHostelAdmin({
        tenantContext,
        email,
        password,
        ipAddress: c.req.header('cf-connecting-ip') ?? null,
      })
    );

    writeSessionCookie(
      c,
      TENANT_SESSION_COOKIE,
      getTenantCookiePath(tenantContext),
      result.rawSessionToken
    );

    return c.json({
      authenticated: true,
      user: {
        id: result.session.userId,
        email: result.session.email,
        fullName: result.session.fullName,
        role: result.session.role,
        mustResetPassword: Boolean(result.session.mustResetPassword),
      },
      tenant: formatTenantSummary(tenantContext),
      csrfToken: result.csrfToken,
      expiresAt: result.session.expiresAt,
    });
  });

  routes.post('/auth/student/login', async (c) => {
    const tenantContext = c.get('tenantContext')!;
    assertSameOriginIfPresent(c, getTenantOriginHost(tenantContext));

    const body = await readJsonBody(c.req.raw);
    const identifier =
      typeof body.identifier === 'string'
        ? body.identifier
        : typeof body.email === 'string'
          ? body.email
          : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const result = await runWithTenantAuth(c, (service) =>
      service.loginStudent({
        tenantContext,
        identifier,
        password,
        ipAddress: c.req.header('cf-connecting-ip') ?? null,
      })
    );

    writeSessionCookie(
      c,
      TENANT_SESSION_COOKIE,
      getTenantCookiePath(tenantContext),
      result.rawSessionToken
    );

    return c.json({
      authenticated: true,
      user: {
        id: result.session.userId,
        email: result.session.email,
        fullName: result.session.fullName,
        role: result.session.role,
        studentCode: result.session.studentCode,
        mustResetPassword: Boolean(result.session.mustResetPassword),
      },
      tenant: formatTenantSummary(tenantContext),
      csrfToken: result.csrfToken,
      expiresAt: result.session.expiresAt,
    });
  });

  routes.get('/auth/session', async (c) => {
    const tenantContext = c.get('tenantContext')!;
    const rawToken = readSessionCookie(c, TENANT_SESSION_COOKIE);
    if (!rawToken) {
      throw new UnauthenticatedError();
    }

    const { session, csrfToken, renewedMaxAgeSeconds } =
      await runWithTenantAuth(c, (service) =>
        service.verifySession({ tenantContext, rawSessionToken: rawToken })
      );

    if (renewedMaxAgeSeconds) {
      writeSessionCookie(
        c,
        TENANT_SESSION_COOKIE,
        getTenantCookiePath(tenantContext),
        rawToken,
        renewedMaxAgeSeconds
      );
    }

    return c.json({
      authenticated: true,
      user: {
        id: session.userId,
        email: session.email,
        fullName: session.fullName,
        role: session.role,
        mustResetPassword: Boolean(session.mustResetPassword),
        ...(session.studentCode ? { studentCode: session.studentCode } : {}),
      },
      tenant: formatTenantSummary(tenantContext),
      csrfToken,
      expiresAt: session.expiresAt,
    });
  });

  routes.post(
    '/auth/change-password',
    requireAnyTenantSession,
    requireCsrf,
    async (c) => {
      const tenantContext = c.get('tenantContext')!;
      const session = c.get('tenantSession')!;
      const body = await readJsonBody(c.req.raw);

      await runWithTenantAuth(c, (service) =>
        service.changePassword({
          userId: session.userId,
          currentPassword:
            typeof body.currentPassword === 'string' ? body.currentPassword : '',
          newPassword:
            typeof body.newPassword === 'string' ? body.newPassword : '',
          confirmPassword:
            typeof body.confirmPassword === 'string'
              ? body.confirmPassword
              : '',
        })
      );

      clearSessionCookie(
        c,
        TENANT_SESSION_COOKIE,
        getTenantCookiePath(tenantContext)
      );
      return c.json({ passwordUpdated: true, reauthenticationRequired: true });
    }
  );

  routes.post('/auth/logout', requireAnyTenantSession, requireCsrf, async (c) => {
    const tenantContext = c.get('tenantContext')!;
    const session = c.get('tenantSession')!;
    await runWithTenantAuth(c, (service) => service.logout(session.sessionId));
    clearSessionCookie(
      c,
      TENANT_SESSION_COOKIE,
      getTenantCookiePath(tenantContext)
    );
    return c.json({ authenticated: false });
  });

  routes.get('/admin/session', requireAdminSession, (c) => {
    const session = c.get('tenantSession')!;
    assertPasswordResetCompleted(session);
    return c.json({
      authenticated: true,
      role: session.role,
      userId: session.userId,
      tenantId: session.tenantId,
    });
  });

  routes.get('/student/session', requireStudentSession, (c) => {
    const session = c.get('tenantSession')!;
    assertPasswordResetCompleted(session);
    return c.json({
      authenticated: true,
      role: session.role,
      userId: session.userId,
      tenantId: session.tenantId,
      studentCode: session.studentCode,
    });
  });

  routes.get('/context', requireAnyTenantSession, (c) => {
    const tenant = c.get('tenantContext')!;
    const session = c.get('tenantSession')!;
    assertPasswordResetCompleted(session);
    return c.json({
      plane: 'TENANT_PLANE',
      tenantId: tenant.tenantId,
      tenantSlug: tenant.tenantSlug,
      displayName: tenant.displayName,
      canonicalDomain: tenant.canonicalDomain,
      tenantStatus: tenant.tenantStatus,
      r2StoragePrefix: tenant.r2StoragePrefix,
      neonProjectId: tenant.databaseConfigurationReference.neonProjectId,
      user: {
        id: session.userId,
        role: session.role,
      },
      resolvedAt: tenant.resolvedAt,
      requestId: c.get('requestId'),
    });
  });

  if (runWithTenantBilling) {
    registerTenantBillingRoutes(routes, {
      requireAdminSession,
      requireStudentSession,
      requireCsrf,
      runWithTenantBilling,
    });
  }

  if (runWithTenantAdmissions) {
    registerTenantAdmissionsRoutes(routes, {
      requireAdminSession,
      requireStudentSession,
      requireCsrf,
      runWithTenantAdmissions,
    });
  }

  return routes;
}
