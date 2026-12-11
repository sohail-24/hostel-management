import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { TenantAdmissionsServiceRunner } from '@worker/modules/routes/tenant-admissions';
import type { TenantAuthServiceRunner } from '@worker/middleware/auth-session';
import type {
  AdmissionsStore,
  ApplicationDocumentRecord,
  ApplicationHistoryRecord,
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
import { UnconfiguredSecretProvider } from '@worker/modules/secrets';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';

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

async function createStage14Harness() {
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
    {
      userId: 'usr-s2',
      studentId: 'stu-s2',
      studentCode: 'STU-100002',
      email: 'student2@example.com',
      fullName: 'Rohan Verma',
      phone: '9876543211',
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
    {
      id: 'app-s2',
      applicationRef: 'APP-202612-002',
      qrTokenId: null,
      sourceType: 'QR',
      campaignNameSnapshot: null,
      status: 'APPROVED',
      fullName: 'Rohan Verma',
      dateOfBirth: '2003-08-20',
      gender: 'MALE',
      mobile: '9876543211',
      email: 'student2@example.com',
      residentialAddress: '45 Jubilee Hills, Hyderabad',
      identityDocType: 'AADHAAR',
      identityDocNumberMasked: 'XXXX-8888',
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
      linkedStudentId: 'stu-s2',
      deletedAt: null,
      deletedByUserId: null,
      deletionReason: null,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const history: ApplicationHistoryRecord[] = [
    {
      id: 'hist-1',
      applicationId: 'app-s1',
      versionNumber: 1,
      eventType: 'SUBMITTED',
      actorType: 'APPLICANT',
      actorUserId: null,
      previousValuesJson: null,
      newValuesJson: { fullName: 'Aarav Sharma' },
      notes: 'Submitted via QR',
      createdAt: now,
    },
  ];

  const samplePdfBytes = Buffer.from('%PDF-1.4 sample').toString('base64');
  const documents: ApplicationDocumentRecord[] = [
    {
      id: 'doc-s1',
      applicationId: 'app-s1',
      docKind: 'IDENTITY_DOCUMENT',
      fileName: 'aarav-id.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 15,
      storageBackend: 'PRIVATE_DB',
      objectKey: 'private/secret/r2-key/aarav-id.pdf',
      privateBlobBase64: samplePdfBytes,
      sha256Hex: 'abc',
      retentionUntil: null,
      createdAt: now,
    },
    {
      id: 'doc-s2',
      applicationId: 'app-s2',
      docKind: 'IDENTITY_DOCUMENT',
      fileName: 'rohan-id.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 15,
      storageBackend: 'PRIVATE_DB',
      objectKey: 'private/secret/r2-key/rohan-id.pdf',
      privateBlobBase64: samplePdfBytes,
      sha256Hex: 'def',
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

  const beds: BedRecord[] = [
    {
      id: 'bed-101-1',
      roomId: 'room-101',
      bedCode: '101-B1',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-s1',
    },
    {
      id: 'bed-101-2',
      roomId: 'room-101',
      bedCode: '101-B2',
      status: 'OCCUPIED',
      assignedStudentId: 'stu-s2',
    },
  ];

  const billingStore: HostelBillingStore = {
    ...({} as HostelBillingStore),
    async listBuildings(): Promise<BuildingRecord[]> {
      return [];
    },
    async listRooms(): Promise<RoomRecord[]> {
      return [];
    },
    async listBeds() {
      return [...beds];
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
      const app = applications.find((a) => a.linkedStudentId === u.studentId);
      return app?.id ?? null;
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
      const u = users.find((x) => x.userId === userId);
      if (!u) {
        return {
          hostel: null,
          profile: null,
          accommodation: null,
          notices: [],
          activeFeePlan: null,
          invoices: [],
          payments: [],
          admission: null,
          documents: [],
        };
      }
      const app = applications.find((a) => a.linkedStudentId === u.studentId);
      const docList = app
        ? documents
            .filter((d) => d.applicationId === app.id)
            .map((d) => ({
              id: d.id,
              documentType: d.docKind,
              fileName: d.fileName,
              mimeType: d.mimeType,
              sizeBytes: d.fileSizeBytes,
              createdAt: d.createdAt.toISOString(),
            }))
        : [];
      return {
        hostel: {
          hostelName: HOSTEL_A.displayName,
          tagline: null,
          contactEmail: 'admin@hostela.com',
          contactPhone: null,
          city: 'Hyderabad',
          state: 'Telangana',
          currency: 'INR',
        },
        profile: {
          studentId: u.studentId,
          userId: u.userId,
          studentCode: u.studentCode,
          fullName: u.fullName,
          email: u.email,
          phone: u.phone,
          dateOfBirth: app?.dateOfBirth ?? null,
          gender: app?.gender ?? null,
          residentialAddress: app?.residentialAddress ?? null,
          residencyStatus: u.residencyStatus,
          accountStatus: u.status,
          checkInDate: '2026-12-01',
          applicationStatus: app?.status ?? null,
          applicationRef: app?.applicationRef ?? null,
        },
        accommodation: {
          buildingName: 'KTK Building',
          buildingCode: 'KTK',
          floorLabel: 'Floor 1',
          roomNumber: '101',
          roomType: 'DOUBLE',
          occupancyPolicy: 'SINGLE_GENDER',
          bedCode: u.studentId === 'stu-s1' ? '101-B1' : '101-B2',
          effectiveFrom: '2026-12-01',
        },
        notices: [],
        activeFeePlan: null,
        invoices: [],
        payments: [],
        admission: app
          ? {
              applicationRef: app.applicationRef,
              fullName: app.fullName,
              dateOfBirth: app.dateOfBirth,
              gender: app.gender,
              mobile: app.mobile,
              email: app.email,
              residentialAddress: app.residentialAddress,
              campaignNameSnapshot: app.campaignNameSnapshot,
              submittedAt: app.submittedAt.toISOString(),
              status: app.status,
            }
          : null,
        documents: docList,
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

  return { workerApp, password, users, applications, history };
}

describe('Stage 14 — Student Profile Page & Personal Details Management', () => {
  it('retrieves own profile, updates name while preserving original admission & history, rejects invalid names, and enforces document/tenant authorization', async () => {
    const fx = await createStage14Harness();

    // 1. Login as Student 1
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
    const loginJson = (await loginRes.json()) as { csrfToken: string };
    const cookie = extractSessionCookie(loginRes.headers.get('set-cookie'));

    // 2. Retrieve own profile + admission + documents (no R2 keys or password hashes exposed)
    const portalRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/portal',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(portalRes.status).toBe(200);
    const portalText = await portalRes.text();
    expect(portalText).not.toContain('private/secret/r2-key');
    expect(portalText).not.toContain('passwordHash');
    const portalJson = JSON.parse(portalText) as {
      profile: { fullName: string; studentCode: string };
      admission: { fullName: string; applicationRef: string; campaignNameSnapshot: string | null };
      documents: Array<{ id: string; fileName: string }>;
      accommodation: { buildingName: string; roomNumber: string; bedCode: string };
    };
    expect(portalJson.profile.fullName).toBe('Aarav Sharma');
    expect(portalJson.admission.fullName).toBe('Aarav Sharma');
    expect(portalJson.admission.campaignNameSnapshot).toBe('December Intake 2026');
    expect(portalJson.documents.map((d) => d.id)).toEqual(['doc-s1']);
    expect(portalJson.accommodation.bedCode).toBe('101-B1');

    // 3. Reject invalid names (< 2 chars / empty)
    const invalidRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/profile',
      {
        method: 'PATCH',
        headers: {
          Host: HOSTEL_A.hostname,
          Cookie: cookie,
          'X-CSRF-Token': loginJson.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fullName: '  A  ' }),
      },
      TEST_ENV
    );
    expect(invalidRes.status).toBe(400);

    // 4 & 5. Update own name (attempting to pass another userId/studentId is ignored; original admission & history stay intact)
    const updateRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/profile',
      {
        method: 'PATCH',
        headers: {
          Host: HOSTEL_A.hostname,
          Cookie: cookie,
          'X-CSRF-Token': loginJson.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Aarav K. Sharma',
          userId: 'usr-s2',
          studentId: 'stu-s2',
        }),
      },
      TEST_ENV
    );
    expect(updateRes.status).toBe(200);
    expect(await updateRes.json()).toEqual({ fullName: 'Aarav K. Sharma' });

    // Student 2's profile untouched; Student 1's original admission & history untouched
    expect(fx.users[0]!.fullName).toBe('Aarav K. Sharma');
    expect(fx.users[1]!.fullName).toBe('Rohan Verma');
    expect(fx.applications[0]!.fullName).toBe('Aarav Sharma');
    expect(fx.history).toHaveLength(1);
    expect(fx.history[0]!.newValuesJson).toEqual({ fullName: 'Aarav Sharma' });

    // 6. Tenant isolation: Hostel A session cannot access Hostel B student portal or profile
    const crossTenantRes = await fx.workerApp.request(
      'https://www.hostelb.in/api/tenant/student/portal',
      {
        method: 'GET',
        headers: { Host: HOSTEL_B.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(crossTenantRes.status).toBe(401);

    // 7. Authorized document access: own document succeeds (200), another student's document returns 404
    const ownDocRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/documents/doc-s1',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(ownDocRes.status).toBe(200);
    expect(ownDocRes.headers.get('content-type')).toBe('application/pdf');

    const otherDocRes = await fx.workerApp.request(
      'https://www.hostela.com/api/tenant/student/documents/doc-s2',
      {
        method: 'GET',
        headers: { Host: HOSTEL_A.hostname, Cookie: cookie },
      },
      TEST_ENV
    );
    expect(otherDocRes.status).toBe(404);
  });
});
