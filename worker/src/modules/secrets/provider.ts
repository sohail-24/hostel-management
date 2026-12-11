import { PlaneIsolationError } from '@worker/types/errors';
import type {
  GlobalSecretKind,
  GlobalSecretRef,
  GlobalSecretValueMap,
  HostelSecretKind,
  HostelSecretRef,
  HostelSecretValueMap,
} from '@worker/types/secrets';

/**
 * Provider abstraction for runtime credential retrieval.
 * Stage 02B leaves the production mechanism unconfigured until OPEN_DECISIONS.md #7
 * (Envelope Encryption vs. Cloudflare Secrets Store) is approved.
 */
export interface SecretProvider {
  readonly modeName: string;
  isConfigured(): boolean;
  getGlobalSecret<K extends GlobalSecretKind>(
    reference: GlobalSecretRef<K>
  ): Promise<GlobalSecretValueMap[K]>;
  getHostelSecret<K extends HostelSecretKind>(
    reference: HostelSecretRef<K>
  ): Promise<HostelSecretValueMap[K]>;
}

/**
 * Enforces strict separation between global platform secrets and hostel-scoped secrets.
 */
export function assertValidSecretReference(
  reference: GlobalSecretRef | HostelSecretRef
): void {
  if (!reference.referenceKey.trim()) {
    throw new PlaneIsolationError('Secret reference key must not be empty.');
  }

  if (reference.scope === 'HOSTEL') {
    if (!reference.hostelId.trim()) {
      throw new PlaneIsolationError(
        'Hostel-scoped secret retrieval requires a non-empty hostelId.'
      );
    }
  }
}
