import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 16C — Hostel Admin Finance Page UI Redesign', () => {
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

  it('renders Finance header, date filters, Refresh button, and all 6 navigation tabs', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { InvoicesAuditPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/invoices-audit-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/hostel/sohail-student-residency/admin/finance' },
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

    expect(html).not.toContain('Hostel Finance &amp; Business Management');
    expect(html).toContain('From date');
    expect(html).toContain('To date');
    expect(html).toContain('Refresh');
    expect(html).toContain('Financial Overview');
    expect(html).toContain('Student Income');
    expect(html).toContain('Expense Management');
    expect(html).toContain('Cash &amp; Accounts');
    expect(html).toContain('Profit &amp; Loss');
    expect(html).toContain('Reports &amp; Financial Audit');
    expect(html).toContain('grid-cols-2');
    expect(html).toContain('lg:min-h-[56px]');
  });

  it('renders FinanceOverviewTab KPI cards, Cash & Account Position, Performance, and valid Monthly Income vs Expenses without NaN', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { FinanceOverviewTab } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/finance/finance-overview-tab.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(FinanceOverviewTab, {
        isLoading: false,
        overview: {
          asOfDate: '2026-12-13',
          dateRange: { fromDate: null, toDate: null },
          incomeSummary: {
            totalStudentInvoicedPaise: 1200000,
            totalCapturedStudentPaymentsPaise: 900000,
            totalRefundedPaise: 0,
            outstandingStudentFeesPaise: 300000,
            overdueStudentFeesPaise: 100000,
            totalInvoicesCount: 4,
            unpaidInvoicesCount: 1,
          },
          expenseSummary: {
            totalExpensesIncurredPaise: 250000,
            totalExpensesPaidPaise: 200000,
            unpaidExpensesPaise: 50000,
            byCategory: [
              {
                categoryId: 'cat-1',
                categoryName: 'Electricity Bill',
                incurredPaise: 150000,
                paidPaise: 150000,
                count: 1,
              },
              {
                categoryId: 'cat-2',
                categoryName: 'Food & Groceries',
                incurredPaise: 100000,
                paidPaise: 50000,
                count: 2,
              },
            ],
          },
          cashPosition: {
            cashInHandPaise: 300000,
            bankBalancesPaise: 350000,
            upiBalancesPaise: 50000,
            totalAvailableBalancePaise: 700000,
          },
          performance: {
            accountingBasisLabel: 'Cash & Accrual Summary',
            capturedIncomePaise: 900000,
            incurredExpensesPaise: 250000,
            paidExpensesPaise: 200000,
            netCashFlowPaise: 700000,
            operationalSurplusPaise: 650000,
            monthlyTrends: [
              {
                month: '2026-12',
                capturedIncomePaise: 900000,
                invoicedIncomePaise: 1200000,
                expensesIncurredPaise: 250000,
                expensesPaidPaise: 200000,
              },
            ],
          },
          studentIncome: [],
        },
      })
    );

    expect(html).toContain('Captured Student Income');
    expect(html).toContain('Expenses Incurred');
    expect(html).toContain('Outstanding Receivables');
    expect(html).toContain('Total Available Cash Position');
    expect(html).toContain('Cash &amp; Account Position');
    expect(html).toContain('Cash in Hand');
    expect(html).toContain('Bank Balances');
    expect(html).toContain('UPI Balances');
    expect(html).toContain('Financial Performance');
    expect(html).toContain('Cash Flow Surplus / Deficit');
    expect(html).toContain('Operational Surplus / Deficit');
    expect(html).toContain('Monthly Income vs Expenses');
    expect(html).toContain('Expense Category Breakdown');
    expect(html).toContain('2026-12');
    expect(html).toContain('Electricity Bill');
    expect(html).toContain('2,500');
    expect(html).not.toContain('NaN');
  });
});
