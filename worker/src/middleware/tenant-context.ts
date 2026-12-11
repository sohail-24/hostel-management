import type { MiddlewareHandler } from 'hono';
import {
  assertActiveTenantContext,
  assertControlPlane,
} from '@worker/security/plane-guard';
import type { AppEnv } from '@worker/types/context';

/** Ensures route execution only proceeds with a valid, active, server-resolved TenantContext. */
export const requireTenantContext: MiddlewareHandler<AppEnv> = async (
  c,
  next
) => {
  assertActiveTenantContext(c.get('requestPlane'), c.get('tenantContext'));
  await next();
};

/** Ensures route execution only proceeds on a verified Super Master Control Plane host. */
export const requireControlPlane: MiddlewareHandler<AppEnv> = async (
  c,
  next
) => {
  assertControlPlane(c.get('requestPlane'), c.get('tenantContext'));
  await next();
};
