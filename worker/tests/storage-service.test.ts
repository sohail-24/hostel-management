import { describe, expect, it } from 'vitest';
import {
  HostelStorageService,
  PLATFORM_SHARED_R2_BUDGET_BYTES,
  type StorageActor,
  type StorageQuotaSnapshot,
  type StorageQuotaStore,
} from '@worker/modules/storage';
import type { TenantContext } from '@worker/types/context';
import {
  StorageAuthorizationError,
  StorageNotFoundError,
  StorageQuotaExceededError,
  StorageValidationError,
} from '@worker/types/errors';

function makeTenant(
  tenantId: string,
  slug: string
): TenantContext {
  return Object.freeze({
    tenantId,
    tenantSlug: slug,
    displayName: `Hostel ${slug}`,
    canonicalDomain: `www.${slug}.com`,
    tenantStatus: 'ACTIVE',
    r2StoragePrefix: `${slug}/`,
    databaseConfigurationReference: Object.freeze({
      id: `cfg-${slug}`,
      neonProjectId: `proj-${slug}`,
      neonBranchId: null,
      databaseName: `db_${slug}`,
      secretReference: `hostel/${slug}/neon-url`,
      keyVersion: 'v1',
      driverMode: 'NEON_HTTP',
      status: 'ACTIVE',
    }),
    resolvedAt: '2026-11-30T00:00:00.000Z',
  });
}

function createMockR2Bucket() {
  const objects = new Map<
    string,
    {
      bytes: Uint8Array;
      contentType: string;
      customMetadata: Record<string, string>;
      etag: string;
      uploaded: Date;
    }
  >();

  const bucket = {
    async put(
      key: string,
      value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
      options?: R2PutOptions
    ) {
      const bytes =
        value instanceof Uint8Array
          ? value
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new Uint8Array();
      const uploaded = new Date('2026-11-30T12:00:00.000Z');
      const etag = `etag-${objects.size + 1}`;
      objects.set(key, {
        bytes,
        contentType:
          (options?.httpMetadata as R2HTTPMetadata | undefined)?.contentType ??
          'application/octet-stream',
        customMetadata: options?.customMetadata ?? {},
        etag,
        uploaded,
      });
      return {
        key,
        size: bytes.byteLength,
        httpEtag: etag,
        uploaded,
      } as unknown as R2Object;
    },
    async get(key: string) {
      const item = objects.get(key);
      if (!item) return null;
      return {
        key,
        size: item.bytes.byteLength,
        httpEtag: item.etag,
        uploaded: item.uploaded,
        httpMetadata: { contentType: item.contentType },
        customMetadata: item.customMetadata,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(item.bytes);
            controller.close();
          },
        }),
      } as unknown as R2ObjectBody;
    },
    async head(key: string) {
      const item = objects.get(key);
      if (!item) return null;
      return {
        key,
        size: item.bytes.byteLength,
        httpEtag: item.etag,
        uploaded: item.uploaded,
        httpMetadata: { contentType: item.contentType },
        customMetadata: item.customMetadata,
      } as unknown as R2Object;
    },
    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        objects.delete(k);
      }
    },
  } as unknown as R2Bucket;

  return { bucket, objects };
}

function createInMemoryQuotaStore(
  initialHostelUsed = 0,
  hostelQuota = 1024 * 1024 * 10,
  initialPlatformUsed = 0
): StorageQuotaStore & { snapshot(): StorageQuotaSnapshot } {
  const usageByHostel = new Map<string, number>();
  let platformUsedBytes = initialPlatformUsed;

  return {
    async getUsageSnapshot(hostelId: string): Promise<StorageQuotaSnapshot> {
      return {
        hostelUsedBytes: usageByHostel.get(hostelId) ?? initialHostelUsed,
        hostelQuotaBytes: hostelQuota,
        platformUsedBytes,
        platformBudgetBytes: PLATFORM_SHARED_R2_BUDGET_BYTES,
      };
    },
    async adjustUsage(hostelId: string, deltaBytes: number): Promise<void> {
      const current = usageByHostel.get(hostelId) ?? initialHostelUsed;
      usageByHostel.set(hostelId, Math.max(0, current + deltaBytes));
      platformUsedBytes = Math.max(0, platformUsedBytes + deltaBytes);
    },
    snapshot(): StorageQuotaSnapshot {
      return {
        hostelUsedBytes: usageByHostel.get('hostel-a-id') ?? initialHostelUsed,
        hostelQuotaBytes: hostelQuota,
        platformUsedBytes,
        platformBudgetBytes: PLATFORM_SHARED_R2_BUDGET_BYTES,
      };
    },
  };
}

describe('HostelStorageService (R2 Centralized Storage)', () => {
  const tenantA = makeTenant('hostel-a-id', 'hostel-a');
  const tenantB = makeTenant('hostel-b-id', 'hostel-b');

  const adminA: StorageActor = {
    role: 'HOSTEL_ADMIN',
    userId: 'admin-a-1',
    tenantId: tenantA.tenantId,
  };

  const adminB: StorageActor = {
    role: 'HOSTEL_ADMIN',
    userId: 'admin-b-1',
    tenantId: tenantB.tenantId,
  };

  const studentA1: StorageActor = {
    role: 'STUDENT',
    userId: 'student-a-1',
    tenantId: tenantA.tenantId,
  };

  const studentA2: StorageActor = {
    role: 'STUDENT',
    userId: 'student-a-2',
    tenantId: tenantA.tenantId,
  };

  it('uploads, retrieves metadata, downloads, and deletes files under tenant-specific R2 prefixes', async () => {
    const { bucket } = createMockR2Bucket();
    const quotaStore = createInMemoryQuotaStore();
    const storage = new HostelStorageService(bucket, quotaStore);

    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const uploaded = await storage.upload(studentA1, tenantA, {
      category: 'students',
      fileName: 'Avatar Photo.png',
      contentType: 'image/png',
      data: payload,
    });

    expect(uploaded.key.startsWith('hostel-a/students/student-a-1/')).toBe(
      true
    );
    expect(uploaded.size).toBe(5);
    expect(quotaStore.snapshot().hostelUsedBytes).toBe(5);

    const meta = await storage.getMetadata(studentA1, tenantA, uploaded.key);
    expect(meta.contentType).toBe('image/png');
    expect(meta.customMetadata.ownerUserId).toBe('student-a-1');

    const downloaded = await storage.download(studentA1, tenantA, uploaded.key);
    expect(downloaded.size).toBe(5);
    expect(downloaded.body).not.toBeNull();

    const deleted = await storage.delete(studentA1, tenantA, uploaded.key);
    expect(deleted.releasedBytes).toBe(5);
    expect(quotaStore.snapshot().hostelUsedBytes).toBe(0);

    await expect(
      storage.download(studentA1, tenantA, uploaded.key)
    ).rejects.toBeInstanceOf(StorageNotFoundError);
  });

  it('rejects unsupported MIME types, SVG XSS uploads, and mismatched file extensions', async () => {
    const { bucket } = createMockR2Bucket();
    const quotaStore = createInMemoryQuotaStore();
    const storage = new HostelStorageService(bucket, quotaStore);

    await expect(
      storage.upload(adminA, tenantA, {
        category: 'branding',
        fileName: 'logo.svg',
        contentType: 'image/svg+xml',
        data: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toBeInstanceOf(StorageValidationError);

    await expect(
      storage.upload(adminA, tenantA, {
        category: 'documents',
        fileName: 'malware.exe',
        contentType: 'application/pdf',
        data: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toBeInstanceOf(StorageValidationError);
  });

  it('blocks cross-tenant access, path traversal, and unauthorized student operations', async () => {
    const { bucket } = createMockR2Bucket();
    const quotaStore = createInMemoryQuotaStore();
    const storage = new HostelStorageService(bucket, quotaStore);

    const uploaded = await storage.upload(studentA1, tenantA, {
      category: 'admissions',
      fileName: 'id-proof.pdf',
      contentType: 'application/pdf',
      data: new Uint8Array([10, 20, 30]),
    });

    // Cross-tenant admin attempting to access Hostel A file under Hostel B context
    await expect(
      storage.download(adminB, tenantB, uploaded.key)
    ).rejects.toBeInstanceOf(StorageAuthorizationError);

    // Path traversal key attempt
    await expect(
      storage.download(adminA, tenantA, 'hostel-a/documents/../hostel-b/secret.pdf')
    ).rejects.toBeInstanceOf(StorageValidationError);

    // Different student in same hostel attempting to read/delete Student 1's file
    await expect(
      storage.download(studentA2, tenantA, uploaded.key)
    ).rejects.toBeInstanceOf(StorageAuthorizationError);
    await expect(
      storage.delete(studentA2, tenantA, uploaded.key)
    ).rejects.toBeInstanceOf(StorageAuthorizationError);

    // Student attempting to upload hostel branding or delete receipts
    await expect(
      storage.upload(studentA1, tenantA, {
        category: 'branding',
        fileName: 'logo.png',
        contentType: 'image/png',
        data: new Uint8Array([1, 2]),
      })
    ).rejects.toBeInstanceOf(StorageAuthorizationError);

    const receipt = await storage.upload(adminA, tenantA, {
      category: 'receipts',
      fileName: 'fee-receipt.pdf',
      contentType: 'application/pdf',
      data: new Uint8Array([1, 2, 3]),
      ownerUserId: studentA1.userId,
    });
    await expect(
      storage.delete(studentA1, tenantA, receipt.key)
    ).rejects.toBeInstanceOf(StorageAuthorizationError);
  });

  it('enforces per-hostel and 10 GB platform-wide storage budgets', async () => {
    const { bucket } = createMockR2Bucket();
    const nearPlatformCap = PLATFORM_SHARED_R2_BUDGET_BYTES - 4;
    const quotaStore = createInMemoryQuotaStore(
      0,
      1024 * 1024,
      nearPlatformCap
    );
    const storage = new HostelStorageService(bucket, quotaStore);

    await expect(
      storage.upload(adminA, tenantA, {
        category: 'documents',
        fileName: 'notice.pdf',
        contentType: 'application/pdf',
        data: new Uint8Array([1, 2, 3, 4, 5]),
      })
    ).rejects.toBeInstanceOf(StorageQuotaExceededError);
  });
});
