import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 16D — Complete Finance Module UI Redesign', () => {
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

  it('renders redesigned StudentIncomeTab with KPI cards, monitoring, and billing forms', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StudentIncomeTab } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/finance/student-income-tab.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(StudentIncomeTab, {
        api: {} as never,
        students: [],
        invoices: [],
        payments: [],
        refunds: [],
        accounts: [],
        studentIncome: [
          {
            studentId: 'stu-1',
            studentCode: 'STU-101',
            fullName: 'Aarav Sharma',
            residencyStatus: 'ACTIVE',
            buildingName: 'KTK-building',
            roomNumber: '101',
            bedCodes: ['101-B1'],
            totalInvoicedPaise: 500000,
            amountPaidPaise: 300000,
            outstandingPaise: 200000,
            overduePaise: 0,
            latestPaymentDate: '2026-12-01',
            paymentStatus: 'PARTIAL',
          },
        ],
        onChanged: async () => {},
        onError: () => {},
        onSuccess: () => {},
      })
    );

    expect(html).toContain('Eligible Residents');
    expect(html).toContain('Total Invoiced');
    expect(html).toContain('Total Collected');
    expect(html).toContain('Outstanding Fees');
    expect(html).toContain('Aarav Sharma');
    expect(html).toContain('Record Student Payment');
    expect(html).toContain('Generate Line-Item Invoice');
    expect(html).toContain('Itemized Billing Adjustment');
    expect(html).toContain('Issue Student Refund');
    expect(html).not.toContain('NaN');
  });

  it('renders redesigned ExpenseManagementTab, CashAccountsTab, ProfitLossTab, and ReportsAuditTab without NaN', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { ExpenseManagementTab } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/finance/expense-management-tab.tsx'
    );
    const { CashAccountsTab } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/finance/cash-accounts-tab.tsx'
    );
    const { ProfitLossTab } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/finance/profit-loss-tab.tsx'
    );
    const { ReportsAuditTab } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/finance/reports-audit-tab.tsx'
    );

    const expHtml = renderToStaticMarkup(
      React.createElement(ExpenseManagementTab, {
        api: {} as never,
        categories: [],
        accounts: [],
        expenses: [],
        schedules: [],
        pendingOccurrences: [],
        onRefresh: async () => {},
        onError: () => {},
        onSuccess: () => {},
      })
    );
    expect(expHtml).toContain('Total Incurred');
    expect(expHtml).toContain('Paid Expenses');
    expect(expHtml).toContain('Unpaid Balance');
    expect(expHtml).toContain('Pending Recurring Confirmations');
    expect(expHtml).toContain('Recorded Expenses');

    const accHtml = renderToStaticMarkup(
      React.createElement(CashAccountsTab, {
        api: {} as never,
        accounts: [
          {
            id: 'acc-1',
            accountName: 'Main Hostel Cash',
            accountType: 'CASH',
            openingBalancePaise: 100000,
            currentBalancePaise: 250000,
            accountNumberMasked: null,
            upiHandle: null,
            isDefault: true,
            isActive: true,
          },
        ],
        transactions: [],
        onRefresh: async () => {},
        onError: () => {},
        onSuccess: () => {},
      })
    );
    expect(accHtml).toContain('Main Hostel Cash');
    expect(accHtml).toContain('Add Cash / Bank / UPI Account');
    expect(accHtml).toContain('Internal Money Transfer');
    expect(accHtml).toContain('Account Reconciliation');
    expect(accHtml).toContain('Account Transaction Ledger');

    const overview = {
      asOfDate: '2026-12-13',
      dateRange: { fromDate: null, toDate: null },
      incomeSummary: {
        totalStudentInvoicedPaise: 500000,
        totalCapturedStudentPaymentsPaise: 400000,
        totalRefundedPaise: 0,
        outstandingStudentFeesPaise: 100000,
        overdueStudentFeesPaise: 0,
        totalInvoicesCount: 2,
        unpaidInvoicesCount: 1,
      },
      expenseSummary: {
        totalExpensesIncurredPaise: 150000,
        totalExpensesPaidPaise: 100000,
        unpaidExpensesPaise: 50000,
        byCategory: [],
      },
      cashPosition: {
        cashInHandPaise: 250000,
        bankBalancesPaise: 0,
        upiBalancesPaise: 0,
        totalAvailableBalancePaise: 250000,
      },
      performance: {
        accountingBasisLabel: 'Cash & Accrual Summary',
        capturedIncomePaise: 400000,
        incurredExpensesPaise: 150000,
        paidExpensesPaise: 100000,
        netCashFlowPaise: 300000,
        operationalSurplusPaise: 250000,
        monthlyTrends: [
          {
            month: '2026-12',
            capturedIncomePaise: 400000,
            expensesIncurredPaise: 150000,
            expensesPaidPaise: 100000,
          },
        ],
      },
      studentIncome: [],
    };

    const pnlHtml = renderToStaticMarkup(
      React.createElement(ProfitLossTab, {
        overview,
        fromDate: '2026-12-01',
        toDate: '2026-12-13',
        onDateRangeChange: () => {},
      })
    );
    expect(pnlHtml).toContain('Profit &amp; Loss Statement');
    expect(pnlHtml).toContain('Net Cash Surplus');
    expect(pnlHtml).toContain('Operational Surplus');
    expect(pnlHtml).not.toContain('NaN');

    const repHtml = renderToStaticMarkup(
      React.createElement(ReportsAuditTab, {
        overview,
        expenses: [],
        accounts: [],
        transactions: [],
        adjustments: [],
        proRataCalculations: [],
        auditLogs: [],
      })
    );
    expect(repHtml).toContain('Financial Reports &amp; Exports');
    expect(repHtml).toContain('Billing Adjustments');
    expect(repHtml).toContain('Pro-Rata Calculations');
    expect(repHtml).toContain('Immutable Financial Audit Ledger');
    expect(repHtml).not.toContain('NaN');
  });
});
