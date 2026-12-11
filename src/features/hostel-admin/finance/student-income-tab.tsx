import { useState, type FormEvent } from 'react';
import { CheckCircle2, FileText, Plus, RotateCcw, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatPaise,
  rupeesInputToPaise,
  type AdjustmentType,
  type BillingCycle,
  type CapturedPaymentDto,
  type FinanceOverviewDto,
  type FinancialAccountDto,
  type HostelBillingApiClient,
  type InvoiceDto,
  type InvoiceLineItemDto,
  type OfflinePaymentMethod,
  type PaymentRefundDto,
  type StudentDto,
} from '@/lib/hostel-billing-api';

interface StudentIncomeTabProps {
  api: HostelBillingApiClient;
  students: StudentDto[];
  invoices: InvoiceDto[];
  payments: CapturedPaymentDto[];
  refunds: PaymentRefundDto[];
  accounts: FinancialAccountDto[];
  studentIncome: FinanceOverviewDto['studentIncome'];
  onChanged: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export function StudentIncomeTab({
  api,
  students,
  invoices,
  payments,
  refunds,
  accounts,
  studentIncome,
  onChanged,
  onError,
  onSuccess,
}: StudentIncomeTabProps) {
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('');
  const [residencyFilter, setResidencyFilter] = useState('');

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(
    null
  );
  const [lineItems, setLineItems] = useState<InvoiceLineItemDto[]>([]);

  // Preserved Generate Invoice form
  const [invStudentId, setInvStudentId] = useState('');
  const [invCycle, setInvCycle] = useState<BillingCycle>('MONTHLY');
  const [invAnchorDate, setInvAnchorDate] = useState(todayIso());
  const [invDue, setInvDue] = useState(todayIso());

  // Preserved Itemized Adjustment form
  const [adjInvoiceId, setAdjInvoiceId] = useState('');
  const [adjType, setAdjType] = useState<AdjustmentType>('DISCOUNT');
  const [adjRupees, setAdjRupees] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Simplified Record Student Payment form
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payRupees, setPayRupees] = useState('');
  const [payMethod, setPayMethod] = useState<OfflinePaymentMethod>('CASH');
  const [payAccountId, setPayAccountId] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [payRef, setPayRef] = useState('');
  const [payAmountError, setPayAmountError] = useState<string | null>(null);
  const [payAccountError, setPayAccountError] = useState<string | null>(null);

  // Preserved Refund form
  const [refundPaymentId, setRefundPaymentId] = useState('');
  const [refundRupees, setRefundRupees] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const studentById = new Map(students.map((s) => [s.studentId, s]));
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const eligibleStudentIds = new Set(studentIncome.map((s) => s.studentId));
  const eligibleUnpaidInvoices = invoices.filter(
    (i) =>
      i.amountDuePaise > i.amountPaidPaise &&
      eligibleStudentIds.has(i.studentId)
  );

  const filteredStudents = studentIncome.filter((s) => {
    if (paymentStatusFilter && s.paymentStatus !== paymentStatusFilter)
      return false;
    if (residencyFilter && s.residencyStatus !== residencyFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        (s.roomNumber ?? '').toLowerCase().includes(q) ||
        (s.buildingName ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleLoadLineItems = async (invoiceId: string) => {
    setSelectedInvoiceId(invoiceId);
    try {
      const res = await api.getInvoiceDetail(invoiceId);
      setLineItems(res.lines);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load line items.');
    }
  };

  const handleGenerateInvoice = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.generateInvoice({
        studentId: invStudentId,
        billingCycle: invCycle,
        periodAnchorDate: invAnchorDate,
        dueDate: invDue,
      });
      await onChanged();
      onSuccess(`Invoice ${res.invoice.invoiceNumber} generated.`);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to generate invoice.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    const paise = rupeesInputToPaise(adjRupees);
    if (paise <= 0) {
      onError('Adjustment amount must be greater than zero.');
      return;
    }
    const targetInv = invoiceById.get(adjInvoiceId);
    if (!targetInv) {
      onError('Select a valid invoice.');
      return;
    }
    const direction =
      adjType === 'DISCOUNT' || adjType === 'CREDIT_ADJUSTMENT'
        ? 'CREDIT'
        : 'DEBIT';
    setBusy(true);
    try {
      await api.applyManualAdjustment({
        studentId: targetInv.studentId,
        feeRecordId: adjInvoiceId,
        adjustmentType: adjType,
        direction,
        amountPaise: paise,
        reason: adjReason,
      });
      setAdjRupees('');
      setAdjReason('');
      await onChanged();
      if (selectedInvoiceId === adjInvoiceId) {
        await handleLoadLineItems(adjInvoiceId);
      }
      onSuccess('Itemized billing adjustment recorded and audited.');
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to record adjustment.'
      );
    } finally {
      setBusy(false);
    }
  };

  const selectedPayInvoice = payInvoiceId
    ? invoiceById.get(payInvoiceId) ?? null
    : null;
  const selectedPayOutstandingPaise = selectedPayInvoice
    ? Math.max(
        0,
        selectedPayInvoice.amountDuePaise - selectedPayInvoice.amountPaidPaise
      )
    : 0;

  const handleSelectPayInvoice = (invoiceId: string) => {
    setPayInvoiceId(invoiceId);
    setPayAmountError(null);
    const inv = invoiceId ? invoiceById.get(invoiceId) : null;
    if (inv) {
      const rem = Math.max(0, inv.amountDuePaise - inv.amountPaidPaise);
      setPayRupees((rem / 100).toFixed(2));
    } else {
      setPayRupees('');
    }
  };

  const handleOfflinePayment = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setPayAmountError(null);
    setPayAccountError(null);

    if (!payInvoiceId || !selectedPayInvoice) {
      onError('Please select a student invoice.');
      return;
    }
    const paise = rupeesInputToPaise(payRupees);
    if (paise <= 0) {
      setPayAmountError('Enter a payment amount greater than ₹0.');
      return;
    }
    if (paise > selectedPayOutstandingPaise) {
      setPayAmountError(
        `Amount cannot exceed outstanding balance (${formatPaise(selectedPayOutstandingPaise)}).`
      );
      return;
    }
    if (payMethod !== 'CASH' && !payAccountId) {
      setPayAccountError(
        payMethod === 'UPI_MANUAL'
          ? 'Please select a UPI account.'
          : 'Please select a Bank account.'
      );
      return;
    }

    setBusy(true);
    try {
      await api.recordOfflinePayment({
        feeRecordId: payInvoiceId,
        amountPaise: paise,
        paymentMethod: payMethod,
        accountId: payMethod !== 'CASH' ? payAccountId : undefined,
        paymentDate: payDate,
        referenceCode: payRef.trim() || null,
      });
      const studentName =
        studentById.get(selectedPayInvoice.studentId)?.fullName ?? 'Student';
      setPayInvoiceId('');
      setPayRupees('');
      setPayAccountId('');
      setPayRef('');
      await onChanged();
      onSuccess(
        `Payment of ${formatPaise(paise)} recorded for ${studentName}.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async (e: FormEvent) => {
    e.preventDefault();
    const paise = rupeesInputToPaise(refundRupees);
    if (paise <= 0) {
      onError('Refund amount must be greater than zero.');
      return;
    }
    setBusy(true);
    try {
      await api.refundPayment(refundPaymentId, {
        amountPaise: paise,
        reason: refundReason,
      });
      setRefundRupees('');
      setRefundReason('');
      await onChanged();
      onSuccess('Payment refund processed and audited.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Refund failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Student Income Monitoring Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Student Fee & Income Monitoring ({filteredStudents.length})
            </h3>
            <p className="text-xs text-slate-500">
              Captured collections, outstanding receivables, and overdue
              balances per resident.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, code, room..."
                className="h-8 rounded-md border border-slate-300 bg-white pr-2 pl-8 text-xs"
              />
            </div>
            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value)}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="">All payment statuses</option>
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="PENDING">Pending</option>
              <option value="OVERDUE">Overdue</option>
            </select>
            <select
              value={residencyFilter}
              onChange={(e) => setResidencyFilter(e.target.value)}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="">All residency</option>
              <option value="ACTIVE">Active</option>
              <option value="CHECKED_OUT">Checked Out</option>
            </select>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2">Room / Beds</th>
                <th className="px-3 py-2 text-right">Invoiced</th>
                <th className="px-3 py-2 text-right">Collected</th>
                <th className="px-3 py-2 text-right">Outstanding</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Last Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No student income records match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((st) => (
                  <tr key={st.studentId}>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">
                        {st.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {st.studentCode} · {st.residencyStatus}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {st.buildingName ? `${st.buildingName} · ` : ''}
                      {st.roomNumber ? `Rm ${st.roomNumber}` : 'Unassigned'}
                      {st.bedCodes.length > 0
                        ? ` (${st.bedCodes.join(', ')})`
                        : ''}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {formatPaise(st.totalInvoicedPaise)}
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-emerald-700 whitespace-nowrap">
                      {formatPaise(st.amountPaidPaise)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                      {formatPaise(st.outstandingPaise)}
                      {st.overduePaise > 0 && (
                        <div className="text-[10px] text-rose-600">
                          Overdue: {formatPaise(st.overduePaise)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        className={
                          st.paymentStatus === 'PAID'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : st.paymentStatus === 'OVERDUE'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : st.paymentStatus === 'PARTIAL'
                                ? 'border-sky-200 bg-sky-50 text-sky-700'
                                : 'border-amber-200 bg-amber-50 text-amber-700'
                        }
                      >
                        {st.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                      {st.latestPaymentDate ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preserved Student Billing Operations (Generate Invoice, Adjustment, Offline Payment, Refund) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={handleGenerateInvoice}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Generate Line-Item Invoice
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              required
              value={invStudentId}
              onChange={(e) => setInvStudentId(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="">Select student...</option>
              {students.map((s) => (
                <option key={s.studentId} value={s.studentId}>
                  {s.fullName} ({s.studentCode})
                </option>
              ))}
            </select>
            <select
              value={invCycle}
              onChange={(e) => setInvCycle(e.target.value as BillingCycle)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="MONTHLY">Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="HALF_YEARLY">Half-Yearly</option>
              <option value="ANNUAL">Annual</option>
            </select>
            <input
              type="date"
              required
              value={invAnchorDate}
              onChange={(e) => setInvAnchorDate(e.target.value)}
              title="Period anchor date"
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
            />
            <input
              type="date"
              required
              value={invDue}
              onChange={(e) => setInvDue(e.target.value)}
              title="Due date"
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
            />
          </div>
          <Button type="submit" size="sm" disabled={busy || !invStudentId}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Generate Invoice
          </Button>
        </form>

        <form
          onSubmit={handleAdjustment}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Itemized Billing Adjustment
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              required
              value={adjInvoiceId}
              onChange={(e) => setAdjInvoiceId(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs sm:col-span-2"
            >
              <option value="">Select invoice...</option>
              {invoices.map((inv) => {
                const st = studentById.get(inv.studentId);
                return (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} — {st?.fullName ?? inv.studentId} (Due:{' '}
                    {formatPaise(inv.amountDuePaise - inv.amountPaidPaise)})
                  </option>
                );
              })}
            </select>
            <select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as AdjustmentType)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="DISCOUNT">Discount (−)</option>
              <option value="CREDIT_ADJUSTMENT">Credit Adjustment (−)</option>
              <option value="ADDITIONAL_CHARGE">Additional Charge (+)</option>
              <option value="BILLING_CORRECTION">Billing Correction (+)</option>
            </select>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={adjRupees}
              onChange={(e) => setAdjRupees(e.target.value)}
              placeholder="Amount ₹"
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs"
            />
            <input
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Reason (audited)"
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy || !adjInvoiceId}
          >
            Apply Adjustment
          </Button>
        </form>

        <form
          onSubmit={handleOfflinePayment}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Record Student Payment
              </h3>
              <p className="text-[11px] text-slate-500">
                Select an unpaid invoice, confirm the amount, and choose Cash,
                Bank, or UPI.
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              1. Student Invoice *
            </label>
            <select
              required
              value={payInvoiceId}
              onChange={(e) => handleSelectPayInvoice(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="">
                {eligibleUnpaidInvoices.length === 0
                  ? 'No unpaid invoices for active, assigned students'
                  : 'Select unpaid invoice...'}
              </option>
              {eligibleUnpaidInvoices.map((inv) => {
                const st = studentById.get(inv.studentId);
                const remaining = inv.amountDuePaise - inv.amountPaidPaise;
                return (
                  <option key={inv.id} value={inv.id}>
                    {st?.fullName ?? inv.studentId} —{' '}
                    {inv.invoiceNumber ?? inv.billingPeriodLabel} (Outstanding:{' '}
                    {formatPaise(remaining)})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                2. Payment Amount (₹) *
              </label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={payRupees}
                onChange={(e) => {
                  setPayRupees(e.target.value);
                  setPayAmountError(null);
                }}
                placeholder="0.00"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
              {selectedPayInvoice && !payAmountError && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Remaining balance: {formatPaise(selectedPayOutstandingPaise)}
                </p>
              )}
              {payAmountError && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  {payAmountError}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                4. Payment Date *
              </label>
              <input
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              3. Payment Method *
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'CASH', label: 'Cash' },
                  { id: 'BANK_TRANSFER', label: 'Bank' },
                  { id: 'UPI_MANUAL', label: 'UPI' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setPayMethod(m.id);
                    setPayAccountId('');
                    setPayAccountError(null);
                  }}
                  className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                    payMethod === m.id
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {payMethod === 'CASH' && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Paid in Cash — recorded automatically against your hostel&apos;s
              Cash balance.
            </p>
          )}

          {payMethod === 'BANK_TRANSFER' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Select Bank Account *
              </label>
              <select
                required
                value={payAccountId}
                onChange={(e) => {
                  setPayAccountId(e.target.value);
                  setPayAccountError(null);
                }}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="">Choose bank account...</option>
                {accounts
                  .filter((a) => a.accountType === 'BANK' && a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.accountName} ({formatPaise(a.currentBalancePaise)})
                    </option>
                  ))}
              </select>
              {payAccountError && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  {payAccountError}
                </p>
              )}
            </div>
          )}

          {payMethod === 'UPI_MANUAL' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Select UPI Account *
              </label>
              <select
                required
                value={payAccountId}
                onChange={(e) => {
                  setPayAccountId(e.target.value);
                  setPayAccountError(null);
                }}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="">Choose UPI account...</option>
                {accounts
                  .filter((a) => a.accountType === 'UPI' && a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.accountName} ({formatPaise(a.currentBalancePaise)})
                    </option>
                  ))}
              </select>
              {payAccountError && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  {payAccountError}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              5. Receipt / UTR Reference (Optional)
            </label>
            <input
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Optional receipt number or UTR..."
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
          </div>

          <Button type="submit" size="sm" disabled={busy || !payInvoiceId}>
            {busy ? 'Recording Payment...' : 'Record Payment'}
          </Button>
        </form>

        <form
          onSubmit={handleRefund}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-rose-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Issue Student Refund
            </h3>
          </div>
          <select
            required
            value={refundPaymentId}
            onChange={(e) => setRefundPaymentId(e.target.value)}
            className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-xs"
          >
            <option value="">Select captured payment...</option>
            {payments
              .filter((p) => p.status === 'CAPTURED')
              .map((p) => {
                const st = studentById.get(p.studentId);
                return (
                  <option key={p.id} value={p.id}>
                    {st?.fullName ?? p.studentId} — {formatPaise(p.amountPaise)}{' '}
                    ({p.paymentMethod})
                  </option>
                );
              })}
          </select>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={refundRupees}
              onChange={(e) => setRefundRupees(e.target.value)}
              placeholder="Refund ₹"
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs"
            />
            <input
              required
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Refund reason"
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className="border-rose-300 text-rose-700 hover:bg-rose-50"
            disabled={busy || !refundPaymentId}
          >
            Process Refund
          </Button>
        </form>
      </div>

      {/* Invoices & Line Items List */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Student Invoices ({invoices.length}) · Refunds ({refunds.length})
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2">Invoice #</th>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2">Period</th>
                <th className="px-3 py-2 text-right">Due</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Items</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => {
                const st = studentById.get(inv.studentId);
                return (
                  <tr key={inv.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-3 py-2">
                      {st?.fullName ?? inv.studentId}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {inv.periodStart} → {inv.periodEnd}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatPaise(inv.amountDuePaise)}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-700">
                      {formatPaise(inv.amountPaidPaise)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        className={
                          inv.status === 'PAID'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : inv.status === 'OVERDUE'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : 'border-amber-200 bg-amber-50 text-amber-700'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => void handleLoadLineItems(inv.id)}
                        className="text-indigo-700 underline hover:text-indigo-900"
                      >
                        Line Items
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {selectedInvoiceId && (
          <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-indigo-950">
                Line Items for{' '}
                {invoiceById.get(selectedInvoiceId)?.invoiceNumber}
              </h4>
              <button
                type="button"
                onClick={() => setSelectedInvoiceId(null)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>
            <ul className="mt-2 space-y-1 text-xs">
              {lineItems.map((li) => (
                <li
                  key={li.id}
                  className="flex items-center justify-between border-b border-indigo-100 py-1"
                >
                  <span>
                    <Badge className="border-slate-200 bg-white text-slate-700">
                      {li.kind}
                    </Badge>{' '}
                    {li.description}
                  </span>
                  <span className="font-semibold">
                    {formatPaise(li.amountPaise)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
