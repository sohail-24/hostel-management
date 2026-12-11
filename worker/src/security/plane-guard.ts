import type { RequestPlane, TenantContext } from '@worker/types/context';
import {
  PlaneIsolationError,
  TenantContextMissingError,
  TenantSuspendedError,
} from '@worker/types/errors';

/**
 * Asserts the current request belongs to the Super Master Control Plane
 * and carries zero tenant context.
 */
export function assertControlPlane(
  requestPlane: RequestPlane | undefined,
  tenantContext: TenantContext | undefined
): void {
  if (requestPlane !== 'CONTROL_PLANE' || tenantContext !== undefined) {
    throw new PlaneIsolationError(
      'Platform control routes are only accessible via verified Super Master control hosts.'
    );
  }
}

/**
 * Validates that a resolved tenant context is permitted to open its database
 * and handle tenant requests under its resolution mode.
 */
export function assertTenantLifecycleAccessible(
  tenantContext: TenantContext
): void {
  if (tenantContext.resolutionMode === 'DEV_SLUG') {
    if (
      tenantContext.tenantStatus !== 'ACTIVE' &&
      tenantContext.tenantStatus !== 'PENDING'
    ) {
      throw new TenantSuspendedError('Tenant suspended.');
    }
    return;
  }

  if (tenantContext.tenantStatus !== 'ACTIVE') {
    throw new TenantSuspendedError();
  }
}

/**
 * Asserts the current request belongs to an active, server-resolved Tenant Plane.
 */
export function assertActiveTenantContext(
  requestPlane: RequestPlane | undefined,
  tenantContext: TenantContext | undefined
): TenantContext {
  if (requestPlane !== 'TENANT_PLANE') {
    throw new PlaneIsolationError(
      'Tenant routes cannot be invoked from the Platform Control Plane.'
    );
  }

  if (!tenantContext) {
    throw new TenantContextMissingError();
  }

  assertTenantLifecycleAccessible(tenantContext);

  return tenantContext;
}
