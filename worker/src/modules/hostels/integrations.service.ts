import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
  encryptSecretEnvelope,
  type SecretProvider,
} from '@worker/modules/secrets';
import { sanitizeSensitiveText } from '@worker/security/error-sanitizer';
import type { WorkerEnv } from '@worker/types/context';
import { AppError, SecretUnavailableError } from '@worker/types/errors';
import type { HostelSecretKind } from '@worker/types/secrets';
import type {
  HostelIntegrationRecord,
  HostelIntegrationRepository,
  SupportedHostelIntegrationProvider,
} from './integrations.repository';
import type { HostelRegistryRepository } from './registry.repository';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ResendEncryptedPayload {
  apiKey: string;
}

export interface RazorpayModeCredentials {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface RazorpayEnvelopePayload {
  test?: RazorpayModeCredentials;
  live?: RazorpayModeCredentials;
}

export interface WhatsAppEncryptedPayload {
  accessToken: string;
}

export interface ResendIntegrationSummary {
  readonly configured: boolean;
  readonly status: 'UNCONFIGURED' | 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly senderEmail: string | null;
  readonly senderName: string | null;
  readonly maskedApiKey: string | null;
  readonly lastTestedAt: string | null;
  readonly lastTestStatus: 'VERIFIED' | 'FAILED' | null;
  readonly lastTestMessage: string | null;
  readonly updatedAt: string | null;
}

export interface RazorpayIntegrationSummary {
  readonly configured: boolean;
  readonly status: 'UNCONFIGURED' | 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly activeMode: 'TEST' | 'LIVE';
  readonly liveEnabled: boolean;
  readonly testConfigured: boolean;
  readonly testKeyIdMasked: string | null;
  readonly hasTestWebhookSecret: boolean;
  readonly liveConfigured: boolean;
  readonly liveKeyIdMasked: string | null;
  readonly hasLiveWebhookSecret: boolean;
  readonly lastVerifiedAt: string | null;
  readonly lastVerificationStatus: 'VERIFIED' | 'FAILED' | null;
  readonly lastVerificationMessage: string | null;
  readonly updatedAt: string | null;
}

export interface WhatsAppIntegrationSummary {
  readonly configured: boolean;
  readonly status: 'UNCONFIGURED' | 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly futureModule: true;
  readonly operational: false;
  readonly phoneNumberId: string | null;
  readonly businessAccountId: string | null;
  readonly hasAccessToken: boolean;
  readonly maskedAccessToken: string | null;
  readonly updatedAt: string | null;
}

export interface CloudflareR2IntegrationSummary {
  readonly sharedBucketArchitecture: true;
  readonly storagePrefix: string;
  readonly quotaBytes: number;
  readonly usedBytes: number;
  readonly enabledCategories: readonly string[];
}

export interface HostelIntegrationsOverview {
  readonly hostelId: string;
  readonly secretEncryptionConfigured: boolean;
  readonly resend: ResendIntegrationSummary;
  readonly razorpay: RazorpayIntegrationSummary;
  readonly whatsapp: WhatsAppIntegrationSummary;
  readonly cloudflareR2: CloudflareR2IntegrationSummary;
}

export interface ExternalIntegrationClient {
  sendResendTestEmail(input: {
    apiKey: string;
    from: string;
    to: string;
    hostelName: string;
  }): Promise<{ ok: boolean; statusCode: number; message: string }>;
  verifyRazorpayCredentials(input: {
    keyId: string;
    keySecret: string;
  }): Promise<{ ok: boolean; statusCode: number; message: string }>;
}

export const defaultExternalIntegrationClient: ExternalIntegrationClient = {
  async sendResendTestEmail(input) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: input.from,
          to: [input.to],
          subject: `Resend Integration Test — ${input.hostelName}`,
          html: `<p>Resend configuration test email for <strong>${input.hostelName}</strong>.</p>`,
        }),
      });
      if (response.ok) {
        return {
          ok: true,
          statusCode: response.status,
          message: 'Test email accepted by Resend API.',
        };
      }
      return {
        ok: false,
        statusCode: response.status,
        message: `Resend API rejected request (HTTP ${response.status}).`,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error
          ? sanitizeSensitiveText(error.message)
          : 'Network error';
      return {
        ok: false,
        statusCode: 503,
        message: `Unable to reach Resend API: ${safeMsg}`,
      };
    }
  },

  async verifyRazorpayCredentials(input) {
    try {
      const credentials = btoa(`${input.keyId}:${input.keySecret}`);
      const response = await fetch(
        'https://api.razorpay.com/v1/payments?count=1',
        {
          method: 'GET',
          headers: {
            Authorization: `Basic ${credentials}`,
          },
        }
      );
      if (response.ok) {
        return {
          ok: true,
          statusCode: response.status,
          message: 'Razorpay credentials verified with Razorpay API.',
        };
      }
      return {
        ok: false,
        statusCode: response.status,
        message: `Razorpay API returned HTTP ${response.status}.`,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error
          ? sanitizeSensitiveText(error.message)
          : 'Network error';
      return {
        ok: false,
        statusCode: 503,
        message: `Unable to reach Razorpay API: ${safeMsg}`,
      };
    }
  },
};

function maskSecretValue(value: string, prefixLen = 4): string {
  const trimmed = value.trim();
  if (trimmed.length <= prefixLen + 4) {
    return '••••••••';
  }
  return `${trimmed.slice(0, prefixLen)}••••${trimmed.slice(-4)}`;
}

function summarizeResend(
  rec: HostelIntegrationRecord | undefined
): ResendIntegrationSummary {
  if (!rec) {
    return {
      configured: false,
      status: 'UNCONFIGURED',
      senderEmail: null,
      senderName: null,
      maskedApiKey: null,
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
    };
  }
  const meta = rec.publicMetadata ?? {};
  return {
    configured: Boolean(rec.encryptedEnvelope),
    status: rec.status,
    senderEmail:
      typeof meta.senderEmail === 'string' ? meta.senderEmail : null,
    senderName: typeof meta.senderName === 'string' ? meta.senderName : null,
    maskedApiKey:
      typeof meta.maskedApiKey === 'string' ? meta.maskedApiKey : null,
    lastTestedAt:
      typeof meta.lastTestedAt === 'string' ? meta.lastTestedAt : null,
    lastTestStatus:
      meta.lastTestStatus === 'VERIFIED' || meta.lastTestStatus === 'FAILED'
        ? meta.lastTestStatus
        : null,
    lastTestMessage:
      typeof meta.lastTestMessage === 'string' ? meta.lastTestMessage : null,
    updatedAt: rec.updatedAt.toISOString(),
  };
}

function summarizeRazorpay(
  rec: HostelIntegrationRecord | undefined
): RazorpayIntegrationSummary {
  if (!rec) {
    return {
      configured: false,
      status: 'UNCONFIGURED',
      activeMode: 'TEST',
      liveEnabled: false,
      testConfigured: false,
      testKeyIdMasked: null,
      hasTestWebhookSecret: false,
      liveConfigured: false,
      liveKeyIdMasked: null,
      hasLiveWebhookSecret: false,
      lastVerifiedAt: null,
      lastVerificationStatus: null,
      lastVerificationMessage: null,
      updatedAt: null,
    };
  }
  const meta = rec.publicMetadata ?? {};
  const testConfigured = Boolean(meta.testConfigured);
  const liveConfigured = Boolean(meta.liveConfigured);
  return {
    configured: testConfigured || liveConfigured,
    status: rec.status,
    activeMode: meta.activeMode === 'LIVE' ? 'LIVE' : 'TEST',
    liveEnabled: Boolean(meta.liveEnabled),
    testConfigured,
    testKeyIdMasked:
      typeof meta.testKeyIdMasked === 'string' ? meta.testKeyIdMasked : null,
    hasTestWebhookSecret: Boolean(meta.hasTestWebhookSecret),
    liveConfigured,
    liveKeyIdMasked:
      typeof meta.liveKeyIdMasked === 'string' ? meta.liveKeyIdMasked : null,
    hasLiveWebhookSecret: Boolean(meta.hasLiveWebhookSecret),
    lastVerifiedAt:
      typeof meta.lastVerifiedAt === 'string' ? meta.lastVerifiedAt : null,
    lastVerificationStatus:
      meta.lastVerificationStatus === 'VERIFIED' ||
      meta.lastVerificationStatus === 'FAILED'
        ? meta.lastVerificationStatus
        : null,
    lastVerificationMessage:
      typeof meta.lastVerificationMessage === 'string'
        ? meta.lastVerificationMessage
        : null,
    updatedAt: rec.updatedAt.toISOString(),
  };
}

function summarizeWhatsApp(
  rec: HostelIntegrationRecord | undefined
): WhatsAppIntegrationSummary {
  if (!rec) {
    return {
      configured: false,
      status: 'UNCONFIGURED',
      futureModule: true,
      operational: false,
      phoneNumberId: null,
      businessAccountId: null,
      hasAccessToken: false,
      maskedAccessToken: null,
      updatedAt: null,
    };
  }
  const meta = rec.publicMetadata ?? {};
  return {
    configured: true,
    status: 'PENDING',
    futureModule: true,
    operational: false,
    phoneNumberId:
      typeof meta.phoneNumberId === 'string' ? meta.phoneNumberId : null,
    businessAccountId:
      typeof meta.businessAccountId === 'string'
        ? meta.businessAccountId
        : null,
    hasAccessToken: Boolean(rec.encryptedEnvelope),
    maskedAccessToken:
      typeof meta.maskedAccessToken === 'string'
        ? meta.maskedAccessToken
        : null,
    updatedAt: rec.updatedAt.toISOString(),
  };
}

const DEFAULT_R2_CATEGORIES = [
  'students',
  'documents',
  'branding',
  'admissions',
  'receipts',
] as const;

/**
 * Manages per-hostel encrypted integration secrets & non-secret metadata.
 * - Uses AES-256-GCM envelope encryption scoped to `HOSTEL:<hostelId>:<provider>:<keyVersion>`.
 * - Fails closed when encryption KEK is absent.
 * - Never returns plaintext secrets to frontend callers or audit logs.
 */
export class HostelIntegrationService {
  constructor(
    private readonly hostelRepo: HostelRegistryRepository,
    private readonly integrationRepo: HostelIntegrationRepository,
    private readonly secretProvider: SecretProvider,
    private readonly env: Pick<
      WorkerEnv,
      'SECRET_MASTER_KEK_B64' | 'SECRET_KEY_VERSION'
    >,
    private readonly externalClient: ExternalIntegrationClient = defaultExternalIntegrationClient
  ) {}

  private requireEncryptionConfig(): {
    masterKeyB64: string;
    keyVersion: string;
  } {
    if (!this.secretProvider.isConfigured()) {
      throw new SecretUnavailableError(
        'Envelope secret encryption is not configured (verify SECRET_MASTER_KEK_B64).'
      );
    }
    const masterKeyB64 = this.env.SECRET_MASTER_KEK_B64?.trim();
    const keyVersion = this.env.SECRET_KEY_VERSION?.trim() || 'v1';
    if (!masterKeyB64) {
      throw new SecretUnavailableError(
        'Master encryption key (SECRET_MASTER_KEK_B64) is missing.'
      );
    }
    return { masterKeyB64, keyVersion };
  }

  private async decryptPayload<T>(
    hostelId: string,
    aadKind: HostelSecretKind | 'WHATSAPP_BUSINESS',
    record: HostelIntegrationRecord
  ): Promise<T> {
    if (!record.encryptedEnvelope || !record.keyVersion) {
      throw new SecretUnavailableError(
        `Encrypted secret envelope missing for ${record.provider}.`
      );
    }
    const aad = buildEnvelopeAad(
      'HOSTEL',
      hostelId,
      aadKind,
      record.keyVersion
    );
    const json = await decryptSecretEnvelope({
      envelope: record.encryptedEnvelope,
      masterKeyB64: this.env.SECRET_MASTER_KEK_B64,
      expectedAad: aad,
    });
    return JSON.parse(json) as T;
  }

  private async encryptPayload(
    hostelId: string,
    aadKind: HostelSecretKind | 'WHATSAPP_BUSINESS',
    payload: unknown
  ): Promise<{ encryptedEnvelope: string; keyVersion: string }> {
    const { masterKeyB64, keyVersion } = this.requireEncryptionConfig();
    const aad = buildEnvelopeAad('HOSTEL', hostelId, aadKind, keyVersion);
    const encryptedEnvelope = await encryptSecretEnvelope({
      plaintextJson: JSON.stringify(payload),
      masterKeyB64,
      keyVersion,
      aad,
    });
    return { encryptedEnvelope, keyVersion };
  }

  async getHostelIntegrations(
    hostelId: string
  ): Promise<HostelIntegrationsOverview> {
    const hostel = await this.hostelRepo.findHostelById(hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const records = await this.integrationRepo.listByHostelId(hostelId);
    const byProvider = new Map(records.map((r) => [r.provider, r]));
    const r2Rec = byProvider.get('CLOUDFLARE_R2');
    const r2Meta = r2Rec?.publicMetadata ?? {};

    return {
      hostelId: hostel.hostelId,
      secretEncryptionConfigured: this.secretProvider.isConfigured(),
      resend: summarizeResend(byProvider.get('RESEND')),
      razorpay: summarizeRazorpay(byProvider.get('RAZORPAY_STUDENT_FEES')),
      whatsapp: summarizeWhatsApp(byProvider.get('WHATSAPP_BUSINESS')),
      cloudflareR2: {
        sharedBucketArchitecture: true,
        storagePrefix: hostel.r2StoragePrefix,
        quotaBytes: hostel.r2QuotaBytes,
        usedBytes: hostel.r2UsedBytes,
        enabledCategories: Array.isArray(r2Meta.enabledCategories)
          ? (r2Meta.enabledCategories as string[])
          : [...DEFAULT_R2_CATEGORIES],
      },
    };
  }

  async saveResendIntegration(input: {
    actorUserId: string;
    hostelId: string;
    apiKey?: string;
    senderEmail: string;
    senderName: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<ResendIntegrationSummary> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const senderEmail = input.senderEmail.trim().toLowerCase();
    const senderName = input.senderName.trim();
    const rawApiKey = input.apiKey?.trim();

    if (!senderEmail || senderEmail.length > 320 || !EMAIL_REGEX.test(senderEmail)) {
      throw new AppError(
        'INVALID_INPUT',
        'Resend sender email must be a valid email address.',
        400
      );
    }
    if (senderName.length < 2 || senderName.length > 120) {
      throw new AppError(
        'INVALID_INPUT',
        'Resend sender name must be between 2 and 120 characters.',
        400
      );
    }

    const existing = await this.integrationRepo.findByHostelAndProvider(
      hostel.hostelId,
      'RESEND'
    );

    if (!rawApiKey && !existing?.encryptedEnvelope) {
      throw new AppError(
        'INVALID_INPUT',
        'Resend API key is required for initial configuration.',
        400
      );
    }

    let encryptedEnvelope = existing?.encryptedEnvelope ?? null;
    let keyVersion = existing?.keyVersion ?? null;
    let maskedApiKey =
      typeof existing?.publicMetadata?.maskedApiKey === 'string'
        ? existing.publicMetadata.maskedApiKey
        : null;

    if (rawApiKey) {
      if (/\s/.test(rawApiKey) || rawApiKey.length < 12) {
        throw new AppError(
          'INVALID_INPUT',
          'Resend API key format is invalid.',
          400
        );
      }
      const enc = await this.encryptPayload(hostel.hostelId, 'RESEND', {
        apiKey: rawApiKey,
      } satisfies ResendEncryptedPayload);
      encryptedEnvelope = enc.encryptedEnvelope;
      keyVersion = enc.keyVersion;
      maskedApiKey = maskSecretValue(rawApiKey, 3);
    }

    const now = new Date();
    const saved = await this.integrationRepo.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      hostelId: hostel.hostelId,
      provider: 'RESEND',
      secretReference: `hostel/${hostel.hostelSlug}/resend`,
      encryptedEnvelope,
      keyVersion,
      publicMetadata: {
        senderEmail,
        senderName,
        maskedApiKey,
        lastTestedAt: null,
        lastTestStatus: null,
        lastTestMessage: null,
      },
      status: 'PENDING',
      now,
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: 'HOSTEL_RESEND_CONFIG_SAVED',
      targetEntity: 'integration_configurations',
      targetEntityId: saved.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        senderEmail,
        senderName,
        rotatedApiKey: Boolean(rawApiKey),
      },
    });

    return summarizeResend(saved);
  }

  async testResendIntegration(input: {
    actorUserId: string;
    hostelId: string;
    recipientEmail: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    ok: boolean;
    message: string;
    resend: ResendIntegrationSummary;
  }> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const recipientEmail = input.recipientEmail.trim().toLowerCase();
    if (!recipientEmail || !EMAIL_REGEX.test(recipientEmail)) {
      throw new AppError(
        'INVALID_INPUT',
        'A valid recipient email address is required to test Resend.',
        400
      );
    }

    const existing = await this.integrationRepo.findByHostelAndProvider(
      hostel.hostelId,
      'RESEND'
    );
    if (!existing || !existing.encryptedEnvelope) {
      throw new AppError(
        'INTEGRATION_NOT_CONFIGURED',
        'Resend is not configured for this hostel yet.',
        409
      );
    }

    const payload = await this.decryptPayload<ResendEncryptedPayload>(
      hostel.hostelId,
      'RESEND',
      existing
    );
    const meta = existing.publicMetadata ?? {};
    const senderEmail =
      typeof meta.senderEmail === 'string' ? meta.senderEmail : '';
    const senderName =
      typeof meta.senderName === 'string' ? meta.senderName : hostel.hostelName;

    const result = await this.externalClient.sendResendTestEmail({
      apiKey: payload.apiKey,
      from: `${senderName} <${senderEmail}>`,
      to: recipientEmail,
      hostelName: hostel.hostelName,
    });

    const now = new Date();
    const saved = await this.integrationRepo.upsert({
      id: existing.id,
      hostelId: hostel.hostelId,
      provider: 'RESEND',
      secretReference: existing.secretReference,
      encryptedEnvelope: existing.encryptedEnvelope,
      keyVersion: existing.keyVersion,
      publicMetadata: {
        ...meta,
        lastTestedAt: now.toISOString(),
        lastTestStatus: result.ok ? 'VERIFIED' : 'FAILED',
        lastTestMessage: result.message,
      },
      status: result.ok ? 'ACTIVE' : 'PENDING',
      now,
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: result.ok
        ? 'HOSTEL_RESEND_TEST_SUCCEEDED'
        : 'HOSTEL_RESEND_TEST_FAILED',
      targetEntity: 'integration_configurations',
      targetEntityId: saved.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        recipientEmail,
        statusCode: result.statusCode,
        ok: result.ok,
      },
    });

    return {
      ok: result.ok,
      message: result.message,
      resend: summarizeResend(saved),
    };
  }

  async saveRazorpayIntegration(input: {
    actorUserId: string;
    hostelId: string;
    mode: 'TEST' | 'LIVE';
    keyId?: string;
    keySecret?: string;
    webhookSecret?: string;
    activeMode?: 'TEST' | 'LIVE';
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<RazorpayIntegrationSummary> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const keyId = input.keyId?.trim() ?? '';
    const keySecret = input.keySecret?.trim() ?? '';
    const webhookSecret = input.webhookSecret?.trim() ?? '';

    if (input.mode === 'TEST' && keyId && !keyId.startsWith('rzp_test_')) {
      throw new AppError(
        'INVALID_INPUT',
        'Razorpay Test Mode Key ID must begin with "rzp_test_".',
        400
      );
    }
    if (input.mode === 'LIVE' && keyId && !keyId.startsWith('rzp_live_')) {
      throw new AppError(
        'INVALID_INPUT',
        'Razorpay Live Mode Key ID must begin with "rzp_live_".',
        400
      );
    }

    const existing = await this.integrationRepo.findByHostelAndProvider(
      hostel.hostelId,
      'RAZORPAY_STUDENT_FEES'
    );

    const existingSecrets: RazorpayEnvelopePayload =
      existing && existing.encryptedEnvelope
        ? await this.decryptPayload<RazorpayEnvelopePayload>(
            hostel.hostelId,
            'RAZORPAY_STUDENT_FEES',
            existing
          )
        : {};

    const currentModeSecrets =
      input.mode === 'TEST' ? existingSecrets.test : existingSecrets.live;

    if (!currentModeSecrets && (!keyId || !keySecret)) {
      throw new AppError(
        'INVALID_INPUT',
        `Both Razorpay Key ID and Key Secret are required when configuring ${input.mode} mode.`,
        400
      );
    }

    const nextModeSecrets: RazorpayModeCredentials = {
      keyId: keyId || currentModeSecrets!.keyId,
      keySecret: keySecret || currentModeSecrets!.keySecret,
      webhookSecret:
        webhookSecret || currentModeSecrets?.webhookSecret || '',
    };

    const nextEnvelopePayload: RazorpayEnvelopePayload = {
      ...existingSecrets,
      ...(input.mode === 'TEST'
        ? { test: nextModeSecrets }
        : { live: nextModeSecrets }),
    };

    const enc = await this.encryptPayload(
      hostel.hostelId,
      'RAZORPAY_STUDENT_FEES',
      nextEnvelopePayload
    );

    const prevMeta = existing?.publicMetadata ?? {};
    // Rule: never activate live payments automatically when saving live or test credentials.
    const nextActiveMode: 'TEST' | 'LIVE' =
      input.activeMode === 'TEST'
        ? 'TEST'
        : prevMeta.activeMode === 'LIVE' && prevMeta.liveEnabled === true
          ? 'LIVE'
          : 'TEST';

    const now = new Date();
    const saved = await this.integrationRepo.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      hostelId: hostel.hostelId,
      provider: 'RAZORPAY_STUDENT_FEES',
      secretReference: `hostel/${hostel.hostelSlug}/razorpay-student-fees`,
      encryptedEnvelope: enc.encryptedEnvelope,
      keyVersion: enc.keyVersion,
      publicMetadata: {
        activeMode: nextActiveMode,
        liveEnabled: Boolean(prevMeta.liveEnabled) && nextActiveMode === 'LIVE',
        testConfigured: Boolean(nextEnvelopePayload.test),
        testKeyIdMasked: nextEnvelopePayload.test
          ? maskSecretValue(nextEnvelopePayload.test.keyId, 9)
          : null,
        hasTestWebhookSecret: Boolean(nextEnvelopePayload.test?.webhookSecret),
        liveConfigured: Boolean(nextEnvelopePayload.live),
        liveKeyIdMasked: nextEnvelopePayload.live
          ? maskSecretValue(nextEnvelopePayload.live.keyId, 9)
          : null,
        hasLiveWebhookSecret: Boolean(nextEnvelopePayload.live?.webhookSecret),
        lastVerifiedAt: null,
        lastVerificationStatus: null,
        lastVerificationMessage: null,
      },
      status: nextEnvelopePayload.test || nextEnvelopePayload.live ? 'PENDING' : 'DISABLED',
      now,
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: 'HOSTEL_RAZORPAY_CONFIG_SAVED',
      targetEntity: 'integration_configurations',
      targetEntityId: saved.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        modeConfigured: input.mode,
        activeMode: nextActiveMode,
        liveEnabled: false,
      },
    });

    return summarizeRazorpay(saved);
  }

  async verifyRazorpayIntegration(input: {
    actorUserId: string;
    hostelId: string;
    mode: 'TEST' | 'LIVE';
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    ok: boolean;
    message: string;
    razorpay: RazorpayIntegrationSummary;
  }> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const existing = await this.integrationRepo.findByHostelAndProvider(
      hostel.hostelId,
      'RAZORPAY_STUDENT_FEES'
    );
    if (!existing || !existing.encryptedEnvelope) {
      throw new AppError(
        'INTEGRATION_NOT_CONFIGURED',
        'Razorpay is not configured for this hostel.',
        409
      );
    }

    const payload = await this.decryptPayload<RazorpayEnvelopePayload>(
      hostel.hostelId,
      'RAZORPAY_STUDENT_FEES',
      existing
    );
    const modeCreds = input.mode === 'LIVE' ? payload.live : payload.test;
    if (!modeCreds) {
      throw new AppError(
        'INTEGRATION_NOT_CONFIGURED',
        `Razorpay ${input.mode} credentials are not configured yet.`,
        409
      );
    }

    const result = await this.externalClient.verifyRazorpayCredentials({
      keyId: modeCreds.keyId,
      keySecret: modeCreds.keySecret,
    });

    const now = new Date();
    const prevMeta = existing.publicMetadata ?? {};
    const saved = await this.integrationRepo.upsert({
      id: existing.id,
      hostelId: hostel.hostelId,
      provider: 'RAZORPAY_STUDENT_FEES',
      secretReference: existing.secretReference,
      encryptedEnvelope: existing.encryptedEnvelope,
      keyVersion: existing.keyVersion,
      publicMetadata: {
        ...prevMeta,
        lastVerifiedAt: now.toISOString(),
        lastVerificationStatus: result.ok ? 'VERIFIED' : 'FAILED',
        lastVerificationMessage: result.message,
      },
      status: result.ok ? 'ACTIVE' : 'PENDING',
      now,
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: result.ok
        ? 'HOSTEL_RAZORPAY_VERIFIED'
        : 'HOSTEL_RAZORPAY_VERIFICATION_FAILED',
      targetEntity: 'integration_configurations',
      targetEntityId: saved.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        mode: input.mode,
        statusCode: result.statusCode,
        ok: result.ok,
      },
    });

    return {
      ok: result.ok,
      message: result.message,
      razorpay: summarizeRazorpay(saved),
    };
  }

  async saveWhatsAppIntegration(input: {
    actorUserId: string;
    hostelId: string;
    phoneNumberId?: string | null;
    businessAccountId?: string | null;
    accessToken?: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<WhatsAppIntegrationSummary> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const phoneNumberId = input.phoneNumberId?.trim() || null;
    const businessAccountId = input.businessAccountId?.trim() || null;
    const accessToken = input.accessToken?.trim();

    if (!phoneNumberId && !businessAccountId && !accessToken) {
      throw new AppError(
        'INVALID_INPUT',
        'Provide a Phone Number ID, Business Account ID, or Access Token.',
        400
      );
    }

    const existing = await this.integrationRepo.findByHostelAndProvider(
      hostel.hostelId,
      'WHATSAPP_BUSINESS'
    );

    let encryptedEnvelope = existing?.encryptedEnvelope ?? null;
    let keyVersion = existing?.keyVersion ?? null;
    let maskedAccessToken =
      typeof existing?.publicMetadata?.maskedAccessToken === 'string'
        ? existing.publicMetadata.maskedAccessToken
        : null;

    if (accessToken) {
      if (/\s/.test(accessToken) || accessToken.length < 10) {
        throw new AppError(
          'INVALID_INPUT',
          'WhatsApp access token format is invalid.',
          400
        );
      }
      const enc = await this.encryptPayload(
        hostel.hostelId,
        'WHATSAPP_BUSINESS',
        { accessToken } satisfies WhatsAppEncryptedPayload
      );
      encryptedEnvelope = enc.encryptedEnvelope;
      keyVersion = enc.keyVersion;
      maskedAccessToken = maskSecretValue(accessToken, 4);
    }

    const now = new Date();
    const saved = await this.integrationRepo.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      hostelId: hostel.hostelId,
      provider: 'WHATSAPP_BUSINESS',
      secretReference: `hostel/${hostel.hostelSlug}/whatsapp-business`,
      encryptedEnvelope,
      keyVersion,
      publicMetadata: {
        phoneNumberId,
        businessAccountId,
        maskedAccessToken,
        futureModule: true,
        operational: false,
      },
      // Future module stays PENDING; never marked operational without verification.
      status: 'PENDING',
      now,
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: 'HOSTEL_WHATSAPP_CONFIG_SAVED',
      targetEntity: 'integration_configurations',
      targetEntityId: saved.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        futureModule: true,
        hasPhoneNumberId: Boolean(phoneNumberId),
        hasBusinessAccountId: Boolean(businessAccountId),
        updatedToken: Boolean(accessToken),
      },
    });

    return summarizeWhatsApp(saved);
  }

  async updateCloudflareR2Policy(input: {
    actorUserId: string;
    hostelId: string;
    quotaMb: number;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<CloudflareR2IntegrationSummary> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    if (!Number.isFinite(input.quotaMb) || input.quotaMb < 100 || input.quotaMb > 102400) {
      throw new AppError(
        'INVALID_INPUT',
        'R2 storage quota must be between 100 MB and 102,400 MB (100 GB).',
        400
      );
    }

    const nextQuotaBytes = Math.round(input.quotaMb) * 1024 * 1024;
    if (nextQuotaBytes < hostel.r2UsedBytes) {
      throw new AppError(
        'INVALID_INPUT',
        'Storage quota cannot be lower than current used storage.',
        400
      );
    }

    const now = new Date();
    await this.hostelRepo.updateHostel({
      hostelId: hostel.hostelId,
      r2QuotaBytes: nextQuotaBytes,
      now,
    });

    const saved = await this.integrationRepo.upsert({
      id: crypto.randomUUID(),
      hostelId: hostel.hostelId,
      provider: 'CLOUDFLARE_R2',
      secretReference: `hostel/${hostel.hostelSlug}/r2-policy`,
      encryptedEnvelope: null,
      keyVersion: null,
      publicMetadata: {
        sharedBucketArchitecture: true,
        storagePrefix: hostel.r2StoragePrefix,
        enabledCategories: [...DEFAULT_R2_CATEGORIES],
      },
      status: 'ACTIVE',
      now,
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: 'HOSTEL_R2_POLICY_UPDATED',
      targetEntity: 'integration_configurations',
      targetEntityId: saved.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        storagePrefix: hostel.r2StoragePrefix,
        quotaBytes: nextQuotaBytes,
      },
    });

    return {
      sharedBucketArchitecture: true,
      storagePrefix: hostel.r2StoragePrefix,
      quotaBytes: nextQuotaBytes,
      usedBytes: hostel.r2UsedBytes,
      enabledCategories: [...DEFAULT_R2_CATEGORIES],
    };
  }

  async removeIntegration(input: {
    actorUserId: string;
    hostelId: string;
    provider: SupportedHostelIntegrationProvider;
    razorpayMode?: 'TEST' | 'LIVE';
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{ removed: boolean }> {
    const hostel = await this.hostelRepo.findHostelById(input.hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    if (
      input.provider === 'RAZORPAY_STUDENT_FEES' &&
      input.razorpayMode
    ) {
      const existing = await this.integrationRepo.findByHostelAndProvider(
        hostel.hostelId,
        'RAZORPAY_STUDENT_FEES'
      );
      if (!existing || !existing.encryptedEnvelope) {
        return { removed: false };
      }
      const payload = await this.decryptPayload<RazorpayEnvelopePayload>(
        hostel.hostelId,
        'RAZORPAY_STUDENT_FEES',
        existing
      );
      const nextPayload: RazorpayEnvelopePayload = {
        ...(input.razorpayMode === 'TEST' ? {} : payload.test ? { test: payload.test } : {}),
        ...(input.razorpayMode === 'LIVE' ? {} : payload.live ? { live: payload.live } : {}),
      };

      if (!nextPayload.test && !nextPayload.live) {
        await this.integrationRepo.deleteByHostelAndProvider(
          hostel.hostelId,
          'RAZORPAY_STUDENT_FEES'
        );
      } else {
        const enc = await this.encryptPayload(
          hostel.hostelId,
          'RAZORPAY_STUDENT_FEES',
          nextPayload
        );
        await this.integrationRepo.upsert({
          id: existing.id,
          hostelId: hostel.hostelId,
          provider: 'RAZORPAY_STUDENT_FEES',
          secretReference: existing.secretReference,
          encryptedEnvelope: enc.encryptedEnvelope,
          keyVersion: enc.keyVersion,
          publicMetadata: {
            activeMode: 'TEST',
            liveEnabled: false,
            testConfigured: Boolean(nextPayload.test),
            testKeyIdMasked: nextPayload.test
              ? maskSecretValue(nextPayload.test.keyId, 9)
              : null,
            hasTestWebhookSecret: Boolean(nextPayload.test?.webhookSecret),
            liveConfigured: Boolean(nextPayload.live),
            liveKeyIdMasked: nextPayload.live
              ? maskSecretValue(nextPayload.live.keyId, 9)
              : null,
            hasLiveWebhookSecret: Boolean(nextPayload.live?.webhookSecret),
            lastVerifiedAt: null,
            lastVerificationStatus: null,
            lastVerificationMessage: null,
          },
          status: 'PENDING',
          now: new Date(),
        });
      }

      await this.hostelRepo.recordAuditEvent({
        actorPlatformUserId: input.actorUserId,
        hostelId: hostel.hostelId,
        action: 'HOSTEL_RAZORPAY_MODE_REMOVED',
        targetEntity: 'integration_configurations',
        targetEntityId: existing.id,
        requestId: input.requestId ?? null,
        sourceIp: input.sourceIp ?? null,
        metadata: { removedMode: input.razorpayMode },
      });

      return { removed: true };
    }

    const removed = await this.integrationRepo.deleteByHostelAndProvider(
      hostel.hostelId,
      input.provider
    );
    if (removed) {
      await this.hostelRepo.recordAuditEvent({
        actorPlatformUserId: input.actorUserId,
        hostelId: hostel.hostelId,
        action: 'HOSTEL_INTEGRATION_REMOVED',
        targetEntity: 'integration_configurations',
        targetEntityId: input.provider,
        requestId: input.requestId ?? null,
        sourceIp: input.sourceIp ?? null,
        metadata: { provider: input.provider },
      });
    }

    return { removed };
  }
}
