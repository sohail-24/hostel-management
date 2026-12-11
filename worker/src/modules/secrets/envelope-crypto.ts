import { SecretUnavailableError } from '@worker/types/errors';

const ENVELOPE_PREFIX = 'v1.aes256gcm';
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Validates and imports a 256-bit base64/base64url Master KEK supplied via Cloudflare
 * Worker secrets. Never invents, generates, or hardcodes fallback encryption keys.
 */
export async function importAesGcmMasterKey(
  rawBase64Key: string | undefined,
  usage: Array<'encrypt' | 'decrypt'>
): Promise<CryptoKey> {
  const trimmed = rawBase64Key?.trim();
  if (!trimmed) {
    throw new SecretUnavailableError(
      'Master encryption key (SECRET_MASTER_KEK_B64) is not configured.'
    );
  }

  let keyBytes: Uint8Array;
  try {
    keyBytes = fromBase64Url(trimmed);
  } catch {
    throw new SecretUnavailableError(
      'Master encryption key format is invalid.'
    );
  }

  if (keyBytes.length !== KEY_LENGTH_BYTES) {
    throw new SecretUnavailableError(
      'Master encryption key must be exactly 256 bits (32 bytes).'
    );
  }

  return crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    usage
  );
}

/**
 * Encrypts a JSON-serializable secret payload using AES-256-GCM with unique 96-bit IV
 * and strict AAD tenant/scope binding (`scope:hostelId:kind:keyVersion`).
 */
export async function encryptSecretEnvelope(input: {
  plaintextJson: string;
  masterKeyB64: string | undefined;
  keyVersion: string;
  aad: string;
}): Promise<string> {
  const key = await importAesGcmMasterKey(input.masterKeyB64, ['encrypt']);
  const iv = new Uint8Array(IV_LENGTH_BYTES);
  crypto.getRandomValues(iv);

  const encoder = new TextEncoder();
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: encoder.encode(input.aad) as unknown as BufferSource,
      },
      key,
      encoder.encode(input.plaintextJson) as unknown as BufferSource
    )
  );

  return `${ENVELOPE_PREFIX}.${input.keyVersion}.${toBase64Url(iv)}.${toBase64Url(ciphertext)}`;
}

/**
 * Decrypts and authenticates an AES-256-GCM secret envelope, failing closed on any
 * AAD mismatch (preventing cross-tenant ciphertext transplantation) or tampering.
 */
export async function decryptSecretEnvelope(input: {
  envelope: string;
  masterKeyB64: string | undefined;
  expectedAad: string;
}): Promise<string> {
  const parts = input.envelope.split('.');
  if (parts.length !== 5 || `${parts[0]}.${parts[1]}` !== ENVELOPE_PREFIX) {
    throw new SecretUnavailableError('Invalid encrypted secret envelope format.');
  }

  const ivStr = parts[3] ?? '';
  const ciphertextStr = parts[4] ?? '';
  if (!ivStr || !ciphertextStr) {
    throw new SecretUnavailableError('Corrupted secret envelope payload.');
  }

  const key = await importAesGcmMasterKey(input.masterKeyB64, ['decrypt']);
  const iv = fromBase64Url(ivStr);
  if (iv.length !== IV_LENGTH_BYTES) {
    throw new SecretUnavailableError('Invalid envelope IV length.');
  }

  const ciphertext = fromBase64Url(ciphertextStr);
  const encoder = new TextEncoder();

  try {
    const plaintextBytes = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: encoder.encode(
          input.expectedAad
        ) as unknown as BufferSource,
      },
      key,
      ciphertext as unknown as BufferSource
    );
    return new TextDecoder().decode(plaintextBytes);
  } catch {
    throw new SecretUnavailableError(
      'Failed to decrypt or authenticate secret envelope.'
    );
  }
}

export function buildEnvelopeAad(
  scope: 'GLOBAL' | 'HOSTEL',
  hostelId: string | null,
  kind: string,
  keyVersion: string
): string {
  return `${scope}:${hostelId ?? 'global'}:${kind}:${keyVersion}`;
}
