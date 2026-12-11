import type { TenantContext } from '@worker/types/context';
import {
  StorageAuthorizationError,
  StorageValidationError,
} from '@worker/types/errors';

export const STORAGE_CATEGORIES = [
  'students',
  'documents',
  'branding',
  'admissions',
  'receipts',
] as const;

export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

/**
 * Normalizes and validates a tenant's R2 prefix (e.g. `hostel-a/`).
 * Never derived from client input.
 */
export function normalizeTenantPrefix(rawPrefix: string): string {
  const trimmed = rawPrefix.trim();
  if (
    !trimmed ||
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    /\s/.test(trimmed)
  ) {
    throw new StorageValidationError('Invalid tenant storage prefix.');
  }

  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * Validates that an object key contains no traversal sequences and belongs strictly
 * to the resolved TenantContext's prefix.
 */
export function assertTenantObjectKeyOwnership(
  tenantContext: TenantContext,
  objectKey: string
): string {
  const key = objectKey.trim();
  if (
    !key ||
    key.startsWith('/') ||
    key.includes('..') ||
    key.includes('\\') ||
    key.includes('\0') ||
    key.includes('//')
  ) {
    throw new StorageValidationError('Malformed storage object key.');
  }

  const expectedPrefix = normalizeTenantPrefix(tenantContext.r2StoragePrefix);
  if (!key.startsWith(expectedPrefix)) {
    throw new StorageAuthorizationError(
      'Cross-tenant storage access is forbidden.'
    );
  }

  const remainder = key.slice(expectedPrefix.length);
  const category = remainder.split('/')[0] as StorageCategory | undefined;
  if (!category || !STORAGE_CATEGORIES.includes(category)) {
    throw new StorageValidationError('Invalid storage category in object key.');
  }

  return key;
}

export function sanitizeFilename(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop() ?? 'file';
  const cleaned = baseName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+/, '');

  if (!cleaned || cleaned.length > 120) {
    throw new StorageValidationError('Invalid or overly long filename.');
  }

  return cleaned;
}

export function buildTenantObjectKey(
  tenantContext: TenantContext,
  category: StorageCategory,
  rawFileName: string,
  ownerScopeId?: string
): string {
  const prefix = normalizeTenantPrefix(tenantContext.r2StoragePrefix);
  const safeName = sanitizeFilename(rawFileName);
  const objectId = crypto.randomUUID();

  if (ownerScopeId) {
    const safeOwner = ownerScopeId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeOwner) {
      throw new StorageValidationError('Invalid storage owner scope.');
    }
    return `${prefix}${category}/${safeOwner}/${objectId}-${safeName}`;
  }

  return `${prefix}${category}/${objectId}-${safeName}`;
}
