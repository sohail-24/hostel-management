import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { TenantAuthServiceRunner } from '@worker/middleware/auth-session';
import type {
  HostelAdminUserRecord,
  HostelStudentAccountRecord,
  TenantAuthRepository,
} from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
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
  hostelSlug: 'hostel-a',
  displayName: 'Hostel Alpha',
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

const SUSPENDED_HOSTEL: DomainResolutionRecord = {
  ...HOSTEL_A,
  hostname: 'www.suspended.com',
  hostelId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  hostelStatus: 'SUSPENDED',
};

const NO_DB_HOSTEL: DomainResolutionRecord = {
  ...HOSTEL_A,
  hostname: 'www.nodb.com',
  hostelId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  databaseConfiguration: null,
};

function createTenantTestHarness(usersByHostel: {
  aAdmins: HostelAdminUserRecord[];
  aStudents: HostelStudentAccountRecord[];
  bAdmins: HostelAdminUserRecord[];
  bStudents: HostelStudentAccountRecord[];
}) {
  const registry: DomainRegistryRepository = {
    async findByHostname(hostname) {
      return (
        [HOSTEL_A, HOSTEL_B, SUSPENDED_HOSTEL, NO_DB_HOSTEL].find(
          (item) => item.hostname === hostname
        ) ?? null
      );
    },
  };

  const sessionStores = new Map<
    string,
    Map<
      string,
      {
        sessionId: string;
        userId: string;
        role: 'HOSTEL_ADMIN' | 'STUDENT';
        csrfTokenHash: string;
        boundDomain: string;
        expiresAt: Date;
        revokedAt: Date | null;
      }
    >
  >([
    [HOSTEL_A.hostelId, new Map()],
    [HOSTEL_B.hostelId, new Map()],
  ]);

  const makeRepo = (hostelId: string): TenantAuthRepository => {
    const isA = hostelId === HOSTEL_A.hostelId;
    const admins = isA ? usersByHostel.aAdmins : usersByHostel.bAdmins;
    const students = isA ? usersByHostel.aStudents : usersByHostel.bStudents;
    const sessions = sessionStores.get(hostelId)!;

    return {
      async findAdminByEmail(email) {
        return (
          admins.find((u) => u.email === email) ??
          students.find((u) => u.email === email) ??
          null
        );
      },
      async findStudentByIdentifier(email, rawCode) {
        return (
          students.find(
            (u) => u.email === email || u.studentCode === rawCode
          ) ??
          admins.find((u) => u.email === email) ??
          null
        ) as HostelStudentAccountRecord | null;
      },
      async updatePasswordHash() {},
      async updateLastLogin() {},
      async createSession(input) {
        const sessionId = `ts-${sessions.size + 1}`;
        sessions.set(input.tokenHash, {
          sessionId,
          userId: input.hostelUserId,
          role: input.role,
          csrfTokenHash: input.csrfTokenHash,
          boundDomain: input.boundDomain,
          expiresAt: input.expiresAt,
          revokedAt: null,
        });
        return { id: sessionId };
      },
      async findActiveSessionByTokenHash(tokenHash, now) {
        const s = sessions.get(tokenHash);
        if (!s || s.revokedAt || s.expiresAt <= now) return null;

        const student = students.find((u) => u.id === s.userId);
        const admin = admins.find((u) => u.id === s.userId);
        const user = student ?? admin;
        if (!user) return null;

        return {
          sessionId: s.sessionId,
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          userStatus: user.status,
          boundDomain: s.boundDomain,
          csrfTokenHash: s.csrfTokenHash,
          lastSeenAt: now,
          expiresAt: s.expiresAt,
          studentProfileId: student?.studentProfileId ?? null,
          studentCode: student?.studentCode ?? null,
          residencyStatus: student?.residencyStatus ?? null,
        };
      },
      async touchSession() {},
      async revokeSession(sessionId, now) {
        for (const s of sessions.values()) {
          if (s.sessionId === sessionId) s.revokedAt = now;
        }
      },
      async revokeAllUserSessions() {},
    };
  };

  const runner: TenantAuthServiceRunner = async (c, fn) => {
    const tenant = c.get('tenantContext')!;
    return fn(new TenantAuthService(makeRepo(tenant.tenantId)));
  };

  return createApp({
    secretProvider: new UnconfiguredSecretProvider(),
    domainRegistryProvider: async () => registry,
    tenantAuthServiceRunner: runner,
  });
}

describe('Hostel Admin & Student Tenant Authentication', () => {
  it('enforces Hostel Admin authentication, role isolation, domain checks, and cross-tenant boundaries', async () => {
    const adminPassHash = await hashPassword('WardenSecret!123');
    const studentPassHash = await hashPassword('StudentSecret!123');

    const app = createTenantTestHarness({
      aAdmins: [
        {
          id: 'adm-a-1',
          email: 'warden@hostela.com',
          fullName: 'Warden Alpha',
          role: 'HOSTEL_ADMIN',
          passwordHash: adminPassHash,
          status: 'ACTIVE',
        },
      ],
      aStudents: [
        {
          id: 'stu-a-1',
          email: 'resident@hostela.com',
          fullName: 'Student Alpha',
          role: 'STUDENT',
          passwordHash: studentPassHash,
          status: 'ACTIVE',
          studentProfileId: 'prof-a-1',
          studentCode: 'HA-101',
          residencyStatus: 'ACTIVE',
        },
      ],
      bAdmins: [],
      bStudents: [],
    });

    // Valid Hostel A admin login succeeds.
    const validRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'warden@hostela.com',
          password: 'WardenSecret!123',
        }),
      },
      TEST_ENV
    );
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as {
      authenticated: boolean;
      csrfToken: string;
      user: { role: string };
    };
    expect(validBody.authenticated).toBe(true);
    expect(validBody.user.role).toBe('HOSTEL_ADMIN');

    // Invalid/arbitrary credentials reject.
    const badPass = await app.request(
      'http://www.hostela.com/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'warden@hostela.com',
          password: 'WrongPassword',
        }),
      },
      TEST_ENV
    );
    expect(badPass.status).toBe(401);

    // Student cannot log into Hostel Admin endpoint.
    const studentAsAdmin = await app.request(
      'http://www.hostela.com/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'resident@hostela.com',
          password: 'StudentSecret!123',
        }),
      },
      TEST_ENV
    );
    expect(studentAsAdmin.status).toBe(401);

    // Cross-tenant attempt: Hostel A admin credentials on Hostel B reject.
    const crossTenant = await app.request(
      'http://www.hostelb.in/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostelb.in', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'warden@hostela.com',
          password: 'WardenSecret!123',
        }),
      },
      TEST_ENV
    );
    expect(crossTenant.status).toBe(401);

    // Unknown domain, suspended hostel, missing DB config reject cleanly.
    expect(
      (
        await app.request(
          'http://www.unknown.com/api/tenant/auth/admin/login',
          {
            method: 'POST',
            headers: {
              Host: 'www.unknown.com',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ email: 'a@b.com', password: '123' }),
          },
          TEST_ENV
        )
      ).status
    ).toBe(404);

    expect(
      (
        await app.request(
          'http://www.suspended.com/api/tenant/auth/admin/login',
          {
            method: 'POST',
            headers: {
              Host: 'www.suspended.com',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ email: 'a@b.com', password: '123' }),
          },
          TEST_ENV
        )
      ).status
    ).toBe(403);

    expect(
      (
        await app.request(
          'http://www.nodb.com/api/tenant/auth/admin/login',
          {
            method: 'POST',
            headers: { Host: 'www.nodb.com', 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'a@b.com', password: '123' }),
          },
          TEST_ENV
        )
      ).status
    ).toBe(503);
  });

  it('enforces Student authentication, profile invariants, active status, and logout revocation', async () => {
    const studentHash = await hashPassword('StudentPass!123');
    const adminHash = await hashPassword('WardenPass!123');

    const app = createTenantTestHarness({
      aAdmins: [
        {
          id: 'adm-a-1',
          email: 'warden@hostela.com',
          fullName: 'Warden Alpha',
          role: 'HOSTEL_ADMIN',
          passwordHash: adminHash,
          status: 'ACTIVE',
        },
      ],
      aStudents: [
        {
          id: 'stu-active',
          email: 'active@hostela.com',
          fullName: 'Active Student',
          role: 'STUDENT',
          passwordHash: studentHash,
          status: 'ACTIVE',
          studentProfileId: 'prof-1',
          studentCode: 'HA-2026-001',
          residencyStatus: 'ACTIVE',
        },
        {
          id: 'stu-inactive',
          email: 'inactive@hostela.com',
          fullName: 'Inactive Student',
          role: 'STUDENT',
          passwordHash: studentHash,
          status: 'SUSPENDED',
          studentProfileId: 'prof-2',
          studentCode: 'HA-2026-002',
          residencyStatus: 'ACTIVE',
        },
        {
          id: 'stu-no-profile',
          email: 'noprofile@hostela.com',
          fullName: 'No Profile Student',
          role: 'STUDENT',
          passwordHash: studentHash,
          status: 'ACTIVE',
          studentProfileId: null,
          studentCode: null,
          residencyStatus: null,
        },
      ],
      bAdmins: [],
      bStudents: [],
    });

    // Valid student login by studentCode succeeds.
    const okLogin = await app.request(
      'http://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'HA-2026-001',
          password: 'StudentPass!123',
        }),
      },
      TEST_ENV
    );
    expect(okLogin.status).toBe(200);
    const cookie = okLogin.headers.get('set-cookie')!.split(';')[0]!;
    const body = (await okLogin.json()) as {
      csrfToken: string;
      user: { role: string; studentCode: string };
    };
    expect(body.user.role).toBe('STUDENT');
    expect(body.user.studentCode).toBe('HA-2026-001');

    // Inactive student, student missing profile, wrong role (admin), and cross-tenant reject.
    for (const identifier of [
      'HA-2026-002',
      'noprofile@hostela.com',
      'warden@hostela.com',
      'arbitrary-id',
    ]) {
      const bad = await app.request(
        'http://www.hostela.com/api/tenant/auth/student/login',
        {
          method: 'POST',
          headers: {
            Host: 'www.hostela.com',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ identifier, password: 'StudentPass!123' }),
        },
        TEST_ENV
      );
      expect(bad.status).toBe(401);
    }

    const crossTenantStudent = await app.request(
      'http://www.hostelb.in/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostelb.in', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'HA-2026-001',
          password: 'StudentPass!123',
        }),
      },
      TEST_ENV
    );
    expect(crossTenantStudent.status).toBe(401);

    // Missing tenant DB config rejects.
    const missingDb = await app.request(
      'http://www.nodb.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.nodb.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'HA-2026-001',
          password: 'StudentPass!123',
        }),
      },
      TEST_ENV
    );
    expect(missingDb.status).toBe(503);

    // Logout revokes student session.
    const logoutRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/logout',
      {
        method: 'POST',
        headers: {
          Host: 'www.hostela.com',
          Cookie: cookie,
          'X-CSRF-Token': body.csrfToken,
        },
      },
      TEST_ENV
    );
    expect(logoutRes.status).toBe(200);

    const checkSessionAfterLogout = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      {
        headers: {
          Host: 'www.hostela.com',
          Cookie: cookie,
        },
      },
      TEST_ENV
    );
    expect(checkSessionAfterLogout.status).toBe(401);
  });
});
