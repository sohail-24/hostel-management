import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
  encryptSecretEnvelope,
} from '@worker/modules/secrets/envelope-crypto';
import { constantTimeEqualStrings } from '@worker/security/password';
import { sha256Hex } from '@worker/security/session';
import { AppError } from '@worker/types/errors';
import type { TenantNotificationService } from './notification.service';
import type { PaymentGatewayMode, PaymentGatewayProvider } from './types';

export interface EncryptedGatewayCredentialsPayload {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface PaymentGatewaySummary {
  readonly id: string;
  readonly provider: PaymentGatewayProvider;
  readonly mode: PaymentGatewayMode;
  readonly displayName: string;
  readonly keyIdMasked: string;
  readonly hasWebhookSecret: boolean;
  readonly isActive: boolean;
  readonly updatedAt: string;
}

export interface StoredPaymentGatewayRecord {
  readonly id: string;
  readonly provider: PaymentGatewayProvider;
  readonly mode: PaymentGatewayMode;
  readonly displayName: string;
  readonly keyIdMasked: string;
  readonly encryptedCredentialsEnvelope: string;
  readonly keyVersion: string;
  readonly hasWebhookSecret: boolean;
  readonly isActive: boolean;
  readonly updatedAt: Date;
}

export interface PaymentAttemptRecord {
  readonly id: string;
  readonly feeRecordId: string;
  readonly studentId: string;
  readonly gatewayId: string | null;
  readonly provider: PaymentGatewayProvider;
  readonly amountPaise: number;
  readonly currency: string;
  readonly gatewayOrderId: string;
  readonly status:
    | 'CREATED'
    | 'PENDING_WEBHOOK'
    | 'SUCCEEDED'
    | 'FAILED'
    | 'EXPIRED';
  readonly failureReason: string | null;
  readonly createdAt: Date;
}

export interface CapturedPaymentRecord {
  readonly id: string;
  readonly feeRecordId: string;
  readonly studentId: string;
  readonly amountPaise: number;
  readonly currency: string;
  readonly paymentMethod: 'RAZORPAY' | 'UPI_MANUAL' | 'BANK_TRANSFER' | 'CASH';
  readonly gatewayOrderId: string | null;
  readonly gatewayPaymentId: string | null;
  readonly status: 'INITIATED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
  readonly paidAt: Date | null;
  readonly createdAt: Date;
}

export interface PaymentRefundRecord {
  readonly id: string;
  readonly paymentId: string;
  readonly feeRecordId: string;
  readonly studentId: string;
  readonly amountPaise: number;
  readonly currency: string;
  readonly reason: string;
  readonly gatewayRefundId: string | null;
  readonly status: 'INITIATED' | 'PROCESSED' | 'FAILED';
  readonly createdAt: Date;
  readonly processedAt: Date | null;
}

export interface PaymentStore {
  listGateways(): Promise<StoredPaymentGatewayRecord[]>;
  findGatewayByProviderMode(
    provider: PaymentGatewayProvider,
    mode: PaymentGatewayMode
  ): Promise<StoredPaymentGatewayRecord | null>;
  findActiveGatewayByProvider(
    provider: PaymentGatewayProvider
  ): Promise<StoredPaymentGatewayRecord | null>;
  upsertGateway(input: {
    provider: PaymentGatewayProvider;
    mode: PaymentGatewayMode;
    displayName: string;
    keyIdMasked: string;
    encryptedCredentialsEnvelope: string;
    keyVersion: string;
    hasWebhookSecret: boolean;
    isActive: boolean;
    configuredByUserId: string;
    now: Date;
  }): Promise<StoredPaymentGatewayRecord>;

  findFeeRecordSummary(feeRecordId: string): Promise<{
    id: string;
    studentId: string;
    invoiceNumber: string | null;
    billingPeriodLabel: string;
    amountDuePaise: number;
    amountPaidPaise: number;
    dueDate: string;
    currency: string;
    studentEmail: string;
    studentName: string;
  } | null>;

  findAttemptByOrderId(
    gatewayOrderId: string
  ): Promise<PaymentAttemptRecord | null>;
  findAttemptByIdempotencyKey(
    idempotencyKey: string
  ): Promise<PaymentAttemptRecord | null>;
  createAttempt(input: {
    feeRecordId: string;
    studentId: string;
    gatewayId: string | null;
    provider: PaymentGatewayProvider;
    amountPaise: number;
    currency: string;
    gatewayOrderId: string;
    idempotencyKey: string | null;
    initiatedByUserId: string;
  }): Promise<PaymentAttemptRecord>;
  updateAttemptStatus(input: {
    attemptId: string;
    status: 'PENDING_WEBHOOK' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED';
    failureReason: string | null;
    now: Date;
  }): Promise<void>;

  findWebhookEvent(
    provider: PaymentGatewayProvider,
    eventId: string
  ): Promise<{ id: string; resultStatus: string } | null>;
  recordWebhookEvent(input: {
    provider: PaymentGatewayProvider;
    eventId: string;
    eventType: string;
    signatureVerified: boolean;
    payloadSha256: string;
    resultStatus: string;
    now: Date;
  }): Promise<void>;

  findPaymentById(paymentId: string): Promise<CapturedPaymentRecord | null>;
  findPaymentByGatewayPaymentId(
    gatewayPaymentId: string
  ): Promise<CapturedPaymentRecord | null>;
  insertCapturedPaymentAndUpdateInvoice(input: {
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    paymentMethod: 'RAZORPAY' | 'UPI_MANUAL' | 'BANK_TRANSFER' | 'CASH';
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    recordedByUserId: string | null;
    now: Date;
  }): Promise<CapturedPaymentRecord>;

  sumRefundedPaiseForPayment(paymentId: string): Promise<number>;
  insertRefund(input: {
    paymentId: string;
    feeRecordId: string;
    studentId: string;
    amountPaise: number;
    currency: string;
    reason: string;
    gatewayRefundId: string | null;
    idempotencyKey: string | null;
    processedByUserId: string;
    now: Date;
  }): Promise<PaymentRefundRecord>;

  recordAudit(input: {
    actorUserId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    previousValueJson?: Record<string, unknown>;
    newValueJson?: Record<string, unknown>;
    reason?: string | null;
    requestId?: string | null;
  }): Promise<void>;
}

function maskKeyId(rawKeyId: string): string {
  const trimmed = rawKeyId.trim();
  if (trimmed.length <= 6) return '******';
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

export async function computeHmacSha256Hex(
  secret: string,
  payload: string
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, enc.encode(payload))
  );
  let hex = '';
  for (let i = 0; i < sig.length; i += 1) {
    hex += sig[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function toGatewaySummary(row: StoredPaymentGatewayRecord): PaymentGatewaySummary {
  return {
    id: row.id,
    provider: row.provider,
    mode: row.mode,
    displayName: row.displayName,
    keyIdMasked: row.keyIdMasked,
    hasWebhookSecret: row.hasWebhookSecret,
    isActive: row.isActive,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Manages per-hostel AES-256-GCM gateway credentials, checkout order attempts,
 * cryptographic server-side webhook verification, immutable payment records, and refunds.
 */
export class TenantPaymentGatewayService {
  constructor(
    private readonly tenantId: string,
    private readonly store: PaymentStore,
    private readonly notifications: TenantNotificationService,
    private readonly masterKeyB64: string | undefined,
    private readonly keyVersion = 'v1',
    private readonly controlManagedGatewayResolver?: (
      provider: PaymentGatewayProvider
    ) => Promise<{
      configured: boolean;
      keyId?: string;
      keySecret?: string;
      webhookSecret?: string;
    } | null>
  ) {}

  private async resolveActiveRazorpaySecrets(): Promise<{
    gatewayId: string | null;
    keyId: string;
    keySecret: string;
  } | null> {
    const controlGateway = await this.controlManagedGatewayResolver?.(
      'RAZORPAY'
    );
    if (
      controlGateway?.configured &&
      controlGateway.keyId &&
      controlGateway.keySecret
    ) {
      return {
        gatewayId: null,
        keyId: controlGateway.keyId,
        keySecret: controlGateway.keySecret,
      };
    }

    const gateway = await this.store.findActiveGatewayByProvider('RAZORPAY');
    if (!gateway) return null;

    const aad = buildEnvelopeAad(
      'HOSTEL',
      this.tenantId,
      'PAYMENT_GATEWAY_CREDENTIALS',
      gateway.keyVersion
    );
    const decrypted = JSON.parse(
      await decryptSecretEnvelope({
        envelope: gateway.encryptedCredentialsEnvelope,
        masterKeyB64: this.masterKeyB64,
        expectedAad: aad,
      })
    ) as EncryptedGatewayCredentialsPayload;

    if (!decrypted.keyId || !decrypted.keySecret) return null;
    return {
      gatewayId: gateway.id,
      keyId: decrypted.keyId,
      keySecret: decrypted.keySecret,
    };
  }

  async isRazorpayEnabled(): Promise<boolean> {
    const controlGateway = await this.controlManagedGatewayResolver?.(
      'RAZORPAY'
    );
    if (controlGateway?.configured) return true;
    const gateway = await this.store.findActiveGatewayByProvider('RAZORPAY');
    return Boolean(gateway);
  }

  async createStudentRazorpayOrder(input: {
    actorUserId: string;
    studentId: string;
    feeRecordId: string;
    idempotencyKey?: string | null;
  }): Promise<{
    attemptId: string;
    orderId: string;
    keyId: string;
    amountPaise: number;
    currency: string;
    invoiceNumber: string | null;
  }> {
    const invoice = await this.store.findFeeRecordSummary(input.feeRecordId);
    if (!invoice || invoice.studentId !== input.studentId) {
      throw new AppError('NOT_FOUND', 'Invoice not found.', 404);
    }

    const outstanding = Math.max(
      0,
      invoice.amountDuePaise - invoice.amountPaidPaise
    );
    if (outstanding <= 0) {
      throw new AppError(
        'INVOICE_ALREADY_PAID',
        'This invoice has no remaining outstanding balance.',
        409
      );
    }

    const razorpaySecrets = await this.resolveActiveRazorpaySecrets();
    if (!razorpaySecrets) {
      throw new AppError(
        'GATEWAY_NOT_CONFIGURED',
        'Razorpay UPI online payment is not configured for this hostel yet.',
        409
      );
    }

    if (input.idempotencyKey) {
      const existing = await this.store.findAttemptByIdempotencyKey(
        input.idempotencyKey
      );
      if (
        existing &&
        existing.studentId === input.studentId &&
        existing.feeRecordId === invoice.id &&
        existing.amountPaise === outstanding &&
        existing.status !== 'FAILED' &&
        existing.status !== 'EXPIRED'
      ) {
        return {
          attemptId: existing.id,
          orderId: existing.gatewayOrderId,
          keyId: razorpaySecrets.keyId,
          amountPaise: existing.amountPaise,
          currency: existing.currency,
          invoiceNumber: invoice.invoiceNumber ?? invoice.billingPeriodLabel,
        };
      }
    }

    const authHeader = `Basic ${btoa(
      `${razorpaySecrets.keyId}:${razorpaySecrets.keySecret}`
    )}`;
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: outstanding,
        currency: invoice.currency,
        receipt: (invoice.invoiceNumber ?? invoice.id).slice(0, 40),
        notes: {
          tenantId: this.tenantId,
          feeRecordId: invoice.id,
          studentId: invoice.studentId,
        },
      }),
    });
    if (!rzpRes.ok) {
      throw new AppError(
        'GATEWAY_ORDER_FAILED',
        `Unable to initialize Razorpay payment order (HTTP ${rzpRes.status}).`,
        502
      );
    }
    const rzpBody = (await rzpRes.json()) as { id?: string };
    const orderId = rzpBody.id?.trim();
    if (!orderId) {
      throw new AppError(
        'GATEWAY_ORDER_FAILED',
        'Razorpay did not return a valid order identifier.',
        502
      );
    }

    const attempt = await this.store.createAttempt({
      feeRecordId: invoice.id,
      studentId: invoice.studentId,
      gatewayId: razorpaySecrets.gatewayId,
      provider: 'RAZORPAY',
      amountPaise: outstanding,
      currency: invoice.currency,
      gatewayOrderId: orderId,
      idempotencyKey: input.idempotencyKey ?? null,
      initiatedByUserId: input.actorUserId,
    });

    return {
      attemptId: attempt.id,
      orderId: attempt.gatewayOrderId,
      keyId: razorpaySecrets.keyId,
      amountPaise: attempt.amountPaise,
      currency: attempt.currency,
      invoiceNumber: invoice.invoiceNumber ?? invoice.billingPeriodLabel,
    };
  }

  async verifyStudentRazorpayPayment(input: {
    actorUserId: string;
    studentId: string;
    feeRecordId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): Promise<{ payment: CapturedPaymentRecord; deduplicated: boolean }> {
    const orderId = input.razorpayOrderId.trim();
    const paymentId = input.razorpayPaymentId.trim();
    const sig = input.razorpaySignature.trim().toLowerCase();
    if (!orderId || !paymentId || !sig) {
      throw new AppError(
        'INVALID_INPUT',
        'Razorpay order ID, payment ID, and signature are required.',
        400
      );
    }

    const attempt = await this.store.findAttemptByOrderId(orderId);
    if (
      !attempt ||
      attempt.studentId !== input.studentId ||
      attempt.feeRecordId !== input.feeRecordId
    ) {
      throw new AppError('NOT_FOUND', 'Payment order not found.', 404);
    }

    const razorpaySecrets = await this.resolveActiveRazorpaySecrets();
    if (!razorpaySecrets) {
      throw new AppError(
        'GATEWAY_NOT_CONFIGURED',
        'Razorpay credentials are not configured for this hostel.',
        409
      );
    }

    const expectedSig = await computeHmacSha256Hex(
      razorpaySecrets.keySecret,
      `${orderId}|${paymentId}`
    );
    if (!constantTimeEqualStrings(expectedSig, sig)) {
      throw new AppError(
        'INVALID_PAYMENT_SIGNATURE',
        'Razorpay payment signature verification failed.',
        401
      );
    }

    const existingPayment = await this.store.findPaymentByGatewayPaymentId(
      paymentId
    );
    if (existingPayment) {
      return { payment: existingPayment, deduplicated: true };
    }

    const now = new Date();
    const payment = await this.store.insertCapturedPaymentAndUpdateInvoice({
      feeRecordId: attempt.feeRecordId,
      studentId: attempt.studentId,
      amountPaise: attempt.amountPaise,
      currency: attempt.currency,
      paymentMethod: 'RAZORPAY',
      gatewayOrderId: attempt.gatewayOrderId,
      gatewayPaymentId: paymentId,
      recordedByUserId: input.actorUserId,
      now,
    });

    await this.store.updateAttemptStatus({
      attemptId: attempt.id,
      status: 'SUCCEEDED',
      failureReason: null,
      now,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'STUDENT_RAZORPAY_PAYMENT_VERIFIED',
      entityType: 'student_payments',
      entityId: payment.id,
      newValueJson: {
        feeRecordId: payment.feeRecordId,
        amountPaise: payment.amountPaise,
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId,
      },
    });

    return { payment, deduplicated: false };
  }

  async listGateways(): Promise<PaymentGatewaySummary[]> {
    const rows = await this.store.listGateways();
    return rows.map(toGatewaySummary);
  }

  async saveGatewayConfig(input: {
    actorUserId: string;
    provider: PaymentGatewayProvider;
    mode: PaymentGatewayMode;
    displayName: string;
    keyId: string;
    keySecret: string;
    webhookSecret: string;
    isActive: boolean;
    requestId?: string | null;
  }): Promise<PaymentGatewaySummary> {
    const displayName = input.displayName.trim();
    const keyId = input.keyId.trim();
    const keySecret = input.keySecret.trim();
    const webhookSecret = input.webhookSecret.trim();

    if (displayName.length < 2 || displayName.length > 120) {
      throw new AppError(
        'INVALID_INPUT',
        'Gateway display name must be between 2 and 120 characters.',
        400
      );
    }
    if (keyId.length < 6 || keySecret.length < 8 || webhookSecret.length < 8) {
      throw new AppError(
        'INVALID_INPUT',
        'Key ID, key secret, and webhook secret must meet minimum security lengths.',
        400
      );
    }

    const aad = buildEnvelopeAad(
      'HOSTEL',
      this.tenantId,
      'PAYMENT_GATEWAY_CREDENTIALS',
      this.keyVersion
    );
    const encryptedCredentialsEnvelope = await encryptSecretEnvelope({
      plaintextJson: JSON.stringify({
        keyId,
        keySecret,
        webhookSecret,
      } satisfies EncryptedGatewayCredentialsPayload),
      masterKeyB64: this.masterKeyB64,
      keyVersion: this.keyVersion,
      aad,
    });

    const saved = await this.store.upsertGateway({
      provider: input.provider,
      mode: input.mode,
      displayName,
      keyIdMasked: maskKeyId(keyId),
      encryptedCredentialsEnvelope,
      keyVersion: this.keyVersion,
      hasWebhookSecret: true,
      isActive: input.isActive,
      configuredByUserId: input.actorUserId,
      now: new Date(),
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'PAYMENT_GATEWAY_CONFIGURED',
      entityType: 'hostel_payment_gateways',
      entityId: saved.id,
      newValueJson: {
        provider: saved.provider,
        mode: saved.mode,
        keyIdMasked: saved.keyIdMasked,
        isActive: saved.isActive,
      },
      requestId: input.requestId ?? null,
    });

    return toGatewaySummary(saved);
  }

  async createPaymentAttempt(input: {
    actorUserId: string;
    feeRecordId: string;
    provider: PaymentGatewayProvider;
    amountPaise: number;
    idempotencyKey?: string | null;
  }): Promise<PaymentAttemptRecord> {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new AppError(
        'INVALID_AMOUNT',
        'Payment amount must be greater than zero.',
        400
      );
    }

    if (input.idempotencyKey) {
      const existing = await this.store.findAttemptByIdempotencyKey(
        input.idempotencyKey
      );
      if (existing) return existing;
    }

    const invoice = await this.store.findFeeRecordSummary(input.feeRecordId);
    if (!invoice) {
      throw new AppError('NOT_FOUND', 'Invoice not found.', 404);
    }

    const outstanding = Math.max(
      0,
      invoice.amountDuePaise - invoice.amountPaidPaise
    );
    if (input.amountPaise > outstanding) {
      throw new AppError(
        'PAYMENT_EXCEEDS_BALANCE',
        'Payment attempt exceeds the invoice outstanding balance.',
        400
      );
    }

    const gateway = await this.store.findActiveGatewayByProvider(input.provider);
    const controlGateway =
      !gateway && input.provider !== 'MANUAL_OFFLINE'
        ? await this.controlManagedGatewayResolver?.(input.provider)
        : null;
    if (
      !gateway &&
      !controlGateway?.configured &&
      input.provider !== 'MANUAL_OFFLINE'
    ) {
      throw new AppError(
        'GATEWAY_NOT_CONFIGURED',
        `No active ${input.provider} integration configured by Super Master for this hostel.`,
        409
      );
    }

    const orderId = `order_${this.tenantId.slice(0, 8)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    return this.store.createAttempt({
      feeRecordId: invoice.id,
      studentId: invoice.studentId,
      gatewayId: gateway?.id ?? null,
      provider: input.provider,
      amountPaise: input.amountPaise,
      currency: invoice.currency,
      gatewayOrderId: orderId,
      idempotencyKey: input.idempotencyKey ?? null,
      initiatedByUserId: input.actorUserId,
    });
  }

  /**
   * Browser redirects are NEVER accepted as proof of payment.
   */
  rejectBrowserRedirectConfirmation(): never {
    throw new AppError(
      'WEBHOOK_CONFIRMATION_REQUIRED',
      'Payment success can only be confirmed by a verified server-side payment gateway webhook.',
      403
    );
  }

  /**
   * Verifies HMAC-SHA256 webhook signature over raw body using this hostel's decrypted
   * webhook secret, deduplicates `eventId`, and captures/fails payment atomically.
   */
  async processVerifiedWebhook(input: {
    provider: PaymentGatewayProvider;
    rawBody: string;
    signatureHeader: string | undefined;
    eventIdHeader?: string | undefined;
  }): Promise<{
    accepted: boolean;
    deduplicated: boolean;
    status: string;
    paymentId?: string;
  }> {
    if (!input.signatureHeader?.trim()) {
      throw new AppError(
        'WEBHOOK_SIGNATURE_MISSING',
        'Missing payment gateway webhook signature.',
        401
      );
    }

    const controlGateway = await this.controlManagedGatewayResolver?.(
      input.provider
    );
    let webhookSecret: string | undefined = controlGateway?.webhookSecret;

    if (!webhookSecret) {
      const gateway = await this.store.findActiveGatewayByProvider(
        input.provider
      );
      if (!gateway) {
        throw new AppError(
          'GATEWAY_NOT_CONFIGURED',
          'No active payment gateway configuration exists to verify this webhook.',
          409
        );
      }

      const aad = buildEnvelopeAad(
        'HOSTEL',
        this.tenantId,
        'PAYMENT_GATEWAY_CREDENTIALS',
        gateway.keyVersion
      );
      const decrypted = JSON.parse(
        await decryptSecretEnvelope({
          envelope: gateway.encryptedCredentialsEnvelope,
          masterKeyB64: this.masterKeyB64,
          expectedAad: aad,
        })
      ) as EncryptedGatewayCredentialsPayload;
      webhookSecret = decrypted.webhookSecret;
    }

    const expectedHex = await computeHmacSha256Hex(
      webhookSecret,
      input.rawBody
    );
    const providedSig = input.signatureHeader.trim().toLowerCase();
    if (!constantTimeEqualStrings(expectedHex, providedSig)) {
      throw new AppError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Webhook signature verification failed.',
        401
      );
    }

    const parsed = JSON.parse(input.rawBody) as {
      eventId?: string;
      event?: string;
      payload?: {
        gatewayOrderId?: string;
        gatewayPaymentId?: string;
        amountPaise?: number;
        failureReason?: string;
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            error_description?: string;
          };
        };
      };
    };

    const eventId = (
      input.eventIdHeader?.trim() ||
      parsed.eventId?.trim() ||
      ''
    ).slice(0, 160);
    if (!eventId) {
      throw new AppError(
        'INVALID_WEBHOOK_PAYLOAD',
        'Webhook payload must include a unique eventId.',
        400
      );
    }

    const existingEvent = await this.store.findWebhookEvent(
      input.provider,
      eventId
    );
    if (existingEvent) {
      return {
        accepted: true,
        deduplicated: true,
        status: existingEvent.resultStatus,
      };
    }

    const payloadSha = await sha256Hex(input.rawBody);
    const now = new Date();
    const rzpEntity = parsed.payload?.payment?.entity;
    const orderId =
      parsed.payload?.gatewayOrderId?.trim() ||
      rzpEntity?.order_id?.trim() ||
      '';
    const gatewayPaymentId =
      parsed.payload?.gatewayPaymentId?.trim() ||
      rzpEntity?.id?.trim() ||
      '';

    const attempt = orderId ? await this.store.findAttemptByOrderId(orderId) : null;
    if (!attempt) {
      await this.store.recordWebhookEvent({
        provider: input.provider,
        eventId,
        eventType: parsed.event ?? 'unknown',
        signatureVerified: true,
        payloadSha256: payloadSha,
        resultStatus: 'IGNORED_UNKNOWN_ORDER',
        now,
      });
      return {
        accepted: true,
        deduplicated: false,
        status: 'IGNORED_UNKNOWN_ORDER',
      };
    }

    const invoice = await this.store.findFeeRecordSummary(attempt.feeRecordId);
    if (!invoice) {
      throw new AppError('NOT_FOUND', 'Associated invoice not found.', 404);
    }

    if (parsed.event === 'payment.captured') {
      const existingPayment = gatewayPaymentId
        ? await this.store.findPaymentByGatewayPaymentId(gatewayPaymentId)
        : null;
      if (existingPayment) {
        await this.store.recordWebhookEvent({
          provider: input.provider,
          eventId,
          eventType: parsed.event,
          signatureVerified: true,
          payloadSha256: payloadSha,
          resultStatus: 'DEDUPLICATED_PAYMENT',
          now,
        });
        return {
          accepted: true,
          deduplicated: true,
          status: 'DEDUPLICATED_PAYMENT',
          paymentId: existingPayment.id,
        };
      }

      const captureAmount =
        typeof parsed.payload?.amountPaise === 'number' &&
        parsed.payload.amountPaise > 0
          ? parsed.payload.amountPaise
          : typeof rzpEntity?.amount === 'number' && rzpEntity.amount > 0
            ? rzpEntity.amount
            : attempt.amountPaise;

      const payment = await this.store.insertCapturedPaymentAndUpdateInvoice({
        feeRecordId: attempt.feeRecordId,
        studentId: attempt.studentId,
        amountPaise: captureAmount,
        currency: attempt.currency,
        paymentMethod: 'RAZORPAY',
        gatewayOrderId: attempt.gatewayOrderId,
        gatewayPaymentId: gatewayPaymentId || `pay_${eventId}`,
        recordedByUserId: null,
        now,
      });

      await this.store.updateAttemptStatus({
        attemptId: attempt.id,
        status: 'SUCCEEDED',
        failureReason: null,
        now,
      });

      await this.store.recordWebhookEvent({
        provider: input.provider,
        eventId,
        eventType: parsed.event,
        signatureVerified: true,
        payloadSha256: payloadSha,
        resultStatus: 'CAPTURED',
        now,
      });

      await this.store.recordAudit({
        actorUserId: null,
        action: 'PAYMENT_WEBHOOK_CAPTURED',
        entityType: 'student_payments',
        entityId: payment.id,
        newValueJson: {
          feeRecordId: payment.feeRecordId,
          amountPaise: payment.amountPaise,
          gatewayPaymentId: payment.gatewayPaymentId,
        },
      });

      await this.notifications.dispatchEvent({
        eventType: 'PAYMENT_SUCCEEDED',
        eventEntityKey: `payment:${payment.id}`,
        studentId: invoice.studentId,
        recipientEmail: invoice.studentEmail,
        variables: {
          studentName: invoice.studentName,
          invoiceNumber:
            invoice.invoiceNumber ?? invoice.billingPeriodLabel,
          amount: `${invoice.currency} ${(captureAmount / 100).toFixed(2)}`,
          paymentRef: payment.gatewayPaymentId ?? payment.id,
        },
      });

      return {
        accepted: true,
        deduplicated: false,
        status: 'CAPTURED',
        paymentId: payment.id,
      };
    }

    if (parsed.event === 'payment.failed') {
      const failureReason =
        parsed.payload?.failureReason?.slice(0, 200) ??
        rzpEntity?.error_description?.slice(0, 200) ??
        'Gateway reported payment failure.';
      await this.store.updateAttemptStatus({
        attemptId: attempt.id,
        status: 'FAILED',
        failureReason,
        now,
      });
      await this.store.recordWebhookEvent({
        provider: input.provider,
        eventId,
        eventType: parsed.event,
        signatureVerified: true,
        payloadSha256: payloadSha,
        resultStatus: 'FAILED',
        now,
      });

      await this.notifications.dispatchEvent({
        eventType: 'PAYMENT_FAILED',
        eventEntityKey: `attempt:${attempt.id}:${eventId}`,
        studentId: invoice.studentId,
        recipientEmail: invoice.studentEmail,
        variables: {
          studentName: invoice.studentName,
          invoiceNumber:
            invoice.invoiceNumber ?? invoice.billingPeriodLabel,
          amount: `${invoice.currency} ${(attempt.amountPaise / 100).toFixed(2)}`,
        },
      });

      return { accepted: true, deduplicated: false, status: 'FAILED' };
    }

    await this.store.recordWebhookEvent({
      provider: input.provider,
      eventId,
      eventType: parsed.event ?? 'ignored',
      signatureVerified: true,
      payloadSha256: payloadSha,
      resultStatus: 'IGNORED_EVENT',
      now,
    });
    return { accepted: true, deduplicated: false, status: 'IGNORED_EVENT' };
  }

  async recordOfflinePayment(input: {
    actorUserId: string;
    feeRecordId: string;
    amountPaise: number;
    paymentMethod: 'UPI_MANUAL' | 'BANK_TRANSFER' | 'CASH';
    referenceCode?: string | null;
    paymentDate?: string | null;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }): Promise<CapturedPaymentRecord> {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new AppError(
        'INVALID_AMOUNT',
        'Payment amount must be a positive integer.',
        400
      );
    }
    const invoice = await this.store.findFeeRecordSummary(input.feeRecordId);
    if (!invoice) {
      throw new AppError('NOT_FOUND', 'Invoice not found.', 404);
    }

    const remainingPaise = Math.max(
      0,
      invoice.amountDuePaise - invoice.amountPaidPaise
    );
    if (remainingPaise <= 0) {
      throw new AppError(
        'INVOICE_ALREADY_PAID',
        'This invoice is already paid in full.',
        409
      );
    }
    if (input.amountPaise > remainingPaise) {
      throw new AppError(
        'EXCEEDS_OUTSTANDING',
        `Payment amount cannot exceed remaining outstanding balance (${invoice.currency} ${(remainingPaise / 100).toFixed(2)}).`,
        400
      );
    }

    const explicitRef = input.referenceCode?.trim() || '';
    const explicitIdemp = input.idempotencyKey?.trim() || '';
    if (explicitRef) {
      const existing = await this.store.findPaymentByGatewayPaymentId(explicitRef);
      if (existing) {
        throw new AppError(
          'DUPLICATE_PAYMENT_REF',
          'This payment reference has already been recorded.',
          409
        );
      }
    }
    if (explicitIdemp) {
      const existingByIdemp =
        await this.store.findPaymentByGatewayPaymentId(explicitIdemp);
      if (existingByIdemp) {
        throw new AppError(
          'DUPLICATE_PAYMENT',
          'This payment submission was already recorded.',
          409
        );
      }
    }

    const ref =
      explicitRef ||
      explicitIdemp ||
      `OFFLINE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    let paidAt = new Date();
    if (input.paymentDate?.trim()) {
      const d = input.paymentDate.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        throw new AppError(
          'INVALID_DATE',
          'Payment date must be YYYY-MM-DD.',
          400
        );
      }
      paidAt = new Date(`${d}T12:00:00.000Z`);
    }

    const payment = await this.store.insertCapturedPaymentAndUpdateInvoice({
      feeRecordId: invoice.id,
      studentId: invoice.studentId,
      amountPaise: input.amountPaise,
      currency: invoice.currency,
      paymentMethod: input.paymentMethod,
      gatewayOrderId: null,
      gatewayPaymentId: ref,
      recordedByUserId: input.actorUserId,
      now: paidAt,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'OFFLINE_PAYMENT_RECORDED',
      entityType: 'student_payments',
      entityId: payment.id,
      newValueJson: {
        feeRecordId: payment.feeRecordId,
        amountPaise: payment.amountPaise,
        paymentMethod: payment.paymentMethod,
      },
      reason: ref,
      requestId: input.requestId ?? null,
    });

    await this.notifications.dispatchEvent({
      eventType: 'PAYMENT_SUCCEEDED',
      eventEntityKey: `payment:${payment.id}`,
      studentId: invoice.studentId,
      recipientEmail: invoice.studentEmail,
      variables: {
        studentName: invoice.studentName,
        invoiceNumber: invoice.invoiceNumber ?? invoice.billingPeriodLabel,
        amount: `${invoice.currency} ${(input.amountPaise / 100).toFixed(2)}`,
        paymentRef: ref,
      },
    });

    return payment;
  }

  async issueRefund(input: {
    actorUserId: string;
    paymentId: string;
    amountPaise: number;
    reason: string;
    idempotencyKey?: string | null;
    requestId?: string | null;
  }): Promise<PaymentRefundRecord> {
    const reason = input.reason.trim();
    if (!reason || reason.length < 3) {
      throw new AppError(
        'INVALID_INPUT',
        'A refund reason is required.',
        400
      );
    }
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new AppError(
        'INVALID_AMOUNT',
        'Refund amount must be positive.',
        400
      );
    }

    const payment = await this.store.findPaymentById(input.paymentId);
    if (!payment || payment.status !== 'CAPTURED') {
      throw new AppError(
        'PAYMENT_NOT_REFUNDABLE',
        'Only captured payments can be refunded.',
        409
      );
    }

    const alreadyRefunded = await this.store.sumRefundedPaiseForPayment(
      payment.id
    );
    if (alreadyRefunded + input.amountPaise > payment.amountPaise) {
      throw new AppError(
        'REFUND_EXCEEDS_CAPTURED',
        'Refund exceeds remaining captured payment amount.',
        400
      );
    }

    const now = new Date();
    const refund = await this.store.insertRefund({
      paymentId: payment.id,
      feeRecordId: payment.feeRecordId,
      studentId: payment.studentId,
      amountPaise: input.amountPaise,
      currency: payment.currency,
      reason,
      gatewayRefundId: `rfnd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      idempotencyKey: input.idempotencyKey ?? null,
      processedByUserId: input.actorUserId,
      now,
    });

    await this.store.recordAudit({
      actorUserId: input.actorUserId,
      action: 'PAYMENT_REFUND_ISSUED',
      entityType: 'payment_refunds',
      entityId: refund.id,
      newValueJson: {
        paymentId: payment.id,
        amountPaise: refund.amountPaise,
      },
      reason,
      requestId: input.requestId ?? null,
    });

    const invoice = await this.store.findFeeRecordSummary(payment.feeRecordId);
    if (invoice) {
      await this.notifications.dispatchEvent({
        eventType: 'REFUND_OR_CREDIT',
        eventEntityKey: `refund:${refund.id}`,
        studentId: invoice.studentId,
        recipientEmail: invoice.studentEmail,
        variables: {
          studentName: invoice.studentName,
          amount: `${invoice.currency} ${(refund.amountPaise / 100).toFixed(2)}`,
          reason,
        },
      });
    }

    return refund;
  }
}
