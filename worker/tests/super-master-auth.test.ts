import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type {
  PlatformAuditInput,
  PlatformAuthRepository,
  PlatformUserRecord,
} from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import { UnconfiguredSecretProvider } from '@worker/modules/secrets';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';
import {
  BootstrapStateError,
  MissingConfigurationError,
} from '@worker/types/errors';

const CONTROL_ENV: WorkerEnv = {
  APP_ENV: 'local',
  PLATFORM_CONTROL_HOSTS: 'localhost,control.platform.test',
  SECRET_PROVIDER_MODE: 'unconfigured',
  NEON_DRIVER_MODE: 'http',
};

function createInMemoryPlatformRepo(initialUsers: PlatformUserRecord[] = []) {
  const users = [...initialUsers];
  const sessions = new Map<
    string,
    {
      sessionId: string;
      platformUserId: string;
      csrfTokenHash: string;
      issuedHost: string;
      expiresAt: Date;
      revokedAt: Date | null;
    }
  >();
  const audits: PlatformAuditInput[] = [];

  const repo: PlatformAuthRepository = {
    async findSuperMaster() {
      return users.find((u) => u.role === 'SUPER_MASTER') ?? null;
    },
    async findUserByEmail(normalizedEmail) {
      return users.find((u) => u.email === normalizedEmail) ?? null;
    },
    async createSuperMasterUser(input) {
      const created: PlatformUserRecord = {
        id: `sm-${users.length + 1}`,
        email: input.email,
        fullName: input.fullName,
        role: 'SUPER_MASTER',
        passwordHash: input.passwordHash,
        status: 'ACTIVE',
      };
      users.push(created);
      return created;
    },
    async updatePasswordHash(userId, newHash) {
      const idx = users.findIndex((u) => u.id === userId);
      if (idx !== -1) {
        users[idx] = { ...users[idx]!, passwordHash: newHash };
      }
    },
    async updateLastLogin() {},
    async createSession(input) {
      const sessionId = `ps-${sessions.size + 1}`;
      sessions.set(input.tokenHash, {
        sessionId,
        platformUserId: input.platformUserId,
        csrfTokenHash: input.csrfTokenHash,
        issuedHost: input.issuedHost,
        expiresAt: input.expiresAt,
        revokedAt: null,
      });
      return { id: sessionId };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = sessions.get(tokenHash);
      if (!s || s.revokedAt || s.expiresAt <= now) return null;
      const user = users.find((u) => u.id === s.platformUserId);
      if (!user) return null;
      return {
        sessionId: s.sessionId,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        userStatus: user.status,
        csrfTokenHash: s.csrfTokenHash,
        issuedHost: s.issuedHost,
        lastSeenAt: now,
        expiresAt: s.expiresAt,
      };
    },
    async touchSession() {},
    async revokeSession(sessionId, now) {
      for (const s of sessions.values()) {
        if (s.sessionId === sessionId) {
          s.revokedAt = now;
        }
      }
    },
    async revokeAllUserSessions() {},
    async recordAuditEvent(input) {
      audits.push(input);
    },
  };

  return { repo, users, sessions, audits };
}

describe('Super Master Bootstrap & Authentication', () => {
  it('bootstraps idempotently once, protects existing accounts, and rejects missing variables safely', async () => {
    const { repo, users, audits } = createInMemoryPlatformRepo();
    const service = new SuperMasterAuthService(repo);

    await expect(
      service.bootstrapFromEnv({
        SUPER_MASTER_EMAIL: '',
        SUPER_MASTER_PASSWORD: 'StrongPassword!123',
      })
    ).rejects.toThrowError(MissingConfigurationError);

    await expect(
      service.bootstrapFromEnv({
        SUPER_MASTER_EMAIL: 'owner@platform.test',
        SUPER_MASTER_PASSWORD: '',
      })
    ).rejects.toThrowError('SUPER_MASTER_PASSWORD');

    const first = await service.bootstrapFromEnv({
      SUPER_MASTER_EMAIL: 'Owner@Platform.Test',
      SUPER_MASTER_PASSWORD: 'InitialStrongPassword!123',
    });
    expect(first.outcome).toBe('CREATED');
    expect(users).toHaveLength(1);
    expect(users[0]!.email).toBe('owner@platform.test');
    expect(users[0]!.passwordHash).toMatch(/^v2\$pbkdf2_sha512\$100000\$/);
    expect(users[0]!.passwordHash).not.toContain('InitialStrongPassword!123');

    // Duplicate bootstrap must NOT create a second user or overwrite password hash.
    const originalHash = users[0]!.passwordHash;
    const second = await service.bootstrapFromEnv({
      SUPER_MASTER_EMAIL: 'other@platform.test',
      SUPER_MASTER_PASSWORD: 'DifferentPassword!999',
    });
    expect(second.outcome).toBe('ALREADY_INITIALIZED');
    expect(users).toHaveLength(1);
    expect(users[0]!.passwordHash).toBe(originalHash);

    // Suspended existing Super Master fails safely.
    const suspendedRepo = createInMemoryPlatformRepo([
      {
        id: 'sm-suspended',
        email: 'owner@platform.test',
        fullName: 'Super Master',
        role: 'SUPER_MASTER',
        passwordHash: originalHash,
        status: 'SUSPENDED',
      },
    ]);
    await expect(
      new SuperMasterAuthService(suspendedRepo.repo).bootstrapFromEnv({
        SUPER_MASTER_EMAIL: 'owner@platform.test',
        SUPER_MASTER_PASSWORD: 'InitialStrongPassword!123',
      })
    ).rejects.toBeInstanceOf(BootstrapStateError);

    // Audit metadata never contains plaintext passwords.
    expect(JSON.stringify(audits)).not.toContain('InitialStrongPassword!123');
  });

  it('authenticates valid DB credentials, rejects wrong/arbitrary credentials, and enforces session lifecycle + CSRF logout', async () => {
    const { repo, sessions } = createInMemoryPlatformRepo();
    const authService = new SuperMasterAuthService(repo);
    await authService.bootstrapFromEnv({
      SUPER_MASTER_EMAIL: 'owner@platform.test',
      SUPER_MASTER_PASSWORD: 'SuperSecretPassword!123',
    });

    const app = createApp({
      secretProvider: new UnconfiguredSecretProvider(),
      platformAuthServiceProvider: async () => authService,
    });

    // Unauthenticated protected route access must fail.
    const unauthStatus = await app.request(
      'http://control.platform.test/api/platform/status',
      { headers: { Host: 'control.platform.test' } },
      CONTROL_ENV
    );
    expect(unauthStatus.status).toBe(401);

    // Wrong email & arbitrary credentials must reject.
    for (const attempt of [
      { email: 'wrong@platform.test', password: 'SuperSecretPassword!123' },
      { email: 'owner@platform.test', password: 'WrongPassword!123' },
      { email: 'anything@example.com', password: 'anything' },
    ]) {
      const badRes = await app.request(
        'http://control.platform.test/api/platform/auth/login',
        {
          method: 'POST',
          headers: {
            Host: 'control.platform.test',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(attempt),
        },
        CONTROL_ENV
      );
      expect(badRes.status).toBe(401);
    }

    // Valid credentials authenticate and set HttpOnly cookie.
    const okRes = await app.request(
      'http://control.platform.test/api/platform/auth/login',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'owner@platform.test',
          password: 'SuperSecretPassword!123',
        }),
      },
      CONTROL_ENV
    );
    expect(okRes.status).toBe(200);
    const setCookie = okRes.headers.get('set-cookie')!;
    expect(setCookie).toContain('hm_platform_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const okBody = (await okRes.json()) as {
      authenticated: boolean;
      csrfToken: string;
      user: { email: string; role: string };
    };
    expect(okBody.authenticated).toBe(true);
    expect(okBody.user.role).toBe('SUPER_MASTER');
    expect(okBody.csrfToken.length).toBeGreaterThan(20);

    const cookieHeader = setCookie.split(';')[0]!;
    // DB stores only hashed session token, never raw token.
    const rawCookieVal = cookieHeader.split('=')[1]!;
    expect(sessions.has(rawCookieVal)).toBe(false);

    // Protected route works with valid session cookie.
    const statusRes = await app.request(
      'http://control.platform.test/api/platform/status',
      {
        headers: {
          Host: 'control.platform.test',
          Cookie: cookieHeader,
        },
      },
      CONTROL_ENV
    );
    expect(statusRes.status).toBe(200);

    // Logout without CSRF token must be rejected.
    const badLogout = await app.request(
      'http://control.platform.test/api/platform/auth/logout',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookieHeader,
        },
      },
      CONTROL_ENV
    );
    expect(badLogout.status).toBe(403);

    // Logout with CSRF token revokes session cleanly.
    const goodLogout = await app.request(
      'http://control.platform.test/api/platform/auth/logout',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookieHeader,
          'X-CSRF-Token': okBody.csrfToken,
        },
      },
      CONTROL_ENV
    );
    expect(goodLogout.status).toBe(200);

    // Revoked session is rejected immediately.
    const postLogoutStatus = await app.request(
      'http://control.platform.test/api/platform/status',
      {
        headers: {
          Host: 'control.platform.test',
          Cookie: cookieHeader,
        },
      },
      CONTROL_ENV
    );
    expect(postLogoutStatus.status).toBe(401);
  });

  it('rejects Super Master login safely with 503 when Control Database is unavailable', async () => {
    const app = createApp({
      secretProvider: new UnconfiguredSecretProvider(),
    });

    const res = await app.request(
      'http://control.platform.test/api/platform/auth/login',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'owner@platform.test',
          password: 'SuperSecretPassword!123',
        }),
      },
      CONTROL_ENV
    );

    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('SECRET_PROVIDER_UNCONFIGURED');
  });

  it('does not allow env credentials as a bypass when DB hash was changed', async () => {
    const rotatedHash = await hashPassword('RotatedNewPassword!456');
    const { repo } = createInMemoryPlatformRepo([
      {
        id: 'sm-1',
        email: 'owner@platform.test',
        fullName: 'Super Master',
        role: 'SUPER_MASTER',
        passwordHash: rotatedHash,
        status: 'ACTIVE',
      },
    ]);
    const service = new SuperMasterAuthService(repo);

    await expect(
      service.login({
        email: 'owner@platform.test',
        password: 'OldEnvPassword!123',
        issuedHost: 'control.platform.test',
      })
    ).rejects.toThrow();
  });
});
