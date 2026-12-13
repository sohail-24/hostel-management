import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeHmacSha256Hex, TenantPaymentGatewayService } from '../src/modules/billing/payment-gateway.service';
import { HostelBillingService } from '../src/modules/billing/billing.service';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function createStage17fFixture() {
  const invoices = [
    {
      id: 'inv-1',
      studentId: 'stu-1',
      assignmentId: 'assign-1',
      billingCycle: 'MONTHLY' as const,
      billingPeriodLabel: '2026-12',
      amountDuePaise: 500_000, // ₹5,000
      amountPaidPaise: 0,
      dueDate: '2026-12-10',
      status: 'PENDING' as 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'WAIVED',
      currency: 'INR',
      invoiceNumber: 'INV-2026-12-01',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    },
    {
      id: 'inv-2',
      studentId: 'stu-1',
      assignmentId: 'assign-1',
      billingCycle: 'MONTHLY' as const,
      billingPeriodLabel: '2027-01',
      amountDuePaise: 500_000, // ₹5,000
      amountPaidPaise: 200_000, // ₹2,000 paid
      dueDate: '2027-01-13',
      status: 'PARTIAL' as 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'WAIVED',
      currency: 'INR',
      invoiceNumber: 'INV-2027-01-01',
      createdAt: new Date('2027-01-01T00:00:00Z'),
    },
    {
      id: 'inv-other',
      studentId: 'stu-2',
      assignmentId: 'assign-2',
      billingCycle: 'MONTHLY' as const,
      billingPeriodLabel: '2026-12',
      amountDuePaise: 800_000,
      amountPaidPaise: 0,
      dueDate: '2026-12-15',
      status: 'PENDING' as const,
      currency: 'INR',
      invoiceNumber: 'INV-OTHER-01',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    },
  ];

  const payments: Array<{
    id: string;
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    paymentMethod: 'RAZORPAY' | 'CASH' | 'UPI_MANUAL' | 'BANK_TRANSFER';
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    receiptObjectKey: string | null;
    status: 'INITIATED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
    paidAt: Date | null;
    recordedByUserId: string | null;
    createdAt: Date;
  }> = [
    {
      id: 'pay-init-1',
      feeRecordId: 'inv-2',
      studentId: 'stu-1',
      amountPaise: 200_000,
      currency: 'INR',
      paymentMethod: 'CASH',
      gatewayOrderId: null,
      gatewayPaymentId: 'cash-init-1',
      receiptObjectKey: null,
      status: 'CAPTURED',
      paidAt: new Date('2027-01-02T00:00:00Z'),
      recordedByUserId: 'admin-1',
      createdAt: new Date('2027-01-02T00:00:00Z'),
    },
  ];

  const attempts: Array<{
    id: string;
    feeRecordId: string;
    studentId: string;
    gatewayId: string | null;
    provider: 'RAZORPAY' | 'STRIPE' | 'MANUAL_OFFLINE';
    amountPaise: number;
    currency: string;
    gatewayOrderId: string;
    status: 'CREATED' | 'PENDING_WEBHOOK' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED';
    failureReason: string | null;
    idempotencyKey: string | null;
    createdAt: Date;
  }> = [];

  const cashRequests: Array<{
    id: string;
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    paymentDate: string;
    notes: string | null;
    status: string;
    reviewedByUserId: string | null;
    reviewedAt: Date | null;
    rejectionReason: string | null;
    resultingPaymentId: string | null;
    idempotencyKey: string | null;
    createdAt: Date;
    updatedAt: Date;
  }> = [];

  const webhookEvents: Array<{ provider: string; eventId: string; resultStatus: string }> = [];
  const audits: Array<{ action: string; entityId: string }> = [];

  const store = {
    findStudentByUserId: async (userId: string) =>
      userId === 'usr-1'
        ? {
            studentId: 'stu-1',
            userId: 'usr-1',
            studentCode: 'STC-969698',
            fullName: 'Yoyo',
            email: 'yoyo@example.com',
            phone: '9696969698',
            residencyStatus: 'ACTIVE',
            accountStatus: 'ACTIVE',
            checkInDate: '2026-12-01',
            checkOutDate: null,
            currentAllocation: null,
          }
        : null,
    listStudents: async () => [
      {
        studentId: 'stu-1',
        userId: 'usr-1',
        studentCode: 'STC-969698',
        fullName: 'Yoyo',
        email: 'yoyo@example.com',
        phone: '9696969698',
        residencyStatus: 'ACTIVE',
        accountStatus: 'ACTIVE',
        checkInDate: '2026-12-01',
        checkOutDate: null,
        currentAllocation: null,
      },
    ],
    listAssignments: async () => [],
    listOverrides: async () => [],
    listInvoices: async (studentId?: string) =>
      studentId ? invoices.filter((i) => i.studentId === studentId) : invoices,
    listPayments: async (studentId?: string) =>
      studentId ? payments.filter((p) => p.studentId === studentId) : payments,
    listPaymentAttempts: async (studentId?: string) =>
      studentId ? attempts.filter((a) => a.studentId === studentId) : attempts,
    listCashPaymentRequests: async (studentId?: string) =>
      studentId
        ? cashRequests.filter((r) => r.studentId === studentId)
        : cashRequests,
    findCashPaymentRequestById: async (id: string) =>
      cashRequests.find((r) => r.id === id) ?? null,
    findCashPaymentRequestByIdempotencyKey: async (
      studentId: string,
      key: string
    ) =>
      cashRequests.find(
        (r) => r.studentId === studentId && r.idempotencyKey === key
      ) ?? null,
    createCashPaymentRequest: async (input: {
      feeRecordId: string;
      studentId: string;
      amountPaise: number;
      currency: string;
      paymentDate: string;
      notes: string | null;
      idempotencyKey: string | null;
      now: Date;
    }) => {
      const rec = {
        id: `cash-req-${cashRequests.length + 1}`,
        ...input,
        status: 'PENDING_VERIFICATION',
        reviewedByUserId: null,
        reviewedAt: null,
        rejectionReason: null,
        resultingPaymentId: null,
        createdAt: input.now,
        updatedAt: input.now,
      };
      cashRequests.push(rec);
      return rec;
    },
    updateCashPaymentRequestReview: async (input: {
      requestId: string;
      status: 'APPROVED' | 'REJECTED';
      reviewedByUserId: string;
      rejectionReason: string | null;
      resultingPaymentId: string | null;
      now: Date;
    }) => {
      const idx = cashRequests.findIndex((r) => r.id === input.requestId);
      cashRequests[idx] = {
        ...cashRequests[idx]!,
        status: input.status,
        reviewedByUserId: input.reviewedByUserId,
        reviewedAt: input.now,
        rejectionReason: input.rejectionReason,
        resultingPaymentId: input.resultingPaymentId,
        updatedAt: input.now,
      };
      return cashRequests[idx]!;
    },
    findFeeRecordSummary: async (feeRecordId: string) => {
      const inv = invoices.find((i) => i.id === feeRecordId);
      if (!inv) return null;
      return {
        ...inv,
        studentName: 'Yoyo',
        studentEmail: 'yoyo@example.com',
        studentPhone: '9696969698',
      };
    },
    findAttemptByIdempotencyKey: async (key: string) =>
      attempts.find((a) => a.idempotencyKey === key) ?? null,
    findAttemptByOrderId: async (orderId: string) =>
      attempts.find((a) => a.gatewayOrderId === orderId) ?? null,
    createAttempt: async (input: {
      feeRecordId: string;
      studentId: string;
      gatewayId: string | null;
      provider: 'RAZORPAY' | 'STRIPE' | 'MANUAL_OFFLINE';
      amountPaise: number;
      currency: string;
      gatewayOrderId: string;
      idempotencyKey: string | null;
    }) => {
      const rec = {
        id: `att-${attempts.length + 1}`,
        ...input,
        status: 'CREATED' as const,
        failureReason: null,
        createdAt: new Date(),
      };
      attempts.push(rec);
      return rec;
    },
    updateAttemptStatus: async (input: {
      attemptId: string;
      status: 'SUCCEEDED' | 'FAILED';
      failureReason: string | null;
    }) => {
      const att = attempts.find((a) => a.id === input.attemptId);
      if (att) {
        att.status = input.status;
        att.failureReason = input.failureReason;
      }
    },
    findPaymentByGatewayPaymentId: async (gpId: string) =>
      payments.find((p) => p.gatewayPaymentId === gpId) ?? null,
    insertCapturedPaymentAndUpdateInvoice: async (input: {
      feeRecordId: string;
      studentId: string;
      amountPaise: number;
      currency: string;
      paymentMethod: 'RAZORPAY' | 'CASH' | 'UPI_MANUAL' | 'BANK_TRANSFER';
      gatewayOrderId: string | null;
      gatewayPaymentId: string | null;
      recordedByUserId: string | null;
      now: Date;
    }) => {
      const pay = {
        id: `pay-${payments.length + 1}`,
        feeRecordId: input.feeRecordId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        receiptObjectKey: null,
        status: 'CAPTURED' as const,
        paidAt: input.now,
        recordedByUserId: input.recordedByUserId,
        createdAt: input.now,
      };
      payments.push(pay);
      const inv = invoices.find((i) => i.id === input.feeRecordId)!;
      inv.amountPaidPaise += input.amountPaise;
      inv.status =
        inv.amountPaidPaise >= inv.amountDuePaise ? 'PAID' : 'PARTIAL';
      return pay;
    },
    findActiveGatewayByProvider: async () => null,
    findWebhookEvent: async (provider: string, eventId: string) =>
      webhookEvents.find(
        (e) => e.provider === provider && e.eventId === eventId
      ) ?? null,
    recordWebhookEvent: async (input: {
      provider: string;
      eventId: string;
      resultStatus: string;
    }) => {
      webhookEvents.push(input);
    },
    recordAudit: async (input: { action: string; entityId: string }) => {
      audits.push(input);
    },
  };

  const notifications = {
    dispatchEvent: async () => undefined,
  };

  const billing = new HostelBillingService(store as never, notifications as never);
  const gateways = new TenantPaymentGatewayService(
    'tenant-1',
    store as never,
    notifications as never,
    undefined,
    'v1',
    async () => ({
      configured: true,
      keyId: 'rzp_test_key_123',
      keySecret: 'rzp_test_secret_456789',
      webhookSecret: 'rzp_webhook_secret_12345',
    })
  );

  return { billing, gateways, store, invoices, payments, attempts, cashRequests, audits };
}

describe('Stage 17F — Student Portal Fees & Receipts Complete UI Redesign', () => {
  it('computes student-specific financial overview, multiple invoices, and isolates other students', async () => {
    const { billing } = createStage17fFixture();
    const res = await billing.getStudentFinancialPortalSummary('usr-1');

    // Only stu-1's 2 invoices (never stu-2's inv-other)
    expect(res.invoices.map((i) => i.id)).toEqual(['inv-1', 'inv-2']);
    // Outstanding: inv-1 (5,000) + inv-2 (5,000 - 2,000) = 8,000 (800_000 paise)
    expect(res.summary.totalOutstandingPaise).toBe(800_000);
    // Paid: 2,000 (200_000 paise)
    expect(res.summary.totalPaidPaise).toBe(200_000);
    expect(res.summary.pendingRequestsCount).toBe(0);
    expect(res.summary.nextDueDate).toBe('2026-12-10');
  });

  it('handles cash payment request submission, duplicate prevention, rejection, and admin approval', async () => {
    const { billing, gateways, invoices, cashRequests } =
      createStage17fFixture();

    // 1. Cannot submit cash request for another student's invoice
    await expect(
      billing.submitStudentCashPaymentRequest({
        userId: 'usr-1',
        feeRecordId: 'inv-other',
        amountPaise: 100_000,
        paymentDate: '2026-12-13',
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    // 2. Cannot exceed remaining invoice balance
    await expect(
      billing.submitStudentCashPaymentRequest({
        userId: 'usr-1',
        feeRecordId: 'inv-2',
        amountPaise: 300_001,
        paymentDate: '2026-12-13',
      })
    ).rejects.toMatchObject({ code: 'PAYMENT_EXCEEDS_BALANCE', statusCode: 400 });

    // 3. Submit valid cash request for inv-2 (₹3,000 remaining) -> PENDING_VERIFICATION
    const req1 = await billing.submitStudentCashPaymentRequest({
      userId: 'usr-1',
      feeRecordId: 'inv-2',
      amountPaise: 300_000,
      paymentDate: '2026-12-13',
      notes: 'Handed cash to warden',
    });
    expect(req1.status).toBe('PENDING_VERIFICATION');
    // Invoice MUST NOT be marked paid yet!
    expect(invoices[1]!.amountPaidPaise).toBe(200_000);
    expect(invoices[1]!.status).toBe('PARTIAL');

    // 4. Duplicate active pending cash request on same invoice rejected
    await expect(
      billing.submitStudentCashPaymentRequest({
        userId: 'usr-1',
        feeRecordId: 'inv-2',
        amountPaise: 100_000,
        paymentDate: '2026-12-13',
      })
    ).rejects.toMatchObject({ code: 'DUPLICATE_CASH_REQUEST', statusCode: 409 });

    // 5. Admin rejects req1 -> invoice remains PARTIAL, student can submit a new request
    const rejected = await billing.reviewStudentCashPaymentRequest({
      actorUserId: 'admin-1',
      requestId: req1.id,
      decision: 'REJECT',
      rejectionReason: 'Cash not received at office',
    });
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.rejectionReason).toBe('Cash not received at office');
    expect(invoices[1]!.status).toBe('PARTIAL');

    // 6. Submit new cash request and Admin approves + records offline CASH payment
    const req2 = await billing.submitStudentCashPaymentRequest({
      userId: 'usr-1',
      feeRecordId: 'inv-2',
      amountPaise: 300_000,
      paymentDate: '2026-12-13',
    });
    const offlinePay = await gateways.recordOfflinePayment({
      actorUserId: 'admin-1',
      feeRecordId: req2.feeRecordId,
      amountPaise: req2.amountPaise,
      paymentMethod: 'CASH',
      referenceCode: 'Cash Request Verified',
      paymentDate: req2.paymentDate,
    });
    const approved = await billing.reviewStudentCashPaymentRequest({
      actorUserId: 'admin-1',
      requestId: req2.id,
      decision: 'APPROVE',
      resultingPaymentId: offlinePay.id,
    });
    expect(approved.status).toBe('APPROVED');
    expect(approved.resultingPaymentId).toBe(offlinePay.id);
    expect(invoices[1]!.amountPaidPaise).toBe(500_000);
    expect(invoices[1]!.status).toBe('PAID');
    expect(cashRequests.length).toBe(2);
  });

  it('verifies Razorpay order ownership, HMAC-SHA256 payment signature, and webhook deduplication', async () => {
    const { gateways, attempts, invoices, payments } = createStage17fFixture();

    // 1. Student cannot create Razorpay order for another student's invoice
    await expect(
      gateways.createStudentRazorpayOrder({
        actorUserId: 'usr-1',
        studentId: 'stu-1',
        feeRecordId: 'inv-other',
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    // Simulate a created Razorpay order for inv-1 (₹5,000 server-derived)
    attempts.push({
      id: 'att-rzp-1',
      feeRecordId: 'inv-1',
      studentId: 'stu-1',
      gatewayId: null,
      provider: 'RAZORPAY',
      amountPaise: 500_000,
      currency: 'INR',
      gatewayOrderId: 'order_RzpTest001',
      status: 'CREATED',
      failureReason: null,
      idempotencyKey: 'rzp-1',
      createdAt: new Date(),
    });

    // 2. Invalid signature rejected (401)
    await expect(
      gateways.verifyStudentRazorpayPayment({
        actorUserId: 'usr-1',
        studentId: 'stu-1',
        feeRecordId: 'inv-1',
        razorpayOrderId: 'order_RzpTest001',
        razorpayPaymentId: 'pay_RzpTest999',
        razorpaySignature: 'invalid_sig',
      })
    ).rejects.toMatchObject({ code: 'INVALID_PAYMENT_SIGNATURE', statusCode: 401 });
    expect(invoices[0]!.status).toBe('PENDING');

    // 3. Valid HMAC-SHA256 signature captures payment & marks invoice PAID
    const validSig = await computeHmacSha256Hex(
      'rzp_test_secret_456789',
      'order_RzpTest001|pay_RzpTest999'
    );
    const verified = await gateways.verifyStudentRazorpayPayment({
      actorUserId: 'usr-1',
      studentId: 'stu-1',
      feeRecordId: 'inv-1',
      razorpayOrderId: 'order_RzpTest001',
      razorpayPaymentId: 'pay_RzpTest999',
      razorpaySignature: validSig,
    });
    expect(verified.deduplicated).toBe(false);
    expect(verified.payment.status).toBe('CAPTURED');
    expect(invoices[0]!.status).toBe('PAID');
    expect(invoices[0]!.amountPaidPaise).toBe(500_000);

    // 4. Duplicate Razorpay webhook for same payment is safely deduplicated
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_RzpTest999',
            order_id: 'order_RzpTest001',
            amount: 500_000,
          },
        },
      },
    });
    const webhookSig = await computeHmacSha256Hex(
      'rzp_webhook_secret_12345',
      webhookBody
    );
    const webhookRes = await gateways.processVerifiedWebhook({
      provider: 'RAZORPAY',
      rawBody: webhookBody,
      signatureHeader: webhookSig,
      eventIdHeader: 'evt_rzp_1',
    });
    expect(webhookRes.deduplicated).toBe(true);
    expect(webhookRes.status).toBe('DEDUPLICATED_PAYMENT');
    expect(payments.filter((p) => p.gatewayPaymentId === 'pay_RzpTest999').length).toBe(1);
  });

  it('renders Student Fees & Receipts UI with all 5 sections and Admin cash verification controls', async () => {
    const [feesPanelSrc, studentIncomeSrc] = await Promise.all([
      fs.readFile(
        path.resolve(REPO_ROOT, 'src/features/student/student-fees-panel.tsx'),
        'utf8'
      ),
      fs.readFile(
        path.resolve(
          REPO_ROOT,
          'src/features/hostel-admin/finance/student-income-tab.tsx'
        ),
        'utf8'
      ),
    ]);

    // Section A: Financial Overview
    expect(feesPanelSrc).toContain('Total Outstanding');
    expect(feesPanelSrc).toContain('Total Paid');
    expect(feesPanelSrc).toContain('Pending Requests');
    expect(feesPanelSrc).toContain('Next Due Date');

    // Section B: Current Dues
    expect(feesPanelSrc).toContain('Current Dues &amp; Invoices');
    expect(feesPanelSrc).toContain('Partially Paid');
    expect(feesPanelSrc).toContain('Overdue');

    // Section C: Payment Methods (Razorpay UPI + Cash Payment)
    expect(feesPanelSrc).toContain('Razorpay UPI');
    expect(feesPanelSrc).toContain('Pay Now');
    expect(feesPanelSrc).toContain('Submit Cash Payment Request');

    // Section D & E: Payment History & Receipts
    expect(feesPanelSrc).toContain('Payment History');
    expect(feesPanelSrc).toContain('PENDING_VERIFICATION');
    expect(feesPanelSrc).toContain('Verified Payment Receipts');
    expect(feesPanelSrc).toContain('Print / Save PDF');

    // Admin Finance integration
    expect(studentIncomeSrc).toContain('Pending Student Cash Payment Requests');
    expect(studentIncomeSrc).toContain('Confirm &amp; Approve Cash');
  });
});
