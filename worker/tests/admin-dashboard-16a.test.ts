import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 16A — Hostel Admin Dashboard & Shared Layout Redesign', () => {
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

  it('renders AdminLayout with accessible navigation labels, header profile, unread alerts badge, and mobile bottom bar', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { AdminLayout } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/components/admin-layout.tsx'
    );
    const { getPortalConfig } = await viteServer.ssrLoadModule(
      '/src/lib/portals.ts'
    );

    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/admin' },
        React.createElement(
          AdminLayout,
          {
            portal: getPortalConfig('hostel-admin'),
            activeModuleId: 'overview',
            onSelectModule: () => {},
            session: {
              authenticated: true,
              user: {
                id: 'adm-1',
                email: 'warden@hostel.example',
                fullName: 'Sohail Warden',
                role: 'HOSTEL_ADMIN',
              },
              tenant: {
                tenantId: 't-1',
                tenantSlug: 'sohail-student-residency',
                displayName: 'Sohail Student Residency',
                canonicalDomain: 'hostel-demo.s2prime.com',
              },
              csrfToken: 'csrf',
              expiresAt: '2026-12-31T00:00:00Z',
            },
            unreadAlertsCount: 3,
            onLogout: async () => {},
            isLoggingOut: false,
          },
          React.createElement('div', null, 'Body Content')
        )
      )
    );

    expect(html).toContain('Sohail Student Residency');
    expect(html).toContain('Sohail Warden');
    expect(html).toContain('Sign Out');
    expect(html).toContain('Dashboard');
    expect(html).toContain('Admissions');
    expect(html).toContain('Students');
    expect(html).toContain('Rooms &amp; Accommodation');
    expect(html).toContain('Bed Holds &amp; Transfers');
    expect(html).toContain('Finance');
    expect(html).toContain('Financial Notifications');
    expect(html).toContain('Subscription &amp; Plan');
    expect(html).toContain('More');
    expect(html).toContain('>3<');
    expect(html).toContain('pb-[env(safe-area-inset-bottom)]');
  });

  it('renders OverviewReportsPanel with real metrics, welcome banner, quick actions, alerts, and recent activity', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { OverviewReportsPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/overview-reports-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(OverviewReportsPanel, {
        overview: {
          totalStudents: 24,
          activeResidents: 18,
          activeOverridesCount: 2,
          overdueInvoicesCount: 1,
          totalInvoicedPaise: 1200000,
          totalDiscountsPaise: 0,
          totalCreditsPaise: 0,
          totalCollectedPaise: 900000,
          totalRefundedPaise: 0,
          netRevenuePaise: 900000,
          totalOutstandingPaise: 300000,
          revenueByCycle: {
            MONTHLY: 900000,
            QUARTERLY: 0,
            HALF_YEARLY: 0,
            ANNUAL: 0,
          },
        },
        adminName: 'Sohail Warden',
        hostelName: 'Sohail Student Residency',
        buildings: [{ id: 'b1' }],
        rooms: [
          { id: 'r1', status: 'AVAILABLE' },
          { id: 'r2', status: 'AVAILABLE' },
          { id: 'r3', status: 'INACTIVE' },
        ],
        beds: [
          { id: 'bd1', status: 'OCCUPIED' },
          { id: 'bd2', status: 'VACANT' },
          { id: 'bd3', status: 'VACANT' },
        ],
        payments: [
          {
            id: 'p1',
            feeRecordId: 'f1',
            studentId: 's1',
            amountPaise: 500000,
            currency: 'INR',
            paymentMethod: 'CASH',
            gatewayOrderId: null,
            gatewayPaymentId: null,
            status: 'CAPTURED',
            paidAt: '2026-12-10T10:00:00Z',
          },
        ],
        auditLogs: [],
        adminAlerts: [
          {
            id: 'al-1',
            category: 'ADMISSION',
            title: 'New Application',
            message: 'Applicant submitted via QR.',
            entityType: 'APPLICATION',
            entityId: 'app-1',
            isRead: false,
            createdAt: '2026-12-10T09:00:00Z',
          },
        ],
        reservations: [],
        isLoading: false,
        onRefresh: () => {},
        onNavigateModule: () => {},
      })
    );

    expect(html).toContain('Welcome, Sohail Warden!');
    expect(html).toContain('Sohail Student Residency');
    expect(html).toContain('Total Students');
    expect(html).toContain('18');
    expect(html).toContain('Total Rooms');
    expect(html).toContain('Occupancy &amp; Beds');
    expect(html).toContain('1 / 3');
    expect(html).toContain('2 available bed(s)');
    expect(html).toContain('Pending Fees');
    expect(html).toContain('1 overdue invoice(s)');
    expect(html).toContain('New Admission');
    expect(html).toContain('View Students');
    expect(html).toContain('Add Room');
    expect(html).toContain('Record Payment');
    expect(html).toContain('New Application');
    expect(html).toContain('Payment Received');
    expect(html).toContain('grid-cols-2');
    expect(html).toContain('break-words');
    expect(html).toContain('bg-[#EFF6FF]');
    expect(html).toContain('bg-[#ECFDF5]');
    expect(html).toContain('bg-[#FFFBEB]');
    expect(html).toContain('bg-[#FFF1F2]');
    expect(html).toContain('from-purple-500');
    expect(html).toContain('from-teal-500');
  });
});
