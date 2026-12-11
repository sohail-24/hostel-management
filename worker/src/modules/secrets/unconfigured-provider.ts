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
 * Fail-closed adapter used in Stage 02B until a production secret backend
 * (envelope encryption or Cloudflare Secrets Store) is approved and wired.
 * Never returns fake credentials or plaintext fallbacks.
 */
export class UnconfiguredSecretProvider implements SecretProvider {
  readonly modeName = 'unconfigured';

  isConfigured(): boolean {
    return false;
  }

  async getGlobalSecret<K extends GlobalSecretKind>(
    reference: GlobalSecretRef<K>
  ): Promise<GlobalSecretValueMap[K]> {
    assertValidSecretReference(reference);
    throw new SecretUnavailableError(
      `Global secret "${reference.kind}" cannot be resolved because the production secret provider is not configured.`
    );
  }

  async getHostelSecret<K extends HostelSecretKind>(
    reference: HostelSecretRef<K>
  ): Promise<HostelSecretValueMap[K]> {
    assertValidSecretReference(reference);
    throw new SecretUnavailableError(
      `Hostel secret "${reference.kind}" cannot be resolved because the production secret provider is not configured.`
    );
  }
}
