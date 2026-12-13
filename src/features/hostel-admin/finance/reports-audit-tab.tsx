import { useState } from 'react';
import { Download, History, Printer, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatPaise,
  type AccountTransactionDto,
  type BillingAdjustmentDto,
  type FinanceOverviewDto,
  type FinancialAccountDto,
  type FinancialAuditDto,
  type HostelExpenseDto,
  type ProRataCalculationDto,
} from '@/lib/hostel-billing-api';

interface ReportsAuditTabProps {
  overview: FinanceOverviewDto | null;
  expenses: HostelExpenseDto[];
  accounts: FinancialAccountDto[];
  transactions: AccountTransactionDto[];
  adjustments: BillingAdjustmentDto[];
  proRataCalculations: ProRataCalculationDto[];
  auditLogs: FinancialAuditDto[];
}

type ReportType =
  | 'CATEGORY_EXPENSES'
  | 'VENDOR_EXPENSES'
  | 'STUDENT_OUTSTANDING'
  | 'ACCOUNT_TRANSACTIONS'
  | 'INCOME_VS_EXPENSE';

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const escapeCell = (val: string) => {
    const safe = val.replace(/"/g, '""');
    return /[",\n]/.test(safe) ? `"${safe}"` : safe;
  };
  const csv = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map((c) => escapeCell(String(c ?? ''))).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsAuditTab({
  overview,
  expenses,
  accounts,
  transactions,
  adjustments,
  proRataCalculations,
  auditLogs,
}: ReportsAuditTabProps) {
  const [reportType, setReportType] = useState<ReportType>('CATEGORY_EXPENSES');
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  const buildReportRows = (): {
    title: string;
    headers: string[];
    rows: string[][];
  } => {
    if (reportType === 'CATEGORY_EXPENSES') {
      return {
        title: 'Category-Wise Operating Expenses',
        headers: ['Category', 'Count', 'Incurred (INR)', 'Paid (INR)', 'Unpaid (INR)'],
        rows: (overview?.expenseSummary.byCategory ?? []).map((c) => [
          c.categoryName,
          String(c.count),
          (c.incurredPaise / 100).toFixed(2),
          (c.paidPaise / 100).toFixed(2),
          (Math.max(0, c.incurredPaise - c.paidPaise) / 100).toFixed(2),
        ]),
      };
    }
    if (reportType === 'VENDOR_EXPENSES') {
      const byVendor = new Map<
        string,
        { count: number; total: number; paid: number }
      >();
      for (const e of expenses.filter((x) => !x.isReversed)) {
        const key = e.vendorName?.trim() || 'Unspecified Vendor';
        const cur = byVendor.get(key) ?? { count: 0, total: 0, paid: 0 };
        cur.count += 1;
        cur.total += e.totalAmountPaise;
        cur.paid += e.paidAmountPaise;
        byVendor.set(key, cur);
      }
      return {
        title: 'Vendor-Wise Expenses',
        headers: ['Vendor', 'Bills', 'Total (INR)', 'Paid (INR)', 'Balance (INR)'],
        rows: Array.from(byVendor.entries()).map(([vendor, v]) => [
          vendor,
          String(v.count),
          (v.total / 100).toFixed(2),
          (v.paid / 100).toFixed(2),
          (Math.max(0, v.total - v.paid) / 100).toFixed(2),
        ]),
      };
    }
    if (reportType === 'STUDENT_OUTSTANDING') {
      return {
        title: 'Student Fee Outstanding Report',
        headers: [
          'Student Code',
          'Name',
          'Room',
          'Invoiced (INR)',
          'Paid (INR)',
          'Outstanding (INR)',
          'Overdue (INR)',
          'Status',
        ],
        rows: (overview?.studentIncome ?? [])
          .filter((s) => s.outstandingPaise > 0)
          .map((s) => [
            s.studentCode,
            s.fullName,
            s.roomNumber ?? 'Unassigned',
            (s.totalInvoicedPaise / 100).toFixed(2),
            (s.amountPaidPaise / 100).toFixed(2),
            (s.outstandingPaise / 100).toFixed(2),
            (s.overduePaise / 100).toFixed(2),
            s.paymentStatus,
          ]),
      };
    }
    if (reportType === 'ACCOUNT_TRANSACTIONS') {
      return {
        title: 'Account Transactions Ledger',
        headers: [
          'Date',
          'Account',
          'Direction',
          'Source Type',
          'Description',
          'Amount (INR)',
          'Reference',
        ],
        rows: transactions.map((t) => [
          t.transactionDate,
          accountMap.get(t.accountId)?.accountName ?? t.accountId,
          t.direction,
          t.sourceType,
          t.description,
          (t.amountPaise / 100).toFixed(2),
          t.referenceCode ?? '',
        ]),
      };
    }
    return {
      title: 'Monthly Income vs Expense Report',
      headers: [
        'Month',
        'Captured Income (INR)',
        'Incurred Expenses (INR)',
        'Paid Expenses (INR)',
        'Operational Surplus (INR)',
      ],
      rows: (overview?.performance.monthlyTrends ?? []).map((m) => {
        const captured = Number.isFinite(m.capturedIncomePaise)
          ? m.capturedIncomePaise
          : 0;
        const incurred =
          m.expensesIncurredPaise ?? m.incurredExpensesPaise ?? 0;
        const paid = m.expensesPaidPaise ?? m.paidExpensesPaise ?? 0;
        return [
          m.month,
          (captured / 100).toFixed(2),
          (incurred / 100).toFixed(2),
          (paid / 100).toFixed(2),
          ((captured - incurred) / 100).toFixed(2),
        ];
      }),
    };
  };

  const activeReport = buildReportRows();

  return (
    <div className="space-y-5 min-w-0">
      {/* Report Generator & Exports */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-sm">
              <Download className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Financial Reports &amp; Exports
              </h3>
              <p className="text-xs text-slate-500">
                Export CSV (Excel-compatible) or print PDF statements from live
                tenant ledger data.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as ReportType)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="CATEGORY_EXPENSES">
                Category-Wise Expenses
              </option>
              <option value="VENDOR_EXPENSES">Vendor-Wise Expenses</option>
              <option value="STUDENT_OUTSTANDING">
                Student Fee Outstanding
              </option>
              <option value="ACCOUNT_TRANSACTIONS">Account Transactions</option>
              <option value="INCOME_VS_EXPENSE">
                Monthly Income vs Expense
              </option>
            </select>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-[40px] rounded-xl px-3.5 text-xs font-semibold"
              onClick={() =>
                downloadCsv(
                  `${reportType.toLowerCase()}.csv`,
                  activeReport.headers,
                  activeReport.rows
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-[40px] rounded-xl px-3.5 text-xs font-semibold"
              onClick={() => window.print()}
            >
              <Printer className="mr-1.5 h-4 w-4" />
              Print / PDF
            </Button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                {activeReport.headers.map((h) => (
                  <th key={h} className="px-3.5 py-2.5">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeReport.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeReport.headers.length}
                    className="px-3.5 py-8 text-center text-slate-500"
                  >
                    No rows available for {activeReport.title}.
                  </td>
                </tr>
              ) : (
                activeReport.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3.5 py-2.5 text-slate-700">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preserved Billing Adjustments & Pro-Rata Calculations */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-xs">
              <History className="h-4 w-4" aria-hidden="true" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Billing Adjustments ({adjustments.length})
            </h3>
          </div>
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto text-xs">
            {adjustments.length === 0 ? (
              <p className="text-slate-500">No manual adjustments recorded.</p>
            ) : (
              adjustments.map((adj) => (
                <div
                  key={adj.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3"
                >
                  <div>
                    <Badge className="border-slate-200 bg-white text-slate-700">
                      {adj.adjustmentType}
                    </Badge>
                    <p className="mt-1 text-slate-700">{adj.reason}</p>
                  </div>
                  <span className="font-bold tabular-nums">
                    {formatPaise(adj.amountPaise)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <h3 className="text-sm sm:text-base font-bold text-slate-900">
            Pro-Rata Calculations ({proRataCalculations.length})
          </h3>
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto text-xs">
            {proRataCalculations.length === 0 ? (
              <p className="text-slate-500">
                No pro-rata calculations recorded.
              </p>
            ) : (
              proRataCalculations.map((pr) => (
                <div
                  key={pr.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3"
                >
                  <div>
                    <span className="font-semibold text-slate-800">
                      {pr.eventType}
                    </span>
                    <p className="text-[11px] text-slate-500">
                      {pr.periodStart} → {pr.periodEnd} ({pr.newDaysCharged}/
                      {pr.daysInPeriod} days)
                    </p>
                  </div>
                  <span className="font-bold tabular-nums">
                    {formatPaise(pr.netAdjustmentPaise)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Preserved Immutable Financial Audit Trail */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900">
            Immutable Financial Audit Ledger ({auditLogs.length})
          </h3>
        </div>
        <div className="mt-4 max-h-96 overflow-x-auto overflow-y-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Timestamp</th>
                <th className="px-3.5 py-2.5">Action</th>
                <th className="px-3.5 py-2.5">Entity</th>
                <th className="px-3.5 py-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3.5 py-8 text-center text-slate-500"
                  >
                    No financial audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-600">
                      {log.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <Badge className="border-sky-200 bg-sky-50 text-sky-700">
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-700">
                      {log.entityType}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600">
                      {log.reason ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
