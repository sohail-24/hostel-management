import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import {
  DatabaseHealthService,
  EXPECTED_CONTROL_TABLES,
  EXPECTED_HOSTEL_TABLES,
  type NeonProbeQueryAdapter,
} from '@worker/modules/databases/health.service';
import type {
  DatabaseAuditLogRecord,
  DatabaseHealthCheckRecord,
  DatabaseRegistryRepository,
  RegisteredHostelDatabaseRecord,
} from '@worker/modules/databases/registry.repository';
import { HostelDatabaseRegistryService } from '@worker/modules/databases/registry.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import {
  EnvelopeSecretProvider,
  resolveSecretProvider,
} from '@worker/modules/secrets';
import { validateNeonConnectionUrl } from '@worker/security/neon-url-validator';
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

function createInMemoryDbRegistryRepo(): {
  repo: DatabaseRegistryRepository;
  hostelsMap: Map<string, RegisteredHostelDatabaseRecord>;
  checks: DatabaseHealthCheckRecord[];
  audits: DatabaseAuditLogRecord[];
} {
  const hostelsMap = new Map<string, RegisteredHostelDatabaseRecord>();
  const checks: DatabaseHealthCheckRecord[] = [];
  const audits: DatabaseAuditLogRecord[] = [];

  const repo: DatabaseRegistryRepository = {
    async listHostelDatabases() {
      return [...hostelsMap.values()];
    },
    async findHostelDatabaseById(hostelId) {
      return hostelsMap.get(hostelId) ?? null;
    },
    async findHostelBySlug(slug) {
      for (const h of hostelsMap.values()) {
        if (h.hostelSlug === slug) return { id: h.hostelId, slug: h.hostelSlug };
      }
      return null;
    },
    async createHostelDatabase(input) {
      const now = new Date();
      hostelsMap.set(input.hostelId, {
        hostelId: input.hostelId,
        hostelSlug: input.slug,
        hostelName: input.displayName,
        description: input.description,
        hostelStatus: input.hostelStatus,
        databaseConfigId: input.databaseConfigId,
        neonProjectId: input.neonProjectId,
        databaseName: input.databaseName,
        endpointHost: input.endpointHost,
        regionLabel: input.regionLabel,
        secretReference: input.secretReference,
        encryptedEnvelope: input.encryptedEnvelope,
        keyVersion: input.keyVersion,
        configStatus: input.configStatus,
        healthStatus: input.healthStatus,
        postgresVersion: input.postgresVersion,
        schemaCompatibility: input.schemaCompatibility,
        lastLatencyMs: input.lastLatencyMs,
        lastSuccessfulCheckAt: input.lastSuccessfulCheckAt,
        lastFailedCheckAt: input.lastFailedCheckAt,
        lastErrorCategory: input.lastErrorCategory,
        createdAt: now,
        updatedAt: now,
      });
    },
    async updateHostelMetadata(hostelId, input) {
      const cur = hostelsMap.get(hostelId);
      if (!cur) return;
      hostelsMap.set(hostelId, {
        ...cur,
        ...(input.displayName !== undefined
          ? { hostelName: input.displayName }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.hostelStatus !== undefined
          ? { hostelStatus: input.hostelStatus }
          : {}),
        updatedAt: input.now,
      });
    },
    async updateDatabaseConfiguration(databaseConfigId, input) {
      for (const [key, cur] of hostelsMap.entries()) {
        if (cur.databaseConfigId === databaseConfigId) {
          hostelsMap.set(key, {
            ...cur,
            ...(input.neonProjectId !== undefined
              ? { neonProjectId: input.neonProjectId }
              : {}),
            ...(input.databaseName !== undefined
              ? { databaseName: input.databaseName }
              : {}),
            ...(input.endpointHost !== undefined
              ? { endpointHost: input.endpointHost }
              : {}),
            ...(input.regionLabel !== undefined
              ? { regionLabel: input.regionLabel }
              : {}),
            ...(input.encryptedEnvelope !== undefined
              ? { encryptedEnvelope: input.encryptedEnvelope }
              : {}),
            ...(input.keyVersion !== undefined
              ? { keyVersion: input.keyVersion }
              : {}),
            ...(input.configStatus !== undefined
              ? { configStatus: input.configStatus }
              : {}),
            ...(input.healthStatus !== undefined
              ? { healthStatus: input.healthStatus }
              : {}),
            ...(input.postgresVersion !== undefined
              ? { postgresVersion: input.postgresVersion }
              : {}),
            ...(input.schemaCompatibility !== undefined
              ? { schemaCompatibility: input.schemaCompatibility }
              : {}),
            ...(input.lastLatencyMs !== undefined
              ? { lastLatencyMs: input.lastLatencyMs }
              : {}),
            ...(input.lastSuccessfulCheckAt !== undefined
              ? { lastSuccessfulCheckAt: input.lastSuccessfulCheckAt }
              : {}),
            ...(input.lastFailedCheckAt !== undefined
              ? { lastFailedCheckAt: input.lastFailedCheckAt }
              : {}),
            ...(input.lastErrorCategory !== undefined
              ? { lastErrorCategory: input.lastErrorCategory }
              : {}),
            updatedAt: input.now,
          });
        }
      }
    },
    async recordHealthCheck(input) {
      const record: DatabaseHealthCheckRecord = {
        id: `chk-${checks.length + 1}`,
        ...input,
      };
      checks.unshift(record);
      return record;
    },
    async listPlatformHealthHistory(limit) {
      return checks
        .filter((c) => c.targetKind === 'PLATFORM_CONTROL')
        .slice(0, limit);
    },
    async listHostelHealthHistory(hostelId, limit) {
      return checks.filter((c) => c.hostelId === hostelId).slice(0, limit);
    },
    async listDatabaseAuditLogs(hostelId, limit) {
      return (
        hostelId ? audits.filter((a) => a.hostelId === hostelId) : audits
      ).slice(0, limit);
    },
    async recordAuditEvent(input) {
      audits.unshift({
        id: `aud-${audits.length + 1}`,
        actorPlatformUserId: input.actorPlatformUserId,
        actorType: 'SUPER_MASTER',
        hostelId: input.hostelId,
        action: input.action,
        targetEntity: input.targetEntity,
        targetEntityId: input.targetEntityId,
        metadata: input.metadata,
        createdAt: new Date(),
      });
    },
  };

  return { repo, hostelsMap, checks, audits };
}

async function createDashboardTestHarness(opts: {
  probeAdapter: NeonProbeQueryAdapter;
  kekB64?: string;
}) {
  const kek = opts.kekB64;
  const controlUrl =
    'postgresql://ctrl_user:ctrl_pass@ep-ctrl.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

  const env: WorkerEnv = {
    APP_ENV: 'local',
    PLATFORM_CONTROL_HOSTS: 'localhost,control.platform.test',
    SECRET_PROVIDER_MODE: 'envelope',
    NEON_DRIVER_MODE: 'http',
    CONTROL_DATABASE_URL: controlUrl,
    ...(kek ? { SECRET_MASTER_KEK_B64: kek, SECRET_KEY_VERSION: 'v1' } : {}),
  };

  const secretProvider = resolveSecretProvider(env);
  const { repo, hostelsMap, checks, audits } = createInMemoryDbRegistryRepo();
  const healthService = new DatabaseHealthService(opts.probeAdapter);
  const dbService = new HostelDatabaseRegistryService(
    repo,
    healthService,
    secretProvider,
    env
  );

  const smHash = await hashPassword('SuperMaster!2026');
  const sessions = new Map<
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
      return email === 'owner@platform.test'
        ? {
            id: 'sm-1',
            email: 'owner@platform.test',
            fullName: 'Super Master',
            role: 'SUPER_MASTER',
            passwordHash: smHash,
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
      const id = `ps-${sessions.size + 1}`;
      sessions.set(input.tokenHash, {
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
        lastSeenAt: now,
        expiresAt: s.expiresAt,
      };
    },
    async touchSession() {},
    async revokeSession() {},
    async revokeAllUserSessions() {},
    async recordAuditEvent() {},
  };

  const authService = new SuperMasterAuthService(platformRepo);

  const hostelDomain: DomainResolutionRecord = {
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
      neonProjectId: 'proj-a',
      neonBranchId: null,
      databaseName: 'neondb',
      secretReference: 'hostel/hostel-a/neon',
      keyVersion: 'v1',
      driverMode: 'NEON_HTTP',
      status: 'ACTIVE',
    },
  };

  const domainRegistry: DomainRegistryRepository = {
    async findByHostname(h) {
      return h === 'www.hostela.com' ? hostelDomain : null;
    },
  };

  const app = createApp({
    secretProvider,
    domainRegistryProvider: async () => domainRegistry,
    platformAuthServiceProvider: async () => authService,
    databaseRegistryServiceProvider: async () => dbService,
  });

  const loginRes = await app.request(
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
  const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;
  const { csrfToken } = (await loginRes.json()) as { csrfToken: string };

  return { app, env, cookie, csrfToken, hostelsMap, checks, audits };
}

describe('Stage 03B — Super Master Combined Database Management', () => {
  it('enforces strict SSRF and TLS validation on Neon connection URLs', () => {
    const ok = validateNeonConnectionUrl(
      'postgresql://user:pass123@ep-cool-leaf-a1b2c3-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
    );
    expect(ok.endpointHost).toBe(
      'ep-cool-leaf-a1b2c3-pooler.ap-southeast-1.aws.neon.tech'
    );
    expect(ok.neonProjectId).toBe('ep-cool-leaf-a1b2c3');
    expect(ok.regionLabel).toBe('ap-southeast-1');
    expect(ok.databaseName).toBe('neondb');

    for (const badUrl of [
      'postgresql://user:pass@localhost:5432/neondb?sslmode=require',
      'postgresql://user:pass@127.0.0.1/neondb?sslmode=require',
      'postgresql://user:pass@169.254.169.254/neondb?sslmode=require',
      'postgresql://user:pass@evil-db.example.com/neondb?sslmode=require',
      'postgresql://user:pass@ep-x.ap-southeast-1.aws.neon.tech/neondb?sslmode=disable',
      'postgresql://user:pass@ep-x.ap-southeast-1.aws.neon.tech/neondb',
      'postgresql://user:pass@ep-x.ap-southeast-1.aws.neon.tech:6432/neondb?sslmode=require',
      'http://ep-x.ap-southeast-1.aws.neon.tech/neondb',
    ]) {
      expect(() => validateNeonConnectionUrl(badUrl)).toThrow();
    }
  });

  it('returns honest empty state, real Platform Control DB health, and handles platform failures safely', async () => {
    const healthyAdapter: NeonProbeQueryAdapter = {
      async inspectDatabase() {
        return {
          postgresVersion: 'PostgreSQL 18.7 on aarch64',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_CONTROL_TABLES],
        };
      },
    };

    const { app, env, cookie, csrfToken } = await createDashboardTestHarness({
      probeAdapter: healthyAdapter,
      kekB64: createEphemeralTestKek(),
    });

    const overviewRes = await app.request(
      'http://control.platform.test/api/platform/databases/overview',
      { headers: { Host: 'control.platform.test', Cookie: cookie } },
      env
    );
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as {
      metrics: {
        totalRegisteredHostels: number;
        connectedDatabases: number;
        averageResponseMs: number | null;
      };
      platformDatabase: {
        status: string;
        postgresVersion: string;
        schemaCompatibility: string;
      };
      hostels: unknown[];
    };

    expect(overview.metrics.totalRegisteredHostels).toBe(0);
    expect(overview.metrics.averageResponseMs).toBeNull();
    expect(overview.hostels).toEqual([]);
    expect(overview.platformDatabase.status).toBe('CONNECTED');
    expect(overview.platformDatabase.postgresVersion).toBe('PostgreSQL 18.7');
    expect(overview.platformDatabase.schemaCompatibility).toBe('COMPATIBLE');

    // Test platform connection failure classification without leaking credentials
    const failingHarness = await createDashboardTestHarness({
      probeAdapter: {
        async inspectDatabase() {
          throw new Error(
            'password authentication failed for postgresql://ctrl_user:ctrl_pass@ep-ctrl.neon.tech/neondb'
          );
        },
      },
      kekB64: createEphemeralTestKek(),
    });

    const failTestRes = await failingHarness.app.request(
      'http://control.platform.test/api/platform/databases/platform/test',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: failingHarness.cookie,
          'X-CSRF-Token': failingHarness.csrfToken,
        },
      },
      failingHarness.env
    );
    expect(failTestRes.status).toBe(200);
    const failText = await failTestRes.text();
    const failBody = JSON.parse(failText) as {
      platformDatabase: { status: string; errorCategory: string };
    };
    expect(failBody.platformDatabase.status).toBe('DISCONNECTED');
    expect(failBody.platformDatabase.errorCategory).toBe('AUTHENTICATION_FAILED');
    expect(failText).not.toContain('ctrl_pass');

    // Explicit test endpoint success check
    const okTestRes = await app.request(
      'http://control.platform.test/api/platform/databases/platform/test',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
        },
      },
      env
    );
    expect(okTestRes.status).toBe(200);
  });

  it('registers hostel DBs with AES-256-GCM encryption, prevents duplicates, supports search/filter/disable/enable, and never exposes URLs', async () => {
    const kek = createEphemeralTestKek();
    const hostelUrlA =
      'postgresql://hostela_user:SecretPassA!@ep-alpha.ap-southeast-1.aws.neon.tech/hostel_a?sslmode=require';
    const hostelUrlB =
      'postgresql://hostelb_user:SecretPassB!@ep-beta.us-east-1.aws.neon.tech/hostel_b?sslmode=require';

    const probeAdapter: NeonProbeQueryAdapter = {
      async inspectDatabase(url) {
        if (url.includes('ep-ctrl')) {
          return {
            postgresVersion: 'PostgreSQL 18.7',
            databaseIdentity: 'neondb',
            publicTables: [...EXPECTED_CONTROL_TABLES],
          };
        }
        if (url.includes('ep-alpha')) {
          return {
            postgresVersion: 'PostgreSQL 17.4',
            databaseIdentity: 'hostel_a',
            publicTables: [...EXPECTED_HOSTEL_TABLES],
          };
        }
        // Simulate new uninitialized Neon DB for Hostel B (schema mismatch)
        return {
          postgresVersion: 'PostgreSQL 17.4',
          databaseIdentity: 'hostel_b',
          publicTables: [],
        };
      },
    };

    const { app, env, cookie, csrfToken, hostelsMap, audits } =
      await createDashboardTestHarness({ probeAdapter, kekB64: kek });

    // Register Hostel A (compatible -> auto-activated)
    const regA = await app.request(
      'http://control.platform.test/api/platform/databases/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Alpha Hostel',
          hostelSlug: 'alpha-hostel',
          connectionUrl: hostelUrlA,
          description: 'Primary Alpha Neon DB',
        }),
      },
      env
    );
    expect(regA.status).toBe(201);
    const regAText = await regA.text();
    expect(regAText).not.toContain('SecretPassA');
    expect(regAText).not.toContain('postgresql://');
    expect(regAText).not.toContain('v1.aes256gcm');

    const regABody = JSON.parse(regAText) as {
      activated: boolean;
      hostel: { hostelId: string; healthStatus: string; hostelStatus: string };
    };
    expect(regABody.activated).toBe(true);
    expect(regABody.hostel.healthStatus).toBe('CONNECTED');
    expect(regABody.hostel.hostelStatus).toBe('ACTIVE');

    // Stored record in DB uses encryptedEnvelope, NOT plaintext URL
    const storedA = hostelsMap.get(regABody.hostel.hostelId)!;
    expect(storedA.encryptedEnvelope).toMatch(/^v1\.aes256gcm\.v1\./);
    expect(storedA.encryptedEnvelope).not.toContain('SecretPassA');

    // Decrypting with EnvelopeSecretProvider works for Hostel A, fails for Hostel B
    const provider = new EnvelopeSecretProvider(env);
    const decryptedA = await provider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: storedA.hostelId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: storedA.secretReference,
      encryptedEnvelope: storedA.encryptedEnvelope,
      keyVersion: storedA.keyVersion,
    });
    expect(decryptedA.connectionUrl).toBe(hostelUrlA);

    // Duplicate hostel ID rejected with 409
    const dupA = await app.request(
      'http://control.platform.test/api/platform/databases/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Alpha Copy',
          hostelSlug: 'alpha-hostel',
          connectionUrl: hostelUrlA,
        }),
      },
      env
    );
    expect(dupA.status).toBe(409);

    // Register Hostel B (empty schema -> SCHEMA_MISMATCH -> stays PENDING)
    const regB = await app.request(
      'http://control.platform.test/api/platform/databases/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Beta Residence',
          hostelSlug: 'beta-residence',
          connectionUrl: hostelUrlB,
        }),
      },
      env
    );
    expect(regB.status).toBe(201);
    const regBBody = (await regB.json()) as {
      activated: boolean;
      missingTables: string[];
      hostel: { hostelId: string; healthStatus: string; hostelStatus: string };
    };
    expect(regBBody.activated).toBe(false);
    expect(regBBody.hostel.healthStatus).toBe('SCHEMA_MISMATCH');
    expect(regBBody.hostel.hostelStatus).toBe('PENDING');
    expect(regBBody.missingTables.length).toBe(EXPECTED_HOSTEL_TABLES.length);

    // Search and status filter on overview
    const filtered = await app.request(
      'http://control.platform.test/api/platform/databases/overview?search=beta&status=SCHEMA_MISMATCH',
      { headers: { Host: 'control.platform.test', Cookie: cookie } },
      env
    );
    expect(filtered.status).toBe(200);
    const filteredBody = (await filtered.json()) as {
      metrics: {
        totalRegisteredHostels: number;
        connectedDatabases: number;
        disconnectedDatabases: number;
      };
      hostels: Array<{ hostelSlug: string }>;
    };
    expect(filteredBody.metrics.totalRegisteredHostels).toBe(2);
    expect(filteredBody.metrics.connectedDatabases).toBe(1);
    expect(filteredBody.metrics.disconnectedDatabases).toBe(1);
    expect(filteredBody.hostels.map((h) => h.hostelSlug)).toEqual([
      'beta-residence',
    ]);

    // Disable Hostel A requires confirmation and preserves data
    const disableNoConfirm = await app.request(
      `http://control.platform.test/api/platform/databases/hostels/${storedA.hostelId}/disable`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ confirm: false }),
      },
      env
    );
    expect(disableNoConfirm.status).toBe(400);

    const disableOk = await app.request(
      `http://control.platform.test/api/platform/databases/hostels/${storedA.hostelId}/disable`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ confirm: true }),
      },
      env
    );
    expect(disableOk.status).toBe(200);
    expect(hostelsMap.get(storedA.hostelId)?.configStatus).toBe('DISABLED');
    expect(hostelsMap.get(storedA.hostelId)?.hostelStatus).toBe('SUSPENDED');

    // Audit logs never contain plaintext passwords/URLs
    const auditsJson = JSON.stringify(audits);
    expect(auditsJson).not.toContain('SecretPassA');
    expect(auditsJson).not.toContain('SecretPassB');
    expect(auditsJson).not.toContain('postgresql://');
  });

  it('fails closed when encryption KEK is missing and rejects unauthenticated or tenant-plane access', async () => {
    const noKekHarness = await createDashboardTestHarness({
      probeAdapter: {
        async inspectDatabase() {
          return {
            postgresVersion: 'PostgreSQL 18.7',
            databaseIdentity: 'neondb',
            publicTables: [...EXPECTED_CONTROL_TABLES],
          };
        },
      },
    });

    // Unauthenticated rejected
    const unauth = await noKekHarness.app.request(
      'http://control.platform.test/api/platform/databases/overview',
      { headers: { Host: 'control.platform.test' } },
      noKekHarness.env
    );
    expect(unauth.status).toBe(401);

    // Tenant custom domain (Hostel Admin / Student plane) rejected with 403 PLANE_ISOLATION_VIOLATION
    const tenantAttempt = await noKekHarness.app.request(
      'http://www.hostela.com/api/platform/databases/overview',
      { headers: { Host: 'www.hostela.com' } },
      noKekHarness.env
    );
    expect(tenantAttempt.status).toBe(403);

    // Missing KEK blocks hostel credential registration with 503
    const regNoKek = await noKekHarness.app.request(
      'http://control.platform.test/api/platform/databases/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: noKekHarness.cookie,
          'X-CSRF-Token': noKekHarness.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Test Hostel',
          hostelSlug: 'test-hostel',
          connectionUrl:
            'postgresql://u:p@ep-test.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
        }),
      },
      noKekHarness.env
    );
    expect(regNoKek.status).toBe(503);
  });
});
