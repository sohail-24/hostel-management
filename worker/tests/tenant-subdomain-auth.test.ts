import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import {
  DatabaseHealthService,
  EXPECTED_CONTROL_TABLES,
  EXPECTED_HOSTEL_TABLES,
} from '@worker/modules/databases/health.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import {
  DomainVerificationService,
  type DnsTxtLookupAdapter,
} from '@worker/modules/domains/verification.service';
import type {
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from '@worker/modules/hostels/registry.repository';
import { HostelRegistryService } from '@worker/modules/hostels/registry.service';
import { resolveSecretProvider } from '@worker/modules/secrets';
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

async function createSubdomainTestHarness() {
  const kek = createEphemeralTestKek();
  const controlUrl =
    'postgresql://ctrl_u:ctrl_p@ep-ctrl.ap-southeast-1.aws.neon.tech/control_db?sslmode=require';

  const env: WorkerEnv = {
    APP_ENV: 'local',
    PLATFORM_CONTROL_HOSTS: 'localhost,control.platform.test',
    SECRET_PROVIDER_MODE: 'envelope',
    NEON_DRIVER_MODE: 'http',
    CONTROL_DATABASE_URL: controlUrl,
    SECRET_MASTER_KEK_B64: kek,
    SECRET_KEY_VERSION: 'v1',
  };

  const hostelsMap = new Map<string, RegisteredHostelRecord>();
  const txtRecordsByFqdn = new Map<string, string[]>();
  const adminHashes = new Map<string, { id: string; email: string; hash: string }>([
    [
      'hostel-a',
      {
        id: 'admin-a-1',
        email: 'admin@alpha-hostel.example',
        hash: await hashPassword('AlphaAdmin!2026'),
      },
    ],
    [
      'hostel-b',
      {
        id: 'admin-b-1',
        email: 'admin@beta-hostel.example',
        hash: await hashPassword('BetaAdmin!2026'),
      },
    ],
  ]);

  const studentAccounts = new Map<
    string,
    {
      id: string;
      email: string;
      fullName: string;
      studentProfileId: string;
      studentCode: string;
      hash: string;
    }
  >([
    [
      'hostel-a',
      {
        id: 'student-a-1',
        email: 'student@alpha-hostel.example',
        fullName: 'Aarav Student',
        studentProfileId: 'profile-a-1',
        studentCode: 'SSR-2026-001',
        hash: await hashPassword('AlphaStudent!2026'),
      },
    ],
    [
      'hostel-b',
      {
        id: 'student-b-1',
        email: 'student@beta-hostel.example',
        fullName: 'Beta Student',
        studentProfileId: 'profile-b-1',
        studentCode: 'BETA-2026-001',
        hash: await hashPassword('BetaStudent!2026'),
      },
    ],
  ]);

  const tenantSessions = new Map<
    string,
    Map<
      string,
      {
        sessionId: string;
        userId: string;
        email: string;
        fullName: string;
        role: 'HOSTEL_ADMIN' | 'STUDENT';
        studentProfileId: string | null;
        studentCode: string | null;
        boundDomain: string;
        csrfTokenHash: string;
        expiresAt: Date;
        revokedAt: Date | null;
      }
    >
  >([
    ['hostel-a', new Map()],
    ['hostel-b', new Map()],
  ]);

  const hostelRepo: HostelRegistryRepository = {
    async listHostels() {
      return [...hostelsMap.values()];
    },
    async findHostelById(hostelId) {
      return hostelsMap.get(hostelId) ?? null;
    },
    async findHostelBySlug(slug) {
      for (const h of hostelsMap.values()) {
        if (h.hostelSlug === slug) return { id: h.hostelId, slug };
      }
      return null;
    },
    async findDomainByHostname(hostname) {
      for (const h of hostelsMap.values()) {
        if (h.primaryDomain?.hostname === hostname) {
          return { id: h.primaryDomain.domainId, hostelId: h.hostelId, hostname };
        }
      }
      return null;
    },
    async createHostel(input) {
      hostelsMap.set(input.hostelId, {
        hostelId: input.hostelId,
        hostelSlug: input.slug,
        hostelName: input.displayName,
        description: input.description,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        address: input.address,
        brandingConfig: input.brandingConfig,
        hostelStatus: input.hostelStatus,
        onboardingStatus: input.onboardingStatus,
        neonProjectRef: input.neonProjectRef,
        r2StoragePrefix: input.r2StoragePrefix,
        r2QuotaBytes: 1073741824,
        r2UsedBytes: 0,
        initialAdminCreated: true,
        initialAdminCreatedAt: input.now,
        activatedAt: input.activatedAt,
        suspendedAt: null,
        createdAt: input.now,
        updatedAt: input.now,
        primaryDomain: input.domain
          ? {
              domainId: input.domain.domainId,
              hostname: input.domain.hostname,
              isPrimary: true,
              verificationStatus: 'PENDING',
              verificationToken: 'tok-' + input.slug,
              sslStatus: 'PENDING',
              domainStatus: 'ACTIVE',
              verifiedAt: null,
              updatedAt: input.now,
            }
          : null,
        database: input.database
          ? {
              databaseConfigId: input.database.databaseConfigId,
              neonProjectId: input.database.neonProjectId,
              databaseName: input.database.databaseName,
              endpointHost: input.database.endpointHost,
              regionLabel: input.database.regionLabel,
              secretReference: input.database.secretReference,
              encryptedEnvelope: input.database.encryptedEnvelope,
              keyVersion: input.database.keyVersion,
              schemaVersion: '0001_clear_texas_twister',
              configStatus: input.database.configStatus,
              healthStatus: input.database.healthStatus,
              postgresVersion: input.database.postgresVersion,
              schemaCompatibility: input.database.schemaCompatibility,
              lastLatencyMs: input.database.lastLatencyMs,
              lastSuccessfulCheckAt: input.database.lastSuccessfulCheckAt,
              lastFailedCheckAt: input.database.lastFailedCheckAt,
              lastErrorCategory: input.database.lastErrorCategory,
              updatedAt: input.now,
            }
          : null,
      });
    },
    async updateHostel(input) {
      const cur = hostelsMap.get(input.hostelId);
      if (!cur) return;
      let nextDomain = cur.primaryDomain;
      if (input.domainVerificationPatch && nextDomain) {
        nextDomain = {
          ...nextDomain,
          ...(input.domainVerificationPatch.verificationToken !== undefined
            ? {
                verificationToken:
                  input.domainVerificationPatch.verificationToken,
              }
            : {}),
          ...(input.domainVerificationPatch.verificationStatus !== undefined
            ? {
                verificationStatus:
                  input.domainVerificationPatch.verificationStatus,
              }
            : {}),
          ...(input.domainVerificationPatch.verifiedAt !== undefined
            ? { verifiedAt: input.domainVerificationPatch.verifiedAt }
            : {}),
          updatedAt: input.now,
        };
      }
      hostelsMap.set(input.hostelId, {
        ...cur,
        ...(input.hostelStatus !== undefined
          ? { hostelStatus: input.hostelStatus }
          : {}),
        ...(input.onboardingStatus !== undefined
          ? { onboardingStatus: input.onboardingStatus }
          : {}),
        ...(input.activatedAt !== undefined
          ? { activatedAt: input.activatedAt }
          : {}),
        primaryDomain: nextDomain,
        updatedAt: input.now,
      });
    },
    async recordHealthCheck(input) {
      return { id: 'chk-1', ...input };
    },
    async listHostelHealthHistory() {
      return [];
    },
    async listHostelAuditLogs() {
      return [];
    },
    async recordAuditEvent() {},
  };

  const domainRegistry: DomainRegistryRepository = {
    async findByHostname(hostname) {
      for (const h of hostelsMap.values()) {
        if (h.primaryDomain?.hostname === hostname) {
          return {
            domainId: h.primaryDomain.domainId,
            hostname,
            domainStatus: h.primaryDomain.domainStatus,
            verificationStatus: h.primaryDomain.verificationStatus,
            hostelId: h.hostelId,
            hostelSlug: h.hostelSlug,
            displayName: h.hostelName,
            hostelStatus: h.hostelStatus,
            r2StoragePrefix: h.r2StoragePrefix,
            databaseConfiguration: h.database
              ? {
                  id: h.database.databaseConfigId,
                  neonProjectId: h.database.neonProjectId,
                  neonBranchId: null,
                  databaseName: h.database.databaseName,
                  secretReference: h.database.secretReference,
                  encryptedEnvelope: h.database.encryptedEnvelope,
                  keyVersion: h.database.keyVersion,
                  driverMode: 'NEON_HTTP',
                  status: h.database.configStatus,
                }
              : null,
          } satisfies DomainResolutionRecord;
        }
      }
      return null;
    },
  };

  const dnsAdapter: DnsTxtLookupAdapter = {
    async lookupTxtRecords(fqdn) {
      return txtRecordsByFqdn.get(fqdn) ?? [];
    },
  };

  const secretProvider = resolveSecretProvider(env);
  const healthService = new DatabaseHealthService({
    async inspectDatabase(url) {
      return {
        postgresVersion: 'PostgreSQL 18.7',
        databaseIdentity: url.includes('ctrl') ? 'control_db' : 'tenant_db',
        publicTables: url.includes('ctrl')
          ? [...EXPECTED_CONTROL_TABLES]
          : [...EXPECTED_HOSTEL_TABLES],
      };
    },
  });

  const hostelService = new HostelRegistryService(
    hostelRepo,
    healthService,
    secretProvider,
    env
  );
  const domainVerificationService = new DomainVerificationService(
    hostelRepo,
    dnsAdapter
  );

  const smHash = await hashPassword('SuperMaster!2026');
  const smSessions = new Map<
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
        passwordHash: smHash,
        status: 'ACTIVE',
      };
    },
    async findUserByEmail(email) {
      return email === 'owner@platform.test' ? this.findSuperMaster() : null;
    },
    async createSuperMasterUser() {
      throw new Error('Unexpected');
    },
    async updatePasswordHash() {},
    async updateLastLogin() {},
    async createSession(input) {
      const id = `sm-${smSessions.size + 1}`;
      smSessions.set(input.tokenHash, {
        sessionId: id,
        userId: input.platformUserId,
        csrfTokenHash: input.csrfTokenHash,
        issuedHost: input.issuedHost,
        expiresAt: input.expiresAt,
        revokedAt: null,
      });
      return { id };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = smSessions.get(tokenHash);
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
    async revokeSession() {},
    async revokeAllUserSessions() {},
    async recordAuditEvent() {},
  };

  const app = createApp({
    secretProvider,
    domainRegistryProvider: async () => domainRegistry,
    platformAuthServiceProvider: async () =>
      new SuperMasterAuthService(platformRepo),
    tenantAuthServiceRunner: async (c, fn) => {
      const ctx = c.get('tenantContext')!;
      const admin = adminHashes.get(ctx.tenantSlug)!;
      const student = studentAccounts.get(ctx.tenantSlug)!;
      const sessions = tenantSessions.get(ctx.tenantSlug)!;

      const repo: TenantAuthRepository = {
        async findAdminByEmail(email) {
          if (email !== admin.email) return null;
          return {
            id: admin.id,
            email: admin.email,
            fullName: `Admin (${ctx.tenantSlug})`,
            role: 'HOSTEL_ADMIN',
            passwordHash: admin.hash,
            status: 'ACTIVE',
          };
        },
        async findStudentByIdentifier(normalizedEmail, rawStudentCode) {
          if (
            normalizedEmail !== student.email &&
            rawStudentCode !== student.studentCode
          ) {
            return null;
          }
          return {
            id: student.id,
            email: student.email,
            fullName: student.fullName,
            role: 'STUDENT',
            passwordHash: student.hash,
            status: 'ACTIVE',
            studentProfileId: student.studentProfileId,
            studentCode: student.studentCode,
            residencyStatus: 'ACTIVE',
          };
        },
        async updatePasswordHash() {},
        async updateLastLogin() {},
        async createSession(input) {
          const id = `ts-${ctx.tenantSlug}-${sessions.size + 1}`;
          const isStudent = input.role === 'STUDENT';
          sessions.set(input.tokenHash, {
            sessionId: id,
            userId: input.hostelUserId,
            email: isStudent ? student.email : admin.email,
            fullName: isStudent ? student.fullName : `Admin (${ctx.tenantSlug})`,
            role: input.role,
            studentProfileId: isStudent ? student.studentProfileId : null,
            studentCode: isStudent ? student.studentCode : null,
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
            email: s.email,
            fullName: s.fullName,
            role: s.role,
            userStatus: 'ACTIVE',
            boundDomain: s.boundDomain,
            csrfTokenHash: s.csrfTokenHash,
            lastSeenAt: now,
            expiresAt: s.expiresAt,
            studentProfileId: s.studentProfileId,
            studentCode: s.studentCode,
            residencyStatus: s.role === 'STUDENT' ? 'ACTIVE' : null,
          };
        },
        async touchSession() {},
        async revokeSession() {},
        async revokeAllUserSessions() {},
      };
      return fn(new TenantAuthService(repo));
    },
    hostelRegistryServiceProvider: async () => hostelService,
    domainVerificationServiceProvider: async () => domainVerificationService,
  });

  // Sign in Super Master
  const smLogin = await app.request(
    'http://control.platform.test/api/platform/auth/login',
    {
      method: 'POST',
      headers: {
        Host: 'control.platform.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'owner@platform.test',
        password: 'SuperMaster!2026',
      }),
    },
    env
  );
  const { csrfToken: smCsrf } = (await smLogin.json()) as { csrfToken: string };
  const smCookie = smLogin.headers.get('set-cookie')!.split(';')[0]!;

  // Seed two isolated hostels via Control Plane API
  const regA = await app.request(
    'http://control.platform.test/api/platform/hostels',
    {
      method: 'POST',
      headers: {
        Host: 'control.platform.test',
        Cookie: smCookie,
        'X-CSRF-Token': smCsrf,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        hostelName: 'Alpha Residency',
        hostelSlug: 'hostel-a',
        customDomain: 'alpha.hostels.example',
        connectionUrl:
          'postgresql://u:PassA!@ep-alpha.ap-southeast-1.aws.neon.tech/db_a?sslmode=require',
      }),
    },
    env
  );
  const { hostel: hostelA } = (await regA.json()) as {
    hostel: { hostelId: string };
  };

  const regB = await app.request(
    'http://control.platform.test/api/platform/hostels',
    {
      method: 'POST',
      headers: {
        Host: 'control.platform.test',
        Cookie: smCookie,
        'X-CSRF-Token': smCsrf,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        hostelName: 'Beta Residency',
        hostelSlug: 'hostel-b',
        customDomain: 'beta.hostels.example',
        connectionUrl:
          'postgresql://u:PassB!@ep-beta.ap-southeast-1.aws.neon.tech/db_b?sslmode=require',
      }),
    },
    env
  );
  const { hostel: hostelB } = (await regB.json()) as {
    hostel: { hostelId: string };
  };

  return {
    app,
    env,
    smCookie,
    smCsrf,
    hostelAId: hostelA.hostelId,
    hostelBId: hostelB.hostelId,
    txtRecordsByFqdn,
  };
}

describe('Stage 03C.3 — Subdomain Verification, Tunnel Cookies & Tenant Auth Isolation', () => {
  it('requires real DNS TXT token verification (rejects CNAME-only / missing TXT) and gates subdomain login until verified and active', async () => {
    const h = await createSubdomainTestHarness();

    // 1. Before TXT verification, subdomain tenant login is rejected with 403 UNVERIFIED_DOMAIN
    const unverifiedLogin = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'alpha.hostels.example',
          Origin: 'https://alpha.hostels.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@alpha-hostel.example',
          password: 'AlphaAdmin!2026',
        }),
      },
      h.env
    );
    expect(unverifiedLogin.status).toBe(403);
    const unverifiedBody = (await unverifiedLogin.json()) as {
      error: { code: string };
    };
    expect(unverifiedBody.error.code).toBe('UNVERIFIED_DOMAIN');

    // 2. Fetch DNS TXT challenge -> verify without TXT record fails honestly
    const chRes = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${h.hostelAId}/domain/verification`,
      { headers: { Host: 'control.platform.test', Cookie: h.smCookie } },
      h.env
    );
    expect(chRes.status).toBe(200);
    const { challenge } = (await chRes.json()) as {
      challenge: { txtRecordName: string; txtRecordValue: string };
    };
    expect(challenge.txtRecordName).toBe('_hm-verify.alpha.hostels.example');
    expect(challenge.txtRecordValue).toMatch(/^hm-domain-verify=/);

    const failVerify = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${h.hostelAId}/domain/verify`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.smCookie,
          'X-CSRF-Token': h.smCsrf,
        },
      },
      h.env
    );
    const failVerifyBody = (await failVerify.json()) as { verified: boolean };
    expect(failVerifyBody.verified).toBe(false);

    // 3. Wrong TXT token fails
    h.txtRecordsByFqdn.set(challenge.txtRecordName, ['hm-domain-verify=wrong']);
    const wrongVerify = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${h.hostelAId}/domain/verify`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.smCookie,
          'X-CSRF-Token': h.smCsrf,
        },
      },
      h.env
    );
    expect(((await wrongVerify.json()) as { verified: boolean }).verified).toBe(
      false
    );

    // 4. Correct TXT token verifies domain -> hostel STILL blocked until activated
    h.txtRecordsByFqdn.set(challenge.txtRecordName, [challenge.txtRecordValue]);
    const okVerify = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${h.hostelAId}/domain/verify`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.smCookie,
          'X-CSRF-Token': h.smCsrf,
        },
      },
      h.env
    );
    expect(((await okVerify.json()) as { verified: boolean }).verified).toBe(
      true
    );

    // Activate Hostel A
    const actRes = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${h.hostelAId}/activate`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.smCookie,
          'X-CSRF-Token': h.smCsrf,
        },
      },
      h.env
    );
    expect(actRes.status).toBe(200);

    // 5. Now Hostel Admin authentication via subdomain + Cloudflare Tunnel headers succeeds
    // AND sets HttpOnly, SameSite=Lax, Secure cookie even when proxy uses http:// locally
    const okLogin = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'alpha.hostels.example',
          Origin: 'https://alpha.hostels.example',
          'X-Forwarded-Proto': 'https',
          'CF-Visitor': '{"scheme":"https"}',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@alpha-hostel.example',
          password: 'AlphaAdmin!2026',
        }),
      },
      h.env
    );
    expect(okLogin.status).toBe(200);

    const setCookieHeader = okLogin.headers.get('set-cookie')!;
    expect(setCookieHeader).toContain('hm_tenant_session=');
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('SameSite=Lax');
    expect(setCookieHeader).toContain('Path=/api/tenant');
    expect(setCookieHeader).toContain('Secure');

    const okLoginBody = (await okLogin.json()) as {
      authenticated: boolean;
      user: { role: string };
      tenant: { tenantId: string; canonicalDomain: string };
    };
    expect(okLoginBody.authenticated).toBe(true);
    expect(okLoginBody.user.role).toBe('HOSTEL_ADMIN');
    expect(okLoginBody.tenant.tenantId).toBe(h.hostelAId);
    expect(okLoginBody.tenant.canonicalDomain).toBe('alpha.hostels.example');
  });

  it('rejects invalid passwords, unknown hostnames, cross-hostel session reuse, and Control Plane vs Tenant Plane session crossing', async () => {
    const h = await createSubdomainTestHarness();

    // Verify and activate both Hostel A and Hostel B
    for (const hostelId of [h.hostelAId, h.hostelBId]) {
      const ch = await h.app.request(
        `http://control.platform.test/api/platform/hostels/${hostelId}/domain/verification`,
        { headers: { Host: 'control.platform.test', Cookie: h.smCookie } },
        h.env
      );
      const { challenge } = (await ch.json()) as {
        challenge: { txtRecordName: string; txtRecordValue: string };
      };
      h.txtRecordsByFqdn.set(challenge.txtRecordName, [
        challenge.txtRecordValue,
      ]);
      await h.app.request(
        `http://control.platform.test/api/platform/hostels/${hostelId}/domain/verify`,
        {
          method: 'POST',
          headers: {
            Host: 'control.platform.test',
            Cookie: h.smCookie,
            'X-CSRF-Token': h.smCsrf,
          },
        },
        h.env
      );
      await h.app.request(
        `http://control.platform.test/api/platform/hostels/${hostelId}/activate`,
        {
          method: 'POST',
          headers: {
            Host: 'control.platform.test',
            Cookie: h.smCookie,
            'X-CSRF-Token': h.smCsrf,
          },
        },
        h.env
      );
    }

    // 1. Invalid password rejected (401, no cookie)
    const badPw = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'alpha.hostels.example',
          Origin: 'https://alpha.hostels.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@alpha-hostel.example',
          password: 'WrongPassword!123',
        }),
      },
      h.env
    );
    expect(badPw.status).toBe(401);
    expect(badPw.headers.get('set-cookie')).toBeNull();

    // 2. Unknown hostname rejected (404 UNKNOWN_DOMAIN)
    const unknownHost = await h.app.request(
      'http://unknown.hostels.example/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'unknown.hostels.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@alpha-hostel.example',
          password: 'AlphaAdmin!2026',
        }),
      },
      h.env
    );
    expect(unknownHost.status).toBe(404);

    // 3. Log in to Hostel A -> obtain Hostel A cookie
    const loginA = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'alpha.hostels.example',
          Origin: 'https://alpha.hostels.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@alpha-hostel.example',
          password: 'AlphaAdmin!2026',
        }),
      },
      h.env
    );
    expect(loginA.status).toBe(200);
    const cookieA = loginA.headers.get('set-cookie')!.split(';')[0]!;

    // Plain HTTP local cookie check (without proxy HTTPS headers) omits Secure flag cleanly
    expect(loginA.headers.get('set-cookie')).not.toContain('; Secure');

    // 4. Cross-hostel isolation: Hostel A cookie rejected on Hostel B
    const crossHostelSession = await h.app.request(
      'http://beta.hostels.example/api/tenant/auth/session',
      { headers: { Host: 'beta.hostels.example', Cookie: cookieA } },
      h.env
    );
    expect(crossHostelSession.status).toBe(401);

    // 5. Super Master session cannot authenticate on tenant subdomain (401)
    const smOnTenant = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/session',
      { headers: { Host: 'alpha.hostels.example', Cookie: h.smCookie } },
      h.env
    );
    expect(smOnTenant.status).toBe(401);

    // 6. Tenant session cannot access Control Plane routes (401 on control host, 403 on tenant host)
    const tenantOnControlHost = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      { headers: { Host: 'control.platform.test', Cookie: cookieA } },
      h.env
    );
    expect(tenantOnControlHost.status).toBe(401);

    const platformOnTenantHost = await h.app.request(
      'http://alpha.hostels.example/api/platform/hostels',
      { headers: { Host: 'alpha.hostels.example', Cookie: cookieA } },
      h.env
    );
    expect(platformOnTenantHost.status).toBe(403);

    // 7. Student login via verified subdomain resolves Hostel A DB, enforces Secure via tunnel,
    // blocks invalid student password, blocks admin route access, and blocks cross-hostel reuse.
    const badStudentPw = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: {
          Host: 'alpha.hostels.example',
          Origin: 'https://alpha.hostels.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: 'SSR-2026-001',
          password: 'WrongStudent!123',
        }),
      },
      h.env
    );
    expect(badStudentPw.status).toBe(401);

    const okStudentLogin = await h.app.request(
      'http://alpha.hostels.example/api/tenant/auth/student/login',
      {
        method: 'POST',
        headers: {
          Host: 'alpha.hostels.example',
          Origin: 'https://alpha.hostels.example',
          'CF-Visitor': '{"scheme":"https"}',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: 'SSR-2026-001',
          password: 'AlphaStudent!2026',
        }),
      },
      h.env
    );
    expect(okStudentLogin.status).toBe(200);
    const studentCookie = okStudentLogin.headers.get('set-cookie')!;
    expect(studentCookie).toContain('hm_tenant_session=');
    expect(studentCookie).toContain('Secure');

    const studentBody = (await okStudentLogin.json()) as {
      authenticated: boolean;
      user: { role: string; studentCode: string };
      tenant: { tenantId: string };
    };
    expect(studentBody.authenticated).toBe(true);
    expect(studentBody.user.role).toBe('STUDENT');
    expect(studentBody.user.studentCode).toBe('SSR-2026-001');
    expect(studentBody.tenant.tenantId).toBe(h.hostelAId);

    const studentCookiePair = studentCookie.split(';')[0]!;
    const studentSelfCheck = await h.app.request(
      'http://alpha.hostels.example/api/tenant/student/session',
      { headers: { Host: 'alpha.hostels.example', Cookie: studentCookiePair } },
      h.env
    );
    expect(studentSelfCheck.status).toBe(200);

    const studentOnAdminRoute = await h.app.request(
      'http://alpha.hostels.example/api/tenant/admin/session',
      { headers: { Host: 'alpha.hostels.example', Cookie: studentCookiePair } },
      h.env
    );
    expect(studentOnAdminRoute.status).toBe(403);

    const studentOnHostelB = await h.app.request(
      'http://beta.hostels.example/api/tenant/student/session',
      { headers: { Host: 'beta.hostels.example', Cookie: studentCookiePair } },
      h.env
    );
    expect(studentOnHostelB.status).toBe(401);
  });
});
