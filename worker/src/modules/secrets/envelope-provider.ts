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
import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
} from './envelope-crypto';
import { assertValidSecretReference, type SecretProvider } from './provider';

function isValid256BitBase64Key(rawKey: string | undefined): boolean {
  const trimmed = rawKey?.trim();
  if (!trimmed) return false;
  try {
    const padded =
      trimmed.replace(/-/g, '+').replace(/_/g, '/') +
      '==='.slice((trimmed.length + 3) % 4);
    const decoded = atob(padded);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

/**
 * AES-256-GCM Envelope SecretProvider for dynamic per-hostel credentials.
 * Requires a real 256-bit Master KEK supplied via Worker secret bindings (`SECRET_MASTER_KEK_B64`).
 * Fails closed whenever the Master KEK or encrypted envelope is missing or invalid.
 */
export class EnvelopeSecretProvider implements SecretProvider {
  readonly modeName = 'envelope';

  constructor(private readonly env: WorkerEnv) {}

  isConfigured(): boolean {
    const controlUrl = this.env.CONTROL_DATABASE_URL?.trim();
    return Boolean(
      controlUrl && isValid256BitBase64Key(this.env.SECRET_MASTER_KEK_B64)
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
          'CONTROL_DATABASE_URL binding is missing.'
        );
      }
      return { connectionUrl: rawUrl } as GlobalSecretValueMap[K];
    }

    throw new SecretUnavailableError(
      `Global secret "${reference.kind}" is not bound in the current stage.`
    );
  }

  async getHostelSecret<K extends HostelSecretKind>(
    reference: HostelSecretRef<K>
  ): Promise<HostelSecretValueMap[K]> {
    assertValidSecretReference(reference);

    if (!reference.encryptedEnvelope || !reference.keyVersion) {
      throw new SecretUnavailableError(
        `Encrypted envelope is missing for hostel secret "${reference.kind}".`
      );
    }

    const expectedAad = buildEnvelopeAad(
      'HOSTEL',
      reference.hostelId,
      reference.kind,
      reference.keyVersion
    );

    const plaintextJson = await decryptSecretEnvelope({
      envelope: reference.encryptedEnvelope,
      masterKeyB64: this.env.SECRET_MASTER_KEK_B64,
      expectedAad,
    });

    try {
      return JSON.parse(plaintextJson) as HostelSecretValueMap[K];
    } catch {
      throw new SecretUnavailableError('Decrypted secret payload is malformed.');
    }
  }
}
