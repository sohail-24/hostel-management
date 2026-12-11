import type { TenantContext } from '@worker/types/context';
import {
  StorageAuthorizationError,
  StorageNotFoundError,
  StorageQuotaExceededError,
  StorageUnavailableError,
  StorageValidationError,
} from '@worker/types/errors';
import {
  assertTenantObjectKeyOwnership,
  buildTenantObjectKey,
  type StorageCategory,
} from './storage-keys';

export const PLATFORM_SHARED_R2_BUDGET_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

export interface CategoryPolicy {
  readonly allowedMimeTypes: readonly string[];
  readonly maxBytes: number;
}

const MIME_EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
};

export const STORAGE_CATEGORY_POLICIES: Record<StorageCategory, CategoryPolicy> =
  {
    students: {
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxBytes: 2 * 1024 * 1024,
    },
    branding: {
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxBytes: 2 * 1024 * 1024,
    },
    documents: {
      allowedMimeTypes: [
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
      ],
      maxBytes: 5 * 1024 * 1024,
    },
    admissions: {
      allowedMimeTypes: [
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
      ],
      maxBytes: 5 * 1024 * 1024,
    },
    receipts: {
      allowedMimeTypes: [
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
      ],
      maxBytes: 5 * 1024 * 1024,
    },
  };

export interface StorageActor {
  readonly role: 'HOSTEL_ADMIN' | 'STUDENT';
  readonly userId: string;
  readonly tenantId: string;
}

export interface StorageQuotaSnapshot {
  readonly hostelUsedBytes: number;
  readonly hostelQuotaBytes: number;
  readonly platformUsedBytes: number;
  readonly platformBudgetBytes: number;
}

export interface StorageQuotaStore {
  getUsageSnapshot(hostelId: string): Promise<StorageQuotaSnapshot>;
  adjustUsage(hostelId: string, deltaBytes: number): Promise<void>;
}

export interface UploadObjectInput {
  readonly category: StorageCategory;
  readonly fileName: string;
  readonly contentType: string;
  readonly data: ArrayBuffer | Uint8Array;
  readonly ownerUserId?: string;
}

export interface StoredObjectResult {
  readonly key: string;
  readonly size: number;
  readonly contentType: string;
  readonly etag: string;
  readonly uploadedAt: string;
}

export interface DownloadedObjectResult {
  readonly key: string;
  readonly body: ReadableStream | null;
  readonly contentType: string;
  readonly size: number;
  readonly etag: string;
  readonly customMetadata: Record<string, string>;
}

export interface ObjectMetadataResult {
  readonly key: string;
  readonly size: number;
  readonly contentType: string;
  readonly etag: string;
  readonly uploadedAt: string;
  readonly customMetadata: Record<string, string>;
}

function getByteLength(data: ArrayBuffer | Uint8Array): number {
  return data instanceof Uint8Array ? data.byteLength : data.byteLength;
}

function validateFileInput(input: UploadObjectInput): number {
  const policy = STORAGE_CATEGORY_POLICIES[input.category];
  const size = getByteLength(input.data);

  if (size <= 0) {
    throw new StorageValidationError('Uploaded file must not be empty.');
  }

  if (size > policy.maxBytes) {
    throw new StorageValidationError(
      `File exceeds the maximum allowed size of ${policy.maxBytes} bytes for "${input.category}".`
    );
  }

  const normalizedMime = input.contentType.trim().toLowerCase();
  if (!policy.allowedMimeTypes.includes(normalizedMime)) {
    throw new StorageValidationError(
      `Unsupported content type "${normalizedMime}" for "${input.category}".`
    );
  }

  const lowerName = input.fileName.trim().toLowerCase();
  const allowedExts = MIME_EXTENSIONS[normalizedMime] ?? [];
  if (!allowedExts.some((ext) => lowerName.endsWith(ext))) {
    throw new StorageValidationError(
      'File extension does not match the declared content type.'
    );
  }

  return size;
}

function assertActorTenantScope(
  actor: StorageActor,
  tenantContext: TenantContext
): void {
  if (tenantContext.tenantStatus !== 'ACTIVE') {
    throw new StorageAuthorizationError(
      'Storage access is disabled for inactive hostels.'
    );
  }

  if (actor.tenantId !== tenantContext.tenantId) {
    throw new StorageAuthorizationError(
      'Actor does not belong to the resolved hostel tenant.'
    );
  }
}

function assertWriteAuthorization(
  actor: StorageActor,
  input: UploadObjectInput
): void {
  if (actor.role === 'HOSTEL_ADMIN') {
    return;
  }

  // Students can upload only to self-scoped categories (`students`, `admissions`)
  // and only under their own user ID.
  if (
    input.category !== 'students' &&
    input.category !== 'admissions'
  ) {
    throw new StorageAuthorizationError(
      'Students cannot upload files to administrative storage categories.'
    );
  }

  if (input.ownerUserId && input.ownerUserId !== actor.userId) {
    throw new StorageAuthorizationError(
      'Students cannot upload files for another student.'
    );
  }
}

function assertReadAuthorization(
  actor: StorageActor,
  category: StorageCategory,
  customMetadata: Record<string, string>
): void {
  if (actor.role === 'HOSTEL_ADMIN') {
    return;
  }

  if (category === 'branding') {
    return;
  }

  if (customMetadata.ownerUserId !== actor.userId) {
    throw new StorageAuthorizationError(
      'Students can only access their own private files.'
    );
  }
}

function assertDeleteAuthorization(
  actor: StorageActor,
  category: StorageCategory,
  customMetadata: Record<string, string>
): void {
  if (actor.role === 'HOSTEL_ADMIN') {
    return;
  }

  if (category === 'receipts' || category === 'branding' || category === 'documents') {
    throw new StorageAuthorizationError(
      'Students are not permitted to delete administrative or financial records.'
    );
  }

  if (customMetadata.ownerUserId !== actor.userId) {
    throw new StorageAuthorizationError(
      'Students can only delete their own uploaded files.'
    );
  }
}

/**
 * Centralized R2 Storage Gateway enforcing:
 * - Tenant-prefixed object keys derived strictly from server-side TenantContext
 * - Actor-level RBAC and student ownership verification (prefixes alone are never treated as security)
 * - Strict MIME/extension allowlists and file size limits
 * - Application-level per-hostel and 10 GB shared platform quota tracking
 */
export class HostelStorageService {
  constructor(
    private readonly bucket: R2Bucket | undefined,
    private readonly quotaStore: StorageQuotaStore
  ) {}

  private requireBucket(): R2Bucket {
    if (!this.bucket) {
      throw new StorageUnavailableError();
    }
    return this.bucket;
  }

  async upload(
    actor: StorageActor,
    tenantContext: TenantContext,
    input: UploadObjectInput
  ): Promise<StoredObjectResult> {
    const bucket = this.requireBucket();
    assertActorTenantScope(actor, tenantContext);
    assertWriteAuthorization(actor, input);

    const fileSize = validateFileInput(input);
    const usage = await this.quotaStore.getUsageSnapshot(tenantContext.tenantId);

    if (usage.hostelUsedBytes + fileSize > usage.hostelQuotaBytes) {
      throw new StorageQuotaExceededError(
        'Upload exceeds this hostel’s allocated storage quota.'
      );
    }

    if (usage.platformUsedBytes + fileSize > usage.platformBudgetBytes) {
      throw new StorageQuotaExceededError(
        'Upload exceeds the shared 10 GB platform storage budget.'
      );
    }

    const effectiveOwnerId =
      actor.role === 'STUDENT' ? actor.userId : input.ownerUserId;

    const objectKey = buildTenantObjectKey(
      tenantContext,
      input.category,
      input.fileName,
      effectiveOwnerId
    );

    const normalizedMime = input.contentType.trim().toLowerCase();
    const customMetadata: Record<string, string> = {
      tenantId: tenantContext.tenantId,
      category: input.category,
      uploadedByUserId: actor.userId,
      ...(effectiveOwnerId ? { ownerUserId: effectiveOwnerId } : {}),
    };

    const putResult = await bucket.put(objectKey, input.data, {
      httpMetadata: {
        contentType: normalizedMime,
      },
      customMetadata,
    });

    if (!putResult) {
      throw new StorageUnavailableError('R2 bucket did not acknowledge upload.');
    }

    try {
      await this.quotaStore.adjustUsage(tenantContext.tenantId, fileSize);
    } catch (error) {
      await bucket.delete(objectKey);
      throw error;
    }

    return {
      key: objectKey,
      size: putResult.size,
      contentType: normalizedMime,
      etag: putResult.httpEtag,
      uploadedAt: putResult.uploaded.toISOString(),
    };
  }

  async download(
    actor: StorageActor,
    tenantContext: TenantContext,
    rawObjectKey: string
  ): Promise<DownloadedObjectResult> {
    const bucket = this.requireBucket();
    assertActorTenantScope(actor, tenantContext);
    const key = assertTenantObjectKeyOwnership(tenantContext, rawObjectKey);

    const object = await bucket.get(key);
    if (!object) {
      throw new StorageNotFoundError();
    }

    const metadata = object.customMetadata ?? {};
    const category = key
      .slice(tenantContext.r2StoragePrefix.replace(/\/?$/, '/').length)
      .split('/')[0] as StorageCategory;

    assertReadAuthorization(actor, category, metadata);

    return {
      key: object.key,
      body: object.body,
      contentType:
        object.httpMetadata?.contentType ?? 'application/octet-stream',
      size: object.size,
      etag: object.httpEtag,
      customMetadata: metadata,
    };
  }

  async getMetadata(
    actor: StorageActor,
    tenantContext: TenantContext,
    rawObjectKey: string
  ): Promise<ObjectMetadataResult> {
    const bucket = this.requireBucket();
    assertActorTenantScope(actor, tenantContext);
    const key = assertTenantObjectKeyOwnership(tenantContext, rawObjectKey);

    const head = await bucket.head(key);
    if (!head) {
      throw new StorageNotFoundError();
    }

    const metadata = head.customMetadata ?? {};
    const category = key
      .slice(tenantContext.r2StoragePrefix.replace(/\/?$/, '/').length)
      .split('/')[0] as StorageCategory;

    assertReadAuthorization(actor, category, metadata);

    return {
      key: head.key,
      size: head.size,
      contentType:
        head.httpMetadata?.contentType ?? 'application/octet-stream',
      etag: head.httpEtag,
      uploadedAt: head.uploaded.toISOString(),
      customMetadata: metadata,
    };
  }

  async delete(
    actor: StorageActor,
    tenantContext: TenantContext,
    rawObjectKey: string
  ): Promise<{ deletedKey: string; releasedBytes: number }> {
    const bucket = this.requireBucket();
    assertActorTenantScope(actor, tenantContext);
    const key = assertTenantObjectKeyOwnership(tenantContext, rawObjectKey);

    const head = await bucket.head(key);
    if (!head) {
      throw new StorageNotFoundError();
    }

    const metadata = head.customMetadata ?? {};
    const category = key
      .slice(tenantContext.r2StoragePrefix.replace(/\/?$/, '/').length)
      .split('/')[0] as StorageCategory;

    assertDeleteAuthorization(actor, category, metadata);

    await bucket.delete(key);
    if (head.size > 0) {
      await this.quotaStore.adjustUsage(tenantContext.tenantId, -head.size);
    }

    return {
      deletedKey: key,
      releasedBytes: head.size,
    };
  }
}
