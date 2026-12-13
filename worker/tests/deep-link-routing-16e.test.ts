import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 16E — Global Page Refresh Persistence & Deep-Link Routing', () => {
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

  it('resolves all Hostel Admin module routes for both custom-domain and dev-slug paths and returns null for unknown routes', async () => {
    const {
      resolveAdminModuleFromPath,
      buildAdminModulePath,
    } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/admin-portal-page.tsx'
    );
    const { getPortalConfig } = await viteServer.ssrLoadModule(
      '/src/lib/portals.ts'
    );

    const validIds = getPortalConfig('hostel-admin').plannedModules.map(
      (m: { id: string }) => m.id
    );

    const devBase = '/hostel/sohail-student-residency/admin';
    expect(resolveAdminModuleFromPath(devBase, devBase, validIds)).toBe('overview');
    expect(resolveAdminModuleFromPath(`${devBase}/`, devBase, validIds)).toBe('overview');
    expect(resolveAdminModuleFromPath(`${devBase}/rooms`, devBase, validIds)).toBe('rooms');
    expect(resolveAdminModuleFromPath(`${devBase}/admissions`, devBase, validIds)).toBe('admissions');
    expect(resolveAdminModuleFromPath(`${devBase}/allocations`, devBase, validIds)).toBe('allocations');
    expect(resolveAdminModuleFromPath(`${devBase}/students`, devBase, validIds)).toBe('students');
    expect(resolveAdminModuleFromPath(`${devBase}/finance`, devBase, validIds)).toBe('fees');
    expect(resolveAdminModuleFromPath(`${devBase}/finance/expenses`, devBase, validIds)).toBe('fees');
    expect(resolveAdminModuleFromPath(`${devBase}/fees`, devBase, validIds)).toBe('fees');
    expect(resolveAdminModuleFromPath(`${devBase}/notifications`, devBase, validIds)).toBe('notifications');
    expect(resolveAdminModuleFromPath(`${devBase}/subscription`, devBase, validIds)).toBe('subscription');
    expect(resolveAdminModuleFromPath(`${devBase}/unknown-page`, devBase, validIds)).toBeNull();

    const prodBase = '/admin';
    expect(resolveAdminModuleFromPath(prodBase, prodBase, validIds)).toBe('overview');
    expect(resolveAdminModuleFromPath(`${prodBase}/finance`, prodBase, validIds)).toBe('fees');
    expect(resolveAdminModuleFromPath(`${prodBase}/students`, prodBase, validIds)).toBe('students');
    expect(resolveAdminModuleFromPath(`${prodBase}/nope`, prodBase, validIds)).toBeNull();

    expect(buildAdminModulePath(devBase, 'overview')).toBe(devBase);
    expect(buildAdminModulePath(devBase, 'fees')).toBe(`${devBase}/finance`);
    expect(buildAdminModulePath(devBase, 'admissions')).toBe(`${devBase}/admissions`);
    expect(buildAdminModulePath(prodBase, 'fees')).toBe('/admin/finance');
  });

  it('resolves all six Finance sub-tabs from nested paths and query params while preserving search and hash', async () => {
    const {
      resolveFinanceTabFromLocation,
      buildFinanceTabUrl,
    } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/invoices-audit-panel.tsx'
    );

    const base = '/hostel/sohail-student-residency/admin/finance';
    expect(resolveFinanceTabFromLocation(base, '')).toBe('overview');
    expect(resolveFinanceTabFromLocation(`${base}/student-income`, '')).toBe('student-income');
    expect(resolveFinanceTabFromLocation(`${base}/expenses`, '')).toBe('expenses');
    expect(resolveFinanceTabFromLocation(`${base}/accounts`, '')).toBe('accounts');
    expect(resolveFinanceTabFromLocation(`${base}/profit-loss`, '')).toBe('profit-loss');
    expect(resolveFinanceTabFromLocation(`${base}/reports-audit`, '')).toBe('reports-audit');
    expect(resolveFinanceTabFromLocation(base, '?tab=profit-loss')).toBe('profit-loss');

    expect(
      buildFinanceTabUrl(base, '?period=dec', '#ledger', 'expenses')
    ).toBe(`${base}/expenses?period=dec#ledger`);
    expect(
      buildFinanceTabUrl(`${base}/expenses`, '?period=dec', '#ledger', 'overview')
    ).toBe(`${base}?period=dec#ledger`);
  });

  it('renders InvoicesAuditPanel with the deep-linked Finance tab selected after refresh', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { InvoicesAuditPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/invoices-audit-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        {
          location:
            '/hostel/sohail-student-residency/admin/finance/expenses?from=2026-12-01#list',
        },
        React.createElement(InvoicesAuditPanel, {
          api: {} as never,
          students: [],
          invoices: [],
          adjustments: [],
          proRataCalculations: [],
          payments: [],
          refunds: [],
          auditLogs: [],
          onChanged: async () => {},
          onError: () => {},
          onSuccess: () => {},
        })
      )
    );

    expect(html).toContain('Expense Management');
    expect(html).toContain('Pending Recurring Confirmations');
  });
});
