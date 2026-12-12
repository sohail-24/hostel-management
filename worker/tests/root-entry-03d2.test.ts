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

describe('Stage 03D.2 — Root Entry Page Simplified to Super Master Login Only', () => {
  let viteServer: ViteDevServer;
  let renderRoute: (location: string) => Promise<string>;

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
    const { AppRouter } = await viteServer.ssrLoadModule('/src/app/router.tsx');

    renderRoute = async (location: string) =>
      renderToStaticMarkup(
        React.createElement(
          StaticRouter,
          { location },
          React.createElement(AppRouter)
        )
      );
  });

  afterAll(async () => {
    await viteServer?.close();
  });

  it('renders fail-closed domain check on `/` SSR and renders ONLY Super Master login when resolved to CONTROL_PLANE', async () => {
    const ssrHtml = await renderRoute('/');
    expect(ssrHtml).toContain('Verifying portal domain');
    expect(ssrHtml).not.toContain('Student Login');
    expect(ssrHtml).not.toContain('Hostel Admin Login');

    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { RootEntryPage } = await viteServer.ssrLoadModule(
      '/src/features/entry/root-entry-page.tsx'
    );
    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/' },
        React.createElement(RootEntryPage, {
          initialEntry: { plane: 'CONTROL_PLANE' },
        })
      )
    );

    expect(html).toContain('HOSTEL MANAGEMENT');
    expect(html).toContain('Super Master Login');
    expect(html).toContain('Super Master Email');
    expect(html).toContain('Sign in to Super Master Console');
    expect(html).toContain('Platform Control Portal');

    // Absent tenant options & shortcuts
    expect(html).not.toContain('Student Login');
    expect(html).not.toContain('Hostel Admin Login');
    expect(html).not.toContain('All Portals');
    expect(html).not.toContain('Switch login portal');
    expect(html).not.toContain('Switch tenant portal');
    expect(html).not.toContain('sohail-student-residency');
  });

  it('preserves `/super-master/login`, protected `/super-master`, and dynamic `/hostel/:hostelSlug/...` tenant routes', async () => {
    const smLoginHtml = await renderRoute('/super-master/login');
    expect(smLoginHtml).toContain('Super Master Login');
    expect(smLoginHtml).not.toContain('Student Login');
    expect(smLoginHtml).not.toContain('Hostel Admin Login');

    const smProtectedHtml = await renderRoute('/super-master');
    expect(smProtectedHtml).toContain('Verifying Super Master Console session');

    const adminLoginHtml = await renderRoute('/hostel/sample-hostel/admin/login');
    expect(adminLoginHtml).toContain('Hostel Admin Login');
    expect(adminLoginHtml).toContain('Admin Work Email');

    const studentLoginHtml = await renderRoute(
      '/hostel/sample-hostel/student/login'
    );
    expect(studentLoginHtml).toContain('Student Login');
    expect(studentLoginHtml).toContain('Student Code or Email');

    const adminProtectedHtml = await renderRoute('/hostel/sample-hostel/admin');
    expect(adminProtectedHtml).toContain('Verifying Hostel Admin Portal session');
  });

  it('keeps Super Master auth, tenant admin/student login routes, protected guards, and unknown slug rejection working cleanly', async () => {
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
    const adminHash = await hashPassword('TenantAdmin!2026');
    const studentHash = await hashPassword('TenantStudent!2026');

    const smSessions = new Map<
      string,
      {
        id: string;
        userId: string;
        issuedHost: string;
        csrfTokenHash: string;
        expiresAt: Date;
      }
    >();
    const tenantSessions = new Map<
      string,
      {
        id: string;
        userId: string;
        role: 'HOSTEL_ADMIN' | 'STUDENT';
        boundDomain: string;
        csrfTokenHash: string;
        expiresAt: Date;
      }
    >();

    const hostelRecord: DomainResolutionRecord = {
      domainId: 'dom-1',
      hostname: 'pilot.hostels.example',
      domainStatus: 'ACTIVE',
      verificationStatus: 'PENDING',
      hostelId: 'tenant-1',
      hostelSlug: 'pilot-hostel',
      displayName: 'Pilot Hostel',
      hostelStatus: 'PENDING',
      r2StoragePrefix: 'hostels/tenant-1/',
      databaseHealthStatus: 'CONNECTED',
      databaseSchemaCompatibility: 'COMPATIBLE',
      databaseConfiguration: {
        id: 'cfg-1',
        neonProjectId: 'proj-1',
        neonBranchId: null,
        databaseName: 'neondb',
        secretReference: 'hostels/tenant-1/neon-database-url',
        encryptedEnvelope: null,
        keyVersion: 'v1',
        driverMode: 'NEON_HTTP',
        status: 'ACTIVE',
      },
    };

    const domainRegistry: DomainRegistryRepository = {
      async findByHostname(h) {
        return h === hostelRecord.hostname ? hostelRecord : null;
      },
      async findBySlug(slug) {
        return slug === hostelRecord.hostelSlug ? hostelRecord : null;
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
        if (email !== 'owner@platform.test') return null;
        return this.findSuperMaster();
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
          csrfTokenHash: input.csrfTokenHash,
          expiresAt: input.expiresAt,
        });
        return { id };
      },
      async findActiveSessionByTokenHash(tokenHash, now) {
        const s = smSessions.get(tokenHash);
        if (!s || s.expiresAt <= now) return null;
        return {
          sessionId: s.id,
          userId: s.userId,
          email: 'owner@platform.test',
          fullName: 'Owner',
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

    const app = createApp({
      secretProvider: resolveSecretProvider(env),
      domainRegistryProvider: async () => domainRegistry,
      platformAuthServiceProvider: async () =>
        new SuperMasterAuthService(platformRepo),
      tenantAuthServiceRunner: async (_c, fn) => {
        const repo: TenantAuthRepository = {
          async findAdminByEmail(email) {
            if (email !== 'admin@pilot.test') return null;
            return {
              id: 'adm-1',
              email,
              fullName: 'Pilot Admin',
              role: 'HOSTEL_ADMIN',
              passwordHash: adminHash,
              mustResetPassword: false,
              status: 'ACTIVE',
            };
          },
          async findStudentByIdentifier(normEmail, rawCode) {
            if (normEmail !== 'stu@pilot.test' && rawCode !== 'PLT-001') {
              return null;
            }
            return {
              id: 'stu-1',
              email: 'stu@pilot.test',
              fullName: 'Pilot Student',
              role: 'STUDENT',
              passwordHash: studentHash,
              mustResetPassword: false,
              status: 'ACTIVE',
              studentProfileId: 'prof-1',
              studentCode: 'PLT-001',
              residencyStatus: 'ACTIVE',
            };
          },
          async updatePasswordHash() {},
          async updateLastLogin() {},
          async createSession(input) {
            const id = `ts-${tenantSessions.size + 1}`;
            tenantSessions.set(input.tokenHash, {
              id,
              userId: input.hostelUserId,
              role: input.role,
              boundDomain: input.boundDomain,
              csrfTokenHash: input.csrfTokenHash,
              expiresAt: input.expiresAt,
            });
            return { id };
          },
          async findActiveSessionByTokenHash(tokenHash, now) {
            const s = tenantSessions.get(tokenHash);
            if (!s || s.expiresAt <= now) return null;
            return {
              sessionId: s.id,
              userId: s.userId,
              email: s.role === 'STUDENT' ? 'stu@pilot.test' : 'admin@pilot.test',
              fullName: s.role === 'STUDENT' ? 'Pilot Student' : 'Pilot Admin',
              role: s.role,
              userStatus: 'ACTIVE',
              mustResetPassword: false,
              boundDomain: s.boundDomain,
              csrfTokenHash: s.csrfTokenHash,
              lastSeenAt: now,
              expiresAt: s.expiresAt,
              studentProfileId: s.role === 'STUDENT' ? 'prof-1' : null,
              studentCode: s.role === 'STUDENT' ? 'PLT-001' : null,
              residencyStatus: s.role === 'STUDENT' ? 'ACTIVE' : null,
            };
          },
          async touchSession() {},
          async revokeSession() {},
          async revokeAllUserSessions() {},
        };
        return fn(new TenantAuthService(repo));
      },
    });

    // Protected routes stay protected without session
    expect(
      (
        await app.request(
          'http://localhost:5173/api/platform/auth/session',
          { headers: { Host: 'localhost:5173' } },
          env
        )
      ).status
    ).toBe(401);
    expect(
      (
        await app.request(
          'http://localhost:5173/api/dev/hostels/pilot-hostel/admin/session',
          { headers: { Host: 'localhost:5173' } },
          env
        )
      ).status
    ).toBe(401);

    // Super Master login + session succeeds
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

    // Tenant Admin & Student login succeed on slug routes
    const adminLogin = await app.request(
      'http://localhost:5173/api/dev/hostels/pilot-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@pilot.test',
          password: 'TenantAdmin!2026',
        }),
      },
      env
    );
    expect(adminLogin.status).toBe(200);

    const studentLogin = await app.request(
      'http://localhost:5173/api/dev/hostels/pilot-hostel/auth/student/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: 'PLT-001',
          password: 'TenantStudent!2026',
        }),
      },
      env
    );
    expect(studentLogin.status).toBe(200);

    // Unknown hostel slug remains rejected (404)
    const unknownSlug = await app.request(
      'http://localhost:5173/api/dev/hostels/unknown-hostel/auth/admin/login',
      {
        method: 'POST',
        headers: {
          Host: 'localhost:5173',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@pilot.test',
          password: 'TenantAdmin!2026',
        }),
      },
      env
    );
    expect(unknownSlug.status).toBe(404);
  });
});
