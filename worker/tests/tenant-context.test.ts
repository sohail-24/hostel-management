import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { PlatformAuthServiceProvider, TenantAuthServiceRunner } from '@worker/middleware/auth-session';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import { UnconfiguredSecretProvider } from '@worker/modules/secrets';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';

const TEST_ENV: WorkerEnv = {
  APP_ENV: 'test',
  PLATFORM_CONTROL_HOSTS: 'control.platform.test',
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
    id: 'daaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    neonProjectId: 'neon-project-a',
    neonBranchId: null,
    databaseName: 'hostel_a',
    secretReference: 'hostel/hostel-a/neon-url',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

const HOSTEL_B: DomainResolutionRecord = {
  domainId: '22222222-2222-4222-8222-222222222222',
  hostname: 'www.hostelb.in',
  domainStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  hostelId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  hostelSlug: 'hostel-b',
  displayName: 'Hostel Beta',
  hostelStatus: 'ACTIVE',
  r2StoragePrefix: 'hostel-b/',
  databaseConfiguration: {
    id: 'dbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    neonProjectId: 'neon-project-b',
    neonBranchId: null,
    databaseName: 'hostel_b',
    secretReference: 'hostel/hostel-b/neon-url',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

const SUSPENDED_C: DomainResolutionRecord = {
  ...HOSTEL_B,
  domainId: '33333333-3333-4333-8333-333333333333',
  hostname: 'www.hostelc.com',
  hostelId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  hostelSlug: 'hostel-c',
  displayName: 'Hostel Charlie',
  hostelStatus: 'SUSPENDED',
  r2StoragePrefix: 'hostel-c/',
};

function createTestAppWithAuth(
  adminPasswordHashA: string,
  adminPasswordHashB: string,
  superPasswordHash: string
) {
  const registry: DomainRegistryRepository = {
    async findByHostname(hostname: string) {
      return (
        [HOSTEL_A, HOSTEL_B, SUSPENDED_C].find(
          (item) => item.hostname === hostname
        ) ?? null
      );
    },
  };

  const platformSessions = new Map<
    string,
    {
      sessionId: string;
      userId: string;
      csrfTokenHash: string;
      issuedHost: string;
      expiresAt: Date;
      revokedAt: Date | null;
    }
  >();

  const platformRepo: PlatformAuthRepository = {
    async findSuperMaster() {
      return {
        id: 'sm-1',
        email: 'owner@platform.test',
        fullName: 'Super Master',
        role: 'SUPER_MASTER',
        passwordHash: superPasswordHash,
        status: 'ACTIVE',
      };
    },
    async findUserByEmail(email) {
      return email === 'owner@platform.test'
        ? {
            id: 'sm-1',
            email: 'owner@platform.test',
            fullName: 'Super Master',
            role: 'SUPER_MASTER',
            passwordHash: superPasswordHash,
            status: 'ACTIVE',
          }
        : null;
    },
    async createSuperMasterUser() {
      throw new Error('Unexpected');
    },
    async updatePasswordHash() {},
    async updateLastLogin() {},
    async createSession(input) {
      const sessionId = `ps-${platformSessions.size + 1}`;
      platformSessions.set(input.tokenHash, {
        sessionId,
        userId: input.platformUserId,
        csrfTokenHash: input.csrfTokenHash,
        issuedHost: input.issuedHost,
        expiresAt: input.expiresAt,
        revokedAt: null,
      });
      return { id: sessionId };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = platformSessions.get(tokenHash);
      if (!s || s.revokedAt || s.expiresAt <= now) return null;
      return {
        sessionId: s.sessionId,
        userId: s.userId,
        email: 'owner@platform.test',
        fullName: 'Super Master',
        role: 'SUPER_MASTER',
        userStatus: 'ACTIVE',
        csrfTokenHash: s.csrfTokenHash,
        issuedHost: s.issuedHost,
        lastSeenAt: now,
        expiresAt: s.expiresAt,
      };
    },
    async touchSession() {},
    async revokeSession(sessionId, now) {
      for (const s of platformSessions.values()) {
        if (s.sessionId === sessionId) s.revokedAt = now;
      }
    },
    async revokeAllUserSessions() {},
    async recordAuditEvent() {},
  };

  const tenantSessionsByHostel = new Map<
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

  const makeTenantRepo = (hostelId: string): TenantAuthRepository => {
    const sessions = tenantSessionsByHostel.get(hostelId)!;
    const isA = hostelId === HOSTEL_A.hostelId;
    const adminEmail = isA ? 'admin@hostela.com' : 'admin@hostelb.in';
    const adminHash = isA ? adminPasswordHashA : adminPasswordHashB;

    return {
      async findAdminByEmail(email) {
        return email === adminEmail
          ? {
              id: isA ? 'adm-a' : 'adm-b',
              email: adminEmail,
              fullName: isA ? 'Admin A' : 'Admin B',
              role: 'HOSTEL_ADMIN',
              passwordHash: adminHash,
              status: 'ACTIVE',
            }
          : null;
      },
      async findStudentByIdentifier() {
        return null;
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
        return {
          sessionId: s.sessionId,
          userId: s.userId,
          email: adminEmail,
          fullName: isA ? 'Admin A' : 'Admin B',
          role: 'HOSTEL_ADMIN',
          userStatus: 'ACTIVE',
          boundDomain: s.boundDomain,
          csrfTokenHash: s.csrfTokenHash,
          lastSeenAt: now,
          expiresAt: s.expiresAt,
          studentProfileId: null,
          studentCode: null,
          residencyStatus: null,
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

  const platformAuthServiceProvider: PlatformAuthServiceProvider = async () =>
    new SuperMasterAuthService(platformRepo);

  const tenantAuthServiceRunner: TenantAuthServiceRunner = async (c, fn) => {
    const tenant = c.get('tenantContext')!;
    return fn(new TenantAuthService(makeTenantRepo(tenant.tenantId)));
  };

  return createApp({
    secretProvider: new UnconfiguredSecretProvider(),
    domainRegistryProvider: async () => registry,
    platformAuthServiceProvider,
    tenantAuthServiceRunner,
  });
}

describe('TenantContext & Plane Isolation Middleware', () => {
  it('resolves distinct hostels independently with valid sessions and ignores spoofing headers/query params', async () => {
    const hashA = await hashPassword('HostelAPass!123');
    const hashB = await hashPassword('HostelBPass!123');
    const hashSM = await hashPassword('SuperMaster!123');
    const app = createTestAppWithAuth(hashA, hashB, hashSM);

    const unauthA = await app.request(
      'http://www.hostela.com/api/tenant/context',
      { headers: { Host: 'www.hostela.com' } },
      TEST_ENV
    );
    expect(unauthA.status).toBe(401);

    const loginA = await app.request(
      'http://www.hostela.com/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'www.hostela.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@hostela.com',
          password: 'HostelAPass!123',
        }),
      },
      TEST_ENV
    );
    expect(loginA.status).toBe(200);
    const cookieA = loginA.headers.get('set-cookie')!.split(';')[0]!;

    const resA = await app.request(
      'http://www.hostela.com/api/tenant/context?tenantId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      {
        headers: {
          Host: 'www.hostela.com',
          Cookie: cookieA,
          'X-Forwarded-Host': 'www.hostelb.in',
          'X-Tenant-Id': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        },
      },
      TEST_ENV
    );

    expect(resA.status).toBe(200);
    const bodyA = (await resA.json()) as Record<string, unknown>;
    expect(bodyA.tenantId).toBe(HOSTEL_A.hostelId);
    expect(bodyA.canonicalDomain).toBe('www.hostela.com');
    expect(bodyA.neonProjectId).toBe('neon-project-a');
    expect(bodyA.secretReference).toBeUndefined();

    // Replay of Hostel A's cookie against Hostel B must fail with 401.
    const replayB = await app.request(
      'http://www.hostelb.in/api/tenant/context',
      {
        headers: {
          Host: 'www.hostelb.in',
          Cookie: cookieA,
        },
      },
      TEST_ENV
    );
    expect(replayB.status).toBe(401);
  });

  it('prevents tenant custom domains from accessing Super Master platform routes', async () => {
    const app = createTestAppWithAuth('x', 'y', 'z');

    const res = await app.request(
      'http://www.hostela.com/api/platform/status',
      { headers: { Host: 'www.hostela.com' } },
      TEST_ENV
    );

    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('PLANE_ISOLATION_VIOLATION');
  });

  it('allows authenticated platform control host on /api/platform/* and blocks it on /api/tenant/*', async () => {
    const hashSM = await hashPassword('SuperMaster!123');
    const app = createTestAppWithAuth('x', 'y', hashSM);

    const unauth = await app.request(
      'http://control.platform.test/api/platform/status',
      { headers: { Host: 'control.platform.test' } },
      TEST_ENV
    );
    expect(unauth.status).toBe(401);

    const loginSM = await app.request(
      'http://control.platform.test/api/platform/auth/login',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'owner@platform.test',
          password: 'SuperMaster!123',
        }),
      },
      TEST_ENV
    );
    expect(loginSM.status).toBe(200);
    const cookieSM = loginSM.headers.get('set-cookie')!.split(';')[0]!;

    const controlRes = await app.request(
      'http://control.platform.test/api/platform/status',
      {
        headers: {
          Host: 'control.platform.test',
          Cookie: cookieSM,
        },
      },
      TEST_ENV
    );
    expect(controlRes.status).toBe(200);
    const controlBody = (await controlRes.json()) as Record<string, unknown>;
    expect(controlBody.plane).toBe('CONTROL_PLANE');

    const tenantAttempt = await app.request(
      'http://control.platform.test/api/tenant/context',
      { headers: { Host: 'control.platform.test' } },
      TEST_ENV
    );
    expect(tenantAttempt.status).toBe(403);
  });

  it('blocks suspended hostels and unknown domains on tenant routes', async () => {
    const app = createTestAppWithAuth('x', 'y', 'z');

    const suspendedRes = await app.request(
      'http://www.hostelc.com/api/tenant/context',
      { headers: { Host: 'www.hostelc.com' } },
      TEST_ENV
    );
    expect(suspendedRes.status).toBe(403);

    const unknownRes = await app.request(
      'http://www.rogue.example/api/tenant/context',
      { headers: { Host: 'www.rogue.example' } },
      TEST_ENV
    );
    expect(unknownRes.status).toBe(404);
  });
});
