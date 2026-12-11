import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import { HOSTEL_MIGRATIONS } from '@worker/database/hostel/migrations';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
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
import {
  HostelAdminBootstrapService,
  type TenantAdminBootstrapStore,
} from '@worker/modules/hostels/admin-bootstrap.service';
import {
  HostelTenantDatabaseService,
  type TenantDatabaseOperationAdapter,
} from '@worker/modules/hostels/database.service';
import type {
  HostelIntegrationRecord,
  HostelIntegrationRepository,
} from '@worker/modules/hostels/integrations.repository';
import {
  HostelIntegrationService,
  type ExternalIntegrationClient,
} from '@worker/modules/hostels/integrations.service';
import type {
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from '@worker/modules/hostels/registry.repository';
import { HostelRegistryService } from '@worker/modules/hostels/registry.service';
import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
  resolveSecretProvider,
} from '@worker/modules/secrets';
import { hashPassword, verifyPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

function createEphemeralTestKek(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function createStage03C2Harness() {
  const kek = createEphemeralTestKek();
  const controlUrl =
    'postgresql://ctrl_u:ctrl_p@ep-ctrl.ap-southeast-1.aws.neon.tech/control_db?sslmode=require';
  const pilotDbUrl =
    'postgresql://pil_u:PilotSecretPass99!@ep-pilot.ap-southeast-1.aws.neon.tech/pilot_db?sslmode=require';
  const disconnectedDbUrl =
    'postgresql://bad_u:BadSecret11!@ep-down.ap-southeast-1.aws.neon.tech/down_db?sslmode=require';
  const partialDbUrl =
    'postgresql://part_u:PartialSecret22!@ep-partial.ap-southeast-1.aws.neon.tech/part_db?sslmode=require';

  const env: WorkerEnv = {
    APP_ENV: 'local',
    PLATFORM_CONTROL_HOSTS: 'localhost,control.platform.test',
    SECRET_PROVIDER_MODE: 'envelope',
    NEON_DRIVER_MODE: 'http',
    CONTROL_DATABASE_URL: controlUrl,
    SECRET_MASTER_KEK_B64: kek,
    SECRET_KEY_VERSION: 'v1',
  };

  // Simulated isolated tenant database states keyed by connectionUrl
  const tenantTablesByUrl = new Map<string, string[]>([
    [pilotDbUrl, []], // NOT_INITIALIZED initially
    [
      partialDbUrl,
      ['hostel_users', 'rooms', 'beds'], // SCHEMA_MISMATCH (missing tables)
    ],
  ]);
  const appliedMigrationsByUrl = new Map<string, string[]>();
  const tenantUsersByUrl = new Map<
    string,
    Array<{
      id: string;
      fullName: string;
      email: string;
      status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
      mustResetPassword: boolean;
      lastLoginAt: string | null;
      createdAt: string;
      role: 'HOSTEL_ADMIN' | 'STUDENT';
      passwordHash: string;
    }>
  >();
  const tenantSessionsByUrl = new Map<
    string,
    Map<
      string,
      {
        id: string;
        userId: string;
        csrfTokenHash: string;
        boundDomain: string;
        revokedAt: Date | null;
        expiresAt: Date;
      }
    >
  >();

  // In-memory Control DB stores
  const hostelsMap = new Map<string, RegisteredHostelRecord>();
  const checks: DatabaseHealthCheckRecord[] = [];
  const audits: DatabaseAuditLogRecord[] = [];
  const integrationsMap = new Map<string, HostelIntegrationRecord>();

  const hostelRepo: HostelRegistryRepository = {
    async listHostels() {
      return [...hostelsMap.values()];
    },
    async findHostelById(hostelId) {
      return hostelsMap.get(hostelId) ?? null;
    },
    async findHostelBySlug(slug) {
      for (const h of hostelsMap.values()) {
        if (h.hostelSlug === slug) return { id: h.hostelId, slug: h.hostelSlug };
      }
      return null;
    },
    async findDomainByHostname(hostname) {
      for (const h of hostelsMap.values()) {
        if (h.primaryDomain?.hostname === hostname) {
          return {
            id: h.primaryDomain.domainId,
            hostelId: h.hostelId,
            hostname,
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
        if (dm.action === 'DELETE') nextDomain = null;
        else if (dm.domainId && dm.hostname) {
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
      const rec = { id: `chk-${checks.length + 1}`, ...input };
      checks.unshift(rec);
      return rec;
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

  const integrationRepo: HostelIntegrationRepository = {
    async listByHostelId(hostelId) {
      return [...integrationsMap.values()].filter(
        (r) => r.hostelId === hostelId
      );
    },
    async findByHostelAndProvider(hostelId, provider) {
      return integrationsMap.get(`${hostelId}:${provider}`) ?? null;
    },
    async upsert(input) {
      const rec: HostelIntegrationRecord = {
        id: input.id,
        hostelId: input.hostelId,
        provider: input.provider,
        secretReference: input.secretReference,
        encryptedEnvelope: input.encryptedEnvelope,
        keyVersion: input.keyVersion,
        publicMetadata: input.publicMetadata,
        status: input.status,
        createdAt: input.now,
        updatedAt: input.now,
      };
      integrationsMap.set(`${input.hostelId}:${input.provider}`, rec);
      return rec;
    },
    async deleteByHostelAndProvider(hostelId, provider) {
      return integrationsMap.delete(`${hostelId}:${provider}`);
    },
  };

  const probeAdapter: NeonProbeQueryAdapter = {
    async inspectDatabase(url) {
      if (url === controlUrl) {
        return {
          postgresVersion: 'PostgreSQL 18.7',
          databaseIdentity: 'control_db',
          publicTables: [...EXPECTED_CONTROL_TABLES],
        };
      }
      if (url === disconnectedDbUrl) {
        throw new Error('ECONNREFUSED network failure');
      }
      return {
        postgresVersion: 'PostgreSQL 17.4',
        databaseIdentity: 'pilot_db',
        publicTables: tenantTablesByUrl.get(url) ?? [],
      };
    },
  };

  const tenantDbOpAdapter: TenantDatabaseOperationAdapter = {
    async inspectTenantDatabase(url) {
      if (url === disconnectedDbUrl) {
        return {
          connected: false,
          latencyMs: 12,
          postgresVersion: null,
          databaseIdentity: null,
          publicTables: [],
          appliedMigrationHashes: [],
          readWriteVerified: false,
          hasInitialAdmin: null,
          errorCategory: 'HOST_UNREACHABLE',
        };
      }
      const tables = tenantTablesByUrl.get(url) ?? [];
      const hashes = appliedMigrationsByUrl.get(url) ?? [];
      const users = tenantUsersByUrl.get(url) ?? [];
      return {
        connected: true,
        latencyMs: 18,
        postgresVersion: 'PostgreSQL 17.4',
        databaseIdentity: url === partialDbUrl ? 'part_db' : 'pilot_db',
        publicTables: tables,
        appliedMigrationHashes: hashes,
        readWriteVerified: true,
        hasInitialAdmin: tables.includes('hostel_users')
          ? users.some((u) => u.role === 'HOSTEL_ADMIN' && u.status === 'ACTIVE')
          : null,
        errorCategory: null,
      };
    },
    async runTenantMigrations(url) {
      if (url === disconnectedDbUrl) {
        throw new Error('HOST_UNREACHABLE');
      }
      const currentTables = tenantTablesByUrl.get(url) ?? [];
      const existingHashes = new Set(appliedMigrationsByUrl.get(url) ?? []);
      if (existingHashes.size === 0 && currentTables.length > 0) {
        throw new AppError('SCHEMA_MISMATCH', 'Partial tables present.', 409);
      }

      const { getHostelMigrationHashes } = await import(
        '@worker/database/hostel/migrations'
      );
      const allMigs = await getHostelMigrationHashes();
      const appliedTags: string[] = [];
      const skippedTags: string[] = [];
      for (const mig of allMigs) {
        if (existingHashes.has(mig.hash)) {
          skippedTags.push(mig.tag);
        } else {
          existingHashes.add(mig.hash);
          appliedTags.push(mig.tag);
        }
      }
      appliedMigrationsByUrl.set(url, [...existingHashes]);
      tenantTablesByUrl.set(url, [...EXPECTED_HOSTEL_TABLES]);
      return {
        appliedTags,
        skippedTags,
        migrationVersion: '0001_clear_texas_twister',
      };
    },
  };

  const adminStore: TenantAdminBootstrapStore = {
    async findInitialAdmin(url) {
      const users = tenantUsersByUrl.get(url) ?? [];
      const admin = users.find((u) => u.role === 'HOSTEL_ADMIN');
      if (!admin) return null;
      return {
        id: admin.id,
        fullName: admin.fullName,
        email: admin.email,
        status: admin.status,
        mustResetPassword: admin.mustResetPassword,
        lastLoginAt: admin.lastLoginAt,
        createdAt: admin.createdAt,
      };
    },
    async createInitialAdmin(url, input) {
      const users = tenantUsersByUrl.get(url) ?? [];
      if (users.some((u) => u.role === 'HOSTEL_ADMIN')) {
        throw new AppError(
          'INITIAL_ADMIN_ALREADY_EXISTS',
          'Duplicate admin prevented.',
          409
        );
      }
      if (users.some((u) => u.email === input.email)) {
        throw new AppError('DUPLICATE_TENANT_EMAIL', 'Duplicate email.', 409);
      }
      const created = {
        id: crypto.randomUUID(),
        fullName: input.fullName,
        email: input.email,
        role: 'HOSTEL_ADMIN' as const,
        passwordHash: input.passwordHash,
        status: 'ACTIVE' as const,
        mustResetPassword: true,
        lastLoginAt: null,
        createdAt: input.now.toISOString(),
      };
      users.push(created);
      tenantUsersByUrl.set(url, users);
      return {
        id: created.id,
        fullName: created.fullName,
        email: created.email,
        status: created.status,
        mustResetPassword: created.mustResetPassword,
        lastLoginAt: null,
        createdAt: created.createdAt,
      };
    },
    async resetAdminPassword(url, input) {
      const users = tenantUsersByUrl.get(url) ?? [];
      const target = users.find((u) => u.id === input.adminUserId)!;
      target.passwordHash = input.passwordHash;
      target.mustResetPassword = true;
      const sessions = tenantSessionsByUrl.get(url);
      if (sessions) {
        for (const s of sessions.values()) {
          if (s.userId === input.adminUserId) s.revokedAt = input.now;
        }
      }
      return {
        id: target.id,
        fullName: target.fullName,
        email: target.email,
        status: target.status,
        mustResetPassword: target.mustResetPassword,
        lastLoginAt: target.lastLoginAt,
        createdAt: target.createdAt,
      };
    },
  };

  const sentTestEmails: Array<{ apiKey: string; from: string; to: string }> = [];
  const externalClient: ExternalIntegrationClient = {
    async sendResendTestEmail(input) {
      sentTestEmails.push({ apiKey: input.apiKey, from: input.from, to: input.to });
      return {
        ok: true,
        statusCode: 200,
        message: 'Test email accepted by Resend API.',
      };
    },
    async verifyRazorpayCredentials(input) {
      return {
        ok: input.keyId.startsWith('rzp_test_'),
        statusCode: input.keyId.startsWith('rzp_test_') ? 200 : 401,
        message: input.keyId.startsWith('rzp_test_')
          ? 'Razorpay credentials verified.'
          : 'Unauthorized',
      };
    },
  };

  const secretProvider = resolveSecretProvider(env);
  const hostelService = new HostelRegistryService(
    hostelRepo,
    new DatabaseHealthService(probeAdapter),
    secretProvider,
    env
  );
  const tenantDbService = new HostelTenantDatabaseService(
    hostelRepo,
    secretProvider,
    env,
    tenantDbOpAdapter
  );
  const adminBootstrapService = new HostelAdminBootstrapService(
    hostelRepo,
    secretProvider,
    env,
    adminStore
  );
  const integrationService = new HostelIntegrationService(
    hostelRepo,
    integrationRepo,
    secretProvider,
    env,
    externalClient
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
      const id = `sess-${smSessions.size + 1}`;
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

  // Resolve tenant domains dynamically from hostelsMap so cross-tenant auth is tested end-to-end
  const domainRegistry: DomainRegistryRepository = {
    async findByHostname(hostname) {
      for (const h of hostelsMap.values()) {
        if (h.primaryDomain && h.primaryDomain.hostname === hostname) {
          return {
            domainId: h.primaryDomain.domainId,
            hostname: h.primaryDomain.hostname,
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

  const app = createApp({
    secretProvider,
    domainRegistryProvider: async () => domainRegistry,
    platformAuthServiceProvider: async () =>
      new SuperMasterAuthService(platformRepo),
    tenantAuthServiceRunner: async (c, fn) => {
      const ctx = c.get('tenantContext')!;
      const secret = await secretProvider.getHostelSecret({
        scope: 'HOSTEL',
        hostelId: ctx.tenantId,
        kind: 'NEON_DATABASE_URL',
        referenceKey: ctx.databaseConfigurationReference.secretReference,
        encryptedEnvelope: ctx.databaseConfigurationReference.encryptedEnvelope,
        keyVersion: ctx.databaseConfigurationReference.keyVersion,
      });
      const url = secret.connectionUrl;
      const users = tenantUsersByUrl.get(url) ?? [];
      if (!tenantSessionsByUrl.has(url)) {
        tenantSessionsByUrl.set(url, new Map());
      }
      const sessions = tenantSessionsByUrl.get(url)!;
      const tenantRepo: TenantAuthRepository = {
        async findAdminByEmail(email) {
          const u = users.find((x) => x.email === email);
          return u
            ? {
                id: u.id,
                email: u.email,
                fullName: u.fullName,
                role: u.role,
                passwordHash: u.passwordHash,
                status: u.status,
              }
            : null;
        },
        async findStudentByIdentifier() {
          return null;
        },
        async findPasswordHashByUserId(uid) {
          const u = users.find((x) => x.id === uid);
          return u ? { id: u.id, passwordHash: u.passwordHash } : null;
        },
        async updatePasswordHash(uid, newHash) {
          const u = users.find((x) => x.id === uid);
          if (u) u.passwordHash = newHash;
        },
        async clearMustResetPassword(uid) {
          const u = users.find((x) => x.id === uid);
          if (u) u.mustResetPassword = false;
        },
        async updateLastLogin(uid, now) {
          const u = users.find((x) => x.id === uid);
          if (u) u.lastLoginAt = now.toISOString();
        },
        async createSession(input) {
          const id = `ts-${sessions.size + 1}`;
          sessions.set(input.tokenHash, {
            id,
            userId: input.hostelUserId,
            csrfTokenHash: input.csrfTokenHash,
            boundDomain: input.boundDomain,
            revokedAt: null,
            expiresAt: input.expiresAt,
          });
          return { id };
        },
        async findActiveSessionByTokenHash(tokenHash, now) {
          const s = sessions.get(tokenHash);
          if (!s || s.revokedAt || s.expiresAt <= now) return null;
          const u = users.find((x) => x.id === s.userId);
          if (!u) return null;
          return {
            sessionId: s.id,
            userId: u.id,
            email: u.email,
            fullName: u.fullName,
            role: u.role,
            userStatus: u.status,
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
        async revokeSession(sid, now) {
          for (const s of sessions.values()) {
            if (s.id === sid) s.revokedAt = now;
          }
        },
        async revokeAllUserSessions(uid, now) {
          for (const s of sessions.values()) {
            if (s.userId === uid) s.revokedAt = now;
          }
        },
      };
      return fn(new TenantAuthService(tenantRepo));
    },
    hostelRegistryServiceProvider: async () => hostelService,
    tenantDatabaseServiceProvider: async () => tenantDbService,
    hostelAdminBootstrapServiceProvider: async () => adminBootstrapService,
    hostelIntegrationServiceProvider: async () => integrationService,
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
  const { csrfToken } = (await loginRes.json()) as { csrfToken: string };
  const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;

  return {
    app,
    env,
    cookie,
    csrfToken,
    controlUrl,
    pilotDbUrl,
    disconnectedDbUrl,
    partialDbUrl,
    hostelsMap,
    integrationsMap,
    tenantUsersByUrl,
    audits,
    sentTestEmails,
  };
}

describe('Stage 03C.2 — Independent Hostel DB, Admin Bootstrap & Integrations', () => {
  it('verifies bundled hostel SQL migrations match generated Drizzle migration files on disk', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migDir = path.resolve(currentDir, '../drizzle/hostel/migrations');
    for (const mig of HOSTEL_MIGRATIONS) {
      const fileSql = fs
        .readFileSync(path.join(migDir, `${mig.tag}.sql`), 'utf8')
        .trim();
      expect(mig.rawSql.trim()).toBe(fileSql);
    }
  });

  it('prevents Control DB reuse, detects connectivity failure & schema mismatch, and executes idempotent schema migrations', async () => {
    const h = await createStage03C2Harness();

    // 1. Reject Control DB URL reuse
    const reuseRes = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Control Reuse Forbidden',
          hostelSlug: 'control-reuse',
          connectionUrl: h.controlUrl,
        }),
      },
      h.env
    );
    expect(reuseRes.status).toBe(400);
    const reuseBody = (await reuseRes.json()) as { error: { code: string } };
    expect(reuseBody.error.code).toBe('CONTROL_DB_REUSE_FORBIDDEN');

    // 2. Connectivity failure -> DATABASE_DISCONNECTED
    const downRes = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Down DB Hostel',
          hostelSlug: 'down-db-hostel',
          connectionUrl: h.disconnectedDbUrl,
        }),
      },
      h.env
    );
    expect(downRes.status).toBe(201);
    const downBody = (await downRes.json()) as {
      hostel: { hostelId: string; database: { displayStatus: string } };
    };
    expect(downBody.hostel.database.displayStatus).toBe(
      'DATABASE_DISCONNECTED'
    );

    const verifyDown = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${downBody.hostel.hostelId}/database/verify`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );
    expect(verifyDown.status).toBe(200);
    const verifyDownBody = (await verifyDown.json()) as {
      verification: { databaseDisplayStatus: string; readWriteVerified: boolean };
    };
    expect(verifyDownBody.verification.databaseDisplayStatus).toBe(
      'DATABASE_DISCONNECTED'
    );
    expect(verifyDownBody.verification.readWriteVerified).toBe(false);

    // 3. Partial tables -> SCHEMA_MISMATCH (missing tables)
    const partialRes = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Partial DB Hostel',
          hostelSlug: 'partial-db-hostel',
          connectionUrl: h.partialDbUrl,
        }),
      },
      h.env
    );
    const partialBody = (await partialRes.json()) as {
      hostel: { hostelId: string; database: { displayStatus: string } };
    };
    expect(partialBody.hostel.database.displayStatus).toBe('SCHEMA_MISMATCH');

    // 4. Clean uninitialized DB -> NOT_INITIALIZED -> Migrate -> SCHEMA_COMPATIBLE
    const pilotRes = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Pilot Horizon Residency',
          hostelSlug: 'pilot-horizon',
          connectionUrl: h.pilotDbUrl,
        }),
      },
      h.env
    );
    const pilotBody = (await pilotRes.json()) as {
      hostel: {
        hostelId: string;
        onboardingStatus: string;
        database: { displayStatus: string };
      };
    };
    expect(pilotBody.hostel.onboardingStatus).toBe('DATABASE_PENDING');
    expect(pilotBody.hostel.database.displayStatus).toBe('NOT_INITIALIZED');

    const migrateRes = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${pilotBody.hostel.hostelId}/database/migrate`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );
    expect(migrateRes.status).toBe(200);
    const migrateBody = (await migrateRes.json()) as {
      migration: { appliedTags: string[]; migrationVersion: string };
      verification: {
        databaseDisplayStatus: string;
        schemaCompatibility: string;
        readWriteVerified: boolean;
      };
    };
    expect(migrateBody.migration.appliedTags).toEqual(
      HOSTEL_MIGRATIONS.map((m) => m.tag)
    );
    expect(migrateBody.verification.databaseDisplayStatus).toBe(
      'SCHEMA_COMPATIBLE'
    );
    expect(migrateBody.verification.readWriteVerified).toBe(true);

    // Repeat migration skips already applied migrations safely (idempotent)
    const migrateAgain = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${pilotBody.hostel.hostelId}/database/migrate`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );
    const againBody = (await migrateAgain.json()) as {
      migration: { appliedTags: string[]; skippedTags: string[] };
    };
    expect(againBody.migration.appliedTags).toEqual([]);
    expect(againBody.migration.skippedTags).toEqual(
      HOSTEL_MIGRATIONS.map((m) => m.tag)
    );
  });

  it('enforces schema prerequisite for admin bootstrap, hashes PBKDF2 passwords, prevents duplicates, supports reset/login/cross-tenant isolation, and enforces activation prerequisites', async () => {
    const h = await createStage03C2Harness();

    // Register pilot with custom domain & empty DB
    const regRes = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Pilot Horizon Residency',
          hostelSlug: 'pilot-horizon',
          customDomain: 'www.pilothorizon.example',
          connectionUrl: h.pilotDbUrl,
        }),
      },
      h.env
    );
    const { hostel } = (await regRes.json()) as {
      hostel: { hostelId: string };
    };

    // Bootstrap admin BEFORE migration must fail (409 TENANT_DATABASE_NOT_READY)
    const prematureAdmin = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/admin/bootstrap`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Chief Warden',
          email: 'warden@pilothorizon.example',
          temporaryPassword: 'TempPassword!2026',
          confirmPassword: 'TempPassword!2026',
        }),
      },
      h.env
    );
    expect(prematureAdmin.status).toBe(409);

    // Migrate DB -> DOMAIN_PENDING
    await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/database/migrate`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );

    // Bootstrap initial admin cleanly
    const bootstrapRes = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/admin/bootstrap`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Chief Warden',
          email: 'warden@pilothorizon.example',
          temporaryPassword: 'TempPassword!2026',
          confirmPassword: 'TempPassword!2026',
        }),
      },
      h.env
    );
    expect(bootstrapRes.status).toBe(201);
    const bootText = await bootstrapRes.text();
    expect(bootText).not.toContain('TempPassword!2026');
    expect(bootText).not.toContain('v2$pbkdf2_sha512');

    // Stored in independent tenant users map with real PBKDF2 hash (not Control DB!)
    const storedUsers = h.tenantUsersByUrl.get(h.pilotDbUrl)!;
    expect(storedUsers.length).toBe(1);
    expect(storedUsers[0]!.passwordHash).toMatch(/^v2\$pbkdf2_sha512\$100000\$/);
    expect(
      await verifyPassword('TempPassword!2026', storedUsers[0]!.passwordHash)
    ).toBe(true);

    // Duplicate initial-admin creation prevented (409)
    const dupAdmin = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/admin/bootstrap`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Second Warden',
          email: 'second@pilothorizon.example',
          temporaryPassword: 'AnotherPassword!2026',
          confirmPassword: 'AnotherPassword!2026',
        }),
      },
      h.env
    );
    expect(dupAdmin.status).toBe(409);

    // Activate blocked while domain verification is PENDING
    const actBlocked = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/activate`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );
    expect(actBlocked.status).toBe(409);

    // Verify domain -> READY -> Activate succeeds (without optional integrations!)
    const cur = h.hostelsMap.get(hostel.hostelId)!;
    h.hostelsMap.set(hostel.hostelId, {
      ...cur,
      primaryDomain: {
        ...cur.primaryDomain!,
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date(),
      },
    });
    const actOk = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/activate`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );
    expect(actOk.status).toBe(200);
    const actBody = (await actOk.json()) as {
      hostel: { onboardingStatus: string; hostelStatus: string };
    };
    expect(actBody.hostel.hostelStatus).toBe('ACTIVE');
    expect(actBody.hostel.onboardingStatus).toBe('ACTIVE');

    // Initial Hostel Admin logs in on their verified custom domain
    const adminLogin = await h.app.request(
      'http://www.pilothorizon.example/api/tenant/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'www.pilothorizon.example',
          Origin: 'http://www.pilothorizon.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'warden@pilothorizon.example',
          password: 'TempPassword!2026',
        }),
      },
      h.env
    );
    expect(adminLogin.status).toBe(200);
    const adminCookie = adminLogin.headers.get('set-cookie')!.split(';')[0]!;
    const { csrfToken: adminCsrf } = (await adminLogin.json()) as {
      csrfToken: string;
    };

    // Tenant admin CANNOT access Super Master Control Plane APIs (403)
    const crossPlaneAttempt = await h.app.request(
      'http://www.pilothorizon.example/api/platform/hostels',
      { headers: { Host: 'www.pilothorizon.example', Cookie: adminCookie } },
      h.env
    );
    expect(crossPlaneAttempt.status).toBe(403);

    // Tenant admin cookie rejected on another hostel or Control Plane
    const tenantCookieOnControl = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      { headers: { Host: 'control.platform.test', Cookie: adminCookie } },
      h.env
    );
    expect(tenantCookieOnControl.status).toBe(401);

    // Self-service password change updates hash & revokes old session
    const changePw = await h.app.request(
      'http://www.pilothorizon.example/api/tenant/auth/change-password',
      {
        method: 'POST',
        headers: {
          Host: 'www.pilothorizon.example',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: 'TempPassword!2026',
          newPassword: 'RotatedStrongPassword!2026',
          confirmPassword: 'RotatedStrongPassword!2026',
        }),
      },
      h.env
    );
    expect(changePw.status).toBe(200);
    expect(
      await verifyPassword(
        'RotatedStrongPassword!2026',
        storedUsers[0]!.passwordHash
      )
    ).toBe(true);

    // Super Master temporary password reset works too
    const resetRes = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/admin/reset-password`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          temporaryPassword: 'ResetTempPassword!2026',
          confirmPassword: 'ResetTempPassword!2026',
        }),
      },
      h.env
    );
    expect(resetRes.status).toBe(200);
    expect(
      await verifyPassword(
        'ResetTempPassword!2026',
        storedUsers[0]!.passwordHash
      )
    ).toBe(true);
  });

  it('encrypts Resend and Razorpay Test/Live secrets separately, blocks live auto-activation, redacts secrets, and manages WhatsApp & R2 policies', async () => {
    const h = await createStage03C2Harness();

    const regRes = await h.app.request(
      'http://control.platform.test/api/platform/hostels',
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          hostelName: 'Integrations Residency',
          hostelSlug: 'integrations-residency',
        }),
      },
      h.env
    );
    const { hostel } = (await regRes.json()) as {
      hostel: { hostelId: string };
    };

    // 1. Resend encryption + test email + secret redaction
    const resendSecret = 're_test_super_secret_api_key_987654';
    const saveResend = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/resend`,
      {
        method: 'PUT',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          apiKey: resendSecret,
          senderEmail: 'noreply@integrations.example',
          senderName: 'Integrations Desk',
        }),
      },
      h.env
    );
    expect(saveResend.status).toBe(200);
    const saveResendText = await saveResend.text();
    expect(saveResendText).not.toContain(resendSecret);
    expect(saveResendText).not.toContain('v1.aes256gcm');

    const storedResend = h.integrationsMap.get(`${hostel.hostelId}:RESEND`)!;
    expect(storedResend.encryptedEnvelope).toMatch(/^v1\.aes256gcm\.v1\./);
    const decryptedResend = await decryptSecretEnvelope({
      envelope: storedResend.encryptedEnvelope!,
      masterKeyB64: h.env.SECRET_MASTER_KEK_B64,
      expectedAad: buildEnvelopeAad('HOSTEL', hostel.hostelId, 'RESEND', 'v1'),
    });
    expect(JSON.parse(decryptedResend).apiKey).toBe(resendSecret);

    const testResend = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/resend/test`,
      {
        method: 'POST',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ recipientEmail: 'verify@integrations.example' }),
      },
      h.env
    );
    expect(testResend.status).toBe(200);
    expect(h.sentTestEmails[0]?.apiKey).toBe(resendSecret);

    // 2. Razorpay Test vs Live key validation + non-auto-activation of Live payments
    const badRzpMode = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/razorpay`,
      {
        method: 'PUT',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'TEST',
          keyId: 'rzp_live_wrong_prefix',
          keySecret: 'live_sec_123456',
        }),
      },
      h.env
    );
    expect(badRzpMode.status).toBe(400);

    const saveRzpLive = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/razorpay`,
      {
        method: 'PUT',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'LIVE',
          keyId: 'rzp_live_real_key_1234',
          keySecret: 'rzp_live_secret_value_999',
          webhookSecret: 'whsec_live_888',
        }),
      },
      h.env
    );
    expect(saveRzpLive.status).toBe(200);
    const liveText = await saveRzpLive.text();
    expect(liveText).not.toContain('rzp_live_secret_value_999');
    expect(liveText).not.toContain('whsec_live_888');
    expect(liveText).not.toContain('rzp_live_real_key_1234');
    const liveBody = JSON.parse(liveText) as {
      razorpay: { activeMode: string; liveEnabled: boolean; liveConfigured: boolean };
    };
    expect(liveBody.razorpay.liveConfigured).toBe(true);
    expect(liveBody.razorpay.activeMode).toBe('TEST');
    expect(liveBody.razorpay.liveEnabled).toBe(false);

    // 3. WhatsApp future module stays PENDING & non-operational + R2 policy updates quota cleanly
    await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/whatsapp`,
      {
        method: 'PUT',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phoneNumberId: '100200300',
          accessToken: 'wa_token_secret_xyz',
        }),
      },
      h.env
    );

    await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/r2`,
      {
        method: 'PUT',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ quotaMb: 2048 }),
      },
      h.env
    );

    const overviewRes = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations`,
      { headers: { Host: 'control.platform.test', Cookie: h.cookie } },
      h.env
    );
    expect(overviewRes.status).toBe(200);
    const overviewText = await overviewRes.text();
    expect(overviewText).not.toContain(resendSecret);
    expect(overviewText).not.toContain('rzp_live_secret_value_999');
    expect(overviewText).not.toContain('wa_token_secret_xyz');

    const overviewBody = JSON.parse(overviewText) as {
      whatsapp: { status: string; operational: boolean; futureModule: boolean };
      cloudflareR2: { sharedBucketArchitecture: boolean; quotaBytes: number };
    };
    expect(overviewBody.whatsapp.status).toBe('PENDING');
    expect(overviewBody.whatsapp.operational).toBe(false);
    expect(overviewBody.whatsapp.futureModule).toBe(true);
    expect(overviewBody.cloudflareR2.sharedBucketArchitecture).toBe(true);
    expect(overviewBody.cloudflareR2.quotaBytes).toBe(2048 * 1024 * 1024);

    // Remove Resend integration cleanly
    const delResend = await h.app.request(
      `http://control.platform.test/api/platform/hostels/${hostel.hostelId}/integrations/resend`,
      {
        method: 'DELETE',
        headers: {
          Host: 'control.platform.test',
          Cookie: h.cookie,
          'X-CSRF-Token': h.csrfToken,
        },
      },
      h.env
    );
    expect(delResend.status).toBe(200);
    expect(h.integrationsMap.has(`${hostel.hostelId}:RESEND`)).toBe(false);

    // Zero secret leakage in platform_audit_logs
    const auditDump = JSON.stringify(h.audits);
    expect(auditDump).not.toContain(resendSecret);
    expect(auditDump).not.toContain('rzp_live_secret_value_999');
    expect(auditDump).not.toContain('wa_token_secret_xyz');
    expect(auditDump).not.toContain('TempPassword!2026');
  });
});
