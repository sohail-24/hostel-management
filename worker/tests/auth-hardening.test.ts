import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { TenantAuthServiceRunner } from '@worker/middleware/auth-session';
import type {
  PlatformAuditInput,
  PlatformAuthRepository,
  PlatformUserRecord,
} from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type {
  HostelAdminUserRecord,
  HostelStudentAccountRecord,
  TenantAuthRepository,
} from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type { DomainResolutionRecord } from '@worker/modules/domains/repository';
import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
  encryptSecretEnvelope,
  EnvelopeSecretProvider,
  resolveSecretProvider,
} from '@worker/modules/secrets';
import {
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from '@worker/security/password';
import {
  LoginRateLimiter,
  type RateLimitBucket,
  type RateLimitStore,
} from '@worker/security/rate-limiter';
import {
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_TTL_SECONDS,
  sha256Hex,
} from '@worker/security/session';
import type { WorkerEnv } from '@worker/types/context';
import {
  RateLimitExceededError,
  SecretUnavailableError,
  UnauthenticatedError,
} from '@worker/types/errors';

function createInMemoryRateLimitStore(): RateLimitStore {
  const buckets = new Map<string, RateLimitBucket>();
  return {
    async getBucket(key) {
      return buckets.get(key) ?? null;
    },
    async upsertBucket(bucket) {
      buckets.set(bucket.bucketKey, bucket);
    },
    async deleteBucket(key) {
      buckets.delete(key);
    },
  };
}

function createEphemeralTestKeyB64(): string {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  let binary = '';
  for (let i = 0; i < raw.length; i += 1) {
    binary += String.fromCharCode(raw[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function makeLegacyV1Hash(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 },
      keyMaterial,
      256
    )
  );
  const toB64u = (b: Uint8Array) =>
    btoa(String.fromCharCode(...b))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  return `pbkdf2_sha256$100000$${toB64u(salt)}$${toB64u(bits)}`;
}

describe('Stage 03A.2 Security Hardening', () => {
  it('hashes with v2 PBKDF2-SHA512, verifies v1/v2, and transparently upgrades legacy v1 hashes on login', async () => {
    const pw = 'StrongHardenedPass!2026';
    const hash1 = await hashPassword(pw);
    const hash2 = await hashPassword(pw);

    expect(hash1).toMatch(/^v2\$pbkdf2_sha512\$100000\$/);
    expect(hash1).not.toBe(hash2);
    expect(await verifyPassword(pw, hash1)).toBe(true);
    expect(await verifyPassword('wrong', hash1)).toBe(false);
    expect(needsPasswordRehash(hash1)).toBe(false);

    const legacyV1 = await makeLegacyV1Hash(pw);
    expect(await verifyPassword(pw, legacyV1)).toBe(true);
    expect(needsPasswordRehash(legacyV1)).toBe(true);

    // Test transparent upgrade during Super Master login
    let storedUser: PlatformUserRecord = {
      id: 'sm-upgrade-1',
      email: 'owner@platform.test',
      fullName: 'Super Master',
      role: 'SUPER_MASTER',
      passwordHash: legacyV1,
      status: 'ACTIVE',
    };
    const audits: PlatformAuditInput[] = [];

    const repo: PlatformAuthRepository = {
      async findSuperMaster() {
        return storedUser;
      },
      async findUserByEmail(email) {
        return email === storedUser.email ? storedUser : null;
      },
      async createSuperMasterUser() {
        throw new Error('Unexpected');
      },
      async updatePasswordHash(_id, newHash) {
        storedUser = { ...storedUser, passwordHash: newHash };
      },
      async updateLastLogin() {},
      async createSession() {
        return { id: 'sess-1' };
      },
      async findActiveSessionByTokenHash() {
        return null;
      },
      async touchSession() {},
      async revokeSession() {},
      async revokeAllUserSessions() {},
      async recordAuditEvent(a) {
        audits.push(a);
      },
    };

    const service = new SuperMasterAuthService(repo);
    await service.login({
      email: 'owner@platform.test',
      password: pw,
      issuedHost: 'localhost',
    });

    expect(storedUser.passwordHash).toMatch(/^v2\$pbkdf2_sha512\$100000\$/);
    expect(storedUser.passwordHash).not.toBe(legacyV1);
    expect(audits.some((a) => a.action === 'PASSWORD_HASH_UPGRADED')).toBe(
      true
    );
  });

  it('enforces brute-force rate limiting with progressive temporary cooldown and safe recovery without DoS lockout', async () => {
    const rateLimiter = new LoginRateLimiter(createInMemoryRateLimitStore());
    const v2Hash = await hashPassword('RealSuperPassword!123');
    const audits: PlatformAuditInput[] = [];

    const user: PlatformUserRecord = {
      id: 'sm-rl-1',
      email: 'owner@platform.test',
      fullName: 'Super Master',
      role: 'SUPER_MASTER',
      passwordHash: v2Hash,
      status: 'ACTIVE',
    };

    const repo: PlatformAuthRepository = {
      async findSuperMaster() {
        return user;
      },
      async findUserByEmail(email) {
        return email === user.email ? user : null;
      },
      async createSuperMasterUser() {
        throw new Error('Unexpected');
      },
      async updatePasswordHash() {},
      async updateLastLogin() {},
      async createSession() {
        return { id: 'sess-rl' };
      },
      async findActiveSessionByTokenHash() {
        return null;
      },
      async touchSession() {},
      async revokeSession() {},
      async revokeAllUserSessions() {},
      async recordAuditEvent(a) {
        audits.push(a);
      },
    };

    const service = new SuperMasterAuthService(repo, rateLimiter);
    const t0 = new Date('2026-11-30T10:00:00.000Z');

    // 5 consecutive failed attempts from attacker IP trigger temporary 30s cooldown.
    for (let i = 0; i < 5; i += 1) {
      await expect(
        service.login({
          email: 'owner@platform.test',
          password: 'WrongPassword!123',
          issuedHost: 'localhost',
          ipAddress: '203.0.113.50',
          now: t0,
        })
      ).rejects.toThrow('Invalid credentials.');
    }

    // 6th attempt within cooldown returns RateLimitExceededError (429).
    await expect(
      service.login({
        email: 'owner@platform.test',
        password: 'RealSuperPassword!123',
        issuedHost: 'localhost',
        ipAddress: '203.0.113.50',
        now: new Date(t0.getTime() + 5_000),
      })
    ).rejects.toBeInstanceOf(RateLimitExceededError);

    // Legitimate owner on a DIFFERENT IP is NOT locked out (prevents unauthenticated account DoS).
    const diffIpResult = await service.login({
      email: 'owner@platform.test',
      password: 'RealSuperPassword!123',
      issuedHost: 'localhost',
      ipAddress: '198.51.100.10',
      now: new Date(t0.getTime() + 5_000),
    });
    expect(diffIpResult.session.userId).toBe(user.id);

    // Original IP recovers safely once 30s cooldown expires.
    const recovered = await service.login({
      email: 'owner@platform.test',
      password: 'RealSuperPassword!123',
      issuedHost: 'localhost',
      ipAddress: '203.0.113.50',
      now: new Date(t0.getTime() + 31_000),
    });
    expect(recovered.session.userId).toBe(user.id);
    expect(
      audits.some((a) => a.action === 'SUPER_MASTER_LOGIN_RATE_LIMITED')
    ).toBe(true);
  });

  it('expires idle sessions, revokes them, sets no-store headers, and blocks cross-origin CSRF', async () => {
    const sessions = new Map<
      string,
      {
        sessionId: string;
        userId: string;
        csrfTokenHash: string;
        issuedHost: string;
        lastSeenAt: Date;
        expiresAt: Date;
        revokedAt: Date | null;
      }
    >();
    const pwHash = await hashPassword('SuperPass!2026');

    const repo: PlatformAuthRepository = {
      async findSuperMaster() {
        return null;
      },
      async findUserByEmail(email) {
        return email === 'owner@platform.test'
          ? {
              id: 'sm-1',
              email: 'owner@platform.test',
              fullName: 'Super Master',
              role: 'SUPER_MASTER',
              passwordHash: pwHash,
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
        const sessionId = `sess-idle-${sessions.size + 1}`;
        sessions.set(input.tokenHash, {
          sessionId,
          userId: input.platformUserId,
          csrfTokenHash: input.csrfTokenHash,
          issuedHost: input.issuedHost,
          lastSeenAt: new Date(
            input.expiresAt.getTime() - SESSION_TTL_SECONDS * 1000
          ),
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
          email: 'owner@platform.test',
          fullName: 'Super Master',
          role: 'SUPER_MASTER',
          userStatus: 'ACTIVE',
          csrfTokenHash: s.csrfTokenHash,
          issuedHost: s.issuedHost,
          lastSeenAt: s.lastSeenAt,
          expiresAt: s.expiresAt,
        };
      },
      async touchSession() {},
      async revokeSession(sessionId, now) {
        for (const s of sessions.values()) {
          if (s.sessionId === sessionId) s.revokedAt = now;
        }
      },
      async revokeAllUserSessions() {},
      async recordAuditEvent() {},
    };

    const service = new SuperMasterAuthService(repo);
    const t0 = new Date('2026-11-30T10:00:00.000Z');
    const login = await service.login({
      email: 'owner@platform.test',
      password: 'SuperPass!2026',
      issuedHost: 'control.platform.test',
      now: t0,
    });

    // After >2h idle timeout, session is revoked and rejected.
    const afterIdle = new Date(
      t0.getTime() + (SESSION_IDLE_TIMEOUT_SECONDS + 10) * 1000
    );
    await expect(
      service.verifySession(
        login.rawSessionToken,
        'control.platform.test',
        afterIdle
      )
    ).rejects.toBeInstanceOf(UnauthenticatedError);

    const tokenHash = await sha256Hex(login.rawSessionToken);
    expect(sessions.get(tokenHash)?.revokedAt).not.toBeNull();

    // Cross-origin Referer/Origin on logout must fail with 403 CSRF_VALIDATION_FAILED.
    const tFresh = new Date();
    const freshLogin = await service.login({
      email: 'owner@platform.test',
      password: 'SuperPass!2026',
      issuedHost: 'control.platform.test',
      now: tFresh,
    });

    const app = createApp({
      platformAuthServiceProvider: async () => service,
    });
    const env: WorkerEnv = {
      APP_ENV: 'local',
      PLATFORM_CONTROL_HOSTS: 'control.platform.test',
    };

    const sessionRes = await app.request(
      'http://control.platform.test/api/platform/auth/session',
      {
        headers: {
          Host: 'control.platform.test',
          Cookie: `hm_platform_session=${freshLogin.rawSessionToken}`,
        },
      },
      env
    );
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.headers.get('cache-control')).toContain('no-store');

    const crossOriginLogout = await app.request(
      'http://control.platform.test/api/platform/auth/logout',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Origin: 'https://evil.attacker.example',
          Cookie: `hm_platform_session=${freshLogin.rawSessionToken}`,
          'X-CSRF-Token': freshLogin.csrfToken,
        },
      },
      env
    );
    expect(crossOriginLogout.status).toBe(403);
  });

  it('rejects cross-role access between Hostel Admin and Student protected endpoints', async () => {
    const adminHash = await hashPassword('AdminPass!2026');
    const studentHash = await hashPassword('StudentPass!2026');

    const HOSTEL_A: DomainResolutionRecord = {
      domainId: '11111111-1111-4111-8111-111111111111',
      hostname: 'www.hostela.com',
      domainStatus: 'ACTIVE',
      verificationStatus: 'VERIFIED',
      hostelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hostelSlug: 'hostel-a',
      displayName: 'Hostel A',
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

    const sessions = new Map<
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
    >();

    const adminUser: HostelAdminUserRecord = {
      id: 'adm-1',
      email: 'admin@hostela.com',
      fullName: 'Warden',
      role: 'HOSTEL_ADMIN',
      passwordHash: adminHash,
      status: 'ACTIVE',
    };
    const studentUser: HostelStudentAccountRecord = {
      id: 'stu-1',
      email: 'stu@hostela.com',
      fullName: 'Resident',
      role: 'STUDENT',
      passwordHash: studentHash,
      status: 'ACTIVE',
      studentProfileId: 'prof-1',
      studentCode: 'HA-1',
      residencyStatus: 'ACTIVE',
    };

    const repo: TenantAuthRepository = {
      async findAdminByEmail(email) {
        return email === adminUser.email ? adminUser : null;
      },
      async findStudentByIdentifier(email, code) {
        return email === studentUser.email || code === studentUser.studentCode
          ? studentUser
          : null;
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
        const isStu = s.userId === studentUser.id;
        const u = isStu ? studentUser : adminUser;
        return {
          sessionId: s.sessionId,
          userId: u.id,
          email: u.email,
          fullName: u.fullName,
          role: u.role,
          userStatus: u.status,
          boundDomain: s.boundDomain,
          csrfTokenHash: s.csrfTokenHash,
          lastSeenAt: now,
          expiresAt: s.expiresAt,
          studentProfileId: isStu ? studentUser.studentProfileId : null,
          studentCode: isStu ? studentUser.studentCode : null,
          residencyStatus: isStu ? studentUser.residencyStatus : null,
        };
      },
      async touchSession() {},
      async revokeSession() {},
      async revokeAllUserSessions() {},
    };

    const runner: TenantAuthServiceRunner = async (_c, fn) =>
      fn(new TenantAuthService(repo));

    const app = createApp({
      domainRegistryProvider: async () => ({
        async findByHostname(h) {
          return h === HOSTEL_A.hostname ? HOSTEL_A : null;
        },
      }),
      tenantAuthServiceRunner: runner,
    });

    const env: WorkerEnv = {
      APP_ENV: 'local',
      PLATFORM_CONTROL_HOSTS: 'localhost',
    };

    const stuLogin = await app.request(
      'http://www.hostela.com/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'HA-1', password: 'StudentPass!2026' }),
      },
      env
    );
    const stuCookie = stuLogin.headers.get('set-cookie')!.split(';')[0]!;

    // Student cannot access admin-only route.
    const stuToAdmin = await app.request(
      'http://www.hostela.com/api/tenant/admin/session',
      { headers: { Host: 'www.hostela.com', Cookie: stuCookie } },
      env
    );
    expect(stuToAdmin.status).toBe(403);

    const admLogin = await app.request(
      'http://www.hostela.com/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: { Host: 'www.hostela.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@hostela.com',
          password: 'AdminPass!2026',
        }),
      },
      env
    );
    const admCookie = admLogin.headers.get('set-cookie')!.split(';')[0]!;

    // Hostel Admin cannot access student-only route.
    const admToStu = await app.request(
      'http://www.hostela.com/api/tenant/student/session',
      { headers: { Host: 'www.hostela.com', Cookie: admCookie } },
      env
    );
    expect(admToStu.status).toBe(403);
  });

  it('encrypts/decrypts AES-256-GCM envelopes with AAD tenant binding and fails closed when master KEK is absent', async () => {
    // Missing KEK forces fail-closed unconfigured provider even if mode=envelope.
    const missingKekProvider = resolveSecretProvider({
      APP_ENV: 'production',
      SECRET_PROVIDER_MODE: 'envelope',
      CONTROL_DATABASE_URL: 'postgresql://a:b@c/d',
    });
    expect(missingKekProvider.modeName).toBe('unconfigured');
    expect(missingKekProvider.isConfigured()).toBe(false);

    const testKeyB64 = createEphemeralTestKeyB64();
    const aadA = buildEnvelopeAad('HOSTEL', 'hostel-a', 'NEON_DATABASE_URL', 'v1');
    const aadB = buildEnvelopeAad('HOSTEL', 'hostel-b', 'NEON_DATABASE_URL', 'v1');

    const envelope = await encryptSecretEnvelope({
      plaintextJson: JSON.stringify({
        connectionUrl: 'postgresql://user:pass@ep-a.neon.tech/hostel_a',
      }),
      masterKeyB64: testKeyB64,
      keyVersion: 'v1',
      aad: aadA,
    });

    expect(envelope.startsWith('v1.aes256gcm.v1.')).toBe(true);
    expect(envelope).not.toContain('ep-a.neon.tech');

    const decrypted = await decryptSecretEnvelope({
      envelope,
      masterKeyB64: testKeyB64,
      expectedAad: aadA,
    });
    expect(JSON.parse(decrypted).connectionUrl).toBe(
      'postgresql://user:pass@ep-a.neon.tech/hostel_a'
    );

    // Cross-tenant AAD mismatch fails closed.
    await expect(
      decryptSecretEnvelope({
        envelope,
        masterKeyB64: testKeyB64,
        expectedAad: aadB,
      })
    ).rejects.toBeInstanceOf(SecretUnavailableError);

    // EnvelopeSecretProvider resolves Hostel A secret only for Hostel A.
    const provider = new EnvelopeSecretProvider({
      APP_ENV: 'production',
      SECRET_PROVIDER_MODE: 'envelope',
      CONTROL_DATABASE_URL: 'postgresql://ctrl:pass@ep-ctrl.neon.tech/ctrl',
      SECRET_MASTER_KEK_B64: testKeyB64,
    });
    const resolved = await provider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: 'hostel-a',
      kind: 'NEON_DATABASE_URL',
      referenceKey: 'hostel/a/neon',
      encryptedEnvelope: envelope,
      keyVersion: 'v1',
    });
    expect(resolved.connectionUrl).toBe(
      'postgresql://user:pass@ep-a.neon.tech/hostel_a'
    );

    await expect(
      provider.getHostelSecret({
        scope: 'HOSTEL',
        hostelId: 'hostel-b',
        kind: 'NEON_DATABASE_URL',
        referenceKey: 'hostel/a/neon',
        encryptedEnvelope: envelope,
        keyVersion: 'v1',
      })
    ).rejects.toBeInstanceOf(SecretUnavailableError);
  });
});
