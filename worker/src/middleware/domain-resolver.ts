import type { MiddlewareHandler } from 'hono';
import { parseWorkerConfig } from '@worker/config/env';
import { isPlatformControlHost } from '@worker/config/platform';
import { normalizeHostname } from '@worker/modules/domains/normalizer';
import type { DomainRegistryRepository } from '@worker/modules/domains/repository';
import { TenantResolutionService } from '@worker/services/tenant-resolution.service';
import type { AppEnv } from '@worker/types/context';
import { AppError, PlaneIsolationError } from '@worker/types/errors';

export type DomainRegistryProvider = (
  c: Parameters<MiddlewareHandler<AppEnv>>[0]
) => Promise<DomainRegistryRepository>;

/**
 * Resolves the incoming canonical `Host` header into either:
 * 1. CONTROL_PLANE (verified Super Master platform control host), or
 * 2. TENANT_PLANE (immutable, active TenantContext from trusted Platform Control DB).
 *
 * Security Invariants:
 * - Reads ONLY the canonical `Host` header; ignores `X-Forwarded-Host` and client body/query tenant IDs.
 * - Rejects malformed, unknown, unverified, or suspended domains before route handlers execute.
 */
export function createDomainResolverMiddleware(
  getDomainRegistry: DomainRegistryProvider
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const config = parseWorkerConfig(c.env);
    const rawHost = c.req.header('host');
    const canonicalHost = normalizeHostname(rawHost, {
      allowSingleLabel: config.controlHosts.size > 0,
    });

    if (isPlatformControlHost(canonicalHost, config.controlHosts)) {
      c.set('requestPlane', 'CONTROL_PLANE');
      c.set(
        'platformContext',
        Object.freeze({
          requestPlane: 'CONTROL_PLANE' as const,
          canonicalHost,
        })
      );
      await next();
      return;
    }

    // Re-validate strict multi-label custom domain rules for tenant domains.
    normalizeHostname(rawHost, { allowSingleLabel: false });

    const registry = await getDomainRegistry(c);
    const resolutionService = new TenantResolutionService(registry);
    const tenantContext = await resolutionService.resolveFromHostHeader(rawHost);

    c.set('requestPlane', 'TENANT_PLANE');
    c.set('tenantContext', tenantContext);
    await next();
  };
}

/**
 * Development-only slug resolver middleware for `/api/dev/hostels/:hostelSlug/*`.
 * Fails closed unless BOTH `APP_ENV` is local/development AND
 * `ENABLE_DEV_TENANT_PATH_ROUTING === 'true'`, and the request originates
 * from a local/control host rather than an external/production hostname.
 */
export function createDevTenantResolverMiddleware(
  getDomainRegistry: DomainRegistryProvider
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const config = parseWorkerConfig(c.env);
    if (!config.devTenantPathRoutingEnabled) {
      throw new AppError(
        'DEV_ROUTING_DISABLED',
        'Development path-based tenant routing is disabled in this environment.',
        403
      );
    }

    const rawHost = c.req.header('host');
    const canonicalHost = normalizeHostname(rawHost, {
      allowSingleLabel: true,
    });
    const isAllowedLocalHost =
      canonicalHost === 'localhost' ||
      canonicalHost === '127.0.0.1' ||
      isPlatformControlHost(canonicalHost, config.controlHosts);

    if (!isAllowedLocalHost) {
      throw new PlaneIsolationError(
        'Development path-based tenant routing is only permitted on local development hosts.'
      );
    }

    const hostelSlug = c.req.param('hostelSlug');
    const registry = await getDomainRegistry(c);
    const resolutionService = new TenantResolutionService(registry);
    const tenantContext = await resolutionService.resolveFromDevSlug(
      hostelSlug,
      canonicalHost
    );

    c.set('requestPlane', 'TENANT_PLANE');
    c.set('tenantContext', tenantContext);
    await next();
  };
}
