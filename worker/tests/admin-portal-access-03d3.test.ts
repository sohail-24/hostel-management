import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { createApp } from '@worker/app';
import type { PlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import type { TenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import type {
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from '@worker/modules/hostels/registry.repository';
import { HostelRegistryService } from '@worker/modules/hostels/registry.service';
import { DatabaseHealthService } from '@worker/modules/databases/health.service';
import { resolveSecretProvider } from '@worker/modules/secrets';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

function createEphemeralTestKek(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeMockHostelSummary(overrides: {
  hostelId: string;
  hostelSlug: string;
  hostelName: string;
  hostelStatus?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  onboardingStatus?:
    | 'DRAFT'
    | 'DATABASE_PENDING'
    | 'DATABASE_CONNECTED'
    | 'DOMAIN_PENDING'
    | 'READY'
    | 'ACTIVE'
    | 'SUSPENDED';
  domain?: {
    hostname: string;
    verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | 'REVOKED';
    domainStatus?: 'ACTIVE' | 'DISABLED';
  } | null;
  dbReady?: boolean;
}) {
  const dbReady = overrides.dbReady ?? true;
  const domainVerified =
    overrides.domain?.verificationStatus === 'VERIFIED' &&
    (overrides.domain?.domainStatus ?? 'ACTIVE') === 'ACTIVE';

  return {
    hostelId: overrides.hostelId,
    hostelSlug: overrides.hostelSlug,
    hostelName: overrides.hostelName,
    description: null,
    contactEmail: `admin@${overrides.hostelSlug}.example`,
    contactPhone: null,
    address: null,
    branding: null,
    hostelStatus: overrides.hostelStatus ?? 'PENDING',
    onboardingStatus: overrides.onboardingStatus ?? 'DOMAIN_PENDING',
    r2StoragePrefix: `hostels/${overrides.hostelId}/`,
    r2QuotaBytes: 1024 * 1024 * 1024,
    r2UsedBytes: 0,
    initialAdminCreated: true,
    initialAdminCreatedAt: '2026-12-01T00:00:00.000Z',
    domain: overrides.domain
      ? {
          domainId: `dom-${overrides.hostelId}`,
          hostname: overrides.domain.hostname,
          verificationStatus: overrides.domain.verificationStatus,
          sslStatus: 'PENDING' as const,
          domainStatus: overrides.domain.domainStatus ?? ('ACTIVE' as const),
          verifiedAt: domainVerified ? '2026-12-01T00:00:00.000Z' : null,
        }
      : null,
    database: dbReady
      ? {
          databaseConfigId: `cfg-${overrides.hostelId}`,
          neonProjectId: `proj-${overrides.hostelId}`,
          databaseName: 'neondb',
          endpointHost: `${overrides.hostelId}.neon.tech`,
          regionLabel: 'ap-southeast-1',
          schemaVersion: '0001_clear_texas_twister',
          configStatus: 'ACTIVE' as const,
          healthStatus: 'CONNECTED' as const,
          displayStatus: 'SCHEMA_COMPATIBLE' as const,
          postgresVersion: 'PostgreSQL 18.7',
          schemaCompatibility: 'COMPATIBLE' as const,
          lastLatencyMs: 120,
          lastSuccessfulCheckAt: '2026-12-01T00:00:00.000Z',
          lastFailedCheckAt: null,
          lastErrorCategory: null,
          keyVersion: 'v1',
        }
      : null,
    readiness: {
      databaseConfigured: dbReady,
      databaseConnected: dbReady,
      schemaCompatible: dbReady,
      initialAdminCreated: true,
      domainConfigured: Boolean(overrides.domain),
      domainVerified,
      readyForAdminBootstrap: dbReady,
      readyForActivation: dbReady && domainVerified,
      blockers: domainVerified ? [] : ['Domain DNS ownership not yet verified.'],
    },
    activatedAt:
      overrides.hostelStatus === 'ACTIVE' ? '2026-12-01T00:00:00.000Z' : null,
    suspendedAt:
      overrides.hostelStatus === 'SUSPENDED'
        ? '2026-12-01T00:00:00.000Z'
        : null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

describe('Stage 03D.3 — Dynamic Admin Portal Access from Hostel Registry', () => {
  let viteServer: ViteDevServer;
  let resolveHostelAdminPortalAccess: (
    hostel: ReturnType<typeof makeMockHostelSummary>,
    options?: { isDevelopment?: boolean }
  ) => {
    available: boolean;
    href: string | null;
    mode: 'DEV_PATH' | 'PRODUCTION_DOMAIN';
    disabledReason: string | null;
  };
  let renderAction: (
    hostel: ReturnType<typeof makeMockHostelSummary>,
    isDevelopment?: boolean
  ) => Promise<string>;
  let renderDetailsModal: (
    hostel: ReturnType<typeof makeMockHostelSummary>,
    isDevelopment?: boolean
  ) => Promise<string>;
  let renderRouter: (location: string) => Promise<string>;

  beforeAll(async () => {
    viteServer = await createServer({
      root: REPO_ROOT,
      configFile: path.resolve(REPO_ROOT, 'vite.config.ts'),
      server: { middlewareMode: true, hmr: false },
      appType: 'custom',
      logLevel: 'silent',
      ssr: {
        external: [
          'react',
          'react-dom',
          'react-dom/server',
          'react-router',
          'react-router-dom',
          'lucide-react',
          'clsx',
          'tailwind-merge',
        ],
      },
    });

    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');

    const portalsMod = await viteServer.ssrLoadModule('/src/lib/portals.ts');
    const actionMod = await viteServer.ssrLoadModule(
      '/src/features/super-master/components/open-admin-portal-action.tsx'
    );
    const modalsMod = await viteServer.ssrLoadModule(
      '/src/features/super-master/components/hostel-registry-modals.tsx'
    );
    const routerMod = await viteServer.ssrLoadModule('/src/app/router.tsx');

    resolveHostelAdminPortalAccess = portalsMod.resolveHostelAdminPortalAccess;
    renderAction = async (hostel, isDevelopment = true) =>
      renderToStaticMarkup(
        React.createElement(actionMod.OpenAdminPortalAction, {
          hostel,
          isDevelopment,
          showDisabledReason: true,
        })
      );
    renderDetailsModal = async (hostel, isDevelopment = true) =>
      renderToStaticMarkup(
        React.createElement(modalsMod.HostelDetailsModal, {
          hostel,
          healthHistory: [],
          auditLogs: [],
          onClose: () => {},
          isDevelopment,
        })
      );
    renderRouter = async (location: string) =>
      renderToStaticMarkup(
        React.createElement(
          StaticRouter,
          { location },
          React.createElement(routerMod.AppRouter)
        )
      );
  });

  afterAll(async () => {
    await viteServer?.close();
  });

  it('resolves distinct dynamic Admin login URLs per hostel without hardcoding any hostel slug', async () => {
    const hostelAlpha = makeMockHostelSummary({
      hostelId: 'id-alpha',
      hostelSlug: 'alpha-residency',
      hostelName: 'Alpha Residency',
      hostelStatus: 'PENDING',
      domain: null,
    });
    const hostelBeta = makeMockHostelSummary({
      hostelId: 'id-beta',
      hostelSlug: 'beta-towers',
      hostelName: 'Beta Towers',
      hostelStatus: 'ACTIVE',
      onboardingStatus: 'ACTIVE',
      domain: { hostname: 'beta.hostels.example', verificationStatus: 'VERIFIED' },
    });

    // Dynamic resolution produces unique dev URLs per slug
    expect(
      resolveHostelAdminPortalAccess(hostelAlpha, { isDevelopment: true })
    ).toEqual({
      available: true,
      href: '/hostel/alpha-residency/admin/login',
      mode: 'DEV_PATH',
      disabledReason: null,
    });
    expect(
      resolveHostelAdminPortalAccess(hostelBeta, { isDevelopment: true })
    ).toEqual({
      available: true,
      href: '/hostel/beta-towers/admin/login',
      mode: 'DEV_PATH',
      disabledReason: null,
    });

    const alphaHtml = await renderAction(hostelAlpha, true);
    const betaHtml = await renderAction(hostelBeta, true);
    expect(alphaHtml).toContain('href="/hostel/alpha-residency/admin/login"');
    expect(alphaHtml).toContain('Open Admin Portal');
    expect(alphaHtml).toContain('target="_blank"');
    expect(alphaHtml).toContain('rel="noopener noreferrer"');
    expect(betaHtml).toContain('href="/hostel/beta-towers/admin/login"');

    // Opening resolved paths renders Hostel Admin Login for each hostel
    expect(await renderRouter('/hostel/alpha-residency/admin/login')).toContain(
      'Hostel Admin Login'
    );
    expect(await renderRouter('/hostel/beta-towers/admin/login')).toContain(
      'Hostel Admin Login'
    );

    // Details modal preserves Details readiness view while showing Open Admin Portal action
    const detailsHtml = await renderDetailsModal(hostelAlpha, true);
    expect(detailsHtml).toContain('Onboarding &amp; Activation Readiness');
    expect(detailsHtml).toContain('href="/hostel/alpha-residency/admin/login"');

    // No hardcoded hostel slug or pilot name in frontend routing/registry source
    const filesToCheck = [
      'src/lib/portals.ts',
      'src/features/super-master/hostel-registry-dashboard.tsx',
      'src/features/super-master/components/hostel-registry-modals.tsx',
      'src/features/super-master/components/open-admin-portal-action.tsx',
      'src/app/router.tsx',
    ];
    for (const relPath of filesToCheck) {
      const content = await fs.readFile(path.resolve(REPO_ROOT, relPath), 'utf8');
      expect(content).not.toMatch(
        /sohail-student-residency|Sohail Student Residency|sohailkhan88008/i
      );
    }
  });

  it('disables Admin Portal action in production for missing or unverified domains and never emits dev paths in production', async () => {
    const missingDomainProd = makeMockHostelSummary({
      hostelId: 'id-m',
      hostelSlug: 'no-domain-hostel',
      hostelName: 'No Domain Hostel',
      hostelStatus: 'ACTIVE',
      domain: null,
    });
    const unverifiedDomainProd = makeMockHostelSummary({
      hostelId: 'id-u',
      hostelSlug: 'pending-domain-hostel',
      hostelName: 'Pending Domain Hostel',
      hostelStatus: 'ACTIVE',
      domain: { hostname: 'pending.hostels.example', verificationStatus: 'PENDING' },
    });
    const verifiedProd = makeMockHostelSummary({
      hostelId: 'id-v',
      hostelSlug: 'verified-hostel',
      hostelName: 'Verified Hostel',
      hostelStatus: 'ACTIVE',
      onboardingStatus: 'ACTIVE',
      domain: { hostname: 'verified.hostels.example', verificationStatus: 'VERIFIED' },
    });

    const missingAccess = resolveHostelAdminPortalAccess(missingDomainProd, {
      isDevelopment: false,
    });
    expect(missingAccess.available).toBe(false);
    expect(missingAccess.href).toBeNull();
    expect(missingAccess.disabledReason).toContain('Configure a custom domain');

    const unverifiedAccess = resolveHostelAdminPortalAccess(
      unverifiedDomainProd,
      { isDevelopment: false }
    );
    expect(unverifiedAccess.available).toBe(false);
    expect(unverifiedAccess.href).toBeNull();
    expect(unverifiedAccess.disabledReason).toContain(
      'Verify custom domain DNS ownership'
    );

    const missingHtml = await renderAction(missingDomainProd, false);
    expect(missingHtml).toContain('disabled=""');
    expect(missingHtml).not.toContain('href=');
    expect(missingHtml).toContain('Configure a custom domain');

    const unverifiedHtml = await renderAction(unverifiedDomainProd, false);
    expect(unverifiedHtml).toContain('disabled=""');
    expect(unverifiedHtml).not.toContain('pending.hostels.example');
    expect(unverifiedHtml).not.toContain('/hostel/');

    const verifiedAccess = resolveHostelAdminPortalAccess(verifiedProd, {
      isDevelopment: false,
    });
    expect(verifiedAccess).toEqual({
      available: true,
      href: 'https://verified.hostels.example/admin/login',
      mode: 'PRODUCTION_DOMAIN',
      disabledReason: null,
    });
  });

  it('prevents Super Master session reuse on opened Admin portals, keeps existing Registry endpoints working, and blocks dev routes in production', async () => {
    const kek = createEphemeralTestKek();
    const env: WorkerEnv = {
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

    const smHash = await hashPassword('SuperMaster!2026');
    const adminHash = await hashPassword('HostelAdmin!2026');
    const smSessions = new Map<
      string,
      { id: string; userId: string; issuedHost: string; csrf: string; exp: Date }
    >();
    const tenantSessions = new Map<
      string,
      { id: string; userId: string; boundDomain: string; csrf: string; exp: Date }
    >();

    const hostelRecord: RegisteredHostelRecord = {
      hostelId: '11111111-1111-4111-8111-111111111111',
      hostelSlug: 'horizon-hostel',
      hostelName: 'Horizon Hostel',
      description: null,
      contactEmail: 'admin@horizon.example',
      contactPhone: null,
      address: null,
      brandingConfig: null,
      hostelStatus: 'PENDING',
      onboardingStatus: 'DOMAIN_PENDING',
      neonProjectRef: 'proj-horizon',
      r2StoragePrefix: 'hostels/11111111-1111-4111-8111-111111111111/',
      r2QuotaBytes: 1024 * 1024 * 1024,
      r2UsedBytes: 0,
      initialAdminCreated: true,
      initialAdminCreatedAt: new Date(),
      activatedAt: null,
      suspendedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      primaryDomain: {
        domainId: '22222222-2222-4222-8222-222222222222',
        hostname: 'horizon.hostels.example',
        isPrimary: true,
        verificationStatus: 'PENDING',
        verificationToken: 'tok-123',
        sslStatus: 'PENDING',
        domainStatus: 'ACTIVE',
        verifiedAt: null,
        updatedAt: new Date(),
      },
      database: {
        databaseConfigId: '33333333-3333-4333-8333-333333333333',
        neonProjectId: 'proj-horizon',
        databaseName: 'neondb',
        endpointHost: 'ep-horizon.neon.tech',
        regionLabel: 'ap-southeast-1',
        secretReference:
          'hostels/11111111-1111-4111-8111-111111111111/neon-database-url',
        encryptedEnvelope: null,
        keyVersion: 'v1',
        schemaVersion: '0001_clear_texas_twister',
        configStatus: 'ACTIVE',
        healthStatus: 'CONNECTED',
        postgresVersion: 'PostgreSQL 18.7',
        schemaCompatibility: 'COMPATIBLE',
        lastLatencyMs: 90,
        lastSuccessfulCheckAt: new Date(),
        lastFailedCheckAt: null,
        lastErrorCategory: null,
        updatedAt: new Date(),
      },
    };

    const domainRegistry: DomainRegistryRepository = {
      async findByHostname() {
        return null;
      },
      async findBySlug(slug): Promise<DomainResolutionRecord | null> {
        if (slug !== hostelRecord.hostelSlug) return null;
        return {
          domainId: hostelRecord.primaryDomain!.domainId,
          hostname: hostelRecord.primaryDomain!.hostname,
          domainStatus: 'ACTIVE',
          verificationStatus: 'PENDING',
          hostelId: hostelRecord.hostelId,
          hostelSlug: hostelRecord.hostelSlug,
          displayName: hostelRecord.hostelName,
          hostelStatus: hostelRecord.hostelStatus,
          r2StoragePrefix: hostelRecord.r2StoragePrefix,
          databaseHealthStatus: 'CONNECTED',
          databaseSchemaCompatibility: 'COMPATIBLE',
          databaseConfiguration: {
            id: hostelRecord.database!.databaseConfigId,
            neonProjectId: hostelRecord.database!.neonProjectId,
            neonBranchId: null,
            databaseName: hostelRecord.database!.databaseName,
            secretReference: hostelRecord.database!.secretReference,
            encryptedEnvelope: null,
            keyVersion: 'v1',
            driverMode: 'NEON_HTTP',
            status: 'ACTIVE',
          },
        };
      },
    };

    const platformRepo: PlatformAuthRepository = {
      async findSuperMaster() {
        return {
          id: 'sm-1',
          email: 'owner@platform.test',
          fullName: 'Owner',
          role: 'SUPER_MASTER',
          passwordHash: smHash,
          status: 'ACTIVE',
        };
      },
      async findUserByEmail(email) {
        return email === 'owner@platform.test' ? this.findSuperMaster() : null;
      },
      async createSuperMasterUser() {
        throw new Error('Unused');
      },
      async updatePasswordHash() {},
      async updateLastLogin() {},
      async createSession(input) {
        const id = `sm-${smSessions.size + 1}`;
        smSessions.set(input.tokenHash, {
          id,
          userId: input.platformUserId,
          issuedHost: input.issuedHost,
          csrf: input.csrfTokenHash,
          exp: input.expiresAt,
        });
        return { id };
      },
      async findActiveSessionByTokenHash(tokenHash, now) {
        const s = smSessions.get(tokenHash);
        if (!s || s.exp <= now) return null;
        return {
          sessionId: s.id,
          userId: s.userId,
          email: 'owner@platform.test',
          fullName: 'Owner',
          role: 'SUPER_MASTER',
          userStatus: 'ACTIVE',
          issuedHost: s.issuedHost,
          csrfTokenHash: s.csrf,
          lastSeenAt: now,
          expiresAt: s.exp,
        };
      },
      async touchSession() {},
      async revokeSession() {},
      async revokeAllUserSessions() {},
      async recordAuditEvent() {},
    };

    const hostelRepo: HostelRegistryRepository = {
      async listHostels() {
        return [hostelRecord];
      },
      async findHostelById(id) {
        return id === hostelRecord.hostelId ? hostelRecord : null;
      },
      async findHostelBySlug(slug) {
        return slug === hostelRecord.hostelSlug
          ? { id: hostelRecord.hostelId, slug: hostelRecord.hostelSlug }
          : null;
      },
      async findDomainByHostname() {
        return null;
      },
      async createHostel() {},
      async updateHostel() {},
      async recordHealthCheck() {
        throw new Error('Unused');
      },
      async listHostelHealthHistory() {
        return [];
      },
      async listHostelAuditLogs() {
        return [];
      },
      async recordAuditEvent() {},
    };

    const secretProvider = resolveSecretProvider(env);
    const app = createApp({
      secretProvider,
      domainRegistryProvider: async () => domainRegistry,
      platformAuthServiceProvider: async () =>
        new SuperMasterAuthService(platformRepo),
      hostelRegistryServiceProvider: async () =>
        new HostelRegistryService(
          hostelRepo,
          new DatabaseHealthService(),
          secretProvider,
          env
        ),
      tenantAuthServiceRunner: async (_c, fn) => {
        const repo: TenantAuthRepository = {
          async findAdminByEmail(email) {
            if (email !== 'admin@horizon.example') return null;
            return {
              id: 'adm-horizon',
              email,
              fullName: 'Horizon Admin',
              role: 'HOSTEL_ADMIN',
              passwordHash: adminHash,
              mustResetPassword: false,
              status: 'ACTIVE',
            };
          },
          async findStudentByIdentifier() {
            return null;
          },
          async updatePasswordHash() {},
          async updateLastLogin() {},
          async createSession(input) {
            const id = `ts-${tenantSessions.size + 1}`;
            tenantSessions.set(input.tokenHash, {
              id,
              userId: input.hostelUserId,
              boundDomain: input.boundDomain,
              csrf: input.csrfTokenHash,
              exp: input.expiresAt,
            });
            return { id };
          },
          async findActiveSessionByTokenHash(tokenHash, now) {
            const s = tenantSessions.get(tokenHash);
            if (!s || s.exp <= now) return null;
            return {
              sessionId: s.id,
              userId: s.userId,
              email: 'admin@horizon.example',
              fullName: 'Horizon Admin',
              role: 'HOSTEL_ADMIN',
              userStatus: 'ACTIVE',
              mustResetPassword: false,
              boundDomain: s.boundDomain,
              csrfTokenHash: s.csrf,
              lastSeenAt: now,
              expiresAt: s.exp,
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
      },
    });

    // 1. Authenticate Super Master and verify existing Registry endpoints work cleanly
    const smLogin = await app.request(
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
      env
    );
    expect(smLogin.status).toBe(200);
    const smCookie = smLogin.headers.get('set-cookie')!.split(';')[0]!;

    const listRes = await app.request(
      'http://localhost:5173/api/platform/hostels',
      { headers: { Host: 'localhost:5173', Cookie: smCookie } },
      env
    );
    expect(listRes.status).toBe(200);
    const detailsRes = await app.request(
      `http://localhost:5173/api/platform/hostels/${hostelRecord.hostelId}`,
      { headers: { Host: 'localhost:5173', Cookie: smCookie } },
      env
    );
    expect(detailsRes.status).toBe(200);

    // 2. Super Master session does NOT authenticate Hostel Admin or bypass Admin login
    const smOnTenantSession = await app.request(
      'http://localhost:5173/api/dev/hostels/horizon-hostel/auth/session',
      { headers: { Host: 'localhost:5173', Cookie: smCookie } },
      env
    );
    expect(smOnTenantSession.status).toBe(401);

    const smOnTenantAdmin = await app.request(
      'http://localhost:5173/api/dev/hostels/horizon-hostel/admin/session',
      { headers: { Host: 'localhost:5173', Cookie: smCookie } },
      env
    );
    expect(smOnTenantAdmin.status).toBe(401);

    // 3. Admin authenticates independently via Horizon Admin credentials
    const adminLogin = await app.request(
      'http://localhost:5173/api/dev/hostels/horizon-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@horizon.example',
          password: 'HostelAdmin!2026',
        }),
      },
      env
    );
    expect(adminLogin.status).toBe(200);

    // 4. Development slug routes remain blocked in production
    const prodBlocked = await app.request(
      'https://control.hostelmanagement.example/api/dev/hostels/horizon-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'control.hostelmanagement.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@horizon.example',
          password: 'HostelAdmin!2026',
        }),
      },
      {
        ...env,
        APP_ENV: 'production',
        ENABLE_DEV_TENANT_PATH_ROUTING: 'true',
      }
    );
    expect(prodBlocked.status).toBe(403);
  });
});
