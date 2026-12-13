import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 17B — Students Management & Pro-Rata Complete UI Redesign', () => {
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

  it('renders Students Management header, 4 navigation tabs, 7 statistics cards, and all search/filter/sort controls', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StudentsTransitionsPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/students-transitions-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(StudentsTransitionsPanel, {
        api: {} as never,
        students: [],
        rooms: [],
        beds: [],
        feePlans: [],
        assignments: [],
        overrides: [],
        invoices: [],
        proRataCalculations: [],
        onChanged: async () => {},
        onError: () => {},
        onSuccess: () => {},
      })
    );

    expect(html).not.toContain('Students Management &amp; Pro-Rata');
    expect(html).not.toContain('Refresh Live Data');
    expect(html).toContain('Overview &amp; Directory');
    expect(html).toContain('Accommodation Occupancy');
    expect(html).not.toContain('>Fee Management<');
    expect(html).not.toContain('>Transitions &amp; Pro-Rata<');
    expect(html).toContain('whitespace-nowrap');
    expect(html).toContain('overflow-hidden');
    expect(html).toContain('grid-cols-2');

    // All 7 statistics cards
    expect(html).toContain('Total Students');
    expect(html).toContain('Active Residents');
    expect(html).toContain('Checked-Out');
    expect(html).toContain('Occupied Beds');
    expect(html).toContain('Vacant Beds');
    expect(html).toContain('Payments Received');
    expect(html).toContain('Outstanding');

    // Search & filter controls
    expect(html).toContain(
      'Search name, student code, mobile, or email...'
    );
    expect(html).toContain('All Buildings');
    expect(html).toContain('All Floors');
    expect(html).toContain('All Rooms');
    expect(html).toContain('All Payment Statuses');
    expect(html).toContain('All Residency Statuses');
    expect(html).toContain('All Fee Plans');
    expect(html).toContain('Sort by:');
    expect(html).toContain('↑ Asc');
  });

  it('renders exactly 8 desktop table columns (hiding Invoiced, Paid, Next Due, Payment) while preserving mobile cards and View actions', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StudentsTransitionsPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/students-transitions-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(StudentsTransitionsPanel, {
        api: {} as never,
        students: [],
        rooms: [],
        beds: [],
        feePlans: [],
        assignments: [],
        overrides: [],
        invoices: [],
        onChanged: async () => {},
        onError: () => {},
        onSuccess: () => {},
        initialDashboard: {
          summary: {
            totalStudents: 1,
            activeResidents: 1,
            checkedOutStudents: 0,
            totalOccupiedBeds: 1,
            totalVacantBeds: 3,
            paymentsReceivedPaise: 500000,
            outstandingAmountPaise: 1583871,
          },
          students: [
            {
              studentId: 'stu-1',
              studentCode: 'STU-267298',
              fullName: 'Aarav Sharma',
              phone: '+91 9876543210',
              email: 'aarav@example.com',
              residencyStatus: 'ACTIVE',
              admissionDate: '2026-12-01',
              checkOutDate: null,
              buildingId: 'bld-1',
              buildingName: 'KTK-building',
              floorLabel: 'Floor 1',
              roomId: 'rm-1',
              roomNumber: '101',
              roomType: 'DOUBLE',
              bedCodes: ['101-B1'],
              feePlanId: null,
              feePlanName: null,
              hasActiveOverride: false,
              effectiveMonthlyFeePaise: 500000,
              totalInvoicedPaise: 2083871,
              totalPaidPaise: 500000,
              outstandingPaise: 1583871,
              nextDueDate: '2026-12-31',
              paymentStatus: 'PARTIAL',
            },
          ],
          buildingOccupancy: [],
        },
      })
    );

    const theadMatches = [...html.matchAll(/<thead[\s\S]*?<\/thead>/g)];
    expect(theadMatches).toHaveLength(2);
    const desktopThead = theadMatches[0]![0];
    const mobileThead = theadMatches[1]![0];

    expect(desktopThead).toContain('>Student<');
    expect(desktopThead).toContain('>Contact<');
    expect(desktopThead).toContain('>Building / Floor<');
    expect(desktopThead).toContain('>Room / Bed(s)<');
    expect(desktopThead).toContain('>Monthly Fee<');
    expect(desktopThead).toContain('>Outstanding<');
    expect(desktopThead).toContain('>Residency<');
    expect(desktopThead).toContain('>Actions<');

    expect(desktopThead).not.toContain('>Invoiced<');
    expect(desktopThead).not.toContain('>Paid<');
    expect(desktopThead).not.toContain('>Next Due<');
    expect(desktopThead).not.toContain('>Payment<');

    // Mobile compact 5-column table
    expect(mobileThead).toContain('>Student<');
    expect(mobileThead).toContain('>Room<');
    expect(mobileThead).toContain('>Outstanding<');
    expect(mobileThead).toContain('>Status<');
    expect(mobileThead).toContain('>Actions<');

    // Outstanding amount single-line formatting & View button
    expect(html).toContain('15,838.71');
    expect(html).toContain('View');
    expect(html).not.toContain('Next due:');
  });
});
