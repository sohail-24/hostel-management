import { sha256Hex } from '@worker/security/session';
import { AppError } from '@worker/types/errors';

export const MAX_ADMISSION_DOC_BYTES = 5 * 1024 * 1024; // 5 MB (preserves original unedited smartphone photos)

export const ALLOWED_DOC_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export function generateSecureOpaqueToken(prefix = ''): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  const encoded = btoa(bin)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return prefix ? `${prefix}${encoded}` : encoded;
}

/**
 * Masks sensitive identity numbers (especially Aadhaar, where full 12 digits must never be stored).
 */
export function maskIdentityDocumentNumber(
  docType: string,
  rawNumber: string
): string {
  const cleaned = rawNumber.trim().replace(/\s+/g, '');
  if (cleaned.length < 4 || cleaned.length > 64) {
    throw new AppError(
      'INVALID_INPUT',
      'Identity document number must be between 4 and 64 characters.',
      400
    );
  }

  const normalizedType = docType.trim().toUpperCase();
  const last4 = cleaned.slice(-4).toUpperCase();

  if (normalizedType.includes('AADHAAR')) {
    const digitsOnly = cleaned.replace(/[^0-9Xx*]/g, '');
    if (digitsOnly.length < 4) {
      throw new AppError(
        'INVALID_INPUT',
        'Aadhaar last 4 digits or masked Aadhaar (XXXX-XXXX-1234) is required.',
        400
      );
    }
    return `XXXX-XXXX-${digitsOnly.slice(-4)}`;
  }

  return `${'X'.repeat(Math.min(8, Math.max(4, cleaned.length - 4)))}-${last4}`;
}

/**
 * Validates file size, MIME type whitelist, and binary magic-byte header signature.
 */
export async function validateUploadedDocumentSignature(input: {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  allowedKinds?: ReadonlySet<string>;
}): Promise<{ mimeType: string; sha256: string; safeFileName: string }> {
  const mime = input.mimeType.trim().toLowerCase();
  const whitelist = input.allowedKinds ?? ALLOWED_DOC_MIME_TYPES;
  if (!whitelist.has(mime)) {
    throw new AppError(
      'INVALID_FILE_TYPE',
      'Unsupported file format. Only JPEG, PNG, WebP images and PDF documents are accepted.',
      400
    );
  }

  if (input.bytes.byteLength === 0) {
    throw new AppError('INVALID_INPUT', 'Uploaded file cannot be empty.', 400);
  }
  if (input.bytes.byteLength > MAX_ADMISSION_DOC_BYTES) {
    throw new AppError(
      'FILE_TOO_LARGE',
      'Uploaded file exceeds the 5 MB maximum limit.',
      413
    );
  }

  const b = input.bytes;
  let signatureMatches = false;
  if (mime === 'image/jpeg') {
    signatureMatches = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  } else if (mime === 'image/png') {
    signatureMatches =
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a;
  } else if (mime === 'image/webp') {
    signatureMatches =
      b.length >= 12 &&
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50;
  } else if (mime === 'application/pdf') {
    signatureMatches =
      b.length >= 5 &&
      b[0] === 0x25 &&
      b[1] === 0x50 &&
      b[2] === 0x44 &&
      b[3] === 0x46 &&
      b[4] === 0x2d;
  }

  if (!signatureMatches) {
    throw new AppError(
      'INVALID_FILE_SIGNATURE',
      'Uploaded file bytes do not match declared file format.',
      400
    );
  }

  const safeFileName = input.fileName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120) || 'document';

  const hashCopy = new Uint8Array(b.byteLength);
  hashCopy.set(b);
  const digest = await crypto.subtle.digest('SHA-256', hashCopy);
  const sha256 = Array.from(new Uint8Array(digest))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');

  return { mimeType: mime, sha256, safeFileName };
}

export function encodeUint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...chunk);
  }
  return btoa(bin);
}

export function decodeBase64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function hashOpaqueToken(rawToken: string): Promise<string> {
  return sha256Hex(rawToken);
}
