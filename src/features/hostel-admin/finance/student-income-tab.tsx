import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  IndianRupee,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
  Wallet,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DashboardStatCard } from '../components/dashboard-cards';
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
  const [cashRequests, setCashRequests] = useState<
    Array<{
      id: string;
      feeRecordId: string;
      studentName: string;
      studentCode: string;
      invoiceNumber: string;
      amountPaise: number;
      currency: string;
      paymentDate: string;
      notes: string | null;
      status: 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED';
    }>
  >([]);
  const [rejectingReqId, setRejectingReqId] = useState<string | null>(null);
  const [rejectReqReason, setRejectReqReason] = useState('');

  const loadCashRequests = useCallback(async () => {
    if (typeof api.listCashPaymentRequests !== 'function') return;
    try {
      const res = await api.listCashPaymentRequests('PENDING_VERIFICATION');
      setCashRequests(res.requests);
    } catch {
      // Ignore if migration 0011 is not yet applied
    }
  }, [api]);

  useEffect(() => {
    void loadCashRequests();
  }, [loadCashRequests]);

  const handleReviewCashRequest = async (
    requestId: string,
    decision: 'APPROVE' | 'REJECT'
  ) => {
    setBusy(true);
    try {
      await api.reviewCashPaymentRequest(requestId, {
        decision,
        rejectionReason:
          decision === 'REJECT' ? rejectReqReason.trim() || null : null,
      });
      setRejectingReqId(null);
      setRejectReqReason('');
      await Promise.all([onChanged(), loadCashRequests()]);
      onSuccess(
        decision === 'APPROVE'
          ? 'Cash payment verified and recorded to Cash ledger.'
          : 'Cash payment request rejected.'
      );
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Unable to review cash request.'
      );
    } finally {
      setBusy(false);
    }
  };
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

  const totalInvoicedPaise = filteredStudents.reduce(
    (sum, s) => sum + s.totalInvoicedPaise,
    0
  );
  const totalCollectedPaise = filteredStudents.reduce(
    (sum, s) => sum + s.amountPaidPaise,
    0
  );
  const totalOutstandingPaise = filteredStudents.reduce(
    (sum, s) => sum + s.outstandingPaise,
    0
  );
  const totalOverduePaise = filteredStudents.reduce(
    (sum, s) => sum + s.overduePaise,
    0
  );

  const statusBadgeClass = (status: string) =>
    status === 'PAID'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : status === 'OVERDUE'
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : status === 'PARTIAL'
          ? 'border-sky-200 bg-sky-50 text-sky-700'
          : 'border-amber-200 bg-amber-50 text-amber-700';

  return (
    <div className="space-y-5 min-w-0">
      {/* Top 4 Student Income Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <DashboardStatCard
          title="Eligible Residents"
          value={filteredStudents.length}
          helperText={`${studentIncome.length} total active assigned`}
          icon={Users}
          tone="blue"
        />
        <DashboardStatCard
          title="Total Invoiced"
          value={formatPaise(totalInvoicedPaise)}
          helperText={`${invoices.length} invoices issued`}
          icon={FileText}
          tone="purple"
        />
        <DashboardStatCard
          title="Total Collected"
          value={formatPaise(totalCollectedPaise)}
          helperText={`${payments.filter((p) => p.status === 'CAPTURED').length} captured payments`}
          icon={Wallet}
          tone="emerald"
        />
        <DashboardStatCard
          title="Outstanding Fees"
          value={formatPaise(totalOutstandingPaise)}
          helperText={`Overdue: ${formatPaise(totalOverduePaise)}`}
          icon={AlertCircle}
          tone="amber"
        />
      </div>

      {/* Student Income Monitoring */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Student Fee &amp; Income Monitoring ({filteredStudents.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Captured collections, outstanding receivables, and overdue
              balances per resident.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial min-w-[180px]">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, code, room..."
                className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white pr-3 pl-9 text-xs sm:text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="">All residency</option>
              <option value="ACTIVE">Active</option>
              <option value="CHECKED_OUT">Checked Out</option>
            </select>
          </div>
        </div>

        {cashRequests.length > 0 && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-amber-900">
                Pending Student Cash Payment Requests ({cashRequests.length})
              </span>
            </div>
            <div className="space-y-2">
              {cashRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-white p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      {req.studentName} ({req.studentCode}) ·{' '}
                      <span className="text-emerald-700">
                        {formatPaise(req.amountPaise, req.currency)}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Invoice: {req.invoiceNumber} · Date: {req.paymentDate}
                      {req.notes ? ` · Note: ${req.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleReviewCashRequest(req.id, 'APPROVE')
                      }
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      Confirm &amp; Approve Cash
                    </button>
                    {rejectingReqId === req.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={rejectReqReason}
                          onChange={(e) => setRejectReqReason(e.target.value)}
                          placeholder="Rejection reason (optional)"
                          className="h-8 rounded-lg border border-slate-300 px-2 text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleReviewCashRequest(req.id, 'REJECT')
                          }
                          className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Confirm Reject
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setRejectingReqId(req.id);
                          setRejectReqReason('');
                        }}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Mobile Cards */}
        <div className="mt-4 space-y-2.5 sm:hidden">
          {filteredStudents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              No student income records match the selected filters.
            </div>
          ) : (
            filteredStudents.map((st) => (
              <div
                key={st.studentId}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {st.fullName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {st.studentCode} ·{' '}
                      {st.roomNumber ? `Rm ${st.roomNumber}` : 'Unassigned'}
                      {st.bedCodes.length > 0
                        ? ` (${st.bedCodes.join(', ')})`
                        : ''}
                    </p>
                  </div>
                  <Badge className={statusBadgeClass(st.paymentStatus)}>
                    {st.paymentStatus}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-white p-2.5 border border-slate-100 text-xs">
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      Invoiced
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatPaise(st.totalInvoicedPaise)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      Collected
                    </span>
                    <span className="font-semibold text-emerald-700 tabular-nums">
                      {formatPaise(st.amountPaidPaise)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      Due
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatPaise(st.outstandingPaise)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Last payment: {st.latestPaymentDate ?? '—'}</span>
                  {st.overduePaise > 0 && (
                    <span className="font-semibold text-rose-600">
                      Overdue: {formatPaise(st.overduePaise)}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table */}
        <div className="mt-4 hidden sm:block overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Student</th>
                <th className="px-3.5 py-2.5">Room / Beds</th>
                <th className="px-3.5 py-2.5 text-right">Invoiced</th>
                <th className="px-3.5 py-2.5 text-right">Collected</th>
                <th className="px-3.5 py-2.5 text-right">Outstanding</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Last Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-3.5 py-8 text-center text-slate-500"
                  >
                    No student income records match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((st) => (
                  <tr key={st.studentId} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold text-slate-900">
                        {st.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {st.studentCode} · {st.residencyStatus}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-700">
                      {st.buildingName ? `${st.buildingName} · ` : ''}
                      {st.roomNumber ? `Rm ${st.roomNumber}` : 'Unassigned'}
                      {st.bedCodes.length > 0
                        ? ` (${st.bedCodes.join(', ')})`
                        : ''}
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap tabular-nums">
                      {formatPaise(st.totalInvoicedPaise)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-semibold text-emerald-700 whitespace-nowrap tabular-nums">
                      {formatPaise(st.amountPaidPaise)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                      {formatPaise(st.outstandingPaise)}
                      {st.overduePaise > 0 && (
                        <div className="text-[10px] text-rose-600">
                          Overdue: {formatPaise(st.overduePaise)}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <Badge className={statusBadgeClass(st.paymentStatus)}>
                        {st.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">
                      {st.latestPaymentDate ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preserved Student Billing Operations (Record Payment, Generate Invoice, Adjustment, Refund) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={handleOfflinePayment}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-sm">
              <IndianRupee className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Record Student Payment
              </h3>
              <p className="text-xs text-slate-500">
                Select an unpaid invoice, confirm the amount, and choose Cash,
                Bank, or UPI.
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              1. Student Invoice *
            </label>
            <select
              required
              value={payInvoiceId}
              onChange={(e) => handleSelectPayInvoice(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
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
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                4. Payment Date *
              </label>
              <input
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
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
                  className={`min-h-[44px] rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    payMethod === m.id
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {payMethod === 'CASH' && (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-900">
              Paid in Cash — recorded automatically against your hostel&apos;s
              Cash balance.
            </p>
          )}

          {payMethod === 'BANK_TRANSFER' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Select Bank Account *
              </label>
              <select
                required
                value={payAccountId}
                onChange={(e) => {
                  setPayAccountId(e.target.value);
                  setPayAccountError(null);
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Select UPI Account *
              </label>
              <select
                required
                value={payAccountId}
                onChange={(e) => {
                  setPayAccountId(e.target.value);
                  setPayAccountError(null);
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              5. Receipt / UTR Reference (Optional)
            </label>
            <input
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Optional receipt number or UTR..."
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            />
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={busy || !payInvoiceId}
            className="min-h-[44px] rounded-xl px-4 text-xs sm:text-sm font-semibold"
          >
            <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {busy ? 'Recording Payment...' : 'Record Payment'}
          </Button>
        </form>

        <div className="space-y-4">
          <form
            onSubmit={handleGenerateInvoice}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Generate Line-Item Invoice
                </h3>
                <p className="text-xs text-slate-500">
                  Issue a new billing cycle invoice for a student.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                required
                value={invStudentId}
                onChange={(e) => setInvStudentId(e.target.value)}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
              <input
                type="date"
                required
                value={invDue}
                onChange={(e) => setInvDue(e.target.value)}
                title="Due date"
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={busy || !invStudentId}
              className="min-h-[40px] rounded-xl px-4 text-xs font-semibold"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Generate Invoice
            </Button>
          </form>

          <form
            onSubmit={handleAdjustment}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm">
                <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Itemized Billing Adjustment
                </h3>
                <p className="text-xs text-slate-500">
                  Apply an audited discount, credit, or extra charge.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <select
                required
                value={adjInvoiceId}
                onChange={(e) => setAdjInvoiceId(e.target.value)}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:col-span-2"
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
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="DISCOUNT">Discount (−)</option>
                <option value="CREDIT_ADJUSTMENT">Credit Adjustment (−)</option>
                <option value="ADDITIONAL_CHARGE">Additional Charge (+)</option>
                <option value="BILLING_CORRECTION">
                  Billing Correction (+)
                </option>
              </select>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={adjRupees}
                onChange={(e) => setAdjRupees(e.target.value)}
                placeholder="Amount ₹"
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
              <input
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Reason (audited)"
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={busy || !adjInvoiceId}
              className="min-h-[40px] rounded-xl px-4 text-xs font-semibold"
            >
              Apply Adjustment
            </Button>
          </form>

          <form
            onSubmit={handleRefund}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm">
                <RotateCcw className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Issue Student Refund
                </h3>
                <p className="text-xs text-slate-500">
                  Refund a captured student payment with audit reason.
                </p>
              </div>
            </div>
            <select
              required
              value={refundPaymentId}
              onChange={(e) => setRefundPaymentId(e.target.value)}
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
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
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={refundRupees}
                onChange={(e) => setRefundRupees(e.target.value)}
                placeholder="Refund ₹"
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
              <input
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Refund reason"
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="min-h-[40px] rounded-xl border-rose-300 px-4 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              disabled={busy || !refundPaymentId}
            >
              Process Refund
            </Button>
          </form>
        </div>
      </div>

      {/* Invoices & Line Items List */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <h3 className="text-sm sm:text-base font-bold text-slate-900">
          Student Invoices ({invoices.length}) · Refunds ({refunds.length})
        </h3>

        {/* Mobile Invoice Cards */}
        <div className="mt-3 space-y-2.5 sm:hidden">
          {invoices.map((inv) => {
            const st = studentById.get(inv.studentId);
            return (
              <div
                key={inv.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">
                      {inv.invoiceNumber}
                    </p>
                    <p className="text-xs text-slate-600 truncate">
                      {st?.fullName ?? inv.studentId}
                    </p>
                  </div>
                  <Badge className={statusBadgeClass(inv.status)}>
                    {inv.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Due: <strong className="text-slate-900">{formatPaise(inv.amountDuePaise)}</strong>
                  </span>
                  <span>
                    Paid: <strong className="text-emerald-700">{formatPaise(inv.amountPaidPaise)}</strong>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {inv.periodStart} → {inv.periodEnd}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleLoadLineItems(inv.id)}
                    className="font-semibold text-blue-700 underline"
                  >
                    Line Items
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Invoice Table */}
        <div className="mt-3 hidden sm:block overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Invoice #</th>
                <th className="px-3.5 py-2.5">Student</th>
                <th className="px-3.5 py-2.5">Period</th>
                <th className="px-3.5 py-2.5 text-right">Due</th>
                <th className="px-3.5 py-2.5 text-right">Paid</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Items</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => {
                const st = studentById.get(inv.studentId);
                return (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {st?.fullName ?? inv.studentId}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600">
                      {inv.periodStart} → {inv.periodEnd}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      {formatPaise(inv.amountDuePaise)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                      {formatPaise(inv.amountPaidPaise)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <Badge className={statusBadgeClass(inv.status)}>
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleLoadLineItems(inv.id)}
                        className="font-semibold text-blue-700 underline hover:text-blue-900 cursor-pointer"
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
          <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs sm:text-sm font-bold text-blue-950">
                Line Items for{' '}
                {invoiceById.get(selectedInvoiceId)?.invoiceNumber}
              </h4>
              <button
                type="button"
                onClick={() => setSelectedInvoiceId(null)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
            <ul className="mt-2.5 space-y-1.5 text-xs">
              {lineItems.map((li) => (
                <li
                  key={li.id}
                  className="flex items-center justify-between border-b border-blue-100 py-1.5"
                >
                  <span>
                    <Badge className="border-slate-200 bg-white text-slate-700">
                      {li.kind}
                    </Badge>{' '}
                    {li.description}
                  </span>
                  <span className="font-bold tabular-nums">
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
