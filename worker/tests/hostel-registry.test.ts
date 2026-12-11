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
} from '@worker/modules/databases/registry.repository';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import type {
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from '@worker/modules/hostels/registry.repository';
import { HostelRegistryService } from '@worker/modules/hostels/registry.service';
import {
  EnvelopeSecretProvider,
  resolveSecretProvider,
} from '@worker/modules/secrets';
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

function createInMemoryHostelRegistryRepo() {
  const hostelsMap = new Map<string, RegisteredHostelRecord>();
  const checks: DatabaseHealthCheckRecord[] = [];
  const audits: DatabaseAuditLogRecord[] = [];

  const repo: HostelRegistryRepository = {
    async listHostels() {
      return [...hostelsMap.values()];
    },
    async findHostelById(hostelId) {
      return hostelsMap.get(hostelId) ?? null;
    },
    async findHostelBySlug(slug) {
      for (const h of hostelsMap.values()) {
        if (h.hostelSlug === slug) {
          return { id: h.hostelId, slug: h.hostelSlug };
        }
      }
      return null;
    },
    async findDomainByHostname(hostname) {
      for (const h of hostelsMap.values()) {
        if (h.primaryDomain && h.primaryDomain.hostname === hostname) {
          return {
            id: h.primaryDomain.domainId,
            hostelId: h.hostelId,
            hostname: h.primaryDomain.hostname,
          };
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
        initialAdminCreated: false,
        initialAdminCreatedAt: null,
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
              verificationToken: null,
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
              schemaVersion: null,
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
      if (input.domainMutation) {
        const dm = input.domainMutation;
        if (dm.action === 'DELETE') {
          nextDomain = null;
        } else if (dm.domainId && dm.hostname) {
          nextDomain = {
            domainId: dm.domainId,
            hostname: dm.hostname,
            isPrimary: true,
            verificationStatus: 'PENDING',
            verificationToken: null,
            sslStatus: 'PENDING',
            domainStatus: 'ACTIVE',
            verifiedAt: null,
            updatedAt: input.now,
          };
        }
      }

      let nextDb = cur.database;
      if (input.databaseMutation) {
        const dbm = input.databaseMutation;
        nextDb = {
          databaseConfigId: dbm.databaseConfigId,
          neonProjectId: dbm.neonProjectId,
          databaseName: dbm.databaseName,
          endpointHost: dbm.endpointHost,
          regionLabel: dbm.regionLabel,
          secretReference: dbm.secretReference,
          encryptedEnvelope: dbm.encryptedEnvelope,
          keyVersion: dbm.keyVersion,
          schemaVersion: null,
          configStatus: dbm.configStatus,
          healthStatus: dbm.healthStatus,
          postgresVersion: dbm.postgresVersion,
          schemaCompatibility: dbm.schemaCompatibility,
          lastLatencyMs: dbm.lastLatencyMs,
          lastSuccessfulCheckAt: dbm.lastSuccessfulCheckAt,
          lastFailedCheckAt: dbm.lastFailedCheckAt,
          lastErrorCategory: dbm.lastErrorCategory,
          updatedAt: input.now,
        };
      } else if (input.databaseHealthPatch && nextDb) {
        nextDb = {
          ...nextDb,
          ...(input.databaseHealthPatch.configStatus !== undefined
            ? { configStatus: input.databaseHealthPatch.configStatus }
            : {}),
          ...(input.databaseHealthPatch.schemaVersion !== undefined
            ? { schemaVersion: input.databaseHealthPatch.schemaVersion }
            : {}),
          healthStatus: input.databaseHealthPatch.healthStatus,
          postgresVersion: input.databaseHealthPatch.postgresVersion,
          schemaCompatibility: input.databaseHealthPatch.schemaCompatibility,
          lastLatencyMs: input.databaseHealthPatch.lastLatencyMs,
          ...(input.databaseHealthPatch.lastSuccessfulCheckAt !== undefined
            ? {
                lastSuccessfulCheckAt:
                  input.databaseHealthPatch.lastSuccessfulCheckAt,
              }
            : {}),
          ...(input.databaseHealthPatch.lastFailedCheckAt !== undefined
            ? {
                lastFailedCheckAt:
                  input.databaseHealthPatch.lastFailedCheckAt,
              }
            : {}),
          lastErrorCategory: input.databaseHealthPatch.lastErrorCategory,
          updatedAt: input.now,
        };
      }

      hostelsMap.set(input.hostelId, {
        ...cur,
        ...(input.displayName !== undefined
          ? { hostelName: input.displayName }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.contactEmail !== undefined
          ? { contactEmail: input.contactEmail }
          : {}),
        ...(input.contactPhone !== undefined
          ? { contactPhone: input.contactPhone }
          : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.brandingConfig !== undefined
          ? { brandingConfig: input.brandingConfig }
          : {}),
        ...(input.hostelStatus !== undefined
          ? { hostelStatus: input.hostelStatus }
          : {}),
        ...(input.onboardingStatus !== undefined
          ? { onboardingStatus: input.onboardingStatus }
          : {}),
        ...(input.neonProjectRef !== undefined
          ? { neonProjectRef: input.neonProjectRef }
          : {}),
        ...(input.r2QuotaBytes !== undefined
          ? { r2QuotaBytes: input.r2QuotaBytes }
          : {}),
        ...(input.initialAdminCreated !== undefined
          ? { initialAdminCreated: input.initialAdminCreated }
          : {}),
        ...(input.initialAdminCreatedAt !== undefined
          ? { initialAdminCreatedAt: input.initialAdminCreatedAt }
          : {}),
        ...(input.activatedAt !== undefined
          ? { activatedAt: input.activatedAt }
          : {}),
        ...(input.suspendedAt !== undefined
          ? { suspendedAt: input.suspendedAt }
          : {}),
        updatedAt: input.now,
        primaryDomain: nextDomain,
        database: nextDb,
      });
    },
    async recordHealthCheck(input) {
      const record: DatabaseHealthCheckRecord = {
        id: `chk-${checks.length + 1}`,
        ...input,
      };
      checks.unshift(record);
      return record;
    },
    async listHostelHealthHistory(hostelId, limit) {
      return checks.filter((c) => c.hostelId === hostelId).slice(0, limit);
    },
    async listHostelAuditLogs(hostelId, limit) {
      return audits.filter((a) => a.hostelId === hostelId).slice(0, limit);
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

async function createHostelRegistryHarness(opts: {
  probeAdapter?: NeonProbeQueryAdapter;
  kekB64?: string;
} = {}) {
  const controlUrl =
    'postgresql://ctrl_user:ctrl_pass@ep-ctrl.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

  const env: WorkerEnv = {
    APP_ENV: 'local',
    PLATFORM_CONTROL_HOSTS: 'localhost,control.platform.test',
    SECRET_PROVIDER_MODE: 'envelope',
    NEON_DRIVER_MODE: 'http',
    CONTROL_DATABASE_URL: controlUrl,
    ...(opts.kekB64
      ? { SECRET_MASTER_KEK_B64: opts.kekB64, SECRET_KEY_VERSION: 'v1' }
      : {}),
  };

  const probeAdapter: NeonProbeQueryAdapter = opts.probeAdapter ?? {
    async inspectDatabase(url) {
      if (url.includes('ep-ctrl')) {
        return {
          postgresVersion: 'PostgreSQL 18.7',
          databaseIdentity: 'neondb',
          publicTables: [...EXPECTED_CONTROL_TABLES],
        };
      }
      if (url.includes('ep-empty')) {
        return {
          postgresVersion: 'PostgreSQL 17.4',
          databaseIdentity: 'neondb',
          publicTables: [],
        };
      }
      return {
        postgresVersion: 'PostgreSQL 17.4',
        databaseIdentity: 'hostel_db',
        publicTables: [...EXPECTED_HOSTEL_TABLES],
      };
    },
  };

  const secretProvider = resolveSecretProvider(env);
  const { repo, hostelsMap, checks, audits } = createInMemoryHostelRegistryRepo();
  const healthService = new DatabaseHealthService(probeAdapter);
  const hostelService = new HostelRegistryService(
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
      const id = `sess-${sessions.size + 1}`;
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

  const tenantDomainRecord: DomainResolutionRecord = {
    domainId: 'dom-tenant',
    hostname: 'www.existinghostel.com',
    domainStatus: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    hostelId: '11111111-1111-4111-8111-111111111111',
    hostelSlug: 'existing-hostel',
    displayName: 'Existing Hostel',
    hostelStatus: 'ACTIVE',
    r2StoragePrefix: 'existing-hostel/',
    databaseConfiguration: {
      id: 'db-tenant',
      neonProjectId: 'ep-tenant',
      neonBranchId: null,
      databaseName: 'tenant_db',
      secretReference: 'hostel/existing/url',
      keyVersion: 'v1',
      driverMode: 'NEON_HTTP',
      status: 'ACTIVE',
    },
  };

  const domainRegistry: DomainRegistryRepository = {
    async findByHostname(hostname) {
      return hostname === 'www.existinghostel.com' ? tenantDomainRecord : null;
    },
  };

  const app = createApp({
    secretProvider,
    domainRegistryProvider: async () => domainRegistry,
    platformAuthServiceProvider: async () =>
      new SuperMasterAuthService(platformRepo),
    hostelRegistryServiceProvider: async () => hostelService,
  });

  const loginRes = await app.request(
    'http://control.platform.test/api/platform/auth/login',
    {
      method: 'POST',
      headers: {
        Host: 'control.platform.test',
        Origin: 'http://control.platform.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'owner@platform.test',
        password: 'SuperMaster!2026',
      }),
    },
    env
  );
  const loginBody = (await loginRes.json()) as { csrfToken: string };
  const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;

  return {
    app,
    env,
    cookie,
    csrfToken: loginBody.csrfToken,
    hostelsMap,
    checks,
    audits,
  };
}

describe('Super Master Hostel Registry & Onboarding (Stage 03C.1)', () => {
  it('enforces SUPER_MASTER authorization, CSRF protection, and Control Plane isolation', async () => {
    const kek = createEphemeralTestKek();
    const { app, env, cookie } = await createHostelRegistryHarness({
      kekB64: kek,
    });

    // Unauthenticated rejected (401)
    const unauth = await app.request(
      'http://control.platform.test/api/platform/hostels',
      { headers: { Host: 'control.platform.test' } },
      env
    );
    expect(unauth.status).toBe(401);

    // Tenant plane (Hostel Admin / Student domain) rejected (403 PLANE_ISOLATION_VIOLATION)
    const tenantPlane = await app.request(
      'http://www.existinghostel.com/api/platform/hostels',
      {
        headers: {
          Host: 'www.existinghostel.com',
          Cookie: cookie,
        },
      },
      env
    );
    expect(tenantPlane.status).toBe(403);

    // Missing CSRF token on POST rejected (403)
    const noCsrf = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'No CSRF Hostel',
          hostelSlug: 'no-csrf-hostel',
        }),
      },
      env
    );
    expect(noCsrf.status).toBe(403);
  });

  it('supports incomplete onboarding saves (DRAFT / DATABASE_PENDING / DATABASE_CONNECTED / DOMAIN_PENDING) without fabricating readiness', async () => {
    const kek = createEphemeralTestKek();
    const { app, env, cookie, csrfToken, hostelsMap, audits } =
      await createHostelRegistryHarness({ kekB64: kek });

    // 1. Metadata-only save -> DRAFT
    const draftRes = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Pilot North Wing',
          hostelSlug: 'pilot-north-wing',
          description: 'First onboarding draft',
          contactEmail: 'ops@northwing.example',
          contactPhone: '+91 9876501234',
          address: 'Sector 12, Bengaluru',
          primaryColor: '#0f172a',
          secondaryColor: '#d97706',
        }),
      },
      env
    );
    expect(draftRes.status).toBe(201);
    const draftBody = (await draftRes.json()) as {
      hostel: {
        hostelId: string;
        onboardingStatus: string;
        hostelStatus: string;
        database: unknown;
        domain: unknown;
        readiness: {
          readyForAdminBootstrap: boolean;
          readyForActivation: boolean;
        };
      };
    };
    expect(draftBody.hostel.onboardingStatus).toBe('DRAFT');
    expect(draftBody.hostel.hostelStatus).toBe('PENDING');
    expect(draftBody.hostel.database).toBeNull();
    expect(draftBody.hostel.domain).toBeNull();
    expect(draftBody.hostel.readiness.readyForAdminBootstrap).toBe(false);
    expect(draftBody.hostel.readiness.readyForActivation).toBe(false);

    // 2. Domain added without DB -> DATABASE_PENDING
    const addDomainRes = await app.request(
      `http://control.platform.test/api/platform/hostels/${draftBody.hostel.hostelId}`,
      {
        method: 'PATCH',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customDomain: 'northwing.example.com',
        }),
      },
      env
    );
    expect(addDomainRes.status).toBe(200);
    const addDomainBody = (await addDomainRes.json()) as {
      hostel: {
        onboardingStatus: string;
        domain: { hostname: string; verificationStatus: string } | null;
      };
    };
    expect(addDomainBody.hostel.onboardingStatus).toBe('DATABASE_PENDING');
    expect(addDomainBody.hostel.domain?.hostname).toBe('northwing.example.com');
    expect(addDomainBody.hostel.domain?.verificationStatus).toBe('PENDING');

    // 3. Uninitialized Neon DB URL added -> stays DATABASE_PENDING (SCHEMA_MISMATCH)
    const emptyNeonUrl =
      'postgresql://user:EmptySecret99@ep-empty.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';
    const addEmptyDbRes = await app.request(
      `http://control.platform.test/api/platform/hostels/${draftBody.hostel.hostelId}`,
      {
        method: 'PATCH',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          connectionUrl: emptyNeonUrl,
        }),
      },
      env
    );
    expect(addEmptyDbRes.status).toBe(200);
    const emptyDbText = await addEmptyDbRes.text();
    expect(emptyDbText).not.toContain('EmptySecret99');
    expect(emptyDbText).not.toContain('postgresql://');
    expect(emptyDbText).not.toContain('v1.aes256gcm');

    const emptyDbBody = JSON.parse(emptyDbText) as {
      missingTables: string[];
      hostel: {
        onboardingStatus: string;
        database: { healthStatus: string; schemaCompatibility: string };
      };
    };
    expect(emptyDbBody.hostel.onboardingStatus).toBe('DATABASE_PENDING');
    expect(emptyDbBody.hostel.database.healthStatus).toBe('SCHEMA_MISMATCH');
    expect(emptyDbBody.hostel.database.schemaCompatibility).toBe(
      'NOT_INITIALIZED'
    );
    expect(emptyDbBody.missingTables.length).toBe(EXPECTED_HOSTEL_TABLES.length);

    // 4. Compatible Neon DB URL added -> DOMAIN_PENDING (waiting domain verification)
    const readyNeonUrl =
      'postgresql://user:LiveSecret42!@ep-ready.ap-southeast-1.aws.neon.tech/hostel_db?sslmode=require';
    const addReadyDbRes = await app.request(
      `http://control.platform.test/api/platform/hostels/${draftBody.hostel.hostelId}`,
      {
        method: 'PATCH',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          connectionUrl: readyNeonUrl,
        }),
      },
      env
    );
    expect(addReadyDbRes.status).toBe(200);
    const readyDbText = await addReadyDbRes.text();
    expect(readyDbText).not.toContain('LiveSecret42!');
    const readyDbBody = JSON.parse(readyDbText) as {
      hostel: {
        onboardingStatus: string;
        readiness: {
          readyForAdminBootstrap: boolean;
          readyForActivation: boolean;
        };
      };
    };
    expect(readyDbBody.hostel.onboardingStatus).toBe('DOMAIN_PENDING');
    expect(readyDbBody.hostel.readiness.readyForAdminBootstrap).toBe(true);
    expect(readyDbBody.hostel.readiness.readyForActivation).toBe(false);

    // Verify encrypted secret envelope stored and decryptable
    const stored = hostelsMap.get(draftBody.hostel.hostelId)!;
    expect(stored.database?.encryptedEnvelope).toMatch(/^v1\.aes256gcm\.v1\./);
    const provider = new EnvelopeSecretProvider(env);
    const decrypted = await provider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: stored.hostelId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: stored.database!.secretReference,
      encryptedEnvelope: stored.database!.encryptedEnvelope,
      keyVersion: stored.database!.keyVersion,
    });
    expect(decrypted.connectionUrl).toBe(readyNeonUrl);

    // 5. Compatible DB without domain -> DATABASE_CONNECTED
    const dbOnlyRes = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'DB Only Residence',
          hostelSlug: 'db-only-residence',
          connectionUrl: readyNeonUrl,
        }),
      },
      env
    );
    expect(dbOnlyRes.status).toBe(201);
    const dbOnlyBody = (await dbOnlyRes.json()) as {
      hostel: { onboardingStatus: string };
    };
    expect(dbOnlyBody.hostel.onboardingStatus).toBe('DATABASE_CONNECTED');

    // Audit logs contain zero credentials
    const auditDump = JSON.stringify(audits);
    expect(auditDump).not.toContain('EmptySecret99');
    expect(auditDump).not.toContain('LiveSecret42!');
    expect(auditDump).not.toContain('postgresql://');
  });

  it('rejects duplicate slug, duplicate domain, invalid inputs, and enforces activation/suspension rules', async () => {
    const kek = createEphemeralTestKek();
    const { app, env, cookie, csrfToken, hostelsMap } =
      await createHostelRegistryHarness({ kekB64: kek });

    const neonUrl =
      'postgresql://u:ValidPass!@ep-alpha.ap-southeast-1.aws.neon.tech/hostel_db?sslmode=require';

    const createOne = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Alpha Residency',
          hostelSlug: 'alpha-residency',
          customDomain: 'alpha.hostels.example',
          connectionUrl: neonUrl,
        }),
      },
      env
    );
    expect(createOne.status).toBe(201);
    const bodyOne = (await createOne.json()) as {
      hostel: { hostelId: string; onboardingStatus: string };
    };
    expect(bodyOne.hostel.onboardingStatus).toBe('DOMAIN_PENDING');

    // Duplicate slug rejected (409)
    const dupSlug = await app.request(
      'http://control.platform.test/api/platform/hostels',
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
          hostelSlug: 'alpha-residency',
        }),
      },
      env
    );
    expect(dupSlug.status).toBe(409);

    // Duplicate domain rejected (409)
    const dupDomain = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Beta Residency',
          hostelSlug: 'beta-residency',
          customDomain: 'ALPHA.hostels.example',
        }),
      },
      env
    );
    expect(dupDomain.status).toBe(409);

    // Invalid inputs rejected (400)
    const badSlug = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Invalid Slug',
          hostelSlug: 'BAD SLUG!!',
        }),
      },
      env
    );
    expect(badSlug.status).toBe(400);

    const badNeonUrl = await app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'SSRF Hostel',
          hostelSlug: 'ssrf-hostel',
          connectionUrl: 'postgresql://u:p@169.254.169.254/neondb?sslmode=require',
        }),
      },
      env
    );
    expect(badNeonUrl.status).toBe(400);

    // Cannot activate while domain is PENDING
    const prematureActivate = await app.request(
      `http://control.platform.test/api/platform/hostels/${bodyOne.hostel.hostelId}/activate`,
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
    expect(prematureActivate.status).toBe(409);

    // Simulate domain verified without initial admin -> still blocked from activation
    const stored = hostelsMap.get(bodyOne.hostel.hostelId)!;
    hostelsMap.set(bodyOne.hostel.hostelId, {
      ...stored,
      primaryDomain: {
        ...stored.primaryDomain!,
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date(),
      },
    });

    const activateNoAdmin = await app.request(
      `http://control.platform.test/api/platform/hostels/${bodyOne.hostel.hostelId}/activate`,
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
    expect(activateNoAdmin.status).toBe(409);

    // Simulate initial admin bootstrapped too -> READY -> activate succeeds!
    const storedAfter = hostelsMap.get(bodyOne.hostel.hostelId)!;
    hostelsMap.set(bodyOne.hostel.hostelId, {
      ...storedAfter,
      initialAdminCreated: true,
      initialAdminCreatedAt: new Date(),
    });

    const detailsReady = await app.request(
      `http://control.platform.test/api/platform/hostels/${bodyOne.hostel.hostelId}`,
      { headers: { Host: 'control.platform.test', Cookie: cookie } },
      env
    );
    expect(detailsReady.status).toBe(200);
    const detailsReadyBody = (await detailsReady.json()) as {
      hostel: { onboardingStatus: string };
    };
    expect(detailsReadyBody.hostel.onboardingStatus).toBe('READY');

    const activateOk = await app.request(
      `http://control.platform.test/api/platform/hostels/${bodyOne.hostel.hostelId}/activate`,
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
    expect(activateOk.status).toBe(200);
    const activateBody = (await activateOk.json()) as {
      hostel: { hostelStatus: string; onboardingStatus: string };
    };
    expect(activateBody.hostel.hostelStatus).toBe('ACTIVE');
    expect(activateBody.hostel.onboardingStatus).toBe('ACTIVE');

    // Listing & filtering
    const listActive = await app.request(
      'http://control.platform.test/api/platform/hostels?status=ACTIVE&search=alpha',
      { headers: { Host: 'control.platform.test', Cookie: cookie } },
      env
    );
    expect(listActive.status).toBe(200);
    const listBody = (await listActive.json()) as {
      metrics: {
        totalHostels: number;
        activeHostels: number;
        inactiveHostels: number;
        databaseConnectedCount: number;
      };
      hostels: Array<{ hostelSlug: string }>;
    };
    expect(listBody.metrics.totalHostels).toBe(1);
    expect(listBody.metrics.activeHostels).toBe(1);
    expect(listBody.metrics.inactiveHostels).toBe(0);
    expect(listBody.metrics.databaseConnectedCount).toBe(1);
    expect(listBody.hostels.map((h) => h.hostelSlug)).toEqual([
      'alpha-residency',
    ]);

    // Suspend requires confirmation
    const suspendNoConfirm = await app.request(
      `http://control.platform.test/api/platform/hostels/${bodyOne.hostel.hostelId}/deactivate`,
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
    expect(suspendNoConfirm.status).toBe(400);

    const suspendOk = await app.request(
      `http://control.platform.test/api/platform/hostels/${bodyOne.hostel.hostelId}/deactivate`,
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
    expect(suspendOk.status).toBe(200);
    const suspendBody = (await suspendOk.json()) as {
      hostel: { hostelStatus: string; onboardingStatus: string };
    };
    expect(suspendBody.hostel.hostelStatus).toBe('SUSPENDED');
    expect(suspendBody.hostel.onboardingStatus).toBe('SUSPENDED');
  });

  it('fails closed when KEK is missing if DB connection URL is supplied, while allowing draft saves without DB credentials', async () => {
    const noKek = await createHostelRegistryHarness();

    const draftOk = await noKek.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: noKek.cookie,
          'X-CSRF-Token': noKek.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'No KEK Draft',
          hostelSlug: 'no-kek-draft',
        }),
      },
      noKek.env
    );
    expect(draftOk.status).toBe(201);

    const dbFailClosed = await noKek.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: noKek.cookie,
          'X-CSRF-Token': noKek.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Blocked Secret Hostel',
          hostelSlug: 'blocked-secret-hostel',
          connectionUrl:
            'postgresql://u:p@ep-test.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
        }),
      },
      noKek.env
    );
    expect(dbFailClosed.status).toBe(503);
  });
});
