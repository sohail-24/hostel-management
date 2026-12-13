import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function makeValidJpegBytes(extraLen = 128): Uint8Array {
  const bytes = new Uint8Array(4 + extraLen);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  for (let i = 4; i < bytes.length; i += 1) {
    bytes[i] = (i * 17) & 0xff;
  }
  return bytes;
}

function makeValidPngBytes(width: number, height: number): Uint8Array {
  // 8-byte PNG signature + 25-byte IHDR chunk header/payload
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length = 13
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  // 'IHDR'
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[24] = 8; // bit depth
  bytes[25] = 2; // color type RGB
  return bytes;
}

function makeValidWebpBytes(extraLen = 64): Uint8Array {
  const bytes = new Uint8Array(12 + extraLen);
  // 'RIFF'
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  // 'WEBP'
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  for (let i = 12; i < bytes.length; i += 1) {
    bytes[i] = (i * 31) & 0xff;
  }
  return bytes;
}

async function createAdmissionsTestService() {
  const { HostelAdmissionsService } = await import(
    '../src/modules/admissions/admissions.service'
  );

  const r2Objects = new Map<
    string,
    { bytes: Uint8Array; contentType: string }
  >();
  const storedDocs = new Map<
    string,
    {
      id: string;
      applicationId: string;
      docKind: 'PHOTO';
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      sha256Hex: string;
      storageBackend: 'R2' | 'TENANT_DB_PRIVATE';
      objectKey: string;
      privateBlobBase64: string | null;
    }
  >();

  const mockStore = {
    findQrByTokenHash: async () => ({
      id: 'qr-1',
      tokenType: 'PERMANENT',
      campaignName: 'Permanent Hostel Registration QR',
      status: 'ACTIVE',
      expiresAt: null,
      maxSubmissions: null,
      submissionCount: 0,
    }),
    findApplicationByIdempotencyKey: async () => null,
    findDuplicateCandidates: async () => ({
      matchingPhone: false,
      matchingEmail: false,
    }),
    createApplication: async (input: { applicationRef: string }) => ({
      id: 'app-photo-1',
      applicationRef: input.applicationRef,
      sourceType: 'PERMANENT_QR',
      campaignNameSnapshot: 'Permanent Hostel Registration QR',
      submittedAt: new Date('2026-12-13T16:30:00.000Z'),
    }),
    insertDocument: async (doc: {
      id: string;
      applicationId: string;
      docKind: 'PHOTO';
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      sha256Hex: string;
      storageBackend: 'R2' | 'TENANT_DB_PRIVATE';
      objectKey: string;
      privateBlobBase64: string | null;
    }) => {
      storedDocs.set(doc.id, doc);
    },
    findDocumentById: async (id: string) => storedDocs.get(id) ?? null,
    incrementQrSubmission: async () => undefined,
    insertHistory: async () => undefined,
    insertAdminNotification: async () => undefined,
  };

  const mockStorage = {
    putObject: async (
      key: string,
      bytes: Uint8Array,
      contentType: string
    ): Promise<'R2'> => {
      r2Objects.set(key, { bytes: new Uint8Array(bytes), contentType });
      return 'R2';
    },
    getObject: async (key: string): Promise<Uint8Array | null> => {
      return r2Objects.get(key)?.bytes ?? null;
    },
  };

  const service = new HostelAdmissionsService(
    mockStore as never,
    {} as never,
    {} as never,
    {
      tenantId: 'tenant-1',
      tenantSlug: 'sohail-student-residency',
      r2StoragePrefix: 'hostels/tenant-1/',
      storage: mockStorage as never,
    }
  );

  return { service, r2Objects, storedDocs };
}

describe('Stage 17E.13 — Student Photograph Upload Quality & Resolution Improvement', () => {
  it('preserves original JPEG, PNG (including pixel dimensions), and WebP bytes and MIME types in R2', async () => {
    const cases: Array<{
      label: string;
      fileName: string;
      mimeType: string;
      bytes: Uint8Array;
    }> = [
      {
        label: 'JPEG',
        fileName: 'portrait.jpg',
        mimeType: 'image/jpeg',
        bytes: makeValidJpegBytes(4096),
      },
      {
        label: 'PNG',
        fileName: 'portrait.png',
        mimeType: 'image/png',
        bytes: makeValidPngBytes(1200, 1600),
      },
      {
        label: 'WebP',
        fileName: 'portrait.webp',
        mimeType: 'image/webp',
        bytes: makeValidWebpBytes(2048),
      },
    ];

    for (const tc of cases) {
      const { service, r2Objects, storedDocs } =
        await createAdmissionsTestService();

      const res = await service.submitPublicApplication({
        rawToken: 'tok_perm_123456',
        clientIp: null,
        fullName: 'Riya Sharma',
        dateOfBirth: '2004-04-12',
        gender: 'FEMALE',
        mobile: '9876543210',
        email: 'riya@example.com',
        residentialAddress: '12 MG Road, Pune',
        identityDocType: 'PASSPORT',
        identityDocNumber: 'P1234567',
        confirmAccurate: true,
        documents: [
          {
            docKind: 'PHOTO',
            fileName: tc.fileName,
            mimeType: tc.mimeType,
            bytes: tc.bytes,
          },
        ],
      });

      expect(res.documentsCount).toBe(1);
      const docMeta = Array.from(storedDocs.values())[0]!;
      expect(docMeta.storageBackend).toBe('R2');
      expect(docMeta.mimeType).toBe(tc.mimeType);
      expect(docMeta.fileSizeBytes).toBe(tc.bytes.byteLength);

      const r2Obj = r2Objects.get(docMeta.objectKey);
      expect(r2Obj).toBeDefined();
      expect(r2Obj!.contentType).toBe(tc.mimeType);
      expect(Buffer.compare(r2Obj!.bytes, tc.bytes)).toBe(0);

      // Download via authorized endpoint service method preserves exact bytes
      const downloaded = await service.downloadAuthorizedDocument({
        applicationId: 'app-photo-1',
        documentId: docMeta.id,
      });
      expect(downloaded.mimeType).toBe(tc.mimeType);
      expect(Buffer.compare(downloaded.bytes, tc.bytes)).toBe(0);

      if (tc.label === 'PNG') {
        const view = new DataView(downloaded.bytes.buffer);
        expect(view.getUint32(16, false)).toBe(1200);
        expect(view.getUint32(20, false)).toBe(1600);
      }
    }
  });

  it('rejects invalid file types, spoofed signatures, empty files, and oversized (> 5 MB) files', async () => {
    const { service } = await createAdmissionsTestService();

    const basePayload = {
      rawToken: 'tok_perm_123456',
      clientIp: null,
      fullName: 'Riya Sharma',
      dateOfBirth: '2004-04-12',
      gender: 'FEMALE',
      mobile: '9876543210',
      email: 'riya@example.com',
      residentialAddress: '12 MG Road, Pune',
      identityDocType: 'PASSPORT',
      identityDocNumber: 'P1234567',
      confirmAccurate: true,
    };

    // 1. Invalid MIME type (PDF not allowed for PHOTO)
    await expect(
      service.submitPublicApplication({
        ...basePayload,
        documents: [
          {
            docKind: 'PHOTO',
            fileName: 'doc.pdf',
            mimeType: 'application/pdf',
            bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
          },
        ],
      })
    ).rejects.toMatchObject({ code: 'INVALID_FILE_TYPE', statusCode: 400 });

    // 2. Spoofed MIME type (declared image/jpeg, invalid magic bytes)
    await expect(
      service.submitPublicApplication({
        ...basePayload,
        documents: [
          {
            docKind: 'PHOTO',
            fileName: 'fake.jpg',
            mimeType: 'image/jpeg',
            bytes: new Uint8Array([0x00, 0x01, 0x02, 0x03]),
          },
        ],
      })
    ).rejects.toMatchObject({
      code: 'INVALID_FILE_SIGNATURE',
      statusCode: 400,
    });

    // 3. Empty file
    await expect(
      service.submitPublicApplication({
        ...basePayload,
        documents: [
          {
            docKind: 'PHOTO',
            fileName: 'empty.jpg',
            mimeType: 'image/jpeg',
            bytes: new Uint8Array(0),
          },
        ],
      })
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', statusCode: 400 });

    // 4. Oversized (> 5 MB)
    const oversized = makeValidJpegBytes(5 * 1024 * 1024 + 10);
    await expect(
      service.submitPublicApplication({
        ...basePayload,
        documents: [
          {
            docKind: 'PHOTO',
            fileName: 'huge.jpg',
            mimeType: 'image/jpeg',
            bytes: oversized,
          },
        ],
      })
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE', statusCode: 413 });
  });

  it('preserves original quality in public upload UI, Admin preview modal, and Student Profile without canvas compression', async () => {
    const [publicRegisterSrc, adminPanelSrc, studentPortalSrc] =
      await Promise.all([
        fs.readFile(
          path.resolve(
            REPO_ROOT,
            'src/features/public-admission/public-register-page.tsx'
          ),
          'utf8'
        ),
        fs.readFile(
          path.resolve(
            REPO_ROOT,
            'src/features/hostel-admin/admissions-qr-panel.tsx'
          ),
          'utf8'
        ),
        fs.readFile(
          path.resolve(
            REPO_ROOT,
            'src/features/student/student-portal-page.tsx'
          ),
          'utf8'
        ),
      ]);

    // Public registration uploads raw File without canvas downscaling/compression
    expect(publicRegisterSrc).not.toContain('toDataURL');
    expect(publicRegisterSrc).not.toContain('toBlob');
    expect(publicRegisterSrc).toContain('URL.createObjectURL(photoFile)');
    expect(publicRegisterSrc).toContain('ALLOWED_PHOTO_MIMES');
    expect(publicRegisterSrc).toContain('Uploading original photograph');

    // Admin preview modal does not stretch small/portrait photos with w-full
    expect(adminPanelSrc).toContain(
      'max-h-[65vh] max-w-full w-auto h-auto rounded-lg object-contain'
    );
    expect(adminPanelSrc).not.toContain(
      'max-h-[65vh] w-full rounded-lg object-contain'
    );

    // Student Profile renders crisp inline photograph thumbnail using authorized document URL
    expect(studentPortalSrc).toContain('studentApi.getDocumentUrl(doc.id)');
    expect(studentPortalSrc).toContain(
      'h-14 w-14 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain'
    );
  });
});
