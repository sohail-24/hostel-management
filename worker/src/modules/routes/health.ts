import { Hono } from 'hono';
import { parseWorkerConfig } from '@worker/config/env';
import {
  resolveSecretProvider,
  type SecretProvider,
} from '@worker/modules/secrets';
import type { AppEnv } from '@worker/types/context';

/**
 * Health check route exposing only non-sensitive platform runtime readiness metadata.
 * Never exposes secret values, connection strings, or R2 credentials.
 */
export function createHealthRoutes(
  secretProviderOverride?: SecretProvider
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/', (c) => {
    const config = parseWorkerConfig(c.env);
    const secretProvider =
      secretProviderOverride ?? resolveSecretProvider(c.env);

    return c.json({
      status: 'ok',
      service: 'hostel-management-api',
      stage: '02C-infrastructure',
      environment: config.appEnv,
      secretProviderConfigured: secretProvider.isConfigured(),
      secretProviderMode: secretProvider.modeName,
      r2BindingConfigured: Boolean(c.env.HOSTEL_STORAGE),
      driverMode: config.neonDriverMode,
      requestId: c.get('requestId'),
    });
  });

  return routes;
}
