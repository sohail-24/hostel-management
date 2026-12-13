import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 17C — Admissions Page UI Refinement (Desktop + Mobile)', () => {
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

  it('renders Admissions header, tabs, alerts, status/search/source filters, and responsive queue/detail layout', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { AdmissionsQrPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/admissions-qr-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/hostel/sohail-student-residency/admin/admissions' },
        React.createElement(AdmissionsQrPanel, {
          hostelSlug: 'sohail-student-residency',
          admissionsApi: {} as never,
          alerts: [
            {
              id: 'alert-1',
              title: 'New Application',
              message: 'Ali submitted an admission application.',
              entityType: 'student_applications',
              entityId: 'app-1',
              isRead: false,
              createdAt: '2026-12-13T08:00:00Z',
            },
          ] as never,
          onRefreshWorkspace: async () => {},
          onError: () => {},
          onSuccess: () => {},
        })
      )
    );

    expect(html).not.toContain('Student Admissions &amp; QR Registration');
    expect(html).not.toContain('Manage QR posters &amp; admission campaigns');
    expect(html).toContain('Applications Queue');
    expect(html).toContain('0 active · 0 total');
    expect(html).toContain('QR Management');
    expect(html).toContain('Refresh');
    expect(html).toContain('Unread Admission Notifications');
    expect(html).toContain('1 unread notifications');
    expect(html).toContain('Toggle unread admission notifications');
    expect(html).toContain('All Applications');
    expect(html).toContain('Pending (0)');
    expect(html).toContain('Under Review (0)');
    expect(html).toContain('Correction Required (0)');
    expect(html).toContain('Approved (0)');
    expect(html).toContain('Rejected (0)');
    expect(html).toContain(
      'Search student name, reference, mobile, or email...'
    );
    expect(html).toContain('All Sources');
    expect(html).toContain('Permanent QR');
    expect(html).toContain('Campaign QR');
    expect(html).toContain('Applications (0)');
  });

  it('configures 15s polling that pauses when hidden, prevents overlapping requests, and resumes when visible', async () => {
    const {
      ADMISSIONS_POLL_INTERVAL_MS,
      shouldPollAdmissions,
    } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/admissions-qr-panel.tsx'
    );

    expect(ADMISSIONS_POLL_INTERVAL_MS).toBe(15_000);
    expect(shouldPollAdmissions('visible', false)).toBe(true);
    expect(shouldPollAdmissions('hidden', false)).toBe(false);
    expect(shouldPollAdmissions('visible', true)).toBe(false);
    expect(shouldPollAdmissions('hidden', true)).toBe(false);
  });
});
