import type { Context, MiddlewareHandler } from 'hono';
import type { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import {
  assertCsrfToken,
  getTenantCookiePath,
  PLATFORM_SESSION_COOKIE,
  readSessionCookie,
  TENANT_SESSION_COOKIE,
  writeSessionCookie,
} from '@worker/security/session';
import type { AppEnv } from '@worker/types/context';
import { ForbiddenRoleError, UnauthenticatedError } from '@worker/types/errors';

export type PlatformAuthServiceProvider = (
  c: Context<AppEnv>
) => Promise<SuperMasterAuthService>;

export type TenantAuthServiceRunner = <T>(
  c: Context<AppEnv>,
  fn: (service: TenantAuthService) => Promise<T>
) => Promise<T>;

export function createRequirePlatformSession(
  getAuthService: PlatformAuthServiceProvider
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const platformContext = c.get('platformContext');
    if (!platformContext) {
      throw new UnauthenticatedError();
    }

    const rawToken = readSessionCookie(c, PLATFORM_SESSION_COOKIE);
    if (!rawToken) {
      throw new UnauthenticatedError();
    }

    const authService = await getAuthService(c);
    const { session } = await authService.verifySession(
      rawToken,
      platformContext.canonicalHost
    );

    c.set('platformSession', session);
    await next();
  };
}

export function createRequirePlatformCsrf(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      await next();
      return;
    }

    const session = c.get('platformSession');
    const platformContext = c.get('platformContext');
    if (!session || !platformContext) {
      throw new UnauthenticatedError();
    }

    await assertCsrfToken(
      c,
      session.csrfTokenHash,
      platformContext.canonicalHost
    );
    await next();
  };
}

export function createRequireTenantSession(
  runWithTenantAuth: TenantAuthServiceRunner,
  allowedRoles?: readonly ('HOSTEL_ADMIN' | 'STUDENT')[]
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const tenantContext = c.get('tenantContext');
    if (!tenantContext) {
      throw new UnauthenticatedError();
    }

    const rawToken = readSessionCookie(c, TENANT_SESSION_COOKIE);
    if (!rawToken) {
      throw new UnauthenticatedError();
    }

    const { session, renewedMaxAgeSeconds } = await runWithTenantAuth(
      c,
      (service) =>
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

    if (allowedRoles && !allowedRoles.includes(session.role)) {
      throw new ForbiddenRoleError();
    }

    c.set('tenantSession', session);
    await next();
  };
}

export function createRequireTenantCsrf(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      await next();
      return;
    }

    const session = c.get('tenantSession');
    const tenantContext = c.get('tenantContext');
    if (!session || !tenantContext) {
      throw new UnauthenticatedError();
    }

    await assertCsrfToken(
      c,
      session.csrfTokenHash,
      tenantContext.originHost ?? tenantContext.canonicalDomain
    );
    await next();
  };
}
