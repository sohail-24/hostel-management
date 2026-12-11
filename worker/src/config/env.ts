import { normalizeHostname } from '@worker/modules/domains/normalizer';
import type { WorkerEnv } from '@worker/types/context';

export interface ParsedWorkerConfig {
  readonly appEnv: string;
  readonly devTenantPathRoutingEnabled: boolean;
  readonly controlHosts: ReadonlySet<string>;
  readonly secretProviderMode: string;
  readonly neonDriverMode: 'NEON_HTTP' | 'NEON_WEBSOCKET';
  readonly controlDbSecretRef: string;
}

/**
 * Parses non-secret Worker environment bindings into a validated runtime config.
 */
export function parseWorkerConfig(env: WorkerEnv): ParsedWorkerConfig {
  const rawHosts = env.PLATFORM_CONTROL_HOSTS ?? '';
  const controlHosts = new Set<string>();

  for (const entry of rawHosts.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    controlHosts.add(normalizeHostname(trimmed, { allowSingleLabel: true }));
  }

  const appEnv = env.APP_ENV ?? 'foundation';
  const normalizedAppEnv = appEnv.trim().toLowerCase();
  const isLocalDevEnv =
    normalizedAppEnv === 'local' || normalizedAppEnv === 'development';
  const devTenantPathRoutingEnabled =
    isLocalDevEnv &&
    (env.ENABLE_DEV_TENANT_PATH_ROUTING ?? '').trim().toLowerCase() === 'true';

  return {
    appEnv,
    devTenantPathRoutingEnabled,
    controlHosts,
    secretProviderMode: env.SECRET_PROVIDER_MODE ?? 'unconfigured',
    neonDriverMode:
      env.NEON_DRIVER_MODE === 'websocket' ? 'NEON_WEBSOCKET' : 'NEON_HTTP',
    controlDbSecretRef:
      env.CONTROL_DB_SECRET_REF ?? 'global/platform-control-db-url',
  };
}
