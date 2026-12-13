import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { createApp } from '@worker/app';
import type { TenantAuthServiceRunner } from '@worker/middleware/auth-session';
import type {
  AdmissionsStore,
  ApplicationDocumentRecord,
  StudentApplicationRecord,
} from '@worker/modules/admissions/admissions.repository';
import { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import type {
  HostelAdminUserRecord,
  HostelStudentAccountRecord,
  TenantAuthRepository,
} from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type {
  BedRecord,
  BuildingRecord,
  HostelBillingStore,
  PricingRuleRecord,
  RoomRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import {
  buildSafeContentDisposition,
  type TenantAdmissionsServiceRunner,
} from '@worker/modules/routes/tenant-admissions';
import { UnconfiguredSecretProvider } from '@worker/modules/secrets';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

const TEST_ENV: WorkerEnv = {
  APP_ENV: 'local',
  PLATFORM_CONTROL_HOSTS: 'localhost',
  SECRET_PROVIDER_MODE: 'unconfigured',
  NEON_DRIVER_MODE: 'http',
};

const HOSTEL_A: DomainResolutionRecord = {
  domainId: '11111111-1111-4111-8111-111111111111',
  hostname: 'www.hostela.com',
  domainStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  hostelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  hostelSlug: 'sohail-student-residency',
  displayName: 'Sohail Student Residency',
  hostelStatus: 'ACTIVE',
  r2StoragePrefix: 'hostel-a/',
  databaseConfiguration: {
    id: 'cfg-a',
    neonProjectId: 'neon-a',
    neonBranchId: null,
    databaseName: 'hostel_a',
    secretReference: 'hostel/a/neon',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

const HOSTEL_B: DomainResolutionRecord = {
  ...HOSTEL_A,
  domainId: '22222222-2222-4222-8222-222222222222',
  hostname: 'www.hostelb.in',
  hostelId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  hostelSlug: 'hostel-b',
  displayName: 'Hostel Beta',
  r2StoragePrefix: 'hostel-b/',
  databaseConfiguration: {
    id: 'cfg-b',
    neonProjectId: 'neon-b',
    neonBranchId: null,
    databaseName: 'hostel_b',
    secretReference: 'hostel/b/neon',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(/hm_tenant_session=([^;]+)/);
  return match ? `hm_tenant_session=${match[1]}` : '';
}

async function createStage15BackendHarness() {
  const password = 'StudentPassword!2026';
  const passwordHash = await hashPassword(password);
  const now = new Date('2026-12-01T10:00:00.000Z');

  const users = [
    {
      userId: 'usr-s1',
      studentId: 'stu-s1',
      studentCode: 'STU-100001',
      email: 'student1@example.com',
      fullName: 'Aarav Sharma',
      phone: '9876543210',
      role: 'STUDENT' as const,
      status: 'ACTIVE' as const,
      passwordHash,
      mustResetPassword: false,
      residencyStatus: 'ACTIVE' as const,
    },
  ];

  const applications: StudentApplicationRecord[] = [
    {
      id: 'app-s1',
      applicationRef: 'APP-202612-001',
      qrTokenId: null,
      sourceType: 'QR',
      campaignNameSnapshot: 'December Intake 2026',
      status: 'APPROVED',
      fullName: 'Aarav Sharma',
      dateOfBirth: '2004-05-14',
      gender: 'MALE',
      mobile: '9876543210',
      email: 'student1@example.com',
      residentialAddress: '12 MG Road, Hyderabad',
      identityDocType: 'AADHAAR',
      identityDocNumberMasked: 'XXXX-9999',
      duplicateWarningJson: null,
      submissionIdempotencyKey: null,
      versionNumber: 1,
      reviewedByUserId: 'adm-1',
      reviewedAt: now,
      approvedByUserId: 'adm-1',
      approvedAt: now,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      linkedStudentId: 'stu-s1',
      deletedAt: null,
      deletedByUserId: null,
      deletionReason: null,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const sampleBytes = Buffer.from('%PDF-1.4 sample').toString('base64');
  const documents: ApplicationDocumentRecord[] = [
    {
      id: 'doc-ordinary',
      applicationId: 'app-s1',
      docKind: 'IDENTITY_DOCUMENT',
      fileName: 'id_proof.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 15,
      storageBackend: 'PRIVATE_DB',
      objectKey: 'private/r2/id_proof.pdf',
      privateBlobBase64: sampleBytes,
      sha256Hex: 'abc',
      retentionUntil: null,
      createdAt: now,
    },
    {
      id: 'doc-malicious',
      applicationId: 'app-s1',
      docKind: 'IDENTITY_DOCUMENT',
      fileName: 'bad"\r\nX-Injected: evil;file\\name.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 15,
      storageBackend: 'PRIVATE_DB',
      objectKey: 'private/r2/bad.pdf',
      privateBlobBase64: sampleBytes,
      sha256Hex: 'def',
      retentionUntil: null,
      createdAt: now,
    },
    {
      id: 'doc-unicode',
      applicationId: 'app-s1',
      docKind: 'SUPPORTING_DOCUMENT',
      fileName: 'प्रवेश_पत्र.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 15,
      storageBackend: 'PRIVATE_DB',
      objectKey: 'private/r2/unicode.pdf',
      privateBlobBase64: sampleBytes,
      sha256Hex: 'ghi',
      retentionUntil: null,
      createdAt: now,
    },
    {
      id: 'doc-other-student',
      applicationId: 'app-other',
      docKind: 'IDENTITY_DOCUMENT',
      fileName: 'other.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 15,
      storageBackend: 'PRIVATE_DB',
      objectKey: 'private/r2/other.pdf',
      privateBlobBase64: sampleBytes,
      sha256Hex: 'jkl',
      retentionUntil: null,
      createdAt: now,
    },
  ];

  const sessions = new Map<
    string,
    {
      sessionId: string;
      userId: string;
      role: 'HOSTEL_ADMIN' | 'STUDENT';
      csrfTokenHash: string;
      boundDomain: string;
      expiresAt: Date;
      lastSeenAt: Date;
      revokedAt: Date | null;
    }
  >();

  const billingStore: HostelBillingStore = {
    ...({} as HostelBillingStore),
    async listBuildings(): Promise<BuildingRecord[]> {
      return [];
    },
    async listRooms(): Promise<RoomRecord[]> {
      return [];
    },
    async listBeds(): Promise<BedRecord[]> {
      return [];
    },
    async listPricingRules(): Promise<PricingRuleRecord[]> {
      return [];
    },
    async listStudents(): Promise<StudentSummaryRecord[]> {
      return [];
    },
    async listTemplates(): Promise<NotificationTemplateRecord[]> {
      return [];
    },
    async findTemplateByEvent() {
      return null;
    },
    async findLogByIdempotencyKey() {
      return null;
    },
    async insertLog(input) {
      return { id: 'nlog-1', ...input, createdAt: new Date() };
    },
  };

  const admissionsStore: AdmissionsStore = {
    ...({} as AdmissionsStore),
    async findDocumentById(documentId) {
      return documents.find((d) => d.id === documentId) ?? null;
    },
    async findLinkedApplicationIdForStudentUser(userId) {
      const u = users.find((x) => x.userId === userId);
      if (!u) return null;
      return (
        applications.find((a) => a.linkedStudentId === u.studentId)?.id ?? null
      );
    },
    async updateStudentProfileName(input) {
      const idx = users.findIndex(
        (x) => x.userId === input.userId && x.role === 'STUDENT'
      );
      if (idx < 0) return null;
      users[idx] = { ...users[idx]!, fullName: input.fullName };
      return { fullName: users[idx]!.fullName };
    },
    async getStudentPortalData(userId) {
      const u = users.find((x) => x.userId === userId)!;
      return {
        hostel: null,
        profile: {
          studentId: u.studentId,
          userId: u.userId,
          studentCode: u.studentCode,
          fullName: u.fullName,
          email: u.email,
          phone: u.phone,
          dateOfBirth: '2004-05-14',
          gender: 'MALE',
          residentialAddress: '12 MG Road, Hyderabad',
          residencyStatus: u.residencyStatus,
          accountStatus: u.status,
          checkInDate: '2026-12-01',
          applicationStatus: 'APPROVED',
          applicationRef: 'APP-202612-001',
        },
        accommodation: null,
        notices: [],
        activeFeePlan: null,
        invoices: [],
        payments: [],
        admission: null,
        documents: [],
      };
    },
  };

  const notifications = new TenantNotificationService(billingStore);
  const billingService = new HostelBillingService(billingStore, notifications);
  const admissionsService = new HostelAdmissionsService(
    admissionsStore,
    billingStore,
    billingService,
    {
      tenantId: HOSTEL_A.hostelId,
      tenantSlug: HOSTEL_A.hostelSlug,
      r2StoragePrefix: HOSTEL_A.r2StoragePrefix,
    }
  );

  const authRepo: TenantAuthRepository = {
    async findAdminByEmail(): Promise<HostelAdminUserRecord | null> {
      return null;
    },
    async findStudentByIdentifier(
      normalizedEmail,
      rawStudentCode
    ): Promise<HostelStudentAccountRecord | null> {
      const u = users.find(
        (x) =>
          x.email.toLowerCase() === normalizedEmail.toLowerCase() ||
          x.studentCode.toLowerCase() === rawStudentCode.trim().toLowerCase()
      );
      if (!u) return null;
      return {
        id: u.userId,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        passwordHash: u.passwordHash,
        mustResetPassword: u.mustResetPassword,
        status: u.status,
        studentProfileId: u.studentId,
        studentCode: u.studentCode,
        residencyStatus: u.residencyStatus,
        hasActiveBedAllocation: true,
      };
    },
    async updatePasswordHash() {},
    async updateLastLogin() {},
    async createSession(input) {
      const sessionId = `sess-${sessions.size + 1}`;
      sessions.set(input.tokenHash, {
        sessionId,
        userId: input.hostelUserId,
        role: input.role,
        csrfTokenHash: input.csrfTokenHash,
        boundDomain: input.boundDomain,
        expiresAt: input.expiresAt,
        lastSeenAt: new Date(),
        revokedAt: null,
      });
      return { id: sessionId };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = sessions.get(tokenHash);
      if (!s || s.revokedAt || s.expiresAt <= now) return null;
      const u = users.find((x) => x.userId === s.userId);
      if (!u) return null;
      return {
        sessionId: s.sessionId,
        userId: u.userId,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        userStatus: u.status,
        mustResetPassword: u.mustResetPassword,
        boundDomain: s.boundDomain,
        csrfTokenHash: s.csrfTokenHash,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        studentProfileId: u.studentId,
        studentCode: u.studentCode,
        residencyStatus: u.residencyStatus,
        hasActiveBedAllocation: true,
      };
    },
    async touchSession() {},
    async revokeSession() {},
    async revokeAllUserSessions() {},
  };

  const authService = new TenantAuthService(authRepo);
  const domainRegistry: DomainRegistryRepository = {
    async findByHostname(hostname) {
      if (hostname === HOSTEL_A.hostname) return HOSTEL_A;
      if (hostname === HOSTEL_B.hostname) return HOSTEL_B;
      return null;
    },
  };
  const authRunner: TenantAuthServiceRunner = async (_c, run) =>
    run(authService);
  const admRunner: TenantAdmissionsServiceRunner = async (_c, run) =>
    run(admissionsService);

  const workerApp = createApp({
    domainRegistryProvider: async () => domainRegistry,
    secretProvider: new UnconfiguredSecretProvider(),
    tenantAuthServiceRunner: authRunner,
    tenantAdmissionsServiceRunner: admRunner,
  });

  return { workerApp, password, users };
}

describe('Stage 15 — Student Profile Final Polish', () => {
  let viteServer: ViteDevServer;
  let resolveStudentModuleFromPath: (
    pathname: string,
    workspaceBasePath: string,
    validModuleIds: readonly string[]
  ) => string;

  beforeAll(async () => {
    viteServer = await createServer({
      root: REPO_ROOT,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });
    const mod = await viteServer.ssrLoadModule(
      '/src/features/student/student-portal-page.tsx'
    );
    resolveStudentModuleFromPath = mod.resolveStudentModuleFromPath;
  }, 15_000);

  afterAll(async () => {
    await viteServer?.close();
  });

  it('1, 2, 3. Resolves direct Profile URL, browser refresh URL, and all portal module routes', () => {
    const valid = ['overview', 'room', 'fees', 'complaints', 'notices', 'profile'];

    // Dev slug deep-links
    expect(
      resolveStudentModuleFromPath(
        '/hostel/sohail-student-residency/student/profile',
        '/hostel/sohail-student-residency/student',
        valid
      )
    ).toBe('profile');
    expect(
      resolveStudentModuleFromPath(
        '/hostel/sohail-student-residency/student/room',
        '/hostel/sohail-student-residency/student',
        valid
      )
    ).toBe('room');
    expect(
      resolveStudentModuleFromPath(
        '/hostel/sohail-student-residency/student/fees',
        '/hostel/sohail-student-residency/student',
        valid
      )
    ).toBe('fees');
    expect(
      resolveStudentModuleFromPath(
        '/hostel/sohail-student-residency/student/complaints',
        '/hostel/sohail-student-residency/student',
        valid
      )
    ).toBe('complaints');
    expect(
      resolveStudentModuleFromPath(
        '/hostel/sohail-student-residency/student/notices',
        '/hostel/sohail-student-residency/student',
        valid
      )
    ).toBe('notices');
    expect(
      resolveStudentModuleFromPath(
        '/hostel/sohail-student-residency/student',
        '/hostel/sohail-student-residency/student',
        valid
      )
    ).toBe('overview');

    // Custom domain deep-link
    expect(
      resolveStudentModuleFromPath('/student/profile', '/student', valid)
    ).toBe('profile');
    // Unknown suffix falls back to overview
    expect(
      resolveStudentModuleFromPath('/student/unknown-tab', '/student', valid)
    ).toBe('overview');
  });

  it('4 & 5. Session endpoint reflects updated name for PortalShell header, and failed updates leave session name unchanged', async () => {
    const fx = await createStage15BackendHarness();

    const loginRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: HOSTEL_A.hostname, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'STU-100001',
          password: fx.password,
        }),
      },
      TEST_ENV
    );
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as {
      csrfToken: string;
      user: { fullName: string };
    };
    expect(loginBody.user.fullName).toBe('Aarav Sharma');
    const cookie = extractSessionCookie(loginRes.headers.get('set-cookie'));

    // Direct PATCH /student/profile is forbidden (403) and leaves session.user.fullName unchanged
    const blockedUpdate = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/profile',
      {
        method: 'PATCH',
        headers: {
          Host: HOSTEL_A.hostname,
          Cookie: cookie,
          'X-CSRF-Token': loginBody.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fullName: 'Aarav R. Sharma' }),
      },
      TEST_ENV
    );
    expect(blockedUpdate.status).toBe(403);

    const sessionAfterBlocked = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/auth/session',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(sessionAfterBlocked.status).toBe(200);
    const sessionJson = (await sessionAfterBlocked.json()) as {
      user: { fullName: string };
    };
    expect(sessionJson.user.fullName).toBe('Aarav Sharma');
  });

  it('Stage 17F.3: Personal Profile UI is read-only without edit, save, or cancel controls', async () => {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const portalSource = await fs.readFile(
      path.resolve(__dirname, '../../src/features/student/student-portal-page.tsx'),
      'utf8'
    );
    const apiSource = await fs.readFile(
      path.resolve(__dirname, '../../src/lib/admissions-api.ts'),
      'utf8'
    );

    expect(portalSource).toContain('Personal Profile');
    expect(portalSource).toContain('{profile.fullName}');
    expect(portalSource).toContain('Student Code');
    expect(portalSource).toContain('Accommodation Summary');
    expect(portalSource).not.toContain('Edit Profile');
    expect(portalSource).not.toContain('student-profile-fullname');
    expect(portalSource).not.toContain('updateProfileName');
    expect(apiSource).not.toContain('updateProfileName');
  });

  it('6, 7, 8. Sanitizes Content-Disposition filenames (ordinary, malicious, Unicode), enforces ownership & cross-tenant isolation', async () => {
    // Pure helper unit assertions
    expect(buildSafeContentDisposition('inline', 'id_proof.pdf')).toBe(
      'inline; filename="id_proof.pdf"'
    );
    const maliciousHeader = buildSafeContentDisposition(
      'inline',
      'bad"\r\nX-Injected: evil;file\\name.pdf'
    );
    expect(maliciousHeader).not.toMatch(/[\r\n]/);
    expect(maliciousHeader).toBe(
      'inline; filename="bad_X-Injected: evil_file_name.pdf"'
    );
    const unicodeHeader = buildSafeContentDisposition(
      'inline',
      'प्रवेश_पत्र.pdf'
    );
    expect(unicodeHeader).toContain('filename="');
    expect(unicodeHeader).toContain("filename*=UTF-8''");
    expect(unicodeHeader).toContain(encodeURIComponent('प्रवेश_पत्र.pdf'));

    // HTTP endpoint assertions
    const fx = await createStage15BackendHarness();
    const loginRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: HOSTEL_A.hostname, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'STU-100001',
          password: fx.password,
        }),
      },
      TEST_ENV
    );
    const cookie = extractSessionCookie(loginRes.headers.get('set-cookie'));

    const malRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/documents/doc-malicious',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(malRes.status).toBe(200);
    expect(malRes.headers.get('x-injected')).toBeNull();
    expect(malRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(malRes.headers.get('cache-control')).toBe('private, no-store');

    const uniRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/documents/doc-unicode',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(uniRes.status).toBe(200);
    expect(uniRes.headers.get('content-disposition')).toContain(
      "filename*=UTF-8''"
    );

    // Ownership restriction
    const otherRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/documents/doc-other-student',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(otherRes.status).toBe(404);

    // Cross-tenant restriction
    const crossTenantRes = await fx.workerApp.request(
      'https://www.hostelb.in/api/tenant/student/documents/doc-ordinary',
      {
        method: 'GET',
        headers: { Host: HOSTEL_B.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(crossTenantRes.status).toBe(401);
  });
});
