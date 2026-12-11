/**
 * Cloudflare Workers-compatible versioned password hashing using native Web Crypto API.
 *
 * Versions:
 * - Current (`v2`): `v2$pbkdf2_sha512$100000$<salt16B64u>$<hash32B64u>`
 *   Uses PBKDF2-HMAC-SHA512 at 100,000 iterations (Workers BoringSSL native ceiling)
 *   with a 16-byte CSPRNG salt and 256-bit derived key.
 * - Legacy (`v1`): `pbkdf2_sha256$100000$<salt16B64u>$<hash32B64u>`
 *   Supported for verification and transparently upgraded to `v2` on successful login.
 */

const V2_PREFIX = 'v2';
const V2_ALGO = 'pbkdf2_sha512';
const V1_ALGO = 'pbkdf2_sha256';
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;
const MAX_PASSWORD_LENGTH = 1024;

// Precomputed valid v2 hash structure used for timing equalization when an account does not exist.
export const TIMING_EQUALIZATION_DUMMY_HASH =
  'v2$pbkdf2_sha512$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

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

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  return constantTimeEqualBytes(encoder.encode(a), encoder.encode(b));
}

async function derivePbkdf2Bits(
  password: string,
  salt: Uint8Array,
  iterations: number,
  hashName: 'SHA-256' | 'SHA-512'
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: hashName,
      salt: salt as unknown as BufferSource,
      iterations,
    },
    keyMaterial,
    DERIVED_KEY_BITS
  );

  return new Uint8Array(bits);
}

export async function hashPassword(plaintextPassword: string): Promise<string> {
  if (!plaintextPassword || plaintextPassword.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (plaintextPassword.length > MAX_PASSWORD_LENGTH) {
    throw new Error('Password exceeds maximum allowed length.');
  }

  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);

  const derived = await derivePbkdf2Bits(
    plaintextPassword,
    salt,
    PBKDF2_ITERATIONS,
    'SHA-512'
  );

  return `${V2_PREFIX}$${V2_ALGO}$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(derived)}`;
}

export function needsPasswordRehash(
  storedHash: string | null | undefined
): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 5) {
    return true;
  }
  const [version, algo, iterStr] = parts;
  return (
    version !== V2_PREFIX ||
    algo !== V2_ALGO ||
    Number(iterStr) < PBKDF2_ITERATIONS
  );
}

export async function verifyPassword(
  plaintextPassword: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (
    !plaintextPassword ||
    plaintextPassword.length > MAX_PASSWORD_LENGTH ||
    !storedHash
  ) {
    return false;
  }

  const parts = storedHash.split('$');
  let hashName: 'SHA-256' | 'SHA-512';
  let iterations: number;
  let saltStr: string;
  let expectedHashStr: string;

  if (parts.length === 5 && parts[0] === V2_PREFIX && parts[1] === V2_ALGO) {
    iterations = Number(parts[2]);
    saltStr = parts[3] ?? '';
    expectedHashStr = parts[4] ?? '';
    hashName = 'SHA-512';
  } else if (parts.length === 4 && parts[0] === V1_ALGO) {
    iterations = Number(parts[1]);
    saltStr = parts[2] ?? '';
    expectedHashStr = parts[3] ?? '';
    hashName = 'SHA-256';
  } else {
    return false;
  }

  if (
    !saltStr ||
    !expectedHashStr ||
    !Number.isInteger(iterations) ||
    iterations < 10_000 ||
    iterations > 100_000
  ) {
    return false;
  }

  try {
    const salt = fromBase64Url(saltStr);
    const expected = fromBase64Url(expectedHashStr);
    if (salt.length < 16 || expected.length !== 32) {
      return false;
    }
    const actual = await derivePbkdf2Bits(
      plaintextPassword,
      salt,
      iterations,
      hashName
    );
    return constantTimeEqualBytes(actual, expected);
  } catch {
    return false;
  }
}
