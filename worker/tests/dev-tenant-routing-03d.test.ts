import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import { DatabaseConnectionManager } from '@worker/database/connection-manager';
import type { HostelDatabase } from '@worker/database/hostel/client';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import { resolveSecretProvider } from '@worker/modules/secrets';
import { buildEnvelopeAad, encryptSecretEnvelope } from '@worker/modules/secrets/envelope-crypto';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';

function createEphemeralTestKek(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

interface MockHostelAccount {
  id: string;
  email: string;
  fullName: string;
  role: 'HOSTEL_ADMIN' | 'STUDENT';
  hash: string;
  mustResetPassword: boolean;
  studentProfileId: string | null;
  studentCode: string | null;
}

interface MockTenantSession {
  sessionId: string;
  userId: string;
  boundDomain: string;
  csrfTokenHash: string;
  expiresAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}

async function createStage03DHarness() {
  const kek = createEphemeralTestKek();
  const baseEnv: WorkerEnv = {
    APP_ENV: 'local',
    ENABLE_DEV_TENANT_PATH_ROUTING: 'true',
    PLATFORM_CONTROL_HOSTS: 'localhost,control.hostelmanagement.local',
    SECRET_PROVIDER_MODE: 'envelope',
    NEON_DRIVER_MODE: 'http',
    CONTROL_DATABASE_URL:
      'postgresql://ctrl_u:ctrl_p@ep-ctrl.ap-southeast-1.aws.neon.tech/control_db?sslmode=require',
    SECRET_MASTER_KEK_B64: kek,
    SECRET_KEY_VERSION: 'v1',
  };

  // Distinct isolated tenant records mirroring live Control DB states:
  // - hostel-a ('sohail-student-residency'): PENDING domain verification, ACTIVE compatible DB, Admin has mustResetPassword=true
  // - hostel-b: ACTIVE verified hostel
  // - suspended-hostel: SUSPENDED hostel
  // - disabled-db-hostel: ACTIVE hostel with DISABLED database configuration
  const registryBySlug = new Map<string, DomainResolutionRecord>([
    [
      'sohail-student-residency',
      {
        domainId: 'dom-a',
        hostname: 'hostel.sohaildevops.site',
        domainStatus: 'ACTIVE',
        verificationStatus: 'PENDING',
        hostelId: 'tenant-a-id',
        hostelSlug: 'sohail-student-residency',
        displayName: 'Sohail Student Residency',
        hostelStatus: 'PENDING',
        r2StoragePrefix: 'hostels/tenant-a-id/',
        databaseConfiguration: {
          id: 'db-cfg-a',
          neonProjectId: 'proj-a',
          neonBranchId: null,
          databaseName: 'neondb',
          secretReference: 'hostels/tenant-a-id/neon-database-url',
          encryptedEnvelope: null,
          keyVersion: 'v1',
          driverMode: 'NEON_HTTP',
          status: 'ACTIVE',
        },
      },
    ],
    [
      'hostel-b',
      {
        domainId: 'dom-b',
        hostname: 'beta.hostels.example',
        domainStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        hostelId: 'tenant-b-id',
        hostelSlug: 'hostel-b',
        displayName: 'Beta Hostel',
        hostelStatus: 'ACTIVE',
        r2StoragePrefix: 'hostels/tenant-b-id/',
        databaseConfiguration: {
          id: 'db-cfg-b',
          neonProjectId: 'proj-b',
          neonBranchId: null,
          databaseName: 'neondb',
          secretReference: 'hostels/tenant-b-id/neon-database-url',
          encryptedEnvelope: null,
          keyVersion: 'v1',
          driverMode: 'NEON_HTTP',
          status: 'ACTIVE',
        },
      },
    ],
    [
      'suspended-hostel',
      {
        domainId: 'dom-s',
        hostname: 'suspended.hostels.example',
        domainStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        hostelId: 'tenant-s-id',
        hostelSlug: 'suspended-hostel',
        displayName: 'Suspended Hostel',
        hostelStatus: 'SUSPENDED',
        r2StoragePrefix: 'hostels/tenant-s-id/',
        databaseConfiguration: {
          id: 'db-cfg-s',
          neonProjectId: 'proj-s',
          neonBranchId: null,
          databaseName: 'neondb',
          secretReference: 'hostels/tenant-s-id/neon-database-url',
          encryptedEnvelope: null,
          keyVersion: 'v1',
          driverMode: 'NEON_HTTP',
          status: 'ACTIVE',
        },
      },
    ],
    [
      'disabled-db-hostel',
      {
        domainId: 'dom-d',
        hostname: 'disabled.hostels.example',
        domainStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        hostelId: 'tenant-d-id',
        hostelSlug: 'disabled-db-hostel',
        displayName: 'Disabled DB Hostel',
        hostelStatus: 'ACTIVE',
        r2StoragePrefix: 'hostels/tenant-d-id/',
        databaseConfiguration: {
          id: 'db-cfg-d',
          neonProjectId: 'proj-d',
          neonBranchId: null,
          databaseName: 'neondb',
          secretReference: 'hostels/tenant-d-id/neon-database-url',
          encryptedEnvelope: null,
          keyVersion: 'v1',
          driverMode: 'NEON_HTTP',
          status: 'DISABLED',
        },
      },
    ],
    [
      'uninitialized-schema-hostel',
      {
        domainId: 'dom-u',
        hostname: 'uninitialized.hostels.example',
        domainStatus: 'ACTIVE',
        verificationStatus: 'PENDING',
        hostelId: 'tenant-u-id',
        hostelSlug: 'uninitialized-schema-hostel',
        displayName: 'Uninitialized Schema Hostel',
        hostelStatus: 'PENDING',
        r2StoragePrefix: 'hostels/tenant-u-id/',
        databaseHealthStatus: 'CONNECTED',
        databaseSchemaCompatibility: 'NOT_INITIALIZED',
        databaseConfiguration: {
          id: 'db-cfg-u',
          neonProjectId: 'proj-u',
          neonBranchId: null,
          databaseName: 'neondb',
          secretReference: 'hostels/tenant-u-id/neon-database-url',
          encryptedEnvelope: null,
          keyVersion: 'v1',
          driverMode: 'NEON_HTTP',
          status: 'ACTIVE',
        },
      },
    ],
    [
      'missing-config-hostel',
      {
        domainId: 'dom-m',
        hostname: 'missing.hostels.example',
        domainStatus: 'ACTIVE',
        verificationStatus: 'PENDING',
        hostelId: 'tenant-m-id',
        hostelSlug: 'missing-config-hostel',
        displayName: 'Missing Config Hostel',
        hostelStatus: 'PENDING',
        r2StoragePrefix: 'hostels/tenant-m-id/',
        databaseConfiguration: null,
      },
    ],
  ]);

  const domainRegistry: DomainRegistryRepository = {
    async findByHostname(hostname) {
      for (const rec of registryBySlug.values()) {
        if (rec.hostname === hostname) return rec;
      }
      return null;
    },
    async findBySlug(slug) {
      return registryBySlug.get(slug) ?? null;
    },
  };

  // Control Plane Super Master store (completely separate from all tenant stores)
  const smHash = await hashPassword('SuperMaster!2026');
  const smSessions = new Map<
    string,
    {
      id: string;
      userId: string;
      issuedHost: string;
      csrfTokenHash: string;
      expiresAt: Date;
      revokedAt: Date | null;
    }
  >();

  const platformRepo: PlatformAuthRepository = {
    async findSuperMaster() {
      return {
        id: 'sm-user-1',
        email: 'owner@platform.test',
        fullName: 'Platform Owner',
        role: 'SUPER_MASTER',
        passwordHash: smHash,
        status: 'ACTIVE',
      };
    },
    async findUserByEmail(email) {
      if (email !== 'owner@platform.test') return null;
      return {
        id: 'sm-user-1',
        email: 'owner@platform.test',
        fullName: 'Platform Owner',
        role: 'SUPER_MASTER',
        passwordHash: smHash,
        status: 'ACTIVE',
      };
    },
    async createSuperMasterUser() {
      throw new Error('Not expected');
    },
    async updatePasswordHash() {},
    async updateLastLogin() {},
    async createSession(input) {
      const id = `sm-sess-${smSessions.size + 1}`;
      smSessions.set(input.tokenHash, {
        id,
        userId: input.platformUserId,
        issuedHost: input.issuedHost,
        csrfTokenHash: input.csrfTokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
      });
      return { id };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = smSessions.get(tokenHash);
      if (!s || s.revokedAt || s.expiresAt <= now) return null;
      return {
        sessionId: s.id,
        userId: s.userId,
        email: 'owner@platform.test',
        fullName: 'Platform Owner',
        role: 'SUPER_MASTER',
        userStatus: 'ACTIVE',
        issuedHost: s.issuedHost,
        csrfTokenHash: s.csrfTokenHash,
        lastSeenAt: now,
        expiresAt: s.expiresAt,
      };
    },
    async touchSession() {},
    async revokeSession() {},
    async revokeAllUserSessions() {},
    async recordAuditEvent() {},
  };

  // Per-hostel isolated accounts & session stores
  const hostelDbStores = new Map<
    string,
    {
      accounts: MockHostelAccount[];
      sessions: Map<string, MockTenantSession>;
    }
  >([
    [
      'sohail-student-residency',
      {
        accounts: [
          {
            id: 'admin-a-1',
            email: 'sohailkhan88008@gmail.com',
            fullName: 'Sohail',
            role: 'HOSTEL_ADMIN',
            hash: await hashPassword('InitialTemp!2026'),
            mustResetPassword: true,
            studentProfileId: null,
            studentCode: null,
          },
          {
            id: 'student-a-1',
            email: 'student.a@ssr.test',
            fullName: 'Aarav Student',
            role: 'STUDENT',
            hash: await hashPassword('StudentPass!2026'),
            mustResetPassword: false,
            studentProfileId: 'profile-a-1',
            studentCode: 'SSR-001',
          },
        ],
        sessions: new Map(),
      },
    ],
    [
      'hostel-b',
      {
        accounts: [
          {
            id: 'admin-b-1',
            email: 'admin@beta.test',
            fullName: 'Beta Admin',
            role: 'HOSTEL_ADMIN',
            hash: await hashPassword('BetaAdmin!2026'),
            mustResetPassword: false,
            studentProfileId: null,
            studentCode: null,
          },
        ],
        sessions: new Map(),
      },
    ],
  ]);

  let currentClock = new Date('2026-11-30T12:00:00Z');

  const app = createApp({
    secretProvider: resolveSecretProvider(baseEnv),
    domainRegistryProvider: async () => domainRegistry,
    platformAuthServiceProvider: async () =>
      new SuperMasterAuthService(platformRepo),
    tenantAuthServiceRunner: async (c, fn) => {
      const ctx = c.get('tenantContext')!;
      const store = hostelDbStores.get(ctx.tenantSlug)!;

      const repo: TenantAuthRepository = {
        async findAdminByEmail(email) {
          const acc = store.accounts.find(
            (a) => a.role === 'HOSTEL_ADMIN' && a.email === email
          );
          if (!acc) return null;
          return {
            id: acc.id,
            email: acc.email,
            fullName: acc.fullName,
            role: acc.role,
            passwordHash: acc.hash,
            mustResetPassword: acc.mustResetPassword,
            status: 'ACTIVE',
          };
        },
        async findStudentByIdentifier(normalizedEmail, rawStudentCode) {
          const acc = store.accounts.find(
            (a) =>
              a.role === 'STUDENT' &&
              (a.email === normalizedEmail || a.studentCode === rawStudentCode)
          );
          if (!acc) return null;
          return {
            id: acc.id,
            email: acc.email,
            fullName: acc.fullName,
            role: 'STUDENT',
            passwordHash: acc.hash,
            mustResetPassword: acc.mustResetPassword,
            status: 'ACTIVE',
            studentProfileId: acc.studentProfileId,
            studentCode: acc.studentCode,
            residencyStatus: 'ACTIVE',
          };
        },
        async findPasswordHashByUserId(userId) {
          const acc = store.accounts.find((a) => a.id === userId);
          return acc ? { id: acc.id, passwordHash: acc.hash } : null;
        },
        async updatePasswordHash(userId, nextHash) {
          const acc = store.accounts.find((a) => a.id === userId);
          if (acc) acc.hash = nextHash;
        },
        async clearMustResetPassword(userId) {
          const acc = store.accounts.find((a) => a.id === userId);
          if (acc) acc.mustResetPassword = false;
        },
        async updateLastLogin() {},
        async createSession(input) {
          const id = `sess-${ctx.tenantSlug}-${store.sessions.size + 1}`;
          store.sessions.set(input.tokenHash, {
            sessionId: id,
            userId: input.hostelUserId,
            boundDomain: input.boundDomain,
            csrfTokenHash: input.csrfTokenHash,
            expiresAt: new Date(currentClock.getTime() + 12 * 3600 * 1000),
            lastSeenAt: currentClock,
            revokedAt: null,
          });
          return { id };
        },
        async findActiveSessionByTokenHash(tokenHash) {
          const s = store.sessions.get(tokenHash);
          if (!s || s.revokedAt || s.expiresAt <= currentClock) return null;
          const acc = store.accounts.find((a) => a.id === s.userId);
          if (!acc) return null;
          return {
            sessionId: s.sessionId,
            userId: acc.id,
            email: acc.email,
            fullName: acc.fullName,
            role: acc.role,
            userStatus: 'ACTIVE',
            mustResetPassword: acc.mustResetPassword,
            boundDomain: s.boundDomain,
            csrfTokenHash: s.csrfTokenHash,
            lastSeenAt: s.lastSeenAt,
            expiresAt: s.expiresAt,
            studentProfileId: acc.studentProfileId,
            studentCode: acc.studentCode,
            residencyStatus: acc.role === 'STUDENT' ? 'ACTIVE' : null,
          };
        },
        async touchSession(sessionId, now) {
          for (const s of store.sessions.values()) {
            if (s.sessionId === sessionId) s.lastSeenAt = now;
          }
        },
        async revokeSession(sessionId, now) {
          for (const s of store.sessions.values()) {
            if (s.sessionId === sessionId) s.revokedAt = now;
          }
        },
        async revokeAllUserSessions(userId, now) {
          for (const s of store.sessions.values()) {
            if (s.userId === userId) s.revokedAt = now;
          }
        },
      };

      const service = new TenantAuthService(repo);
      // Intercept verifySession default `now` cleanly using deterministic test clock
      const origVerify = service.verifySession.bind(service);
      service.verifySession = (input) =>
        origVerify({ ...input, now: input.now ?? currentClock });
      return fn(service);
    },
  });

  return {
    app,
    baseEnv,
    setClock: (next: Date) => {
      currentClock = next;
    },
  };
}

describe('Stage 03D — Localhost Multi-Tenant Routing, Password Reset & Isolation', () => {
  it('supports dev-only slug Admin login, enforces mandatory first-login password reset, logout, and session expiration', async () => {
    const h = await createStage03DHarness();

    // 1. Invalid Admin credentials rejected cleanly
    const badLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'WrongPassword!123',
        }),
      },
      h.baseEnv
    );
    expect(badLogin.status).toBe(401);
    expect(badLogin.headers.get('set-cookie')).toBeNull();

    // 2. Valid Admin login on PENDING (domain-unverified) hostel works in explicit dev mode
    const firstLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialTemp!2026',
        }),
      },
      h.baseEnv
    );
    expect(firstLogin.status).toBe(200);
    const cookieHeader = firstLogin.headers.get('set-cookie')!;
    expect(cookieHeader).toContain('hm_tenant_session=');
    expect(cookieHeader).toContain('Path=/api/dev/hostels/sohail-student-residency');
    expect(cookieHeader).toContain('HttpOnly');

    const firstBody = (await firstLogin.json()) as {
      authenticated: boolean;
      csrfToken: string;
      user: { email: string; role: string; mustResetPassword: boolean };
      tenant: { tenantSlug: string };
    };
    expect(firstBody.authenticated).toBe(true);
    expect(firstBody.user.email).toBe('sohailkhan88008@gmail.com');
    expect(firstBody.user.role).toBe('HOSTEL_ADMIN');
    expect(firstBody.user.mustResetPassword).toBe(true);
    expect(firstBody.tenant.tenantSlug).toBe('sohail-student-residency');

    const firstCookie = cookieHeader.split(';')[0]!;

    // 3. Protected admin route & context are blocked until first-login password reset completes
    const blockedWorkspace = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/admin/session',
      { headers: { Host: 'localhost:5173', Cookie: firstCookie } },
      h.baseEnv
    );
    expect(blockedWorkspace.status).toBe(403);
    const blockedBody = (await blockedWorkspace.json()) as {
      error: { code: string };
    };
    expect(blockedBody.error.code).toBe('PASSWORD_RESET_REQUIRED');

    // 4. Mandatory password reset via change-password rotates password and revokes prior session
    const resetRes = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/change-password',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          Cookie: firstCookie,
          'X-CSRF-Token': firstBody.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: 'InitialTemp!2026',
          newPassword: 'PermanentAdmin!2026',
          confirmPassword: 'PermanentAdmin!2026',
        }),
      },
      h.baseEnv
    );
    expect(resetRes.status).toBe(200);
    expect(
      ((await resetRes.json()) as { reauthenticationRequired: boolean })
        .reauthenticationRequired
    ).toBe(true);

    // Old session cookie is revoked
    const revokedCheck = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: firstCookie } },
      h.baseEnv
    );
    expect(revokedCheck.status).toBe(401);

    // Old temporary password no longer works
    const oldPwLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialTemp!2026',
        }),
      },
      h.baseEnv
    );
    expect(oldPwLogin.status).toBe(401);

    // 5. Login with permanent password succeeds with mustResetPassword === false
    const secondLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'PermanentAdmin!2026',
        }),
      },
      h.baseEnv
    );
    expect(secondLogin.status).toBe(200);
    const secondBody = (await secondLogin.json()) as {
      csrfToken: string;
      user: { mustResetPassword: boolean };
    };
    expect(secondBody.user.mustResetPassword).toBe(false);
    const secondCookie = secondLogin.headers.get('set-cookie')!.split(';')[0]!;

    const allowedWorkspace = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/admin/session',
      { headers: { Host: 'localhost:5173', Cookie: secondCookie } },
      h.baseEnv
    );
    expect(allowedWorkspace.status).toBe(200);

    // 6. Idle / expired session is rejected
    h.setClock(new Date('2026-12-07T13:00:00Z')); // +7d 1h > 7d idle timeout
    const expiredCheck = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: secondCookie } },
      h.baseEnv
    );
    expect(expiredCheck.status).toBe(401);

    // 7. Explicit logout revokes fresh session
    h.setClock(new Date('2026-12-07T13:05:00Z'));
    const thirdLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'PermanentAdmin!2026',
        }),
      },
      h.baseEnv
    );
    const thirdBody = (await thirdLogin.json()) as { csrfToken: string };
    const thirdCookie = thirdLogin.headers.get('set-cookie')!.split(';')[0]!;

    const logoutRes = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/logout',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          Cookie: thirdCookie,
          'X-CSRF-Token': thirdBody.csrfToken,
        },
      },
      h.baseEnv
    );
    expect(logoutRes.status).toBe(200);

    const postLogoutCheck = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: thirdCookie } },
      h.baseEnv
    );
    expect(postLogoutCheck.status).toBe(401);
  });

  it('enforces student role isolation, cross-hostel session isolation, Super Master independence, and unknown/disabled/production rejections', async () => {
    const h = await createStage03DHarness();

    // 1. Unknown and disabled/suspended slugs rejected
    const unknownSlug = await h.app.request(
      'http://localhost:5173/api/dev/hostels/unregistered-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialTemp!2026',
        }),
      },
      h.baseEnv
    );
    expect(unknownSlug.status).toBe(404);

    const suspendedHostel = await h.app.request(
      'http://localhost:5173/api/dev/hostels/suspended-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.c', password: 'Password!123' }),
      },
      h.baseEnv
    );
    expect(suspendedHostel.status).toBe(403);

    const disabledDbHostel = await h.app.request(
      'http://localhost:5173/api/dev/hostels/disabled-db-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.c', password: 'Password!123' }),
      },
      h.baseEnv
    );
    expect(disabledDbHostel.status).toBe(403);

    // 2. Student login on Hostel A + role boundary + cross-hostel isolation against Hostel B
    const studentLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/student/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: 'SSR-001',
          password: 'StudentPass!2026',
        }),
      },
      h.baseEnv
    );
    expect(studentLogin.status).toBe(200);
    const studentCookie = studentLogin.headers.get('set-cookie')!.split(';')[0]!;

    const studentOnStudentRoute = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/student/session',
      { headers: { Host: 'localhost:5173', Cookie: studentCookie } },
      h.baseEnv
    );
    expect(studentOnStudentRoute.status).toBe(200);

    const studentOnAdminRoute = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/admin/session',
      { headers: { Host: 'localhost:5173', Cookie: studentCookie } },
      h.baseEnv
    );
    expect(studentOnAdminRoute.status).toBe(403);

    const hostelACookieOnHostelB = await h.app.request(
      'http://localhost:5173/api/dev/hostels/hostel-b/student/session',
      { headers: { Host: 'localhost:5173', Cookie: studentCookie } },
      h.baseEnv
    );
    expect(hostelACookieOnHostelB.status).toBe(401);

    // 3. Hostel B admin works on Hostel B slug and is rejected on Hostel A
    const adminBLogin = await h.app.request(
      'http://localhost:5173/api/dev/hostels/hostel-b/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@beta.test',
          password: 'BetaAdmin!2026',
        }),
      },
      h.baseEnv
    );
    expect(adminBLogin.status).toBe(200);
    const adminBCookie = adminBLogin.headers.get('set-cookie')!.split(';')[0]!;

    const adminBOnHostelA = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/admin/session',
      { headers: { Host: 'localhost:5173', Cookie: adminBCookie } },
      h.baseEnv
    );
    expect(adminBOnHostelA.status).toBe(401);

    // 4. Super Master Control Plane stays independent and unaffected
    const smLogin = await h.app.request(
      'http://localhost:5173/api/platform/auth/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'owner@platform.test',
          password: 'SuperMaster!2026',
        }),
      },
      h.baseEnv
    );
    expect(smLogin.status).toBe(200);
    const smCookie = smLogin.headers.get('set-cookie')!.split(';')[0]!;

    const smSession = await h.app.request(
      'http://localhost:5173/api/platform/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: smCookie } },
      h.baseEnv
    );
    expect(smSession.status).toBe(200);

    // Cross-plane checks: Super Master cookie rejected on dev tenant route; tenant cookie rejected on platform route
    const smOnDevTenant = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: smCookie } },
      h.baseEnv
    );
    expect(smOnDevTenant.status).toBe(401);

    const tenantOnPlatform = await h.app.request(
      'http://localhost:5173/api/platform/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: studentCookie } },
      h.baseEnv
    );
    expect(tenantOnPlatform.status).toBe(401);

    // 5. Production strictly rejects dev-only slug routing even if flag is misconfigured to true
    const prodBlocked = await h.app.request(
      'https://control.hostelmanagement.example/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'control.hostelmanagement.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialTemp!2026',
        }),
      },
      {
        ...h.baseEnv,
        APP_ENV: 'production',
        ENABLE_DEV_TENANT_PATH_ROUTING: 'true',
      }
    );
    expect(prodBlocked.status).toBe(403);
    expect(((await prodBlocked.json()) as { error: { code: string } }).error.code).toBe(
      'DEV_ROUTING_DISABLED'
    );

    // Also rejected when ENABLE_DEV_TENANT_PATH_ROUTING !== 'true'
    const disabledFlagBlocked = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialTemp!2026',
        }),
      },
      {
        ...h.baseEnv,
        APP_ENV: 'local',
        ENABLE_DEV_TENANT_PATH_ROUTING: 'false',
      }
    );
    expect(disabledFlagBlocked.status).toBe(403);

    // Non-local host hitting dev slug route is also rejected even in local mode
    const externalHostBlocked = await h.app.request(
      'http://evil.hostels.example/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'evil.hostels.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialTemp!2026',
        }),
      },
      h.baseEnv
    );
    expect(externalHostBlocked.status).toBe(403);
  });

  it('exposes accurate dev availability diagnostics and runs real EnvelopeSecretProvider + DatabaseConnectionManager for PENDING dev slugs', async () => {
    const h = await createStage03DHarness();

    // 1. /status returns 200 for registered eligible dev hostel (even when hostelStatus=PENDING)
    const okStatus = await h.app.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/status',
      { headers: { Host: 'localhost:5173' } },
      h.baseEnv
    );
    expect(okStatus.status).toBe(200);
    expect(await okStatus.json()).toMatchObject({
      available: true,
      tenantSlug: 'sohail-student-residency',
      displayName: 'Sohail Student Residency',
    });

    // 2. /status emits clear safe error messages for each failure mode
    const cases: Array<[string, number, string]> = [
      ['unknown-slug', 404, 'Tenant not found.'],
      ['suspended-hostel', 403, 'Tenant suspended.'],
      ['disabled-db-hostel', 403, 'Hostel database unavailable.'],
      ['uninitialized-schema-hostel', 503, 'Schema not initialized.'],
      ['missing-config-hostel', 503, 'Tenant configuration missing.'],
    ];

    for (const [slug, expectedStatus, expectedMsg] of cases) {
      const res = await h.app.request(
        `http://localhost:5173/api/dev/hostels/${slug}/status`,
        { headers: { Host: 'localhost:5173' } },
        h.baseEnv
      );
      expect(res.status).toBe(expectedStatus);
      const body = (await res.json()) as { error: { message: string } };
      expect(body.error.message).toBe(expectedMsg);
    }

    // 3. Full DatabaseConnectionManager + EnvelopeSecretProvider regression check:
    // Ensures PENDING DEV_SLUG tenants open their encrypted tenant DB URL without
    // throwing TENANT_SUSPENDED and preserve AppError 401 instead of wrapping as 500.
    const env = h.baseEnv;
    const tenantId = 'tenant-env-a';
    const sealedEnvelope = await encryptSecretEnvelope({
      plaintextJson: JSON.stringify({
        connectionUrl:
          'postgresql://tenant_u:TenantSecret!@ep-hostel-a.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
      }),
      masterKeyB64: env.SECRET_MASTER_KEK_B64!,
      aad: buildEnvelopeAad('HOSTEL', tenantId, 'NEON_DATABASE_URL', 'v1'),
      keyVersion: 'v1',
    });

    const registry: DomainRegistryRepository = {
      async findByHostname() {
        return null;
      },
      async findBySlug(slug) {
        if (slug !== 'sohail-student-residency') return null;
        return {
          domainId: 'dom-a',
          hostname: 'hostel.sohaildevops.site',
          domainStatus: 'ACTIVE',
          verificationStatus: 'PENDING',
          hostelId: tenantId,
          hostelSlug: 'sohail-student-residency',
          displayName: 'Sohail Student Residency',
          hostelStatus: 'PENDING',
          r2StoragePrefix: `hostels/${tenantId}/`,
          databaseHealthStatus: 'CONNECTED',
          databaseSchemaCompatibility: 'COMPATIBLE',
          databaseConfiguration: {
            id: 'cfg-env-a',
            neonProjectId: 'proj-env-a',
            neonBranchId: null,
            databaseName: 'neondb',
            secretReference: `hostels/${tenantId}/neon-database-url`,
            encryptedEnvelope: sealedEnvelope,
            keyVersion: 'v1',
            driverMode: 'NEON_HTTP',
            status: 'ACTIVE',
          },
        };
      },
    };

    const secretProvider = resolveSecretProvider(env);
    const adminHash = await hashPassword('InitialAdmin!2026');
    const sessions = new Map<
      string,
      {
        sessionId: string;
        userId: string;
        boundDomain: string;
        csrfTokenHash: string;
        expiresAt: Date;
        revokedAt: Date | null;
      }
    >();

    let openedTenantUrl = '';
    const appWithRealConnMgr = createApp({
      secretProvider,
      domainRegistryProvider: async () => registry,
      tenantAuthServiceRunner: async (c, fn) => {
        const ctx = c.get('tenantContext')!;
        const mgr = new DatabaseConnectionManager(secretProvider, {
          createControlClient: () => {
            throw new Error('Control DB must not be used for tenant auth');
          },
          createHostelClient(id, connectionUrl) {
            openedTenantUrl = connectionUrl;
            return {
              tenantId: id,
              db: {} as HostelDatabase,
              async close() {},
            };
          },
        });
        return mgr.withHostelDatabase(ctx, async () => {
          const repo: TenantAuthRepository = {
            async findAdminByEmail(email) {
              if (email !== 'sohailkhan88008@gmail.com') return null;
              return {
                id: 'admin-real-1',
                email,
                fullName: 'Sohail',
                role: 'HOSTEL_ADMIN',
                passwordHash: adminHash,
                mustResetPassword: true,
                status: 'ACTIVE',
              };
            },
            async findStudentByIdentifier() {
              return null;
            },
            async updatePasswordHash() {},
            async updateLastLogin() {},
            async createSession(input) {
              const id = `s-${sessions.size + 1}`;
              sessions.set(input.tokenHash, {
                sessionId: id,
                userId: input.hostelUserId,
                boundDomain: input.boundDomain,
                csrfTokenHash: input.csrfTokenHash,
                expiresAt: input.expiresAt,
                revokedAt: null,
              });
              return { id };
            },
            async findActiveSessionByTokenHash(tokenHash, now) {
              const s = sessions.get(tokenHash);
              if (!s || s.revokedAt || s.expiresAt <= now) return null;
              return {
                sessionId: s.sessionId,
                userId: s.userId,
                email: 'sohailkhan88008@gmail.com',
                fullName: 'Sohail',
                role: 'HOSTEL_ADMIN',
                userStatus: 'ACTIVE',
                mustResetPassword: true,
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
            async revokeSession() {},
            async revokeAllUserSessions() {},
          };
          return fn(new TenantAuthService(repo));
        });
      },
    });

    // Invalid password preserves 401 InvalidCredentialsError (never converted to 500)
    const badPw = await appWithRealConnMgr.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'WrongPassword!1',
        }),
      },
      env
    );
    expect(badPw.status).toBe(401);

    // Valid password succeeds through real encrypted envelope + DatabaseConnectionManager
    const okLogin = await appWithRealConnMgr.request(
      'http://localhost:5173/api/dev/hostels/sohail-student-residency/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'sohailkhan88008@gmail.com',
          password: 'InitialAdmin!2026',
        }),
      },
      env
    );
    expect(okLogin.status).toBe(200);
    expect(openedTenantUrl).toContain('ep-hostel-a.ap-southeast-1.aws.neon.tech');
  });
});
