import { afterEach, describe, expect, it, vi } from 'vitest';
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
import {
  SESSION_ABSOLUTE_MAX_SECONDS,
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_TOUCH_INTERVAL_SECONDS,
} from '@worker/security/session';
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
        createdAt: Date;
        lastSeenAt: Date;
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
        const createdAt = new Date();
        sessions.set(input.tokenHash, {
          sessionId,
          userId: input.hostelUserId,
          role: input.role,
          csrfTokenHash: input.csrfTokenHash,
          boundDomain: input.boundDomain,
          createdAt,
          lastSeenAt: createdAt,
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
          createdAt: s.createdAt,
          lastSeenAt: s.lastSeenAt,
          expiresAt: s.expiresAt,
          studentProfileId: student?.studentProfileId ?? null,
          studentCode: student?.studentCode ?? null,
          residencyStatus: student?.residencyStatus ?? null,
        };
      },
      async touchSession(sessionId, now, expiresAt) {
        for (const s of sessions.values()) {
          if (s.sessionId === sessionId) {
            s.lastSeenAt = now;
            if (expiresAt) {
              s.expiresAt = expiresAt;
            }
          }
        }
      },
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

describe('Stage 17F.2 — Student & Tenant Session Persistence Policy', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function extractMaxAge(setCookieHeader: string | null): number | null {
    if (!setCookieHeader) return null;
    const match = /Max-Age=(\d+)/i.exec(setCookieHeader);
    return match ? Number(match[1]) : null;
  }

  it('persists student sessions past 5 minutes, renews 7-day idle window on activity, caps at 30 days, and enforces logout/isolation', async () => {
    vi.useFakeTimers();
    const t0 = new Date('2026-12-01T09:00:00.000Z');
    vi.setSystemTime(t0);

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
          studentCode: 'STC-969231',
          residencyStatus: 'ACTIVE',
        },
      ],
      bAdmins: [],
      bStudents: [],
    });

    // 1. Login issues 7-day cookie (Max-Age=604800) with HttpOnly, SameSite=Lax, Path=/api/tenant.
    const loginRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'STC-969231',
          password: 'StudentSecret!123',
        }),
      },
      TEST_ENV
    );
    expect(loginRes.status).toBe(200);
    const loginSetCookie = loginRes.headers.get('set-cookie') ?? '';
    expect(loginSetCookie).toContain('HttpOnly');
    expect(loginSetCookie).toContain('SameSite=Lax');
    expect(loginSetCookie).toContain('Path=/api/tenant');
    expect(extractMaxAge(loginSetCookie)).toBe(SESSION_IDLE_TIMEOUT_SECONDS);

    const loginBody = (await loginRes.json()) as {
      csrfToken: string;
      expiresAt: string;
    };
    expect(new Date(loginBody.expiresAt).getTime()).toBe(
      t0.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000
    );
    const cookie = loginSetCookie.split(';')[0]!;

    // 2. Remains authenticated after 5 minutes and 1 hour; cookie Max-Age is refreshed on touch.
    vi.setSystemTime(
      new Date(t0.getTime() + (SESSION_TOUCH_INTERVAL_SECONDS + 15) * 1000)
    );
    const after5m = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie } },
      TEST_ENV
    );
    expect(after5m.status).toBe(200);
    expect(extractMaxAge(after5m.headers.get('set-cookie'))).toBe(
      SESSION_IDLE_TIMEOUT_SECONDS
    );

    vi.setSystemTime(new Date(t0.getTime() + 60 * 60 * 1000));
    const after1h = await app.request(
      'http://www.hostela.com/api/tenant/student/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie } },
      TEST_ENV
    );
    expect(after1h.status).toBe(200);
    expect(extractMaxAge(after1h.headers.get('set-cookie'))).toBe(
      SESSION_IDLE_TIMEOUT_SECONDS
    );

    // 3. Role & tenant isolation remain intact.
    const studentAsAdmin = await app.request(
      'http://www.hostela.com/api/tenant/admin/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie } },
      TEST_ENV
    );
    expect(studentAsAdmin.status).toBe(403);

    const crossTenant = await app.request(
      'http://www.hostelb.in/api/tenant/student/session',
      { headers: { Host: 'www.hostelb.in', Cookie: cookie } },
      TEST_ENV
    );
    expect(crossTenant.status).toBe(401);

    // 4. Sliding renewal across days 4, 10, 16, 22, 27 without exceeding 30-day absolute cap.
    for (const day of [4, 10, 16, 22]) {
      vi.setSystemTime(new Date(t0.getTime() + day * 24 * 60 * 60 * 1000));
      const res = await app.request(
        'http://www.hostela.com/api/tenant/auth/session',
        { headers: { Host: 'www.hostela.com', Cookie: cookie } },
        TEST_ENV
      );
      expect(res.status).toBe(200);
      expect(extractMaxAge(res.headers.get('set-cookie'))).toBe(
        SESSION_IDLE_TIMEOUT_SECONDS
      );
    }

    // On day 27, only 3 days remain until 30-day absolute cap.
    const day27 = new Date(t0.getTime() + 27 * 24 * 60 * 60 * 1000);
    vi.setSystemTime(day27);
    const onDay27 = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie } },
      TEST_ENV
    );
    expect(onDay27.status).toBe(200);
    const expectedRemainingSeconds = 3 * 24 * 60 * 60;
    expect(extractMaxAge(onDay27.headers.get('set-cookie'))).toBe(
      expectedRemainingSeconds
    );
    const day27Body = (await onDay27.json()) as { expiresAt: string };
    expect(new Date(day27Body.expiresAt).getTime()).toBe(
      t0.getTime() + SESSION_ABSOLUTE_MAX_SECONDS * 1000
    );

    // 5. At 30 days + 1 second, absolute maximum lifetime is reached and rejected.
    vi.setSystemTime(
      new Date(t0.getTime() + (SESSION_ABSOLUTE_MAX_SECONDS + 1) * 1000)
    );
    const afterAbsoluteMax = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie } },
      TEST_ENV
    );
    expect(afterAbsoluteMax.status).toBe(401);
  });

  it('revokes session on >7 days inactivity and on explicit logout without allowing revival', async () => {
    vi.useFakeTimers();
    const t0 = new Date('2026-12-01T09:00:00.000Z');
    vi.setSystemTime(t0);

    const studentPassHash = await hashPassword('StudentSecret!123');
    const app = createTenantTestHarness({
      aAdmins: [],
      aStudents: [
        {
          id: 'stu-a-1',
          email: 'resident@hostela.com',
          fullName: 'Student Alpha',
          role: 'STUDENT',
          passwordHash: studentPassHash,
          status: 'ACTIVE',
          studentProfileId: 'prof-a-1',
          studentCode: 'STC-969231',
          residencyStatus: 'ACTIVE',
        },
      ],
      bAdmins: [],
      bStudents: [],
    });

    const loginRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'STC-969231',
          password: 'StudentSecret!123',
        }),
      },
      TEST_ENV
    );
    const cookie1 = loginRes.headers.get('set-cookie')!.split(';')[0]!;

    // >7 days idle expires and remains rejected.
    vi.setSystemTime(
      new Date(t0.getTime() + (SESSION_IDLE_TIMEOUT_SECONDS + 60) * 1000)
    );
    const expiredRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie1 } },
      TEST_ENV
    );
    expect(expiredRes.status).toBe(401);

    vi.setSystemTime(
      new Date(t0.getTime() + (SESSION_IDLE_TIMEOUT_SECONDS + 120) * 1000)
    );
    const stillExpiredRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie1 } },
      TEST_ENV
    );
    expect(stillExpiredRes.status).toBe(401);

    vi.setSystemTime(new Date(t0.getTime() + 60 * 1000));

    // Fresh login + explicit logout revokes session and clears cookie.
    const login2 = await app.request(
      'http://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'STC-969231',
          password: 'StudentSecret!123',
        }),
      },
      TEST_ENV
    );
    const cookie2 = login2.headers.get('set-cookie')!.split(';')[0]!;
    const body2 = (await login2.json()) as { csrfToken: string };

    const logoutRes = await app.request(
      'http://www.hostela.com/api/tenant/auth/logout',
      {
        method: 'POST',
        headers: {
          Host: 'www.hostela.com',
          Cookie: cookie2,
          'X-CSRF-Token': body2.csrfToken,
        },
      },
      TEST_ENV
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');

    const afterLogout = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie2 } },
      TEST_ENV
    );
    expect(afterLogout.status).toBe(401);

    // Revoked session cannot be revived even if clock is earlier than original expiry.
    vi.setSystemTime(t0);
    const reviveAfterLogout = await app.request(
      'http://www.hostela.com/api/tenant/auth/session',
      { headers: { Host: 'www.hostela.com', Cookie: cookie2 } },
      TEST_ENV
    );
    expect(reviveAfterLogout.status).toBe(401);
  });
});
