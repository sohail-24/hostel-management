import type { WorkerEnv } from '@worker/types/context';
import { EnvelopeSecretProvider } from './envelope-provider';
import { LocalEnvSecretProvider } from './local-env-provider';
import type { SecretProvider } from './provider';
import { UnconfiguredSecretProvider } from './unconfigured-provider';

/**
 * Selects the runtime SecretProvider from Worker bindings.
 * - `envelope`: AES-256-GCM Master KEK + Control DB encrypted envelopes (fails closed if KEK missing).
 * - `local-dev`: Local `.dev.vars` CONTROL_DATABASE_URL (local/development ONLY).
 * - default (`unconfigured`): Fail-closed UnconfiguredSecretProvider.
 */
export function resolveSecretProvider(env: WorkerEnv): SecretProvider {
  const mode = (env.SECRET_PROVIDER_MODE ?? 'unconfigured').toLowerCase();
  const appEnv = (env.APP_ENV ?? 'foundation').toLowerCase();

  if (mode === 'envelope') {
    const envelopeProvider = new EnvelopeSecretProvider(env);
    return envelopeProvider.isConfigured()
      ? envelopeProvider
      : new UnconfiguredSecretProvider();
  }

  if (
    mode === 'local-dev' &&
    (appEnv === 'local' || appEnv === 'development')
  ) {
    return new LocalEnvSecretProvider(env);
  }

  return new UnconfiguredSecretProvider();
}
