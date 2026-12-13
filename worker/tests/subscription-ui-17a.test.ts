import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 17A — Hostel Admin Subscription & Plan UI Redesign', () => {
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

  it('renders all 5 redesigned sections with live subscription, capacity usage, integrations, and feature categories', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { HostelAdminSubscriptionPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/subscription-panel.tsx'
    );
    const { DEFAULT_FEATURE_CATALOG } = await viteServer.ssrLoadModule(
      '/src/lib/subscription-api.ts'
    );

    const html = renderToStaticMarkup(
      React.createElement(HostelAdminSubscriptionPanel, {
        api: {} as never,
        data: {
          subscription: {
            hasSubscription: true,
            effectiveLifecycle: 'ACTIVE',
            planName: 'Basic Plan',
            planVersionNumber: 1,
            agreedPricePaise: 199900,
            currency: 'INR',
            currentPeriodStart: '2026-12-01T00:00:00Z',
            currentPeriodEnd: '2026-12-31T23:59:59Z',
            gracePeriodDays: 7,
            graceUntil: null,
            daysUntilExpiry: 18,
            renewalReminderDue: false,
            maxBuildings: 1,
            maxStudents: 50,
            features: {
              ROOMS_AND_BEDS: true,
              ADMISSIONS_QR: true,
              FEE_MANAGEMENT: true,
              FINANCIAL_REPORTS: true,
              NOTIFICATIONS: false,
            },
            featureLevels: {
              FINANCIAL_REPORTS: 'BASIC',
            },
          },
          usage: {
            buildingsCount: 1,
            activeStudentAccountsCount: 4,
            checkedOutWithActiveAccountCount: 0,
            pendingApplicantAccountsCount: 1,
          },
          integrationStatus: {
            razorpay: {
              configured: false,
              activeMode: 'TEST',
              status: 'NOT_CONFIGURED',
            },
            resend: {
              configured: true,
              status: 'ACTIVE',
            },
          },
          featureCatalog: DEFAULT_FEATURE_CATALOG,
          availablePlans: [
            {
              id: 'plan-pro',
              code: 'PRO',
              name: 'Pro Plan',
              currentVersionNumber: 2,
              pricePaise: 499900,
              currency: 'INR',
              durationValue: 1,
              durationUnit: 'MONTH',
              maxBuildings: 5,
              maxStudents: 300,
              defaultGracePeriodDays: 10,
              acceptUpgradeRequests: true,
              featureLevels: { student_billing: 'ADVANCED' },
            },
          ],
          requests: [],
        } as never,
        onChanged: async () => {},
        onError: () => {},
        onSuccess: () => {},
      })
    );

    expect(html).toContain('Hostel Subscription, Usage &amp; Entitlements');
    expect(html).toContain('Current Plan');
    expect(html).toContain('Basic Plan');
    expect(html).toContain('ACTIVE');
    expect(html).toContain('Entitlement Capacity Usage');
    expect(html).toContain('Buildings Used');
    expect(html).toContain('Active Student Accounts');
    expect(html).toContain('Platform-Managed Integrations');
    expect(html).toContain('Razorpay');
    expect(html).toContain('Resend');
    expect(html).toContain('Not Configured');
    expect(html).toContain('Plan Feature Availability &amp; Capability Levels');
    expect(html).toContain('Enabled (BASIC)');
    expect(html).toContain('Upgrade Required');
    expect(html).toContain('Available Plans &amp; Request Upgrade');
    expect(html).toContain('Upgrade Request History');
    expect(html).not.toContain('NaN');
  });
});
