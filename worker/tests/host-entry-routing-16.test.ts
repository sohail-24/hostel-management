import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { createApp } from '@worker/app';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import { UnconfiguredSecretProvider } from '@worker/modules/secrets';
import type { WorkerEnv } from '@worker/types/context';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

const STAGING_ENV: WorkerEnv = {
  APP_ENV: 'staging',
  ENABLE_DEV_TENANT_PATH_ROUTING: 'false',
  PLATFORM_CONTROL_HOSTS: 'master.s2prime.com',
  SECRET_PROVIDER_MODE: 'unconfigured',
  NEON_DRIVER_MODE: 'http',
};

const HOSTEL_DEMO: DomainResolutionRecord = {
  domainId: '11111111-1111-4111-8111-111111111111',
  hostname: 'hostel-demo.s2prime.com',
  domainStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  hostelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  hostelSlug: 'hostel-demo',
  displayName: 'Hostel Demo Residency',
  hostelStatus: 'ACTIVE',
  r2StoragePrefix: 'hostel-demo/',
  databaseConfiguration: {
    id: 'cfg-demo',
    neonProjectId: 'neon-demo',
    neonBranchId: null,
    databaseName: 'hostel_demo',
    secretReference: 'hostel/demo/neon',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

const FUTURE_HOSTEL: DomainResolutionRecord = {
  ...HOSTEL_DEMO,
  domainId: '22222222-2222-4222-8222-222222222222',
  hostname: 'portal.sunrisehostel.com',
  hostelId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  hostelSlug: 'sunrise-hostel',
  displayName: 'Sunrise Hostel',
  r2StoragePrefix: 'sunrise-hostel/',
};

const UNVERIFIED_HOSTEL: DomainResolutionRecord = {
  ...HOSTEL_DEMO,
  domainId: '33333333-3333-4333-8333-333333333333',
  hostname: 'unverified.s2prime.com',
  verificationStatus: 'PENDING',
};

describe('Host-Aware Portal Entry & Custom Domain Routing', () => {
  let viteServer: ViteDevServer;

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
  });

  afterAll(async () => {
    await viteServer?.close();
  });

  function createTestWorker() {
    const registry: DomainRegistryRepository = {
      async findByHostname(hostname) {
        return (
          [HOSTEL_DEMO, FUTURE_HOSTEL, UNVERIFIED_HOSTEL].find(
            (d) => d.hostname === hostname
          ) ?? null
        );
      },
    };
    return createApp({
      domainRegistryProvider: async () => registry,
      secretProvider: new UnconfiguredSecretProvider(),
    });
  }

  it('resolves platform hostname to CONTROL_PLANE and verified hostel hostnames (including future domains) to TENANT_PLANE', async () => {
    const app = createTestWorker();

    // 1. Platform host: master.s2prime.com
    const masterRes = await app.request(
      'https://master.s2prime.com/api/entry',
      { method: 'GET', headers: { Host: 'master.s2prime.com' } },
      STAGING_ENV
    );
    expect(masterRes.status).toBe(200);
    expect(await masterRes.json()).toEqual({ plane: 'CONTROL_PLANE' });

    // 2. Verified hostel domain: hostel-demo.s2prime.com
    const demoRes = await app.request(
      'https://hostel-demo.s2prime.com/api/entry',
      { method: 'GET', headers: { Host: 'hostel-demo.s2prime.com' } },
      STAGING_ENV
    );
    expect(demoRes.status).toBe(200);
    expect(await demoRes.json()).toEqual({
      plane: 'TENANT_PLANE',
      tenant: {
        displayName: 'Hostel Demo Residency',
        canonicalDomain: 'hostel-demo.s2prime.com',
      },
    });

    // 3. Future hostel custom domain works dynamically via the same registry
    const futureRes = await app.request(
      'https://portal.sunrisehostel.com/api/entry',
      { method: 'GET', headers: { Host: 'portal.sunrisehostel.com' } },
      STAGING_ENV
    );
    expect(futureRes.status).toBe(200);
    expect(await futureRes.json()).toEqual({
      plane: 'TENANT_PLANE',
      tenant: {
        displayName: 'Sunrise Hostel',
        canonicalDomain: 'portal.sunrisehostel.com',
      },
    });
  });

  it('fails safely for unknown and unverified hostnames and blocks Super Master routes on hostel domains', async () => {
    const app = createTestWorker();

    // Unknown hostname -> 404 UNKNOWN_DOMAIN
    const unknownRes = await app.request(
      'https://unknown.s2prime.com/api/entry',
      { method: 'GET', headers: { Host: 'unknown.s2prime.com' } },
      STAGING_ENV
    );
    expect(unknownRes.status).toBe(404);
    const unknownJson = (await unknownRes.json()) as {
      error?: { code?: string };
    };
    expect(unknownJson.error?.code).toBe('UNKNOWN_DOMAIN');

    // Unverified hostname -> 403 UNVERIFIED_DOMAIN
    const unverifiedRes = await app.request(
      'https://unverified.s2prime.com/api/entry',
      { method: 'GET', headers: { Host: 'unverified.s2prime.com' } },
      STAGING_ENV
    );
    expect(unverifiedRes.status).toBe(403);
    const unverifiedJson = (await unverifiedRes.json()) as {
      error?: { code?: string };
    };
    expect(unverifiedJson.error?.code).toBe('UNVERIFIED_DOMAIN');

    // Super Master platform API blocked on hostel domain
    const smOnTenantRes = await app.request(
      'https://hostel-demo.s2prime.com/api/platform/auth/session',
      { method: 'GET', headers: { Host: 'hostel-demo.s2prime.com' } },
      STAGING_ENV
    );
    expect(smOnTenantRes.status).toBe(403);
    const smJson = (await smOnTenantRes.json()) as {
      error?: { code?: string };
    };
    expect(smJson.error?.code).toBe('PLANE_ISOLATION_VIOLATION');
  });

  it('renders Hostel Admin login on `/` for TENANT_PLANE, Super Master login for CONTROL_PLANE, and preserves direct routes', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { RootEntryPage } = await viteServer.ssrLoadModule(
      '/src/features/entry/root-entry-page.tsx'
    );
    const { AppRouter } = await viteServer.ssrLoadModule('/src/app/router.tsx');

    // Tenant root entry renders Hostel Admin login (never Super Master)
    const tenantRootHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/' },
        React.createElement(RootEntryPage, {
          initialEntry: {
            plane: 'TENANT_PLANE',
            tenant: {
              displayName: 'Hostel Demo Residency',
              canonicalDomain: 'hostel-demo.s2prime.com',
            },
          },
        })
      )
    );
    expect(tenantRootHtml).toContain('Hostel Admin Login');
    expect(tenantRootHtml).toContain('Student Login');
    expect(tenantRootHtml).not.toContain('Super Master Login');

    // Control host root entry renders Super Master login
    const controlRootHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/' },
        React.createElement(RootEntryPage, {
          initialEntry: { plane: 'CONTROL_PLANE' },
        })
      )
    );
    expect(controlRootHtml).toContain('Super Master Login');
    expect(controlRootHtml).not.toContain('Hostel Admin Login');

    // Direct routes: /student, /admin/login, /student/login
    const studentHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/student' },
        React.createElement(AppRouter)
      )
    );
    expect(studentHtml).toContain('Verifying Student Portal session');

    const adminLoginHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/admin/login' },
        React.createElement(AppRouter)
      )
    );
    expect(adminLoginHtml).toContain('Hostel Admin Login');

    const studentLoginHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/student/login' },
        React.createElement(AppRouter)
      )
    );
    expect(studentLoginHtml).toContain('Student Login');
  });

  it('uses /api/tenant on custom domains (even when session.tenant.tenantSlug exists) and /api/dev/hostels/:slug only for explicit dev slug routes', async () => {
    const billingApiMod = await viteServer.ssrLoadModule(
      '/src/lib/hostel-billing-api.ts'
    );
    const admissionsApiMod = await viteServer.ssrLoadModule(
      '/src/lib/admissions-api.ts'
    );

    // Custom domain (no route hostelSlug param): must use /api/tenant and root public paths
    expect(billingApiMod.getTenantApiPrefix(undefined)).toBe('/api/tenant');
    expect(
      admissionsApiMod.buildPublicActionUrl('/register/tok-1', undefined)
    ).toBe('/register/tok-1');

    // Local development route (/hostel/:hostelSlug/...): uses /api/dev/hostels/:slug
    expect(billingApiMod.getTenantApiPrefix('sohail-student-residency')).toBe(
      '/api/dev/hostels/sohail-student-residency'
    );
    expect(
      admissionsApiMod.buildPublicActionUrl(
        '/register/tok-1',
        'sohail-student-residency'
      )
    ).toBe('/hostel/sohail-student-residency/register/tok-1');

    // Verify staging rejects /api/dev/hostels/... while allowing /api/tenant/... to reach tenant auth
    const app = createTestWorker();
    const devBlockedRes = await app.request(
      'https://hostel-demo.s2prime.com/api/dev/hostels/sohail-student-residency/admin/overview',
      { method: 'GET', headers: { Host: 'hostel-demo.s2prime.com' } },
      STAGING_ENV
    );
    expect(devBlockedRes.status).toBe(403);
    const devBlockedJson = (await devBlockedRes.json()) as {
      error?: { code?: string };
    };
    expect(devBlockedJson.error?.code).toBe('DEV_ROUTING_DISABLED');

    const tenantRouteRes = await app.request(
      'https://hostel-demo.s2prime.com/api/tenant/admin/session',
      { method: 'GET', headers: { Host: 'hostel-demo.s2prime.com' } },
      STAGING_ENV
    );
    expect(tenantRouteRes.status).toBe(401);
    const tenantStudentRes = await app.request(
      'https://hostel-demo.s2prime.com/api/tenant/student/session',
      { method: 'GET', headers: { Host: 'hostel-demo.s2prime.com' } },
      STAGING_ENV
    );
    expect(tenantStudentRes.status).toBe(401);
  });
});
