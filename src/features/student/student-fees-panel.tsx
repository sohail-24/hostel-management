import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  Printer,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  AdmissionsApiError,
  type StudentFeesDashboardDto,
} from '@/lib/admissions-api';

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: string, cb: (resp: unknown) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
  }
}

function formatPaise(paise: number, currency = 'INR'): string {
  const value = (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return currency === 'INR' ? `₹${value}` : `${currency} ${value}`;
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function deriveInvoiceDisplayStatus(inv: {
  amountDuePaise: number;
  amountPaidPaise: number;
  status: string;
  dueDate: string;
}): { label: 'Paid' | 'Partially Paid' | 'Overdue' | 'Pending' | 'Waived'; badgeClass: string } {
  if (inv.status === 'WAIVED') {
    return {
      label: 'Waived',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  const outstanding = Math.max(0, inv.amountDuePaise - inv.amountPaidPaise);
  if (outstanding === 0 || inv.status === 'PAID') {
    return {
      label: 'Paid',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (inv.dueDate < todayIso || inv.status === 'OVERDUE') {
    return {
      label: 'Overdue',
      badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  if (inv.amountPaidPaise > 0 || inv.status === 'PARTIAL') {
    return {
      label: 'Partially Paid',
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  return {
    label: 'Pending',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  };
}

export interface StudentFeesPanelProps {
  readonly hostelName: string;
  readonly studentName: string;
  readonly studentCode: string;
  readonly studentEmail: string;
  readonly studentPhone: string | null;
  readonly studentApi: {
    getStudentFees: () => Promise<StudentFeesDashboardDto>;
    createRazorpayOrder: (
      feeRecordId: string,
      idempotencyKey?: string
    ) => Promise<{
      order: {
        attemptId: string;
        orderId: string;
        keyId: string;
        amountPaise: number;
        currency: string;
        invoiceNumber: string | null;
      };
    }>;
    verifyRazorpayPayment: (body: {
      feeRecordId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }) => Promise<{ payment: unknown; deduplicated: boolean }>;
    submitCashPaymentRequest: (body: {
      feeRecordId: string;
      amountPaise: number;
      paymentDate: string;
      notes?: string | null;
      idempotencyKey?: string;
    }) => Promise<unknown>;
  };
}

export function StudentFeesPanel({
  hostelName,
  studentName,
  studentCode,
  studentEmail,
  studentPhone,
  studentApi,
}: StudentFeesPanelProps) {
  const [fees, setFees] = useState<StudentFeesDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [payingOnline, setPayingOnline] = useState(false);

  // Cash payment request state
  const [showCashForm, setShowCashForm] = useState(false);
  const [cashInvoiceId, setCashInvoiceId] = useState('');
  const [cashAmountRs, setCashAmountRs] = useState('');
  const [cashDate, setCashDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [cashNotes, setCashNotes] = useState('');
  const [submittingCash, setSubmittingCash] = useState(false);

  // Receipt viewer modal state
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);

  const loadFees = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await studentApi.getStudentFees();
      setFees(data);
      const firstUnpaid = data.invoices.find(
        (inv) =>
          inv.status !== 'WAIVED' &&
          inv.amountDuePaise - inv.amountPaidPaise > 0
      );
      setSelectedInvoiceId((prev) => {
        if (
          prev &&
          data.invoices.some(
            (i) =>
              i.id === prev &&
              i.status !== 'WAIVED' &&
              i.amountDuePaise - i.amountPaidPaise > 0
          )
        ) {
          return prev;
        }
        return firstUnpaid?.id ?? '';
      });
    } catch (err) {
      setError(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Unable to load your fee ledger.'
      );
    } finally {
      setLoading(false);
    }
  }, [studentApi]);

  useEffect(() => {
    void loadFees();
  }, [loadFees]);

  const unpaidInvoices = useMemo(
    () =>
      (fees?.invoices ?? []).filter(
        (inv) =>
          inv.status !== 'WAIVED' && inv.amountDuePaise - inv.amountPaidPaise > 0
      ),
    [fees]
  );

  const selectedInvoice = useMemo(
    () =>
      unpaidInvoices.find((i) => i.id === selectedInvoiceId) ??
      unpaidInvoices[0] ??
      null,
    [unpaidInvoices, selectedInvoiceId]
  );

  const cashTargetInvoice = useMemo(
    () =>
      unpaidInvoices.find((i) => i.id === cashInvoiceId) ??
      selectedInvoice ??
      null,
    [unpaidInvoices, cashInvoiceId, selectedInvoice]
  );

  const openCashRequestForm = (invoiceId?: string) => {
    const target =
      unpaidInvoices.find((i) => i.id === invoiceId) ?? selectedInvoice;
    if (!target) return;
    const out = Math.max(0, target.amountDuePaise - target.amountPaidPaise);
    setCashInvoiceId(target.id);
    setCashAmountRs((out / 100).toFixed(2).replace(/\.00$/, ''));
    setCashDate(new Date().toISOString().slice(0, 10));
    setCashNotes('');
    setShowCashForm(true);
    setNotice(null);
  };

  const handleRazorpayUpiPay = async () => {
    if (!selectedInvoice || payingOnline) return;
    setPayingOnline(true);
    setNotice(null);
    try {
      const idempKey = `rzp-stu:${selectedInvoice.id}:${selectedInvoice.amountDuePaise - selectedInvoice.amountPaidPaise}`;
      const { order } = await studentApi.createRazorpayOrder(
        selectedInvoice.id,
        idempKey
      );

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        setNotice({
          kind: 'error',
          text: 'Unable to load Razorpay Checkout. Please check your internet connection and try again.',
        });
        setPayingOnline(false);
        return;
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: hostelName,
        description: `Hostel Fee · ${order.invoiceNumber ?? selectedInvoice.billingPeriodLabel}`,
        order_id: order.orderId,
        prefill: {
          name: studentName,
          email: studentEmail,
          contact: studentPhone ?? undefined,
        },
        config: {
          display: {
            blocks: {
              upi: {
                name: 'Pay via UPI',
                instruments: [{ method: 'upi' }],
              },
            },
            sequence: ['block.upi'],
            preferences: {
              show_default_blocks: false,
            },
          },
        },
        modal: {
          ondismiss: () => {
            setPayingOnline(false);
            setNotice({
              kind: 'info',
              text: 'Payment window closed. Your invoice remains unchanged until payment is completed.',
            });
          },
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          try {
            await studentApi.verifyRazorpayPayment({
              feeRecordId: selectedInvoice.id,
              razorpayOrderId: response.razorpay_order_id ?? order.orderId,
              razorpayPaymentId: response.razorpay_payment_id ?? '',
              razorpaySignature: response.razorpay_signature ?? '',
            });
            setNotice({
              kind: 'success',
              text: 'UPI payment verified and recorded! Your receipt is ready below.',
            });
            await loadFees();
          } catch (verifyErr) {
            setNotice({
              kind: 'error',
              text:
                verifyErr instanceof AdmissionsApiError ||
                verifyErr instanceof Error
                  ? verifyErr.message
                  : 'Payment verification failed. If debited, webhook reconciliation will update your status shortly.',
            });
            await loadFees();
          } finally {
            setPayingOnline(false);
          }
        },
      });

      rzp.on('payment.failed', (resp: unknown) => {
        const errDesc =
          (resp as { error?: { description?: string } })?.error?.description ??
          'UPI payment failed or was declined.';
        setNotice({ kind: 'error', text: errDesc });
        setPayingOnline(false);
        void loadFees();
      });

      rzp.open();
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof AdmissionsApiError || err instanceof Error
            ? err.message
            : 'Unable to initiate Razorpay UPI payment.',
      });
      setPayingOnline(false);
    }
  };

  const handleSubmitCashRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!cashTargetInvoice || submittingCash) return;
    const numericRs = Number(cashAmountRs.trim());
    if (!Number.isFinite(numericRs) || numericRs <= 0) {
      setNotice({
        kind: 'error',
        text: 'Please enter a valid cash amount greater than ₹0.',
      });
      return;
    }
    const amountPaise = Math.round(numericRs * 100);
    setSubmittingCash(true);
    setNotice(null);
    try {
      await studentApi.submitCashPaymentRequest({
        feeRecordId: cashTargetInvoice.id,
        amountPaise,
        paymentDate: cashDate,
        notes: cashNotes.trim() || null,
        idempotencyKey: `cash-req:${cashTargetInvoice.id}:${cashDate}:${amountPaise}`,
      });
      setShowCashForm(false);
      setNotice({
        kind: 'success',
        text: 'Cash payment request submitted (Pending Verification). Your invoice will be marked paid once the Hostel Admin confirms physical receipt.',
      });
      await loadFees();
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof AdmissionsApiError || err instanceof Error
            ? err.message
            : 'Unable to submit cash payment request.',
      });
    } finally {
      setSubmittingCash(false);
    }
  };

  const invoiceById = useMemo(
    () => new Map((fees?.invoices ?? []).map((i) => [i.id, i])),
    [fees]
  );

  // Unified Payment History rows (Captured/Failed Payments + Pending/Failed Attempts + Cash Requests)
  const historyRows = useMemo(() => {
    if (!fees) return [];
    const rows: Array<{
      id: string;
      transactionId: string;
      invoiceNumber: string;
      method: string;
      amountPaise: number;
      currency: string;
      date: string;
      sortAt: number;
      status:
        | 'SUCCESSFUL'
        | 'PENDING'
        | 'FAILED'
        | 'PENDING_VERIFICATION'
        | 'REJECTED';
      receiptPaymentId: string | null;
      note: string | null;
    }> = [];

    for (const pay of fees.payments) {
      const inv = invoiceById.get(pay.feeRecordId);
      const st =
        pay.status === 'CAPTURED'
          ? 'SUCCESSFUL'
          : pay.status === 'FAILED'
            ? 'FAILED'
            : 'PENDING';
      rows.push({
        id: `pay-${pay.id}`,
        transactionId:
          pay.gatewayPaymentId ?? pay.gatewayOrderId ?? pay.id.slice(0, 12),
        invoiceNumber:
          inv?.invoiceNumber ?? inv?.billingPeriodLabel ?? pay.feeRecordId,
        method:
          pay.paymentMethod === 'RAZORPAY'
            ? 'Razorpay UPI'
            : pay.paymentMethod === 'CASH'
              ? 'Cash (Verified)'
              : pay.paymentMethod,
        amountPaise: pay.amountPaise,
        currency: pay.currency,
        date: (pay.paidAt ?? pay.createdAt).slice(0, 10),
        sortAt: new Date(pay.paidAt ?? pay.createdAt).getTime(),
        status: st,
        receiptPaymentId: pay.status === 'CAPTURED' ? pay.id : null,
        note: null,
      });
    }

    for (const att of fees.paymentAttempts) {
      if (att.status === 'SUCCEEDED') continue; // Already represented by captured payment
      const inv = invoiceById.get(att.feeRecordId);
      rows.push({
        id: `att-${att.id}`,
        transactionId: att.gatewayOrderId,
        invoiceNumber:
          inv?.invoiceNumber ?? inv?.billingPeriodLabel ?? att.feeRecordId,
        method: att.provider === 'RAZORPAY' ? 'Razorpay UPI' : att.provider,
        amountPaise: att.amountPaise,
        currency: att.currency,
        date: att.createdAt.slice(0, 10),
        sortAt: new Date(att.createdAt).getTime(),
        status:
          att.status === 'FAILED' || att.status === 'EXPIRED'
            ? 'FAILED'
            : 'PENDING',
        receiptPaymentId: null,
        note: att.failureReason,
      });
    }

    for (const req of fees.cashRequests) {
      if (req.status === 'APPROVED') continue; // Represented by resulting verified cash payment
      const inv = invoiceById.get(req.feeRecordId);
      rows.push({
        id: `cash-${req.id}`,
        transactionId: `CASH-REQ-${req.id.slice(0, 8).toUpperCase()}`,
        invoiceNumber:
          inv?.invoiceNumber ?? inv?.billingPeriodLabel ?? req.feeRecordId,
        method: 'Cash Request',
        amountPaise: req.amountPaise,
        currency: req.currency,
        date: req.paymentDate,
        sortAt: new Date(req.createdAt).getTime(),
        status:
          req.status === 'REJECTED' ? 'REJECTED' : 'PENDING_VERIFICATION',
        receiptPaymentId: null,
        note:
          req.status === 'REJECTED'
            ? req.rejectionReason ?? 'Rejected by Hostel Admin'
            : req.notes,
      });
    }

    return rows.sort((a, b) => b.sortAt - a.sortAt);
  }, [fees, invoiceById]);

  const verifiedReceipts = useMemo(
    () => (fees?.payments ?? []).filter((p) => p.status === 'CAPTURED'),
    [fees]
  );

  const activeReceiptPayment = useMemo(
    () => verifiedReceipts.find((p) => p.id === receiptPaymentId) ?? null,
    [verifiedReceipts, receiptPaymentId]
  );

  if (loading && !fees) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
        Loading your fee ledger, dues, and receipts...
      </div>
    );
  }

  if (error && !fees) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
            notice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : notice.kind === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-blue-200 bg-blue-50 text-blue-900'
          }`}
        >
          {notice.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : notice.kind === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Clock className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{notice.text}</span>
        </div>
      )}

      {/* Section A — Financial Overview */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-rose-100 bg-gradient-to-br from-rose-50/80 to-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
              Total Outstanding
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-600 text-white">
              <CreditCard className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-lg sm:text-xl font-bold text-slate-900">
            {formatPaise(fees?.summary.totalOutstandingPaise ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/80 to-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
              Total Paid
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-lg sm:text-xl font-bold text-slate-900">
            {formatPaise(fees?.summary.totalPaidPaise ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-100 bg-gradient-to-br from-amber-50/80 to-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
              Pending Requests
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 text-white">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-lg sm:text-xl font-bold text-slate-900">
            {fees?.summary.pendingRequestsCount ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/80 to-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
              Next Due Date
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Calendar className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-base sm:text-lg font-bold text-slate-900">
            {fees?.summary.nextDueDate ?? 'All Clear'}
          </p>
        </div>
      </div>

      {/* Section B — Current Dues */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Current Dues &amp; Invoices ({fees?.invoices.length ?? 0})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void loadFees()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {!fees || fees.invoices.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No invoices have been generated yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {fees.invoices.map((inv) => {
              const outstanding = Math.max(
                0,
                inv.amountDuePaise - inv.amountPaidPaise
              );
              const statusMeta = deriveInvoiceDisplayStatus(inv);
              const isSelected = selectedInvoice?.id === inv.id;
              return (
                <div
                  key={inv.id}
                  onClick={() => {
                    if (outstanding > 0 && inv.status !== 'WAIVED') {
                      setSelectedInvoiceId(inv.id);
                    }
                  }}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'border-emerald-600 bg-emerald-50/40 ring-1 ring-emerald-500/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50/60'
                  } ${outstanding > 0 && inv.status !== 'WAIVED' ? 'cursor-pointer' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {inv.invoiceNumber ?? inv.id.slice(0, 8)}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-medium text-slate-700">
                        Hostel Accommodation Fee · {inv.billingPeriodLabel}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Due Date: {inv.dueDate}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-right text-xs">
                      <div>
                        <span className="block text-[10px] text-slate-500">
                          Invoiced
                        </span>
                        <span className="font-semibold text-slate-800">
                          {formatPaise(inv.amountDuePaise, inv.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500">
                          Paid
                        </span>
                        <span className="font-semibold text-emerald-700">
                          {formatPaise(inv.amountPaidPaise, inv.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500">
                          Balance
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatPaise(outstanding, inv.currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section C — Choose Payment Method */}
      {unpaidInvoices.length > 0 && selectedInvoice && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Choose Payment Method
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Option 1: Razorpay UPI */}
            <div className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-white p-4 sm:p-5 shadow-xs">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
                      <Smartphone className="h-4 w-4" />
                    </span>
                    Razorpay UPI
                  </span>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                    Instant Verification
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Pay securely via UPI using Razorpay Checkout. Amount is locked
                  to the server-verified invoice balance.
                </p>
                <div className="rounded-xl bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Selected Invoice</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedInvoice.invoiceNumber ??
                        selectedInvoice.billingPeriodLabel}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-slate-500">Outstanding Balance</span>
                    <span className="text-sm font-bold text-indigo-700">
                      {formatPaise(
                        Math.max(
                          0,
                          selectedInvoice.amountDuePaise -
                            selectedInvoice.amountPaidPaise
                        ),
                        selectedInvoice.currency
                      )}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4">
                {fees?.razorpayEnabled ? (
                  <button
                    type="button"
                    disabled={payingOnline}
                    onClick={() => void handleRazorpayUpiPay()}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {payingOnline ? 'Opening Razorpay UPI...' : 'Pay Now'}
                  </button>
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                    Razorpay UPI is not enabled for this hostel yet. Please use
                    Cash Payment or contact your Hostel Admin.
                  </p>
                )}
              </div>
            </div>

            {/* Option 2: Cash Payment */}
            <div className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5 shadow-xs">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
                      <Banknote className="h-4 w-4" />
                    </span>
                    Cash Payment
                  </span>
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    Admin Verified
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Already handed over cash to your Hostel Admin? Submit a
                  verification request so your receipt can be issued.
                </p>
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => openCashRequestForm(selectedInvoice.id)}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-700 bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  <Banknote className="h-4 w-4" />
                  Submit Cash Payment Request
                </button>
              </div>
            </div>
          </div>

          {showCashForm && cashTargetInvoice && (
            <form
              onSubmit={(e) => void handleSubmitCashRequest(e)}
              className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Submit Cash Payment Request
                </h4>
                <button
                  type="button"
                  onClick={() => setShowCashForm(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Invoice *
                  <select
                    value={cashTargetInvoice.id}
                    onChange={(e) => {
                      const inv = unpaidInvoices.find(
                        (i) => i.id === e.target.value
                      );
                      setCashInvoiceId(e.target.value);
                      if (inv) {
                        const out = Math.max(
                          0,
                          inv.amountDuePaise - inv.amountPaidPaise
                        );
                        setCashAmountRs(
                          (out / 100).toFixed(2).replace(/\.00$/, '')
                        );
                      }
                    }}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
                  >
                    {unpaidInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber ?? inv.billingPeriodLabel} · Bal:{' '}
                        {formatPaise(
                          Math.max(0, inv.amountDuePaise - inv.amountPaidPaise),
                          inv.currency
                        )}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                  <span className="block text-[11px] text-slate-500">
                    Outstanding Amount
                  </span>
                  <span className="mt-0.5 block text-sm font-bold text-slate-900">
                    {formatPaise(
                      Math.max(
                        0,
                        cashTargetInvoice.amountDuePaise -
                          cashTargetInvoice.amountPaidPaise
                      ),
                      cashTargetInvoice.currency
                    )}
                  </span>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  Cash Amount Handed Over (₹) *
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={cashAmountRs}
                    onChange={(e) => setCashAmountRs(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Date of Payment *
                  <input
                    type="date"
                    required
                    value={cashDate}
                    onChange={(e) => setCashDate(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                  Optional Note
                  <input
                    type="text"
                    value={cashNotes}
                    onChange={(e) => setCashNotes(e.target.value)}
                    placeholder="e.g. Handed cash to warden at office"
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCashForm(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCash}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {submittingCash ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Section D — Payment History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <h3 className="text-sm font-bold text-slate-900">
          Payment History ({historyRows.length})
        </h3>
        {historyRows.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No payment transactions or requests recorded yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {historyRows.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {row.transactionId}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        row.status === 'SUCCESSFUL'
                          ? 'bg-emerald-50 text-emerald-800'
                          : row.status === 'PENDING_VERIFICATION'
                            ? 'bg-amber-50 text-amber-900'
                            : row.status === 'REJECTED' ||
                                row.status === 'FAILED'
                              ? 'bg-rose-50 text-rose-800'
                              : 'bg-blue-50 text-blue-800'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {row.invoiceNumber} · {row.method} · {row.date}
                  </p>
                  {row.note && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {row.note}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-900">
                    {formatPaise(row.amountPaise, row.currency)}
                  </span>
                  {row.receiptPaymentId ? (
                    <button
                      type="button"
                      onClick={() => setReceiptPaymentId(row.receiptPaymentId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-700 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                    >
                      <Receipt className="h-3 w-3" />
                      Receipt
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      No receipt
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section E — Receipts */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Verified Payment Receipts ({verifiedReceipts.length})
          </h3>
        </div>
        {verifiedReceipts.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            Receipts appear automatically once an online UPI payment succeeds or
            your Hostel Admin verifies a cash payment.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {verifiedReceipts.map((pay) => {
              const inv = invoiceById.get(pay.feeRecordId);
              return (
                <div
                  key={pay.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {inv?.invoiceNumber ??
                        inv?.billingPeriodLabel ??
                        'Fee Receipt'}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {pay.paymentMethod} ·{' '}
                      {pay.gatewayPaymentId ??
                        pay.gatewayOrderId ??
                        pay.id.slice(0, 8)}{' '}
                      · {(pay.paidAt ?? pay.createdAt).slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-bold text-emerald-700">
                      {formatPaise(pay.amountPaise, pay.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReceiptPaymentId(pay.id)}
                      className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      View
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Printable Receipt Modal */}
      {activeReceiptPayment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-receipt-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4
                  id="student-receipt-title"
                  className="text-base font-bold text-slate-900"
                >
                  Official Payment Receipt
                </h4>
                <p className="text-xs text-slate-500">{hostelName}</p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPaymentId(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Student</dt>
                <dd className="font-semibold text-slate-900">
                  {studentName} ({studentCode})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Invoice</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {invoiceById.get(activeReceiptPayment.feeRecordId)
                    ?.invoiceNumber ?? activeReceiptPayment.feeRecordId}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Transaction Reference</dt>
                <dd className="font-mono text-slate-900">
                  {activeReceiptPayment.gatewayPaymentId ??
                    activeReceiptPayment.gatewayOrderId ??
                    activeReceiptPayment.id}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Payment Method</dt>
                <dd className="font-medium text-slate-900">
                  {activeReceiptPayment.paymentMethod}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Payment Date</dt>
                <dd className="font-medium text-slate-900">
                  {(
                    activeReceiptPayment.paidAt ??
                    activeReceiptPayment.createdAt
                  ).slice(0, 10)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2 text-sm">
                <dt className="font-bold text-slate-900">Amount Paid</dt>
                <dd className="font-bold text-emerald-700">
                  {formatPaise(
                    activeReceiptPayment.amountPaise,
                    activeReceiptPayment.currency
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => setReceiptPaymentId(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
