import type { WorkerEnv } from '@worker/types/context';
import { SecretUnavailableError } from '@worker/types/errors';
import type {
  GlobalSecretKind,
  GlobalSecretRef,
  GlobalSecretValueMap,
  HostelSecretKind,
  HostelSecretRef,
  HostelSecretValueMap,
} from '@worker/types/secrets';
import { assertValidSecretReference, type SecretProvider } from './provider';

/**
 * Local-development-only SecretProvider reading Worker `.dev.vars` bindings.
 *
 * Security Invariants:
 * - Permitted ONLY when `APP_ENV` is `local` or `development`.
 * - Resolves ONLY `PLATFORM_CONTROL_DB_URL` from `env.CONTROL_DATABASE_URL` in Stage 02C.
 * - Fails closed for unconfigured secrets, hostel-scoped secrets, or production environments.
 */
export class LocalEnvSecretProvider implements SecretProvider {
  readonly modeName = 'local-dev';

  constructor(private readonly env: WorkerEnv) {
    const appEnv = (env.APP_ENV ?? '').toLowerCase();
    if (appEnv !== 'local' && appEnv !== 'development') {
      throw new SecretUnavailableError(
        'LocalEnvSecretProvider is restricted to local/development environments.'
      );
    }
  }

  isConfigured(): boolean {
    const rawUrl = this.env.CONTROL_DATABASE_URL?.trim();
    return Boolean(
      rawUrl &&
        (rawUrl.startsWith('postgres://') ||
          rawUrl.startsWith('postgresql://'))
    );
  }

  async getGlobalSecret<K extends GlobalSecretKind>(
    reference: GlobalSecretRef<K>
  ): Promise<GlobalSecretValueMap[K]> {
    assertValidSecretReference(reference);

    if (reference.kind === 'PLATFORM_CONTROL_DB_URL') {
      const rawUrl = this.env.CONTROL_DATABASE_URL?.trim();
      if (!rawUrl) {
        throw new SecretUnavailableError(
          'CONTROL_DATABASE_URL is missing in local Worker configuration.'
        );
      }
      if (
        !rawUrl.startsWith('postgres://') &&
        !rawUrl.startsWith('postgresql://')
      ) {
        throw new SecretUnavailableError(
          'CONTROL_DATABASE_URL must be a valid PostgreSQL connection URL.'
        );
      }

      return { connectionUrl: rawUrl } as GlobalSecretValueMap[K];
    }

    throw new SecretUnavailableError(
      `Global secret "${reference.kind}" is not enabled in Stage 02C local mode.`
    );
  }

  async getHostelSecret<K extends HostelSecretKind>(
    reference: HostelSecretRef<K>
  ): Promise<HostelSecretValueMap[K]> {
    assertValidSecretReference(reference);
    throw new SecretUnavailableError(
      `Hostel secret "${reference.kind}" is deferred until hostel Neon provisioning is enabled.`
    );
  }
}
