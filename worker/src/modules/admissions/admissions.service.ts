import type { HostelBillingService } from '@worker/modules/billing/billing.service';
import type {
  HostelBillingStore,
  RoomRecord,
  BedRecord,
  BuildingRecord,
  FeePlanRecord,
  FeeOverrideRecord,
  InvoiceRecord,
} from '@worker/modules/billing/billing.repository';
import {
  calculateProRata,
  computeRecurringMonthlyPaymentDate,
  daysBetweenInclusive,
  parseIsoDateToEpochDay,
  resolveBillingPeriodBounds,
} from '@worker/modules/billing/proration';
import type { BillingCycle } from '@worker/modules/billing/types';
import {
  runWithTenantCapacityLock,
  type TenantEntitlementEnforcer,
} from '@worker/modules/subscriptions/subscription.service';
import { hashPassword } from '@worker/security/password';
import type { LoginRateLimiter } from '@worker/security/rate-limiter';
import { sanitizeSensitiveText } from '@worker/security/error-sanitizer';
import { AppError } from '@worker/types/errors';
import type {
  AdmissionQrTokenRecord,
  AdmissionsStore,
  ApplicationAdvancePaymentRecord,
  ApplicationDocKind,
  BedReservationRecord,
  StudentApplicationRecord,
  StudentInvitationRecord,
} from './admissions.repository';
import {
  decodeBase64ToUint8,
  encodeUint8ToBase64,
  generateSecureOpaqueToken,
  hashOpaqueToken,
  maskIdentityDocumentNumber,
  MAX_ADMISSION_DOC_BYTES,
  validateUploadedDocumentSignature,
} from './security';

const ALLOWED_CORRECTION_FIELDS = new Set([
  'fullName',
  'dateOfBirth',
  'gender',
  'mobile',
  'email',
  'residentialAddress',
  'identityDocType',
  'identityDocNumber',
]);

export interface AdmissionMailerAdapter {
  sendMail(input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    category: 'CORRECTION' | 'INVITATION' | 'CONFIRMATION';
  }): Promise<{ ok: boolean; errorSafe?: string }>;
}

export interface AdmissionDocumentStorageAdapter {
  putObject(
    key: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<'R2' | 'TENANT_DB_PRIVATE'>;
  getObject(key: string): Promise<Uint8Array | null>;
}

const DEFAULT_MAILER: AdmissionMailerAdapter = {
  async sendMail() {
    return { ok: true };
  },
};

function createApplicationRef(now: Date): string {
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const rnd = Math.floor(100000 + Math.random() * 900000);
  return `APP-${ym}-${rnd}`;
}

function generateTemporaryPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  const chars = [
    upper[bytes[0]! % upper.length]!,
    lower[bytes[1]! % lower.length]!,
    digits[bytes[2]! % digits.length]!,
    symbols[bytes[3]! % symbols.length]!,
  ];
  for (let i = 4; i < length; i += 1) {
    chars.push(all[bytes[i]! % all.length]!);
  }
  return chars.join('');
}

export type AdvancePaymentStatus =
  | 'NOT_REQUESTED'
  | 'PAYMENT_PENDING'
  | 'PARTIALLY_RECEIVED'
  | 'FULLY_RECEIVED';

export interface ApplicationAdvanceSummary {
  readonly requestedAdvancePaise: number;
  readonly receivedAdvancePaise: number;
  readonly outstandingAdvancePaise: number;
  readonly advanceStatus: AdvancePaymentStatus;
  readonly currency: string;
  readonly payments: ApplicationAdvancePaymentRecord[];
}

export function computeAdvanceSummary(
  requestedAdvancePaise: number,
  payments: ApplicationAdvancePaymentRecord[],
  currency = 'INR'
): ApplicationAdvanceSummary {
  const safeRequested = Math.max(0, Math.round(requestedAdvancePaise));
  const receivedAdvancePaise = payments.reduce(
    (sum, p) => sum + p.amountPaise,
    0
  );
  const outstandingAdvancePaise = Math.max(
    0,
    safeRequested - receivedAdvancePaise
  );
  let advanceStatus: AdvancePaymentStatus = 'NOT_REQUESTED';
  if (safeRequested <= 0 && receivedAdvancePaise === 0) {
    advanceStatus = 'NOT_REQUESTED';
  } else if (receivedAdvancePaise <= 0) {
    advanceStatus = 'PAYMENT_PENDING';
  } else if (receivedAdvancePaise < safeRequested) {
    advanceStatus = 'PARTIALLY_RECEIVED';
  } else {
    advanceStatus = 'FULLY_RECEIVED';
  }
  return {
    requestedAdvancePaise: safeRequested,
    receivedAdvancePaise,
    outstandingAdvancePaise,
    advanceStatus,
    currency,
    payments,
  };
}

export function generateUniqueStudentUsernameFromMobile(
  mobile: string | null | undefined,
  existingStudentCodes: Iterable<string>
): string {
  const existing = new Set<string>();
  for (const code of existingStudentCodes) {
    const trimmed = code.trim();
    if (trimmed) {
      existing.add(trimmed.toUpperCase());
    }
  }
  const digits = (mobile ?? '').replace(/\D/g, '');
  if (digits.length < 6) {
    throw new AppError(
      'INVALID_MOBILE_NUMBER',
      'Registered mobile number must contain at least 6 digits to generate a student username.',
      400
    );
  }
  const baseCode = `STC-${digits.slice(-6)}`;

  if (!existing.has(baseCode.toUpperCase())) {
    return baseCode;
  }

  let suffix = 2;
  while (suffix < 100_000) {
    const candidate = `${baseCode}-${suffix}`;
    if (!existing.has(candidate.toUpperCase())) {
      return candidate;
    }
    suffix += 1;
  }
  return `${baseCode}-${Date.now()}`;
}

export class HostelAdmissionsService {
  constructor(
    private readonly store: AdmissionsStore,
    private readonly billingStore: HostelBillingStore,
    private readonly billingService: HostelBillingService,
    private readonly options: {
      readonly tenantId: string;
      readonly tenantSlug: string;
      readonly r2StoragePrefix: string;
      readonly entitlements?: TenantEntitlementEnforcer;
      readonly mailer?: AdmissionMailerAdapter;
      readonly storage?: AdmissionDocumentStorageAdapter;
      readonly rateLimiter?: LoginRateLimiter;
      readonly defaultCorrectionExpiryHours?: number;
      readonly defaultInvitationExpiryHours?: number;
      readonly defaultReservationExpiryHours?: number;
    }
  ) {}

  private get mailer(): AdmissionMailerAdapter {
    return this.options.mailer ?? DEFAULT_MAILER;
  }

  private get correctionExpiryHours(): number {
    return this.options.defaultCorrectionExpiryHours ?? 48;
  }

  private get invitationExpiryHours(): number {
    return this.options.defaultInvitationExpiryHours ?? 48;
  }

  private get reservationExpiryHours(): number {
    return this.options.defaultReservationExpiryHours ?? 24;
  }

  // --- PART 2: QR Code Management ---

  async listQrManagementOverview(actorUserId: string) {
    let permanent = await this.store.findActivePermanentQr();
    const all = await this.store.listQrTokens();
    if (!permanent) {
      const existingPermanent = all.find((q) => q.tokenType === 'PERMANENT');
      if (!existingPermanent) {
        permanent = await this.createPermanentQrInternal(actorUserId);
      } else {
        permanent = existingPermanent;
      }
    }
    const updatedAll = await this.store.listQrTokens();
    return {
      permanentQr: updatedAll.find((q) => q.tokenType === 'PERMANENT' && q.status === 'ACTIVE') ??
        updatedAll.find((q) => q.tokenType === 'PERMANENT') ??
        permanent,
      permanentHistory: updatedAll.filter((q) => q.tokenType === 'PERMANENT'),
      campaigns: updatedAll.filter((q) => q.tokenType === 'CAMPAIGN'),
    };
  }

  private async createPermanentQrInternal(
    actorUserId: string
  ): Promise<AdmissionQrTokenRecord> {
    const rawToken = generateSecureOpaqueToken('qrp_');
    const tokenHash = await hashOpaqueToken(rawToken);
    return this.store.createQrToken({
      tokenType: 'PERMANENT',
      publicToken: rawToken,
      tokenHash,
      campaignName: 'Permanent Hostel Registration QR',
      description: 'Always-on registration QR poster for walk-ins and prospects.',
      startsAt: null,
      expiresAt: null,
      internalNotes: null,
      createdByUserId: actorUserId,
      now: new Date(),
    });
  }

  async updateQrStatus(input: {
    qrId: string;
    status: 'ACTIVE' | 'PAUSED' | 'REVOKED';
    actorUserId: string;
  }): Promise<AdmissionQrTokenRecord> {
    const existing = await this.store.findQrById(input.qrId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'QR registration record not found.', 404);
    }
    if (existing.tokenType === 'PERMANENT' && input.status !== 'ACTIVE') {
      throw new AppError(
        'PERMANENT_QR_LIFETIME_ACTIVE',
        'Permanent Hostel Registration QR is lifetime-active and cannot be paused or revoked directly. Use Rotate Permanent QR to replace it.',
        400
      );
    }
    if (existing.status === 'REVOKED' && input.status === 'ACTIVE') {
      throw new AppError(
        'QR_REVOKED',
        'A revoked QR token cannot be reactivated; generate a new QR instead.',
        409
      );
    }
    if (
      input.status === 'ACTIVE' &&
      existing.tokenType === 'PERMANENT'
    ) {
      const activePerm = await this.store.findActivePermanentQr();
      if (activePerm && activePerm.id !== existing.id) {
        throw new AppError(
          'ACTIVE_PERMANENT_QR_EXISTS',
          'Only one active permanent registration QR can exist per hostel.',
          409
        );
      }
    }
    return this.store.updateQrToken(existing.id, {
      status: input.status,
      updatedAt: new Date(),
    });
  }

  async rotatePermanentQr(actorUserId: string): Promise<AdmissionQrTokenRecord> {
    const active = await this.store.findActivePermanentQr();
    const now = new Date();
    if (active) {
      await this.store.updateQrToken(active.id, {
        status: 'REVOKED',
        updatedAt: now,
      });
    }
    return this.createPermanentQrInternal(actorUserId);
  }

  async rotateCampaignQr(
    qrId: string,
    _actorUserId: string
  ): Promise<AdmissionQrTokenRecord> {
    const existing = await this.store.findQrById(qrId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Campaign QR record not found.', 404);
    }
    if (existing.tokenType !== 'CAMPAIGN') {
      throw new AppError(
        'INVALID_TOKEN_TYPE',
        'Permanent Hostel Registration QR must use permanent QR rotation.',
        400
      );
    }
    if (existing.status === 'REVOKED') {
      throw new AppError(
        'QR_REVOKED',
        'A revoked campaign QR cannot be rotated.',
        409
      );
    }
    const rawToken = generateSecureOpaqueToken('qrc_');
    const tokenHash = await hashOpaqueToken(rawToken);
    return this.store.updateQrToken(existing.id, {
      publicToken: rawToken,
      tokenHash,
      updatedAt: new Date(),
    });
  }

  async deleteCampaignQr(
    qrId: string,
    _actorUserId: string
  ): Promise<{ deleted: true; id: string; campaignName: string }> {
    const existing = await this.store.findQrById(qrId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Campaign QR record not found.', 404);
    }
    if (existing.tokenType === 'PERMANENT') {
      throw new AppError(
        'PERMANENT_QR_PROTECTED',
        'Permanent Hostel Registration QR cannot be deleted.',
        400
      );
    }
    if (!this.store.deleteQrTokenById) {
      throw new AppError(
        'UNSUPPORTED_OPERATION',
        'Campaign deletion is not supported by the current repository.',
        500
      );
    }
    const deleted = await this.store.deleteQrTokenById(existing.id);
    if (!deleted) {
      throw new AppError('NOT_FOUND', 'Campaign QR record not found.', 404);
    }
    return {
      deleted: true,
      id: existing.id,
      campaignName: existing.campaignName,
    };
  }

  async createCampaignQr(input: {
    actorUserId: string;
    campaignName: string;
    description?: string | null;
    startsAt?: string | null;
    expiresAt: string;
    internalNotes?: string | null;
  }): Promise<AdmissionQrTokenRecord> {
    const name = input.campaignName.trim();
    if (name.length < 3 || name.length > 140) {
      throw new AppError(
        'INVALID_INPUT',
        'Campaign name must be between 3 and 140 characters.',
        400
      );
    }
    const now = new Date();
    const startsAt = input.startsAt ? new Date(input.startsAt) : now;
    const expiresAt = new Date(input.expiresAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(expiresAt.getTime())) {
      throw new AppError('INVALID_INPUT', 'Invalid campaign start or expiry date.', 400);
    }
    if (expiresAt <= startsAt) {
      throw new AppError(
        'INVALID_INPUT',
        'Campaign expiry date must be after start date.',
        400
      );
    }

    const rawToken = generateSecureOpaqueToken('qrc_');
    const tokenHash = await hashOpaqueToken(rawToken);
    return this.store.createQrToken({
      tokenType: 'CAMPAIGN',
      publicToken: rawToken,
      tokenHash,
      campaignName: name,
      description: input.description?.trim() || null,
      startsAt,
      expiresAt,
      internalNotes: input.internalNotes?.trim() || null,
      createdByUserId: input.actorUserId,
      now,
    });
  }

  // --- PART 3: Public Registration Validation & Submission ---

  async resolvePublicQrRegistration(rawToken: string) {
    const qr = await this.validatePublicQrOrThrow(rawToken);
    const settings = await this.store.getHostelSettings();
    return {
      hostelName: settings?.hostelName ?? 'Hostel Admission Portal',
      tagline: settings?.tagline ?? null,
      tokenType: qr.tokenType,
      campaignName: qr.campaignName,
      description: qr.description,
      maxDocumentBytes: MAX_ADMISSION_DOC_BYTES,
      acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      identityDocOptions: [
        { value: 'PASSPORT', label: 'Passport' },
        { value: 'DRIVING_LICENSE', label: 'Driving License' },
        { value: 'VOTER_ID', label: 'Voter ID' },
        { value: 'STUDENT_ID', label: 'College / University ID' },
        { value: 'MASKED_AADHAAR', label: 'Masked Aadhaar (Last 4 Digits Only)' },
      ],
    };
  }

  private async validatePublicQrOrThrow(
    rawToken: string
  ): Promise<AdmissionQrTokenRecord> {
    const clean = rawToken.trim();
    if (!clean || clean.length < 12) {
      throw new AppError('INVALID_QR_TOKEN', 'Registration link is invalid.', 404);
    }
    const tokenHash = await hashOpaqueToken(clean);
    const qr = await this.store.findQrByTokenHash(tokenHash);
    if (!qr) {
      throw new AppError('INVALID_QR_TOKEN', 'Registration QR code not found.', 404);
    }
    if (qr.status === 'PAUSED') {
      throw new AppError(
        'QR_PAUSED',
        'Admissions via this registration link are temporarily paused by the hostel.',
        403
      );
    }
    if (qr.status === 'REVOKED') {
      throw new AppError(
        'QR_REVOKED',
        'This registration link has been revoked and is no longer accepting applications.',
        403
      );
    }
    const now = new Date();
    if (qr.startsAt && now < qr.startsAt) {
      throw new AppError(
        'CAMPAIGN_NOT_STARTED',
        'This admission campaign has not opened yet.',
        403
      );
    }
    if (qr.expiresAt && now > qr.expiresAt) {
      throw new AppError(
        'CAMPAIGN_EXPIRED',
        'This admission campaign has expired and is no longer accepting applications.',
        403
      );
    }
    return qr;
  }

  async submitPublicApplication(input: {
    rawToken: string;
    clientIp: string | null;
    idempotencyKey?: string | null;
    fullName: string;
    dateOfBirth: string;
    gender: string;
    mobile: string;
    email: string;
    residentialAddress: string;
    identityDocType: string;
    identityDocNumber: string;
    confirmAccurate: boolean;
    documents: Array<{
      docKind: ApplicationDocKind;
      fileName: string;
      mimeType: string;
      bytes: Uint8Array;
    }>;
  }): Promise<{
    application: StudentApplicationRecord;
    documentsCount: number;
  }> {
    if (this.options.rateLimiter) {
      await this.options.rateLimiter.assertAllowed({
        scope: 'qr_submit',
        ipAddress: input.clientIp ?? null,
        identifier: input.rawToken,
      });
    }

    const qr = await this.validatePublicQrOrThrow(input.rawToken);

    if (input.idempotencyKey?.trim()) {
      const existing = await this.store.findApplicationByIdempotencyKey(
        input.idempotencyKey.trim()
      );
      if (existing) {
        const docs = await this.store.listDocumentsForApplication(existing.id);
        return { application: existing, documentsCount: docs.length };
      }
    }

    const fullName = input.fullName.trim();
    const dateOfBirth = input.dateOfBirth.trim();
    const gender = input.gender.trim().toUpperCase();
    const mobile = input.mobile.trim().replace(/\s+/g, '');
    const email = input.email.trim().toLowerCase();
    const residentialAddress = input.residentialAddress.trim();
    const identityDocType = input.identityDocType.trim().toUpperCase();

    if (fullName.length < 2 || fullName.length > 160) {
      throw new AppError('INVALID_INPUT', 'Valid full name is required.', 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      throw new AppError(
        'INVALID_INPUT',
        'Date of birth must be in YYYY-MM-DD format.',
        400
      );
    }
    if (!gender) {
      throw new AppError('INVALID_INPUT', 'Gender is required.', 400);
    }
    if (mobile.length < 8 || mobile.length > 20) {
      throw new AppError('INVALID_INPUT', 'Valid mobile number is required.', 400);
    }
    if (!email.includes('@') || email.length > 320) {
      throw new AppError('INVALID_INPUT', 'Valid email address is required.', 400);
    }
    if (residentialAddress.length < 5) {
      throw new AppError('INVALID_INPUT', 'Residential address is required.', 400);
    }
    if (!identityDocType) {
      throw new AppError('INVALID_INPUT', 'Identity document type is required.', 400);
    }
    if (!input.confirmAccurate) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Applicant confirmation is required before submission.',
        400
      );
    }

    const maskedId = maskIdentityDocumentNumber(
      identityDocType,
      input.identityDocNumber
    );

    const photoDocs = input.documents.filter((d) => d.docKind === 'PHOTO');
    if (photoDocs.length === 0) {
      throw new AppError(
        'DOCUMENTS_REQUIRED',
        'A student photograph must be uploaded.',
        400
      );
    }
    if (photoDocs.length > 1 || input.documents.some((d) => d.docKind !== 'PHOTO')) {
      throw new AppError(
        'INVALID_INPUT',
        'Only a single student photograph upload is accepted.',
        400
      );
    }

    const validatedDocs = await Promise.all(
      photoDocs.map(async (doc) => {
        const checked = await validateUploadedDocumentSignature({
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          bytes: doc.bytes,
          allowedKinds: new Set(['image/jpeg', 'image/png', 'image/webp']),
        });
        return {
          ...doc,
          ...checked,
        };
      })
    );

    if (this.options.rateLimiter) {
      await this.options.rateLimiter.recordFailure({
        scope: 'qr_submit',
        ipAddress: input.clientIp ?? null,
        identifier: input.rawToken,
      });
    }

    const dupWarning = await this.store.findDuplicateCandidates({
      mobile,
      email,
    });
    const now = new Date();
    const application = await this.store.createApplication({
      applicationRef: createApplicationRef(now),
      qrTokenId: qr.id,
      sourceType: qr.tokenType === 'PERMANENT' ? 'PERMANENT_QR' : 'CAMPAIGN_QR',
      campaignNameSnapshot: qr.campaignName,
      fullName,
      dateOfBirth,
      gender,
      mobile,
      email,
      residentialAddress,
      identityDocType,
      identityDocNumberMasked: maskedId,
      duplicateWarningJson:
        dupWarning.matchingPhone || dupWarning.matchingEmail ? dupWarning : null,
      submissionIdempotencyKey: input.idempotencyKey?.trim() || null,
      now,
    });

    const retentionUntil = new Date(now.getTime() + 365 * 86_400_000);
    for (const doc of validatedDocs) {
      const docId = crypto.randomUUID();
      const objectKey = `${this.options.r2StoragePrefix}admissions/${application.id}/${docId}-${doc.safeFileName}`;
      let backend: 'R2' | 'TENANT_DB_PRIVATE' = 'TENANT_DB_PRIVATE';
      let blobB64: string | null = null;
      if (this.options.storage) {
        backend = await this.options.storage.putObject(
          objectKey,
          doc.bytes,
          doc.mimeType
        );
      }
      if (backend === 'TENANT_DB_PRIVATE') {
        blobB64 = encodeUint8ToBase64(doc.bytes);
      }
      await this.store.insertDocument({
        id: docId,
        applicationId: application.id,
        docKind: doc.docKind,
        fileName: doc.safeFileName,
        mimeType: doc.mimeType,
        fileSizeBytes: doc.bytes.byteLength,
        sha256Hex: doc.sha256,
        storageBackend: backend,
        objectKey,
        privateBlobBase64: blobB64,
        retentionUntil,
        now,
      });
    }

    await this.store.incrementQrSubmission(qr.id, now);
    await this.store.insertHistory({
      applicationId: application.id,
      versionNumber: 1,
      eventType: 'SUBMITTED',
      actorType: 'APPLICANT',
      actorUserId: null,
      previousValuesJson: null,
      newValuesJson: {
        fullName,
        mobile,
        email,
        sourceType: application.sourceType,
        campaignName: qr.campaignName,
      },
      notes: 'Submitted via public QR admission form.',
      now,
    });

    await this.store.insertAdminNotification({
      eventType: 'APPLICATION_SUBMITTED',
      title: `New Admission Application: ${application.fullName}`,
      message: `${application.applicationRef} submitted via ${qr.campaignName}.`,
      entityType: 'student_applications',
      entityId: application.id,
      idempotencyKey: `app-sub:${application.id}`,
      now,
    });

    return { application, documentsCount: validatedDocs.length };
  }

  // --- PART 4: Admin Applications Management ---

  async listApplicationsFiltered(query: {
    status?: string;
    search?: string;
    sourceType?: string;
    qrTokenId?: string;
    page?: number;
    pageSize?: number;
  }) {
    const all = (await this.store.listApplications()).filter(
      (a) => !a.deletedAt
    );
    const search = query.search?.trim().toLowerCase() ?? '';
    const filtered = all.filter((app) => {
      if (query.status && query.status !== 'ALL' && app.status !== query.status) {
        return false;
      }
      if (
        query.sourceType &&
        query.sourceType !== 'ALL' &&
        app.sourceType !== query.sourceType
      ) {
        return false;
      }
      if (query.qrTokenId && app.qrTokenId !== query.qrTokenId) {
        return false;
      }
      if (search) {
        const hay =
          `${app.fullName} ${app.applicationRef} ${app.mobile} ${app.email}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 20));
    const page = Math.max(1, query.page ?? 1);
    const start = (page - 1) * pageSize;

    return {
      items: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
      counts: {
        pendingReview: all.filter((a) => a.status === 'PENDING_REVIEW').length,
        underReview: all.filter((a) => a.status === 'UNDER_REVIEW').length,
        correctionRequested: all.filter(
          (a) => a.status === 'CORRECTION_REQUESTED'
        ).length,
        approved: all.filter((a) => a.status === 'APPROVED').length,
        rejected: all.filter((a) => a.status === 'REJECTED').length,
      },
    };
  }

  async getApplicationDetail(applicationId: string) {
    const app = await this.store.findApplicationById(applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }
    const [
      documents,
      history,
      corrections,
      invitations,
      linkedStudent,
      linkedInvoices,
      existingUser,
    ] = await Promise.all([
      this.store.listDocumentsForApplication(app.id),
      this.store.listHistoryForApplication(app.id),
      this.store.listCorrectionRequestsForApplication(app.id),
      this.store.listInvitationsForApplication(app.id),
      app.linkedStudentId
        ? this.billingStore.findStudentById(app.linkedStudentId)
        : Promise.resolve(null),
      app.linkedStudentId
        ? this.billingStore.listInvoices(app.linkedStudentId)
        : Promise.resolve([]),
      app.linkedStudentId
        ? this.store.findStudentUserByEmail(app.email)
        : Promise.resolve(null),
    ]);

    return {
      application: app,
      linkedStudent: linkedStudent
        ? {
            studentId: linkedStudent.studentId,
            studentCode: linkedStudent.studentCode,
            residencyStatus: linkedStudent.residencyStatus,
            accountStatus: linkedStudent.accountStatus,
            mustResetPassword: Boolean(existingUser?.mustResetPassword),
            checkInDate: linkedStudent.checkInDate,
            currentAllocation: linkedStudent.currentAllocation,
          }
        : null,
      linkedInvoices: linkedInvoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        billingCycle: inv.billingCycle,
        billingPeriodLabel: inv.billingPeriodLabel,
        amountDuePaise: inv.amountDuePaise,
        amountPaidPaise: inv.amountPaidPaise,
        dueDate: inv.dueDate,
        status: inv.status,
        currency: inv.currency,
      })),
      documents: documents.map((d) => ({
        id: d.id,
        applicationId: d.applicationId,
        docKind: d.docKind,
        fileName: d.fileName,
        mimeType: d.mimeType,
        fileSizeBytes: d.fileSizeBytes,
        retentionUntil: d.retentionUntil,
        createdAt: d.createdAt,
      })),
      history,
      correctionRequests: corrections.map((c) => ({
        id: c.id,
        requestedFieldsJson: c.requestedFieldsJson,
        reason: c.reason,
        expiresAt: c.expiresAt,
        usedAt: c.usedAt,
        revokedAt: c.revokedAt,
        createdAt: c.createdAt,
      })),
      invitations: invitations.map((inv) => ({
        id: inv.id,
        studentId: inv.studentId,
        email: inv.email,
        expiresAt: inv.expiresAt,
        usedAt: inv.usedAt,
        revokedAt: inv.revokedAt,
        deliveryStatus: inv.deliveryStatus,
        deliveryErrorSafe: inv.deliveryErrorSafe,
        attemptCount: inv.attemptCount,
        lastAttemptAt: inv.lastAttemptAt,
        createdAt: inv.createdAt,
      })),
      advanceSummary: computeAdvanceSummary(
        app.requestedAdvancePaise ?? 0,
        this.store.listAdvancePayments
          ? await this.store.listAdvancePayments(app.id)
          : []
      ),
    };
  }

  async updateRequestedAdvance(input: {
    applicationId: string;
    requestedAdvancePaise: number;
    actorUserId: string;
  }): Promise<ApplicationAdvanceSummary> {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }
    if (
      !Number.isInteger(input.requestedAdvancePaise) ||
      input.requestedAdvancePaise < 0 ||
      input.requestedAdvancePaise > 100_000_000
    ) {
      throw new AppError(
        'INVALID_ADVANCE_AMOUNT',
        'Requested advance amount must be a non-negative integer amount within safe limits.',
        400
      );
    }

    const payments = this.store.listAdvancePayments
      ? await this.store.listAdvancePayments(app.id)
      : [];
    const receivedAdvancePaise = payments.reduce(
      (sum, p) => sum + p.amountPaise,
      0
    );
    if (input.requestedAdvancePaise < receivedAdvancePaise) {
      throw new AppError(
        'ADVANCE_BELOW_RECEIVED',
        `Requested advance cannot be less than already received advance (${receivedAdvancePaise} paise).`,
        409
      );
    }

    const previousRequested = app.requestedAdvancePaise ?? 0;
    const now = new Date();
    if (previousRequested !== input.requestedAdvancePaise) {
      await this.store.updateApplication(app.id, {
        requestedAdvancePaise: input.requestedAdvancePaise,
        updatedAt: now,
      });
      await this.store.insertHistory({
        applicationId: app.id,
        versionNumber: app.versionNumber,
        eventType: 'ADVANCE_REQUEST_UPDATED',
        actorType: 'HOSTEL_ADMIN',
        actorUserId: input.actorUserId,
        previousValuesJson: { requestedAdvancePaise: previousRequested },
        newValuesJson: { requestedAdvancePaise: input.requestedAdvancePaise },
        notes: `Requested advance updated from ${previousRequested} to ${input.requestedAdvancePaise} paise.`,
        now,
      });
    }

    return computeAdvanceSummary(input.requestedAdvancePaise, payments);
  }

  async recordAdvancePayment(input: {
    applicationId: string;
    actorUserId: string;
    amountPaise: number;
    paymentDate: string;
    paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI_MANUAL';
    referenceNumber?: string | null;
    remarks?: string | null;
    idempotencyKey?: string | null;
  }): Promise<{
    payment: ApplicationAdvancePaymentRecord;
    advanceSummary: ApplicationAdvanceSummary;
  }> {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }
    if (
      !Number.isInteger(input.amountPaise) ||
      input.amountPaise <= 0 ||
      input.amountPaise > 100_000_000
    ) {
      throw new AppError(
        'INVALID_PAYMENT_AMOUNT',
        'Advance payment amount must be greater than zero.',
        400
      );
    }
    parseIsoDateToEpochDay(input.paymentDate);

    if (
      input.paymentMethod !== 'CASH' &&
      input.paymentMethod !== 'BANK_TRANSFER' &&
      input.paymentMethod !== 'UPI_MANUAL'
    ) {
      throw new AppError(
        'INVALID_PAYMENT_METHOD',
        'Payment method must be CASH, BANK_TRANSFER, or UPI_MANUAL.',
        400
      );
    }

    if (!this.store.createAdvancePayment || !this.store.listAdvancePayments) {
      throw new AppError(
        'UNSUPPORTED_OPERATION',
        'Advance payment persistence is not supported by the current repository.',
        500
      );
    }

    const cleanIdemp = input.idempotencyKey?.trim() || null;
    if (cleanIdemp && this.store.findAdvancePaymentByIdempotencyKey) {
      const existingPayment =
        await this.store.findAdvancePaymentByIdempotencyKey(app.id, cleanIdemp);
      if (existingPayment) {
        throw new AppError(
          'DUPLICATE_PAYMENT',
          'Duplicate advance payment submission detected.',
          409
        );
      }
    }

    const requestedAdvancePaise = app.requestedAdvancePaise ?? 0;
    if (requestedAdvancePaise <= 0) {
      throw new AppError(
        'ADVANCE_NOT_REQUESTED',
        'Set a Requested Advance Amount before recording an advance payment.',
        400
      );
    }

    const existingPayments = await this.store.listAdvancePayments(app.id);
    const receivedSoFar = existingPayments.reduce(
      (sum, p) => sum + p.amountPaise,
      0
    );
    if (receivedSoFar + input.amountPaise > requestedAdvancePaise) {
      throw new AppError(
        'PAYMENT_EXCEEDS_REQUESTED',
        'Payment amount exceeds the outstanding advance balance.',
        400
      );
    }

    const now = new Date();
    const payment = await this.store.createAdvancePayment({
      applicationId: app.id,
      studentId: app.linkedStudentId ?? null,
      amountPaise: input.amountPaise,
      currency: 'INR',
      paymentDate: input.paymentDate,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber?.trim() || null,
      remarks: input.remarks?.trim() || null,
      idempotencyKey: cleanIdemp,
      recordedByUserId: input.actorUserId,
      now,
    });

    const updatedPayments = [payment, ...existingPayments];
    const advanceSummary = computeAdvanceSummary(
      requestedAdvancePaise,
      updatedPayments
    );

    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: app.versionNumber,
      eventType: 'ADVANCE_PAYMENT_RECORDED',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: {
        receivedAdvancePaise: receivedSoFar,
        outstandingAdvancePaise: Math.max(0, requestedAdvancePaise - receivedSoFar),
      },
      newValuesJson: {
        paymentId: payment.id,
        amountPaise: payment.amountPaise,
        paymentMethod: payment.paymentMethod,
        paymentDate: payment.paymentDate,
        referenceNumber: payment.referenceNumber,
        receivedAdvancePaise: advanceSummary.receivedAdvancePaise,
        outstandingAdvancePaise: advanceSummary.outstandingAdvancePaise,
        advanceStatus: advanceSummary.advanceStatus,
      },
      notes: `Recorded advance payment of ${payment.amountPaise} paise via ${payment.paymentMethod} on ${payment.paymentDate}.`,
      now,
    });

    return { payment, advanceSummary };
  }

  async downloadAuthorizedDocument(input: {
    applicationId: string;
    documentId: string;
  }): Promise<{
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }> {
    const doc = await this.store.findDocumentById(input.documentId);
    if (!doc || doc.applicationId !== input.applicationId) {
      throw new AppError('NOT_FOUND', 'Authorized document not found.', 404);
    }
    let bytes: Uint8Array | null = null;
    if (doc.storageBackend === 'R2' && this.options.storage) {
      bytes = await this.options.storage.getObject(doc.objectKey);
    } else if (doc.privateBlobBase64) {
      bytes = decodeBase64ToUint8(doc.privateBlobBase64);
    }
    if (!bytes) {
      throw new AppError('NOT_FOUND', 'Document content unavailable.', 404);
    }
    return {
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      bytes,
    };
  }

  async markApplicationUnderReview(input: {
    applicationId: string;
    actorUserId: string;
    reason?: string | null;
  }) {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Application not found.', 404);
    }
    if (app.status !== 'PENDING_REVIEW' && app.status !== 'APPROVED') {
      throw new AppError(
        'INVALID_STATUS',
        `Only PENDING_REVIEW or APPROVED applications can move to UNDER_REVIEW (current: ${app.status}).`,
        409
      );
    }
    const now = new Date();
    const isPostApproval = app.status === 'APPROVED';
    const updated = await this.store.updateApplication(app.id, {
      status: 'UNDER_REVIEW',
      reviewedByUserId: input.actorUserId,
      reviewedAt: now,
      updatedAt: now,
    });
    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: app.versionNumber,
      eventType: 'UNDER_REVIEW',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: {
        status: app.status,
        linkedStudentId: app.linkedStudentId,
      },
      newValuesJson: {
        status: 'UNDER_REVIEW',
        postApprovalReview: isPostApproval,
        studentRecordsPreserved: Boolean(app.linkedStudentId),
      },
      notes:
        input.reason?.trim() ||
        (isPostApproval
          ? 'Admin reopened approved application for review (existing student profile, bed allocation, and financial records preserved).'
          : 'Admin began reviewing application.'),
      now,
    });
    return updated;
  }

  async approveApplication(_input: {
    applicationId: string;
    actorUserId: string;
    notes?: string | null;
  }) {
    throw new AppError(
      'ALLOCATION_REQUIRED_FOR_APPROVAL',
      'Standalone approval is disabled. Select Building, Floor, Room, Bed, Fee Plan and confirm admission with bed allocation.',
      400
    );
  }

  private async computeRoomOccupantGendersMap(
    allBeds: BedRecord[],
    activeReservations: BedReservationRecord[]
  ): Promise<Record<string, string[]>> {
    if (this.store.listRoomOccupantGenders) {
      return this.store.listRoomOccupantGenders();
    }
    const apps = await this.store.listApplications();
    const genderByStudentId = new Map<string, string>();
    for (const a of apps) {
      if (a.linkedStudentId && a.gender) {
        genderByStudentId.set(a.linkedStudentId, a.gender.trim().toUpperCase());
      }
    }
    const map: Record<string, string[]> = {};
    const now = Date.now();
    for (const b of allBeds) {
      if (b.status === 'OCCUPIED' && b.assignedStudentId) {
        const g = genderByStudentId.get(b.assignedStudentId);
        if (g) {
          if (!map[b.roomId]) map[b.roomId] = [];
          if (!map[b.roomId]!.includes(g)) map[b.roomId]!.push(g);
        }
      }
    }
    for (const r of activeReservations) {
      if (r.status === 'ACTIVE' && r.expiresAt.getTime() > now) {
        const bed = allBeds.find((b) => b.id === r.bedId);
        const g = genderByStudentId.get(r.studentId);
        if (bed && g) {
          if (!map[bed.roomId]) map[bed.roomId] = [];
          if (!map[bed.roomId]!.includes(g)) map[bed.roomId]!.push(g);
        }
      }
    }
    return map;
  }

  private checkRoomEligibilityForApplicant(input: {
    room: RoomRecord;
    building: BuildingRecord | null;
    applicantGender: string;
    roomBeds: BedRecord[];
    activeReservationsByBedId: Map<string, BedReservationRecord>;
    applicantLinkedStudentId: string | null;
    occupiedGenders: string[];
  }): { isEligible: boolean; reason: string | null } {
    if (input.building && !input.building.isActive) {
      return {
        isEligible: false,
        reason: `Building ${input.building.name} is inactive.`,
      };
    }
    if (input.room.status !== 'AVAILABLE') {
      return {
        isEligible: false,
        reason: `Room ${input.room.roomNumber} is ${input.room.status}.`,
      };
    }

    const occupiedOrOtherReserved = input.roomBeds.filter((b) => {
      if (b.status === 'OCCUPIED') return true;
      if (b.assignedStudentId && b.assignedStudentId !== input.applicantLinkedStudentId) {
        return true;
      }
      const res = input.activeReservationsByBedId.get(b.id);
      return Boolean(res && res.studentId !== input.applicantLinkedStudentId);
    }).length;
    if (occupiedOrOtherReserved >= input.room.capacity) {
      return {
        isEligible: false,
        reason: `Room ${input.room.roomNumber} is at full capacity (${input.room.capacity}).`,
      };
    }

    const hasSelectableBed = input.roomBeds.some((b) => {
      if (b.status === 'OCCUPIED' || b.status === 'MAINTENANCE') return false;
      if (b.assignedStudentId && b.assignedStudentId !== input.applicantLinkedStudentId) {
        return false;
      }
      const res = input.activeReservationsByBedId.get(b.id);
      if (res && res.studentId !== input.applicantLinkedStudentId) return false;
      if (b.status === 'RESERVED' && !res) return false;
      return true;
    });
    if (!hasSelectableBed) {
      return {
        isEligible: false,
        reason: `Room ${input.room.roomNumber} has no available beds.`,
      };
    }

    const applicantGender = input.applicantGender.trim().toUpperCase();
    const restriction = input.room.genderRestriction?.trim().toUpperCase() ?? null;
    if (
      (restriction === 'MALE' || restriction === 'FEMALE') &&
      applicantGender !== restriction
    ) {
      return {
        isEligible: false,
        reason: `Room ${input.room.roomNumber} is restricted to ${restriction} residents.`,
      };
    }

    const policy = (input.room.occupancyPolicy || 'SINGLE_GENDER')
      .trim()
      .toUpperCase();
    if (
      policy === 'SINGLE_GENDER' &&
      (applicantGender === 'MALE' || applicantGender === 'FEMALE')
    ) {
      const conflictingGender = input.occupiedGenders.find(
        (g) => (g === 'MALE' || g === 'FEMALE') && g !== applicantGender
      );
      if (conflictingGender) {
        return {
          isEligible: false,
          reason: `Single-gender room ${input.room.roomNumber} currently houses ${conflictingGender} occupant(s).`,
        };
      }
    }

    return { isEligible: true, reason: null };
  }

  async getApplicationAllocationOptions(applicationId: string) {
    const app = await this.store.findApplicationById(applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }

    const now = new Date();
    await this.store.expireStaleReservations(now);

    const [buildings, rooms, beds, feePlans, reservations] = await Promise.all([
      this.billingStore.listBuildings(),
      this.billingStore.listRooms(),
      this.billingStore.listBeds(),
      this.billingStore.listFeePlans(),
      this.store.listReservations(),
    ]);

    const activeResByBedId = new Map<string, BedReservationRecord>();
    for (const r of reservations) {
      if (r.status === 'ACTIVE' && r.expiresAt.getTime() > now.getTime()) {
        activeResByBedId.set(r.bedId, r);
      }
    }

    const genderMap = await this.computeRoomOccupantGendersMap(beds, reservations);
    const activeBuildingRows = buildings.filter((b) => b.isActive);
    const activeBuildingIdSet = new Set(activeBuildingRows.map((b) => b.id));
    const buildingById = new Map(activeBuildingRows.map((b) => [b.id, b]));

    const unassignedRoomsNeedingReconciliation = rooms
      .filter((r) => r.buildingId === null && r.status !== 'INACTIVE')
      .map((r) => ({
        id: r.id,
        roomNumber: r.roomNumber,
        floorLabel: r.floorLabel || 'Ground',
        blockName: r.blockName || 'Main Block',
      }));

    const validRooms = rooms.filter(
      (r) =>
        r.buildingId !== null &&
        activeBuildingIdSet.has(r.buildingId) &&
        r.status !== 'INACTIVE'
    );
    const validRoomIdSet = new Set(validRooms.map((r) => r.id));

    const evaluatedRooms = validRooms.map((room) => {
      const bld = buildingById.get(room.buildingId!)!;
      const roomBeds = beds.filter((b) => b.roomId === room.id);
      const elig = this.checkRoomEligibilityForApplicant({
        room,
        building: bld,
        applicantGender: app.gender,
        roomBeds,
        activeReservationsByBedId: activeResByBedId,
        applicantLinkedStudentId: app.linkedStudentId,
        occupiedGenders: genderMap[room.id] ?? [],
      });
      const availableBedsCount = elig.isEligible
        ? roomBeds.filter((b) => {
            if (b.status === 'OCCUPIED' || b.status === 'MAINTENANCE') {
              return false;
            }
            if (b.assignedStudentId && b.assignedStudentId !== app.linkedStudentId) {
              return false;
            }
            const res = activeResByBedId.get(b.id);
            if (res && res.studentId !== app.linkedStudentId) return false;
            if (b.status === 'RESERVED' && !res) return false;
            return true;
          }).length
        : 0;
      return {
        ...room,
        pricingBasis: room.pricingBasis ?? 'PER_BED',
        buildingId: room.buildingId!,
        floorLabel: room.floorLabel || 'Ground',
        occupiedCount: roomBeds.filter((b) => b.status === 'OCCUPIED').length,
        availableBedsCount,
        occupiedGenders: genderMap[room.id] ?? [],
        isEligible: elig.isEligible && availableBedsCount > 0,
        ineligibleReason: elig.reason,
      };
    });

    const eligibleRoomIdSet = new Set(
      evaluatedRooms.filter((r) => r.isEligible).map((r) => r.id)
    );

    const evaluatedBeds = beds
      .filter((bed) => validRoomIdSet.has(bed.roomId))
      .map((bed) => {
        const roomIsEligible = eligibleRoomIdSet.has(bed.roomId);
        const activeRes = activeResByBedId.get(bed.id);
        let isEligible = roomIsEligible;
        let ineligibleReason: string | null = roomIsEligible
          ? null
          : 'Room ineligible or at capacity.';
        if (bed.status === 'OCCUPIED') {
          isEligible = false;
          ineligibleReason = 'Bed is already occupied.';
        } else if (
          bed.assignedStudentId &&
          bed.assignedStudentId !== app.linkedStudentId
        ) {
          isEligible = false;
          ineligibleReason = 'Bed is already assigned to another student.';
        } else if (bed.status === 'MAINTENANCE') {
          isEligible = false;
          ineligibleReason = 'Bed is under maintenance.';
        } else if (activeRes && activeRes.studentId !== app.linkedStudentId) {
          isEligible = false;
          ineligibleReason = 'Bed is temporarily reserved for another student.';
        } else if (bed.status === 'RESERVED' && !activeRes) {
          isEligible = false;
          ineligibleReason = 'Bed is marked RESERVED.';
        }
        return {
          ...bed,
          isEligible,
          ineligibleReason,
          reservedForThisApplicant: Boolean(
            activeRes && activeRes.studentId === app.linkedStudentId
          ),
        };
      });

    const activeBuildings = activeBuildingRows.map((b) => {
      const bRooms = evaluatedRooms.filter((r) => r.buildingId === b.id);
      const eligibleFloors = Array.from(
        new Set(bRooms.filter((r) => r.isEligible).map((r) => r.floorLabel))
      );
      const allFloors = Array.from(new Set(bRooms.map((r) => r.floorLabel)));
      const eligibleBedsCount = evaluatedBeds.filter(
        (bed) =>
          bed.isEligible && bRooms.some((rm) => rm.id === bed.roomId)
      ).length;
      return {
        ...b,
        allFloors,
        eligibleFloors,
        eligibleBedsCount,
      };
    });

    return {
      applicationId: app.id,
      applicantGender: app.gender,
      buildings: activeBuildings,
      rooms: evaluatedRooms,
      beds: evaluatedBeds,
      feePlans: feePlans.filter((fp) => fp.isActive),
      hasAnyEligibleBed: evaluatedBeds.some((b) => b.isEligible),
      unassignedRoomsNeedingReconciliation,
    };
  }

  private async validateAdmissionEligibilityAndPrice(input: {
    app: StudentApplicationRecord;
    buildingId: string;
    floorLabel?: string | null;
    roomId: string;
    bedId?: string;
    bedIds?: string[];
    feePlanId?: string | null;
    billingCycle?: BillingCycle;
    startDate: string;
    finalPricePaise?: number;
    requestedAdvancePaise?: number;
  }) {
    parseIsoDateToEpochDay(input.startDate);
    const requestedBedIds = Array.from(
      new Set(
        (input.bedIds && input.bedIds.length > 0
          ? input.bedIds
          : input.bedId
            ? [input.bedId]
            : []
        )
          .map((id) => id.trim())
          .filter(Boolean)
      )
    );
    if (requestedBedIds.length === 0) {
      throw new AppError(
        'INVALID_INPUT',
        'Select at least one available bed.',
        400
      );
    }

    const now = new Date();
    await this.store.expireStaleReservations(now);

    const [building, room, feePlan, allBeds, reservations] =
      await Promise.all([
        this.billingStore.findBuildingById(input.buildingId),
        this.billingStore.findRoomById(input.roomId),
        input.feePlanId?.trim()
          ? this.billingStore.findFeePlanById(input.feePlanId.trim())
          : Promise.resolve(null),
        this.billingStore.listBeds(),
        this.store.listReservations(),
      ]);

    if (!building) {
      throw new AppError('NOT_FOUND', 'Selected building not found.', 404);
    }
    if (!building.isActive) {
      throw new AppError(
        'BUILDING_INACTIVE',
        `Building ${building.name} is inactive.`,
        409
      );
    }
    if (!room || room.status === 'INACTIVE') {
      throw new AppError('NOT_FOUND', 'Selected room not found or inactive.', 404);
    }
    if (room.buildingId !== building.id) {
      throw new AppError(
        'ROOM_BUILDING_MISMATCH',
        'Selected room does not belong to the chosen building.',
        400
      );
    }
    const normalizedRoomFloor = room.floorLabel || 'Ground';
    if (
      input.floorLabel?.trim() &&
      normalizedRoomFloor !== input.floorLabel.trim()
    ) {
      throw new AppError(
        'ROOM_FLOOR_MISMATCH',
        'Selected room does not belong to the chosen floor.',
        400
      );
    }

    const bedById = new Map(allBeds.map((b) => [b.id, b]));
    const selectedBeds: BedRecord[] = [];
    for (const bid of requestedBedIds) {
      const b = bedById.get(bid);
      if (!b) {
        throw new AppError('NOT_FOUND', 'Selected bed not found.', 404);
      }
      if (b.roomId !== room.id) {
        throw new AppError(
          'BED_ROOM_MISMATCH',
          `Bed ${b.bedCode} does not belong to Room ${room.roomNumber}.`,
          400
        );
      }
      selectedBeds.push(b);
    }

    if (input.feePlanId?.trim() && (!feePlan || !feePlan.isActive)) {
      throw new AppError(
        'FEE_PLAN_UNAVAILABLE',
        'Selected fee plan is missing or inactive.',
        409
      );
    }

    const activeResByBedId = new Map<string, BedReservationRecord>();
    for (const r of reservations) {
      if (r.status === 'ACTIVE' && r.expiresAt.getTime() > now.getTime()) {
        activeResByBedId.set(r.bedId, r);
      }
    }

    const activeReservations: BedReservationRecord[] = [];
    for (const bed of selectedBeds) {
      const activeRes = activeResByBedId.get(bed.id);
      if (bed.status === 'OCCUPIED') {
        throw new AppError(
          'BED_ALREADY_OCCUPIED',
          `Bed ${bed.bedCode} is already occupied.`,
          409
        );
      }
      if (bed.status === 'MAINTENANCE') {
        throw new AppError(
          'BED_UNAVAILABLE',
          `Bed ${bed.bedCode} is currently in maintenance.`,
          409
        );
      }
      if (activeRes && activeRes.studentId !== input.app.linkedStudentId) {
        throw new AppError(
          'BED_RESERVED_BY_OTHER',
          `Bed ${bed.bedCode} is temporarily reserved for another student.`,
          409
        );
      }
      if (bed.status === 'RESERVED' && !activeRes) {
        throw new AppError(
          'BED_RESERVED',
          `Bed ${bed.bedCode} is reserved and unavailable for admission.`,
          409
        );
      }
      if (activeRes) {
        activeReservations.push(activeRes);
      }
    }

    const roomBeds = allBeds.filter((b) => b.roomId === room.id);
    const genderMap = await this.computeRoomOccupantGendersMap(
      allBeds,
      reservations
    );
    const roomCheck = this.checkRoomEligibilityForApplicant({
      room,
      building,
      applicantGender: input.app.gender,
      roomBeds,
      activeReservationsByBedId: activeResByBedId,
      applicantLinkedStudentId: input.app.linkedStudentId,
      occupiedGenders: genderMap[room.id] ?? [],
    });
    if (!roomCheck.isEligible) {
      throw new AppError(
        'ROOM_NOT_ELIGIBLE',
        roomCheck.reason ?? 'Room is not eligible for this applicant.',
        409
      );
    }

    const billingCycle = input.billingCycle ?? feePlan?.billingCycle ?? 'MONTHLY';
    const pricingBasis = room.pricingBasis ?? 'PER_BED';
    const effectiveBuildingId = building?.id ?? room.buildingId;

    let bedPrices: Array<{
      bedId: string;
      bedCode: string;
      amountPaise: number;
      scope: string;
    }> = [];
    let standardCycleRatePaise = 0;

    if (pricingBasis === 'PER_ROOM') {
      if (selectedBeds.length !== roomBeds.length) {
        throw new AppError(
          'PER_ROOM_FULL_SELECTION_REQUIRED',
          `Room ${room.roomNumber} uses Per Room pricing; select all ${roomBeds.length} bed(s) in this room.`,
          400
        );
      }
      const roomRule = await this.billingService.resolveAccommodationPricing({
        billingCycle,
        onDate: input.startDate,
        buildingId: effectiveBuildingId,
        roomType: room.roomType,
        roomId: room.id,
        bedId: null,
        pricingBasis: 'PER_ROOM',
      });
      standardCycleRatePaise =
        roomRule?.amountPaise ?? feePlan?.defaultAmountPaise ?? 0;
      bedPrices = selectedBeds.map((b) => ({
        bedId: b.id,
        bedCode: b.bedCode,
        amountPaise: 0,
        scope: roomRule?.scope ?? 'NONE',
      }));
    } else {
      for (const bed of selectedBeds) {
        const rule = await this.billingService.resolveAccommodationPricing({
          billingCycle,
          onDate: input.startDate,
          buildingId: effectiveBuildingId,
          roomType: room.roomType,
          roomId: room.id,
          bedId: bed.id,
          pricingBasis: 'PER_BED',
        });
        const bedAmt = rule?.amountPaise ?? feePlan?.defaultAmountPaise ?? 0;
        bedPrices.push({
          bedId: bed.id,
          bedCode: bed.bedCode,
          amountPaise: bedAmt,
          scope: rule?.scope ?? 'NONE',
        });
        standardCycleRatePaise += bedAmt;
      }
    }

    // Look up existing individual override if a linked student or pre-registered student exists
    const existingStudent = input.app.linkedStudentId
      ? await this.billingStore.findStudentById(input.app.linkedStudentId)
      : (await this.billingStore.listStudents()).find(
          (s) => s.email.toLowerCase() === input.app.email.toLowerCase()
        ) ?? null;

    let activeOverride: FeeOverrideRecord | null = null;
    if (existingStudent) {
      const overrides = await this.billingStore.listOverrides(
        existingStudent.studentId
      );
      const startDay = parseIsoDateToEpochDay(input.startDate);
      activeOverride =
        overrides.find((o) => {
          if (!o.isActive) return false;
          const fromOk = parseIsoDateToEpochDay(o.effectiveFrom) <= startDay;
          const toOk =
            !o.effectiveTo || parseIsoDateToEpochDay(o.effectiveTo) >= startDay;
          return fromOk && toOk;
        }) ?? null;
    }

    const calculatedPricePaise = standardCycleRatePaise;
    let finalPricePaise = activeOverride
      ? activeOverride.adjustedAmountPaise
      : calculatedPricePaise;
    if (input.finalPricePaise !== undefined) {
      if (
        !Number.isInteger(input.finalPricePaise) ||
        input.finalPricePaise < 0 ||
        input.finalPricePaise > 100_000_000
      ) {
        throw new AppError(
          'INVALID_FINAL_PRICE',
          'Final price must be a non-negative integer amount within safe limits.',
          400
        );
      }
      finalPricePaise = input.finalPricePaise;
    }

    const applicableRatePaise = finalPricePaise;

    const bounds = resolveBillingPeriodBounds(billingCycle, input.startDate);
    const totalPeriodDays = daysBetweenInclusive(
      bounds.periodStart,
      bounds.periodEnd
    );
    const stayDays = daysBetweenInclusive(input.startDate, bounds.periodEnd);
    const bedLabel = selectedBeds.map((b) => b.bedCode).join(', ');
    const baseChargePaise =
      stayDays >= totalPeriodDays
        ? applicableRatePaise
        : calculateProRata({
            eventType: 'ADMISSION',
            billingCycle,
            periodStart: bounds.periodStart,
            periodEnd: bounds.periodEnd,
            effectiveDate: input.startDate,
            previousAccommodationLabel: null,
            previousRatePaise: 0,
            newAccommodationLabel: `${room.roomNumber}/${bedLabel}`,
            newRatePaise: applicableRatePaise,
            baselineBilledPaise: 0,
          }).netAdjustmentPaise;

    const discountPaise =
      !activeOverride && feePlan ? feePlan.defaultDiscountPaise : 0;
    const firstInvoiceAmountPaise = Math.max(0, baseChargePaise - discountPaise);

    return {
      building: building ?? {
        id: `block:${room.blockName || 'Main Block'}`,
        code: 'BLOCK',
        name: room.blockName || 'Main Block',
        description: null,
        totalFloors: 1,
        addressNotes: null,
        isActive: true,
      },
      floorLabel: normalizedRoomFloor,
      room,
      bed: selectedBeds[0]!,
      beds: selectedBeds,
      bedPrices,
      pricingBasis,
      feePlan,
      billingCycle,
      standardCycleRatePaise,
      calculatedPricePaise,
      finalPricePaise,
      activeOverride,
      applicableRatePaise,
      discountPaise,
      periodStart: bounds.periodStart,
      periodEnd: bounds.periodEnd,
      periodLabel: bounds.label,
      stayDays,
      totalPeriodDays,
      firstInvoiceAmountPaise,
      isProRata: stayDays < totalPeriodDays,
      currency: feePlan?.currency ?? 'INR',
      activeReservation: activeReservations[0] ?? null,
      activeReservations,
    };
  }

  async previewAdmissionAllocation(input: {
    applicationId: string;
    buildingId: string;
    floorLabel?: string | null;
    roomId: string;
    bedId?: string;
    bedIds?: string[];
    feePlanId?: string | null;
    billingCycle?: BillingCycle;
    startDate: string;
    finalPricePaise?: number;
    requestedAdvancePaise?: number;
  }) {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }
    if (
      app.status !== 'PENDING_REVIEW' &&
      app.status !== 'UNDER_REVIEW'
    ) {
      throw new AppError(
        'INVALID_STATUS',
        `Application cannot be allocated from status ${app.status}.`,
        409
      );
    }

    const calc = await this.validateAdmissionEligibilityAndPrice({
      app,
      buildingId: input.buildingId,
      floorLabel: input.floorLabel,
      roomId: input.roomId,
      bedId: input.bedId,
      bedIds: input.bedIds,
      feePlanId: input.feePlanId,
      billingCycle: input.billingCycle,
      startDate: input.startDate,
      finalPricePaise: input.finalPricePaise,
    });

    const advancePayments = this.store.listAdvancePayments
      ? await this.store.listAdvancePayments(app.id)
      : [];
    const effectiveRequestedAdvance =
      input.requestedAdvancePaise !== undefined
        ? input.requestedAdvancePaise
        : (app.requestedAdvancePaise ?? 0);
    if (
      !Number.isInteger(effectiveRequestedAdvance) ||
      effectiveRequestedAdvance < 0
    ) {
      throw new AppError(
        'INVALID_ADVANCE_AMOUNT',
        'Requested advance amount must be a non-negative integer amount.',
        400
      );
    }

    return {
      applicationId: app.id,
      applicationRef: app.applicationRef,
      applicantName: app.fullName,
      applicantGender: app.gender,
      building: calc.building,
      floorLabel: calc.floorLabel,
      room: calc.room,
      bed: calc.bed,
      beds: calc.beds,
      bedPrices: calc.bedPrices,
      pricingBasis: calc.pricingBasis,
      selectedBedCount: calc.beds.length,
      feePlan: calc.feePlan,
      billingCycle: calc.billingCycle,
      startDate: input.startDate,
      standardCycleRatePaise: calc.standardCycleRatePaise,
      calculatedPricePaise: calc.calculatedPricePaise,
      finalPricePaise: calc.finalPricePaise,
      activeOverride: calc.activeOverride,
      applicableRatePaise: calc.applicableRatePaise,
      discountPaise: calc.discountPaise,
      periodStart: calc.periodStart,
      periodEnd: calc.periodEnd,
      periodLabel: calc.periodLabel,
      stayDays: calc.stayDays,
      totalPeriodDays: calc.totalPeriodDays,
      firstInvoiceAmountPaise: calc.firstInvoiceAmountPaise,
      nextMonthlyPaymentDate: computeRecurringMonthlyPaymentDate(
        input.startDate,
        1
      ),
      isProRata: calc.isProRata,
      currency: calc.currency,
      advanceSummary: computeAdvanceSummary(
        effectiveRequestedAdvance,
        advancePayments,
        calc.currency
      ),
    };
  }

  async confirmAdmissionAndAllocateBed(input: {
    applicationId: string;
    actorUserId: string;
    buildingId: string;
    floorLabel?: string | null;
    roomId: string;
    bedId?: string;
    bedIds?: string[];
    feePlanId?: string | null;
    billingCycle?: BillingCycle;
    startDate: string;
    dueDate?: string;
    finalPricePaise?: number;
    priceAdjustmentReason?: string | null;
    requestedAdvancePaise?: number;
    confirmExplicit: boolean;
    idempotencyKey?: string | null;
    notes?: string | null;
    originBaseUrl: string;
    requestId?: string | null;
  }) {
    if (!input.confirmExplicit) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Explicit confirmation is required to approve admission and allocate the bed.',
        400
      );
    }

    parseIsoDateToEpochDay(input.startDate);
    const dueDate =
      input.dueDate?.trim() ||
      computeRecurringMonthlyPaymentDate(input.startDate, 1);
    parseIsoDateToEpochDay(dueDate);

    return runWithTenantCapacityLock(
      this.options.tenantId,
      'ACTIVE_STUDENTS',
      async () => {
        const app = await this.store.findApplicationById(input.applicationId);
        if (!app) {
          throw new AppError('NOT_FOUND', 'Application not found.', 404);
        }

        const stableIdemp = `admission-confirm:${app.id}`;

        // Idempotent replay protection on application confirmation & repeated retries
        if (app.status === 'APPROVED' && app.linkedStudentId) {
          const [existingAlloc, existingInv, existingInvites, linkedStudent] =
            await Promise.all([
              this.billingStore.findAllocationByIdempotencyKey(stableIdemp),
              this.billingStore.findInvoiceByIdempotencyKey(
                `alloc-inv:${stableIdemp}`
              ),
              this.store.listInvitationsForApplication(app.id),
              this.billingStore.findStudentById(app.linkedStudentId),
            ]);
          if (existingAlloc && existingInv && linkedStudent) {
            const latestInv = existingInvites[0] ?? null;
            return {
              idempotentReplay: true,
              application: app,
              studentId: linkedStudent.studentId,
              studentCode: linkedStudent.studentCode,
              allocationId: existingAlloc.id,
              invoice: existingInv,
              invitation: latestInv
                ? {
                    invitationId: latestInv.id,
                    deliveryStatus: latestInv.deliveryStatus,
                    deliveryErrorSafe: latestInv.deliveryErrorSafe,
                    expiresAt: latestInv.expiresAt,
                  }
                : null,
            };
          }
          throw new AppError(
            'INVALID_STATUS',
            'This application has already been approved and processed.',
            409
          );
        }

        if (
          app.status !== 'PENDING_REVIEW' &&
          app.status !== 'UNDER_REVIEW'
        ) {
          throw new AppError(
            'INVALID_STATUS',
            `Only pending or under-review applications can be confirmed (current: ${app.status}).`,
            409
          );
        }

        if (
          input.requestedAdvancePaise !== undefined &&
          (!Number.isInteger(input.requestedAdvancePaise) ||
            input.requestedAdvancePaise < 0 ||
            input.requestedAdvancePaise > 100_000_000)
        ) {
          throw new AppError(
            'INVALID_ADVANCE_AMOUNT',
            'Requested advance amount must be a non-negative integer amount.',
            400
          );
        }

        // 1-3 & 5. Revalidate building, floor, room, occupancy policy, capacity, beds, reservations & pricing
        const calc = await this.validateAdmissionEligibilityAndPrice({
          app,
          buildingId: input.buildingId,
          floorLabel: input.floorLabel,
          roomId: input.roomId,
          bedId: input.bedId,
          bedIds: input.bedIds,
          feePlanId: input.feePlanId,
          billingCycle: input.billingCycle,
          startDate: input.startDate,
          finalPricePaise: input.finalPricePaise,
        });

        if (
          calc.finalPricePaise !== calc.calculatedPricePaise &&
          !input.priceAdjustmentReason?.trim()
        ) {
          throw new AppError(
            'PRICE_ADJUSTMENT_REASON_REQUIRED',
            'Reason for price adjustment is required when the final agreed price differs from the calculated price.',
            400
          );
        }

        // 4. Revalidate subscription entitlements & student seat capacity BEFORE any mutation
        if (this.options.entitlements) {
          await this.options.entitlements.assertFeatureAllowed(
            this.options.tenantId,
            'INVOICES_AND_PAYMENTS'
          );
          const committedSeats = this.store.countCommittedStudentSeats
            ? await this.store.countCommittedStudentSeats()
            : await this.billingStore.countActiveStudentAccounts();
          await this.options.entitlements.assertCanActivateStudentAccount(
            this.options.tenantId,
            committedSeats
          );
        }

        // Check email doesn't collide with an existing independent tenant user
        const existingEmailUser = await this.store.findStudentUserByEmail(
          app.email
        );
        if (
          existingEmailUser &&
          existingEmailUser.studentId !== app.linkedStudentId
        ) {
          throw new AppError(
            'DUPLICATE_ACCOUNT',
            `A student or user account with email ${app.email} already exists in this hostel database.`,
            409
          );
        }

        const now = new Date();
        let studentId = app.linkedStudentId;
        let userId = existingEmailUser?.userId ?? null;
        let studentCode: string;
        let generatedTemporaryPassword: string | null = null;

        if (!studentId || !userId) {
          const existingStudents = await this.billingStore.listStudents();
          studentCode = generateUniqueStudentUsernameFromMobile(
            app.mobile,
            existingStudents.map((s) => s.studentCode)
          );
          generatedTemporaryPassword = generateTemporaryPassword();
          const temporaryPasswordHash = await hashPassword(
            generatedTemporaryPassword
          );
          const created = await this.store.createInvitedStudentFromApplication({
            application: app,
            studentCode,
            now,
            passwordHash: temporaryPasswordHash,
            status: 'ACTIVE',
            mustResetPassword: true,
          });
          studentId = created.studentId;
          userId = created.userId;
        } else {
          const st = await this.billingStore.findStudentById(studentId);
          studentCode = st?.studentCode ?? 'STU-LINKED';
        }

        // Confirm any reservations on target beds held by student & release other holds
        const confirmedResIds = new Set<string>();
        for (const res of calc.activeReservations) {
          await this.store.updateReservation(res.id, {
            status: 'CONFIRMED',
            updatedAt: now,
          });
          confirmedResIds.add(res.id);
        }
        await this.store.releaseOtherActiveReservationsForStudent(
          studentId,
          calc.activeReservations[0]?.id ?? null,
          now
        );

        const bedCodesLabel = calc.beds.map((b) => b.bedCode).join(', ');
        const allocNotes =
          input.notes?.trim() ||
          `Approved admission & allocated ${(calc.building?.name ?? calc.room.blockName)} Room ${calc.room.roomNumber} Bed(s) ${bedCodesLabel}`;

        // 6. Atomic multi-bed allocation & residency state update
        let allocationId = '';
        if (this.billingStore.allocateMultipleBedsForAdmission) {
          const allocs = await this.billingStore.allocateMultipleBedsForAdmission({
            studentId,
            buildingId: calc.room.buildingId ?? (calc.building?.id.startsWith('block:') ? null : calc.building?.id ?? null),
            roomId: calc.room.id,
            bedIds: calc.beds.map((b) => b.id),
            effectiveFrom: input.startDate,
            notes: allocNotes,
            idempotencyKeyPrefix: stableIdemp,
            actorUserId: input.actorUserId,
          });
          allocationId = allocs[0]?.id ?? '';
        } else {
          for (let i = 0; i < calc.beds.length; i += 1) {
            const targetBed = calc.beds[i]!;
            const { allocation } =
              await this.billingService.recordAllocationAndPreviewProRata({
                actorUserId: input.actorUserId,
                studentId,
                eventType: 'ADMISSION',
                effectiveDate: input.startDate,
                newRoomId: calc.room.id,
                newBedId: targetBed.id,
                billingCycle: calc.billingCycle,
                notes: allocNotes,
                idempotencyKey: i === 0 ? stableIdemp : `${stableIdemp}:${targetBed.id}`,
                requestId: input.requestId,
              });
            if (i === 0) allocationId = allocation.id;
          }
        }
        const allocation = { id: allocationId };

        // 7. Save agreed Final Price as student's protected fee assignment snapshot
        await this.billingService.assignAgreedRateToStudent({
          actorUserId: input.actorUserId,
          studentId,
          feePlanId: calc.feePlan?.id ?? null,
          billingCycle: calc.billingCycle,
          standardAmountPaise: calc.finalPricePaise,
          calculatedAmountPaise: calc.calculatedPricePaise,
          currency: calc.currency,
          effectiveFrom: input.startDate,
          priceAdjustmentReason: input.priceAdjustmentReason,
          requestId: input.requestId,
        });

        // 8. Generate first invoice strictly idempotently through Stage 04 billing engine
        const invoice = await this.billingService.generateStudentInvoice({
          actorUserId: input.actorUserId,
          studentId,
          billingCycle: calc.billingCycle,
          periodAnchorDate: input.startDate,
          dueDate,
          idempotencyKey: `alloc-inv:${stableIdemp}`,
          requestId: input.requestId,
        });

        // 9. Update application record -> APPROVED & linked to student
        const updatedApp = await this.store.updateApplication(app.id, {
          status: 'APPROVED',
          approvedByUserId: input.actorUserId,
          approvedAt: now,
          reviewedByUserId: app.reviewedByUserId ?? input.actorUserId,
          reviewedAt: app.reviewedAt ?? now,
          linkedStudentId: studentId,
          updatedAt: now,
        });

        // 10. Trigger Student Account Invitation immediately & record audit trail
        const inviteResult = await this.dispatchStudentInvitationInternal({
          application: updatedApp,
          studentId,
          userId,
          studentCode,
          temporaryPassword: generatedTemporaryPassword ?? undefined,
          actorUserId: input.actorUserId,
          originBaseUrl: input.originBaseUrl,
          now,
        });

        await this.store.insertHistory({
          applicationId: app.id,
          versionNumber: app.versionNumber,
          eventType: 'APPROVED_AND_ALLOCATED',
          actorType: 'HOSTEL_ADMIN',
          actorUserId: input.actorUserId,
          previousValuesJson: { status: app.status },
          newValuesJson: {
            status: 'APPROVED',
            studentCode,
            buildingName: calc.building?.name ?? calc.room.blockName,
            floorLabel: calc.floorLabel,
            roomNumber: calc.room.roomNumber,
            bedCode: bedCodesLabel,
            bedIds: calc.beds.map((b) => b.id),
            pricingBasis: calc.pricingBasis,
            feePlanName: calc.feePlan?.name ?? 'Direct Room/Bed Pricing',
            billingCycle: calc.billingCycle,
            calculatedPricePaise: calc.calculatedPricePaise,
            finalPricePaise: calc.finalPricePaise,
            priceAdjustmentReason: input.priceAdjustmentReason?.trim() || null,
            startDate: input.startDate,
            invoiceNumber: invoice.invoiceNumber ?? invoice.id,
            firstInvoiceAmountPaise: invoice.amountDuePaise,
          },
          notes:
            input.notes?.trim() ||
            `Confirmed admission, allocated Bed(s) ${bedCodesLabel}, agreed rate ${calc.finalPricePaise} paise (${calc.billingCycle}), generated invoice ${invoice.invoiceNumber ?? invoice.id}, and sent portal invitation.`,
          now,
        });

        const advancePayments = this.store.listAdvancePayments
          ? await this.store.listAdvancePayments(app.id)
          : [];
        const finalRequestedAdvance =
          input.requestedAdvancePaise !== undefined
            ? input.requestedAdvancePaise
            : (app.requestedAdvancePaise ?? 0);
        if (
          !Number.isInteger(finalRequestedAdvance) ||
          finalRequestedAdvance < 0 ||
          finalRequestedAdvance > 100_000_000
        ) {
          throw new AppError(
            'INVALID_ADVANCE_AMOUNT',
            'Requested advance amount must be a non-negative integer amount.',
            400
          );
        }
        const receivedAdvancePaise = advancePayments.reduce(
          (sum, p) => sum + p.amountPaise,
          0
        );
        if (finalRequestedAdvance < receivedAdvancePaise) {
          throw new AppError(
            'ADVANCE_BELOW_RECEIVED',
            'Requested advance cannot be less than already received advance.',
            409
          );
        }
        if (
          input.requestedAdvancePaise !== undefined &&
          input.requestedAdvancePaise !== (app.requestedAdvancePaise ?? 0)
        ) {
          await this.store.updateApplication(app.id, {
            requestedAdvancePaise: finalRequestedAdvance,
            updatedAt: now,
          });
        }
        const advanceSummary = computeAdvanceSummary(
          finalRequestedAdvance,
          advancePayments,
          calc.currency
        );

        return {
          idempotentReplay: false,
          application: updatedApp,
          studentId,
          studentCode,
          allocationId: allocation.id,
          invoice,
          advanceSummary,
          credentials: generatedTemporaryPassword
            ? {
                username: studentCode,
                temporaryPassword: generatedTemporaryPassword,
                mustResetPassword: true,
              }
            : null,
          invitation: {
            invitationId: inviteResult.invitationId,
            deliveryStatus: inviteResult.deliveryStatus,
            deliveryErrorSafe: inviteResult.deliveryErrorSafe,
            expiresAt: inviteResult.expiresAt,
          },
        };
      }
    );
  }

  async rejectApplication(input: {
    applicationId: string;
    actorUserId: string;
    reason: string;
    confirmPostApproval?: boolean;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'A rejection reason of at least 3 characters is required.',
        400
      );
    }
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Application not found.', 404);
    }
    const isPostApproval = app.status === 'APPROVED';
    if (isPostApproval && !input.confirmPostApproval) {
      throw new AppError(
        'POST_APPROVAL_CONFIRMATION_REQUIRED',
        'This application was previously APPROVED. Explicit confirmation is required to mark it REJECTED (student profile, bed allocation, and financial records will remain preserved).',
        409
      );
    }
    const now = new Date();
    await this.store.revokeActiveCorrectionsForApplication(app.id, now);
    if (app.linkedStudentId && !isPostApproval) {
      await this.store.releaseOtherActiveReservationsForStudent(
        app.linkedStudentId,
        null,
        now
      );
    }
    const updated = await this.store.updateApplication(app.id, {
      status: 'REJECTED',
      rejectedByUserId: input.actorUserId,
      rejectedAt: now,
      rejectionReason: reason,
      updatedAt: now,
    });
    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: app.versionNumber,
      eventType: 'REJECTED',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: {
        status: app.status,
        linkedStudentId: app.linkedStudentId,
      },
      newValuesJson: {
        status: 'REJECTED',
        rejectionReason: reason,
        postApprovalRejection: isPostApproval,
        studentRecordsPreserved: Boolean(app.linkedStudentId),
      },
      notes: reason,
      now,
    });
    return updated;
  }

  async deleteApplication(input: {
    applicationId: string;
    actorUserId: string;
    reason?: string | null;
  }): Promise<{ deletedApplicationId: string; applicationRef: string }> {
    const reason = input.reason?.trim() || null;
    const now = new Date();

    if (this.store.softDeleteApplicationSafe) {
      const result = await this.store.softDeleteApplicationSafe({
        applicationId: input.applicationId,
        actorUserId: input.actorUserId,
        reason,
        now,
      });
      if (!result.deleted) {
        throw new AppError(result.code, result.message, result.statusCode);
      }
      return {
        deletedApplicationId: input.applicationId,
        applicationRef: result.applicationRef,
      };
    }

    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError(
        'NOT_FOUND',
        'Student application not found or already deleted.',
        404
      );
    }

    await this.store.revokeActiveCorrectionsForApplication(app.id, now);
    await this.store.updateApplication(app.id, {
      deletedAt: now,
      deletedByUserId: input.actorUserId,
      deletionReason: reason,
      updatedAt: now,
    });
    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: app.versionNumber,
      eventType: 'APPLICATION_DELETED',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: {
        status: app.status,
        applicationRef: app.applicationRef,
        fullName: app.fullName,
        linkedStudentId: app.linkedStudentId,
      },
      newValuesJson: {
        deletedAt: now.toISOString(),
        deletionReason: reason,
        studentRecordsPreserved: Boolean(app.linkedStudentId),
      },
      notes: reason ?? 'Removed from Applications Queue by Hostel Admin.',
      now,
    });

    return {
      deletedApplicationId: app.id,
      applicationRef: app.applicationRef,
    };
  }

  // --- PART 5: Application Correction Workflow ---

  async requestApplicationCorrection(input: {
    applicationId: string;
    actorUserId: string;
    requestedFields: string[];
    reason: string;
    originBaseUrl: string;
    expiresHours?: number;
  }) {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Application not found.', 404);
    }
    if (app.status === 'REJECTED') {
      throw new AppError(
        'INVALID_STATUS',
        `Cannot request corrections after application is ${app.status}.`,
        409
      );
    }
    const isPostApproval = app.status === 'APPROVED';

    const fields = Array.from(
      new Set(
        input.requestedFields
          .map((f) => f.trim())
          .filter((f) => ALLOWED_CORRECTION_FIELDS.has(f))
      )
    );
    if (fields.length === 0) {
      throw new AppError(
        'INVALID_INPUT',
        'Select at least one valid field requiring correction.',
        400
      );
    }
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new AppError(
        'REASON_REQUIRED',
        'Correction reason is required.',
        400
      );
    }

    const now = new Date();
    await this.store.revokeActiveCorrectionsForApplication(app.id, now);
    if (app.linkedStudentId && !isPostApproval) {
      await this.store.releaseOtherActiveReservationsForStudent(
        app.linkedStudentId,
        null,
        now
      );
    }

    const rawToken = generateSecureOpaqueToken('corr_');
    const tokenHash = await hashOpaqueToken(rawToken);
    const hours = Math.max(1, input.expiresHours ?? this.correctionExpiryHours);
    const expiresAt = new Date(now.getTime() + hours * 3_600_000);

    const corrReq = await this.store.createCorrectionRequest({
      applicationId: app.id,
      requestedFieldsJson: fields,
      reason,
      tokenHash,
      expiresAt,
      requestedByUserId: input.actorUserId,
      now,
    });

    const updated = await this.store.updateApplication(app.id, {
      status: 'CORRECTION_REQUESTED',
      reviewedByUserId: input.actorUserId,
      reviewedAt: now,
      updatedAt: now,
    });

    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: app.versionNumber,
      eventType: 'CORRECTION_REQUESTED',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: {
        status: app.status,
        linkedStudentId: app.linkedStudentId,
      },
      newValuesJson: {
        requestedFields: fields,
        reason,
        postApprovalCorrection: isPostApproval,
        studentRecordsPreserved: Boolean(app.linkedStudentId),
      },
      notes: reason,
      now,
    });

    const corrUrl = this.buildTenantLink(
      input.originBaseUrl,
      `/correct/${encodeURIComponent(rawToken)}`
    );
    const idempKey = `corr-mail:${corrReq.id}`;
    const alreadySent = await this.store.findEmailDeliveryLog(idempKey);
    if (!alreadySent) {
      const mailRes = await this.mailer.sendMail({
        to: app.email,
        subject: `Action Required: Update your Hostel Application (${app.applicationRef})`,
        text: `Reason: ${reason}\nEditable fields: ${fields.join(', ')}\nSecure single-use correction link (expires in ${hours}h): ${corrUrl}`,
        html: `<p>Hello ${app.fullName},</p><p>The hostel administrator requested a correction for application <strong>${app.applicationRef}</strong>:</p><p>${reason}</p><p><a href="${corrUrl}">Update Requested Details</a> (valid ${hours} hours, single-use)</p>`,
        category: 'CORRECTION',
      });
      await this.store.recordEmailDeliveryLog({
        studentId: app.linkedStudentId,
        channel: 'EMAIL',
        recipient: app.email,
        subject: `Correction Request (${app.applicationRef})`,
        bodyRendered: `Correction link dispatched for fields: ${fields.join(', ')} [REDACTED_TOKEN]`,
        status: mailRes.ok ? 'SENT' : 'FAILED',
        idempotencyKey: idempKey,
        errorMessageSafe: mailRes.errorSafe ?? null,
        now,
      });
    }

    return {
      application: updated,
      correctionRequest: {
        id: corrReq.id,
        requestedFieldsJson: corrReq.requestedFieldsJson,
        reason: corrReq.reason,
        expiresAt: corrReq.expiresAt,
      },
    };
  }

  async reissueCorrectionLink(input: {
    applicationId: string;
    actorUserId: string;
    originBaseUrl: string;
    expiresHours?: number;
  }) {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app) throw new AppError('NOT_FOUND', 'Application not found.', 404);
    if (app.status !== 'CORRECTION_REQUESTED') {
      throw new AppError(
        'INVALID_STATUS',
        'Can only reissue correction links when application is in CORRECTION_REQUESTED state.',
        409
      );
    }
    const prevList = await this.store.listCorrectionRequestsForApplication(
      app.id
    );
    const latest = prevList[0];
    if (!latest) {
      throw new AppError(
        'NOT_FOUND',
        'No prior correction request found to reissue.',
        404
      );
    }
    return this.requestApplicationCorrection({
      applicationId: app.id,
      actorUserId: input.actorUserId,
      requestedFields: latest.requestedFieldsJson,
      reason: latest.reason,
      originBaseUrl: input.originBaseUrl,
      expiresHours: input.expiresHours,
    });
  }

  async getPublicCorrectionChallenge(rawToken: string) {
    const { corrReq, app } = await this.validateCorrectionTokenOrThrow(rawToken);
    const currentValues: Record<string, string> = {};
    for (const field of corrReq.requestedFieldsJson) {
      if (field === 'fullName') currentValues.fullName = app.fullName;
      else if (field === 'dateOfBirth')
        currentValues.dateOfBirth = app.dateOfBirth;
      else if (field === 'gender') currentValues.gender = app.gender;
      else if (field === 'mobile') currentValues.mobile = app.mobile;
      else if (field === 'email') currentValues.email = app.email;
      else if (field === 'residentialAddress')
        currentValues.residentialAddress = app.residentialAddress;
      else if (field === 'identityDocType')
        currentValues.identityDocType = app.identityDocType;
      else if (field === 'identityDocNumber') currentValues.identityDocNumber = '';
    }
    return {
      applicationRef: app.applicationRef,
      applicantName: app.fullName,
      reason: corrReq.reason,
      requestedFields: corrReq.requestedFieldsJson,
      currentValues,
      expiresAt: corrReq.expiresAt,
    };
  }

  private async validateCorrectionTokenOrThrow(rawToken: string) {
    const clean = rawToken.trim();
    if (!clean) {
      throw new AppError('CORRECTION_TOKEN_INVALID', 'Invalid correction link.', 404);
    }
    const tokenHash = await hashOpaqueToken(clean);
    const corrReq = await this.store.findCorrectionByTokenHash(tokenHash);
    if (!corrReq) {
      throw new AppError('CORRECTION_TOKEN_INVALID', 'Correction link not found.', 404);
    }
    if (corrReq.usedAt) {
      throw new AppError(
        'CORRECTION_TOKEN_USED',
        'This correction link has already been used.',
        409
      );
    }
    if (corrReq.revokedAt) {
      throw new AppError(
        'CORRECTION_TOKEN_REVOKED',
        'This correction link was replaced or revoked.',
        409
      );
    }
    if (new Date() > corrReq.expiresAt) {
      throw new AppError(
        'CORRECTION_TOKEN_EXPIRED',
        'This correction link has expired. Ask your hostel admin to reissue it.',
        410
      );
    }
    const app = await this.store.findApplicationById(corrReq.applicationId);
    if (!app) {
      throw new AppError('NOT_FOUND', 'Linked application not found.', 404);
    }
    return { corrReq, app };
  }

  async submitPublicCorrection(input: {
    rawToken: string;
    updates: Record<string, string>;
  }) {
    const { corrReq, app } = await this.validateCorrectionTokenOrThrow(
      input.rawToken
    );

    const allowedSet = new Set(corrReq.requestedFieldsJson);
    const previousValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};
    const patch: Record<string, unknown> = {};

    for (const [k, rawVal] of Object.entries(input.updates)) {
      if (!allowedSet.has(k)) {
        throw new AppError(
          'FIELD_EDIT_FORBIDDEN',
          `Field "${k}" was not requested for correction and cannot be modified.`,
          403
        );
      }
      const val = typeof rawVal === 'string' ? rawVal.trim() : '';
      if (!val) {
        throw new AppError(
          'INVALID_INPUT',
          `Correction field "${k}" cannot be blank.`,
          400
        );
      }

      if (k === 'identityDocNumber') {
        const effectiveType =
          typeof input.updates.identityDocType === 'string' &&
          input.updates.identityDocType.trim()
            ? input.updates.identityDocType.trim().toUpperCase()
            : app.identityDocType;
        previousValues.identityDocNumberMasked = app.identityDocNumberMasked;
        const masked = maskIdentityDocumentNumber(effectiveType, val);
        newValues.identityDocNumberMasked = masked;
        patch.identityDocNumberMasked = masked;
      } else if (k === 'email') {
        const lower = val.toLowerCase();
        if (!lower.includes('@')) {
          throw new AppError('INVALID_INPUT', 'Invalid email address.', 400);
        }
        previousValues.email = app.email;
        newValues.email = lower;
        patch.email = lower;
      } else if (k === 'gender' || k === 'identityDocType') {
        const upper = val ? val.toUpperCase() : null;
        previousValues[k] = (app as unknown as Record<string, unknown>)[k];
        newValues[k] = upper;
        patch[k] = upper;
      } else {
        previousValues[k] = (app as unknown as Record<string, unknown>)[k];
        newValues[k] = val;
        patch[k] = val;
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new AppError(
        'INVALID_INPUT',
        'No requested correction values provided.',
        400
      );
    }

    const now = new Date();
    const nextVersion = app.versionNumber + 1;
    const dupWarning = await this.store.findDuplicateCandidates({
      mobile: (patch.mobile as string | undefined) ?? app.mobile,
      email: (patch.email as string | undefined) ?? app.email,
      excludeApplicationId: app.id,
    });

    const updated = await this.store.updateApplication(app.id, {
      ...patch,
      duplicateWarningJson:
        dupWarning.matchingPhone || dupWarning.matchingEmail ? dupWarning : null,
      versionNumber: nextVersion,
      status: 'PENDING_REVIEW',
      updatedAt: now,
    });

    await this.store.markCorrectionUsed(corrReq.id, now);
    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: nextVersion,
      eventType: 'RESUBMITTED',
      actorType: 'APPLICANT',
      actorUserId: null,
      previousValuesJson: previousValues,
      newValuesJson: newValues,
      notes: 'Applicant submitted requested corrections.',
      now,
    });

    await this.store.insertAdminNotification({
      eventType: 'APPLICATION_CORRECTION_RESUBMITTED',
      title: `Correction Resubmitted: ${updated.applicationRef}`,
      message: `${updated.fullName} updated requested details and returned to Pending Review.`,
      entityType: 'student_applications',
      entityId: app.id,
      idempotencyKey: `corr-resub:${corrReq.id}`,
      now,
    });

    const confirmIdemp = `corr-confirm:${corrReq.id}`;
    if (!(await this.store.findEmailDeliveryLog(confirmIdemp))) {
      await this.mailer.sendMail({
        to: updated.email,
        subject: `Corrections Received (${updated.applicationRef})`,
        text: `Thank you ${updated.fullName}. Your updated application details for ${updated.applicationRef} are back under review.`,
        html: `<p>Thank you ${updated.fullName}. Your updated details for <strong>${updated.applicationRef}</strong> are back in Pending Review.</p>`,
        category: 'CONFIRMATION',
      });
      await this.store.recordEmailDeliveryLog({
        studentId: updated.linkedStudentId,
        channel: 'EMAIL',
        recipient: updated.email,
        subject: `Corrections Received (${updated.applicationRef})`,
        bodyRendered: 'Applicant notified that corrected submission is back under review.',
        status: 'SENT',
        idempotencyKey: confirmIdemp,
        errorMessageSafe: null,
        now,
      });
    }

    return updated;
  }

  // --- PART 6: Admission Approval -> Student Account & Invitation Workflow ---

  private async dispatchStudentInvitationInternal(input: {
    application: StudentApplicationRecord;
    studentId: string;
    userId: string;
    studentCode?: string;
    temporaryPassword?: string;
    actorUserId: string;
    originBaseUrl: string;
    expiresHours?: number;
    now: Date;
  }): Promise<{
    invitationId: string;
    expiresAt: Date;
    deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
    deliveryErrorSafe: string | null;
  }> {
    await this.store.revokeActiveInvitationsForStudent(
      input.studentId,
      input.now
    );

    const rawToken = generateSecureOpaqueToken('inv_');
    const tokenHash = await hashOpaqueToken(rawToken);
    const hours = Math.max(1, input.expiresHours ?? this.invitationExpiryHours);
    const expiresAt = new Date(input.now.getTime() + hours * 3_600_000);

    const invitation = await this.store.createInvitation({
      applicationId: input.application.id,
      studentId: input.studentId,
      userId: input.userId,
      email: input.application.email,
      tokenHash,
      expiresAt,
      invitedByUserId: input.actorUserId,
      now: input.now,
    });

    const activateUrl = this.buildTenantLink(
      input.originBaseUrl,
      `/activate/${encodeURIComponent(rawToken)}`
    );
    const loginUrl = this.buildTenantLink(
      input.originBaseUrl,
      '/student/login'
    );
    const credentialLineText = input.temporaryPassword
      ? `\nUsername: ${input.studentCode ?? ''}\nTemporary Password: ${input.temporaryPassword}\nSign in at: ${loginUrl} (you will be asked to change your password on first login).`
      : `\nUsername: ${input.studentCode ?? ''}\nSign in at: ${loginUrl} or set a new password using this link (expires in ${hours}h): ${activateUrl}`;
    const credentialLineHtml = input.temporaryPassword
      ? `<p><strong>Username:</strong> <code>${input.studentCode ?? ''}</code><br/><strong>Temporary Password:</strong> <code>${input.temporaryPassword}</code></p><p><a href="${loginUrl}">Sign in to Student Portal</a> (you will be required to change your password on first login).</p>`
      : `<p><strong>Username:</strong> <code>${input.studentCode ?? ''}</code></p><p><a href="${activateUrl}">Set / Reset Student Portal Password</a> (expires in ${hours}h) or <a href="${loginUrl}">Sign in to Student Portal</a>.</p>`;

    const mailRes = await this.mailer.sendMail({
      to: input.application.email,
      subject: `Student Portal Access (${input.application.applicationRef})`,
      text: `Congratulations ${input.application.fullName}! Your hostel admission (${input.application.applicationRef}) is approved and your bed is allocated.${credentialLineText}`,
      html: `<p>Hello ${input.application.fullName},</p><p>Your hostel admission <strong>${input.application.applicationRef}</strong> is approved and your accommodation has been allocated.</p>${credentialLineHtml}`,
      category: 'INVITATION',
    });

    const nextStatus = mailRes.ok ? 'SENT' : 'FAILED';
    const deliveryErrorSafe = mailRes.errorSafe
      ? sanitizeSensitiveText(mailRes.errorSafe).slice(0, 200)
      : null;

    await this.store.updateInvitation(invitation.id, {
      deliveryStatus: nextStatus,
      deliveryErrorSafe,
      lastAttemptAt: input.now,
    });

    await this.store.recordEmailDeliveryLog({
      studentId: input.studentId,
      channel: 'EMAIL',
      recipient: input.application.email,
      subject: `Student Invitation (${input.application.applicationRef})`,
      bodyRendered: 'Single-use student invitation link generated [REDACTED_TOKEN]',
      status: mailRes.ok ? 'SENT' : 'FAILED',
      idempotencyKey: `inv-mail:${invitation.id}`,
      errorMessageSafe: deliveryErrorSafe,
      now: input.now,
    });

    await this.store.insertHistory({
      applicationId: input.application.id,
      versionNumber: input.application.versionNumber,
      eventType: 'INVITATION_SENT',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: null,
      newValuesJson: {
        invitationId: invitation.id,
        deliveryStatus: nextStatus,
      },
      notes: mailRes.ok
        ? 'Student activation invitation sent.'
        : 'Invitation created; email delivery failed (retryable).',
      now: input.now,
    });

    return {
      invitationId: invitation.id,
      expiresAt,
      deliveryStatus: nextStatus,
      deliveryErrorSafe,
    };
  }

  async createOrResendStudentInvitation(input: {
    applicationId: string;
    actorUserId: string;
    originBaseUrl: string;
    expiresHours?: number;
  }): Promise<{
    invitationId: string;
    studentId: string;
    deliveryStatus: string;
    deliveryErrorSafe: string | null;
  }> {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }
    if (app.status !== 'APPROVED' || !app.linkedStudentId) {
      throw new AppError(
        'APPROVAL_REQUIRED',
        'Confirm admission and allocate a bed before managing invitations.',
        409
      );
    }

    const [existingUser, linkedStudent] = await Promise.all([
      this.store.findStudentUserByEmail(app.email),
      this.billingStore.findStudentById(app.linkedStudentId),
    ]);
    if (!existingUser || !linkedStudent) {
      throw new AppError(
        'ACCOUNT_LINK_ERROR',
        'Unable to resolve linked student user.',
        500
      );
    }

    const now = new Date();
    const res = await this.dispatchStudentInvitationInternal({
      application: app,
      studentId: app.linkedStudentId,
      userId: existingUser.userId,
      studentCode: linkedStudent.studentCode,
      actorUserId: input.actorUserId,
      originBaseUrl: input.originBaseUrl,
      expiresHours: input.expiresHours,
      now,
    });

    return {
      invitationId: res.invitationId,
      studentId: app.linkedStudentId,
      deliveryStatus: res.deliveryStatus,
      deliveryErrorSafe: res.deliveryErrorSafe,
    };
  }

  async resetStudentPassword(input: {
    applicationId: string;
    actorUserId: string;
    originBaseUrl: string;
    temporaryPassword?: string;
  }): Promise<{
    username: string;
    temporaryPassword: string;
    mustResetPassword: true;
    deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
    deliveryErrorSafe: string | null;
  }> {
    const app = await this.store.findApplicationById(input.applicationId);
    if (!app || app.deletedAt) {
      throw new AppError('NOT_FOUND', 'Student application not found.', 404);
    }
    if (app.status !== 'APPROVED' || !app.linkedStudentId) {
      throw new AppError(
        'APPROVAL_REQUIRED',
        'Approve admission and allocate a bed before resetting student credentials.',
        409
      );
    }
    const [existingUser, linkedStudent] = await Promise.all([
      this.store.findStudentUserByEmail(app.email),
      this.billingStore.findStudentById(app.linkedStudentId),
    ]);
    if (!existingUser || !linkedStudent) {
      throw new AppError(
        'ACCOUNT_LINK_ERROR',
        'Unable to resolve linked student account.',
        500
      );
    }
    if (linkedStudent.residencyStatus !== 'ACTIVE' || !linkedStudent.currentAllocation) {
      throw new AppError(
        'STUDENT_INACTIVE_OR_UNALLOCATED',
        'Only active residents with a valid bed allocation can have login credentials reset.',
        409
      );
    }
    if (!this.store.resetStudentUserPassword) {
      throw new AppError(
        'UNSUPPORTED_OPERATION',
        'Password reset is not supported by this repository.',
        500
      );
    }

    const now = new Date();
    let temporaryPassword: string;
    if (input.temporaryPassword !== undefined) {
      const candidate = input.temporaryPassword;
      if (
        !candidate ||
        candidate.trim().length === 0 ||
        candidate.length < 8 ||
        candidate.length > 128
      ) {
        throw new AppError(
          'INVALID_INPUT',
          'Temporary password must be between 8 and 128 characters.',
          400
        );
      }
      temporaryPassword = candidate;
    } else {
      temporaryPassword = generateTemporaryPassword();
    }
    const passwordHash = await hashPassword(temporaryPassword);

    await this.store.resetStudentUserPassword({
      userId: existingUser.userId,
      passwordHash,
      now,
    });

    const inviteResult = await this.dispatchStudentInvitationInternal({
      application: app,
      studentId: linkedStudent.studentId,
      userId: existingUser.userId,
      studentCode: linkedStudent.studentCode,
      temporaryPassword,
      actorUserId: input.actorUserId,
      originBaseUrl: input.originBaseUrl,
      now,
    });

    await this.store.insertHistory({
      applicationId: app.id,
      versionNumber: app.versionNumber,
      eventType: 'STUDENT_PASSWORD_RESET',
      actorType: 'HOSTEL_ADMIN',
      actorUserId: input.actorUserId,
      previousValuesJson: null,
      newValuesJson: {
        studentCode: linkedStudent.studentCode,
        mustResetPassword: true,
        deliveryStatus: inviteResult.deliveryStatus,
      },
      notes: 'Admin reset student temporary password (sessions revoked).',
      now,
    });

    return {
      username: linkedStudent.studentCode,
      temporaryPassword,
      mustResetPassword: true,
      deliveryStatus: inviteResult.deliveryStatus,
      deliveryErrorSafe: inviteResult.deliveryErrorSafe,
    };
  }

  async getPublicInvitationDetails(rawToken: string) {
    const { inv } = await this.validateInvitationTokenOrThrow(rawToken);
    const settings = await this.store.getHostelSettings();
    return {
      hostelName: settings?.hostelName ?? 'Hostel Student Portal',
      emailHint: inv.email.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) =>
        `${a}${'*'.repeat(Math.min(5, b.length))}${c}`
      ),
      expiresAt: inv.expiresAt,
    };
  }

  private async validateInvitationTokenOrThrow(rawToken: string): Promise<{
    inv: StudentInvitationRecord;
  }> {
    const clean = rawToken.trim();
    if (!clean) {
      throw new AppError('INVITATION_INVALID', 'Invalid activation link.', 404);
    }
    const tokenHash = await hashOpaqueToken(clean);
    const inv = await this.store.findInvitationByTokenHash(tokenHash);
    if (!inv) {
      throw new AppError('INVITATION_INVALID', 'Activation link not found.', 404);
    }
    if (inv.usedAt) {
      throw new AppError(
        'INVITATION_USED',
        'This activation link has already been used.',
        409
      );
    }
    if (inv.revokedAt) {
      throw new AppError(
        'INVITATION_REVOKED',
        'This activation link was superseded by a newer invitation.',
        409
      );
    }
    if (new Date() > inv.expiresAt) {
      throw new AppError(
        'INVITATION_EXPIRED',
        'This activation link has expired. Ask your hostel administrator to resend.',
        410
      );
    }
    return { inv };
  }

  async activateStudentInvitation(input: {
    rawToken: string;
    email: string;
    dateOfBirth?: string | null;
    password: string;
  }) {
    const { inv } = await this.validateInvitationTokenOrThrow(input.rawToken);
    if (input.email.trim().toLowerCase() !== inv.email.trim().toLowerCase()) {
      throw new AppError(
        'IDENTITY_VERIFICATION_FAILED',
        'Email does not match the invited student record.',
        403
      );
    }
    const student = await this.billingStore.findStudentById(inv.studentId);
    if (!student) {
      throw new AppError('NOT_FOUND', 'Student profile missing.', 404);
    }
    if (inv.applicationId) {
      const app = await this.store.findApplicationById(inv.applicationId);
      if (
        app &&
        input.dateOfBirth &&
        input.dateOfBirth.trim() !== app.dateOfBirth
      ) {
        throw new AppError(
          'IDENTITY_VERIFICATION_FAILED',
          'Date of birth verification failed.',
          403
        );
      }
    }

    if (input.password.length < 8) {
      throw new AppError(
        'WEAK_PASSWORD',
        'Password must be at least 8 characters.',
        400
      );
    }

    const executeActivate = async () => {
      if (this.options.entitlements) {
        const activeCount = await this.billingStore.countActiveStudentAccounts();
        await this.options.entitlements.assertCanActivateStudentAccount(
          this.options.tenantId,
          activeCount
        );
      }

      const now = new Date();
      const passwordHash = await hashPassword(input.password);
      await this.store.activateInvitedStudentAccount({
        userId: inv.userId,
        passwordHash,
        now,
      });
      await this.store.updateInvitation(inv.id, { usedAt: now });

      if (inv.applicationId) {
        await this.store.insertHistory({
          applicationId: inv.applicationId,
          versionNumber: 1,
          eventType: 'ACCOUNT_ACTIVATED',
          actorType: 'APPLICANT',
          actorUserId: null,
          previousValuesJson: { accountStatus: 'INVITED' },
          newValuesJson: { accountStatus: 'ACTIVE', residencyStatus: 'APPLICANT' },
          notes: 'Student activated portal login (awaiting bed allocation).',
          now,
        });
      }

      return {
        activated: true,
        studentId: student.studentId,
        studentCode: student.studentCode,
        residencyStatus: student.residencyStatus,
      };
    };

    return runWithTenantCapacityLock(
      this.options.tenantId,
      'ACTIVE_STUDENTS',
      executeActivate
    );
  }

  // --- PART 7: Temporary Bed Reservations & Confirmed Bed Allocation ---

  async listReservations() {
    await this.store.expireStaleReservations(new Date());
    return this.store.listReservations();
  }

  async createBedReservation(input: {
    actorUserId: string;
    studentId: string;
    bedId: string;
    hoursValid?: number;
    notes?: string | null;
  }): Promise<BedReservationRecord> {
    return runWithTenantCapacityLock(
      this.options.tenantId,
      'ACTIVE_STUDENTS',
      async () => {
        await this.store.expireStaleReservations(new Date());

        const [student, bed] = await Promise.all([
          this.billingStore.findStudentById(input.studentId),
          this.billingStore.findBedById(input.bedId),
        ]);
        if (!student) {
          throw new AppError('NOT_FOUND', 'Student not found.', 404);
        }
        if (!bed) {
          throw new AppError('NOT_FOUND', 'Bed not found.', 404);
        }
        const room = await this.billingStore.findRoomById(bed.roomId);
        if (!room || room.status === 'INACTIVE' || room.status === 'MAINTENANCE') {
          throw new AppError(
            'ROOM_UNAVAILABLE',
            'Room is inactive or under maintenance.',
            409
          );
        }
        if (room.buildingId) {
          const bld = await this.billingStore.findBuildingById(room.buildingId);
          if (bld && !bld.isActive) {
            throw new AppError(
              'BUILDING_INACTIVE',
              'Building is inactive and cannot accept reservations.',
              409
            );
          }
        }

        if (bed.status === 'OCCUPIED' || bed.status === 'MAINTENANCE') {
          throw new AppError(
            'BED_UNAVAILABLE',
            `Bed is currently ${bed.status}.`,
            409
          );
        }

        const activeRes = await this.store.findActiveReservationForBed(bed.id);
        if (activeRes) {
          throw new AppError(
            'BED_ALREADY_RESERVED',
            'This bed already has an active temporary reservation.',
            409
          );
        }

        const now = new Date();
        const hours = Math.max(1, input.hoursValid ?? this.reservationExpiryHours);
        const expiresAt = new Date(now.getTime() + hours * 3_600_000);
        const reservation = await this.store.createReservation({
          studentId: student.studentId,
          bedId: bed.id,
          reservedByUserId: input.actorUserId,
          expiresAt,
          notes: input.notes?.trim() || null,
          now,
        });
        await this.store.syncBedStatus(bed.id, 'RESERVED');
        return reservation;
      }
    );
  }

  async releaseReservation(reservationId: string) {
    const res = await this.store.findReservationById(reservationId);
    if (!res) throw new AppError('NOT_FOUND', 'Reservation not found.', 404);
    if (res.status !== 'ACTIVE') {
      return res;
    }
    const now = new Date();
    const updated = await this.store.updateReservation(res.id, {
      status: 'RELEASED',
      updatedAt: now,
    });
    const bed = await this.billingStore.findBedById(res.bedId);
    if (bed && bed.status === 'RESERVED') {
      await this.store.syncBedStatus(bed.id, 'VACANT');
    }
    return updated;
  }

  async previewConfirmedAllocation(input: {
    studentId: string;
    bedId: string;
    feePlanId: string;
    startDate: string;
  }): Promise<{
    studentName: string;
    building: BuildingRecord | null;
    room: RoomRecord;
    bed: BedRecord;
    feePlan: FeePlanRecord;
    billingCycle: BillingCycle;
    standardCycleRatePaise: number;
    activeOverride: FeeOverrideRecord | null;
    applicableRatePaise: number;
    periodStart: string;
    periodEnd: string;
    stayDays: number;
    totalPeriodDays: number;
    firstInvoiceAmountPaise: number;
    isProRata: boolean;
    currency: string;
  }> {
    parseIsoDateToEpochDay(input.startDate);
    await this.store.expireStaleReservations(new Date());

    const [student, bed, feePlan] = await Promise.all([
      this.billingStore.findStudentById(input.studentId),
      this.billingStore.findBedById(input.bedId),
      this.billingStore.findFeePlanById(input.feePlanId),
    ]);
    if (!student) throw new AppError('NOT_FOUND', 'Student not found.', 404);
    if (!bed) throw new AppError('NOT_FOUND', 'Bed not found.', 404);
    if (!feePlan) throw new AppError('NOT_FOUND', 'Fee plan not found.', 404);

    const room = await this.billingStore.findRoomById(bed.roomId);
    if (!room) throw new AppError('NOT_FOUND', 'Room not found.', 404);
    if (room.status === 'INACTIVE' || room.status === 'MAINTENANCE') {
      throw new AppError(
        'ROOM_UNAVAILABLE',
        `Room ${room.roomNumber} is ${room.status}.`,
        409
      );
    }

    const building = room.buildingId
      ? await this.billingStore.findBuildingById(room.buildingId)
      : null;
    if (building && !building.isActive) {
      throw new AppError(
        'BUILDING_INACTIVE',
        `Building ${building.name} is inactive.`,
        409
      );
    }

    if (
      bed.status === 'OCCUPIED' &&
      bed.assignedStudentId &&
      bed.assignedStudentId !== student.studentId
    ) {
      throw new AppError(
        'BED_ALREADY_OCCUPIED',
        'Selected bed is already occupied.',
        409
      );
    }
    const activeRes = await this.store.findActiveReservationForBed(bed.id);
    if (activeRes && activeRes.studentId !== student.studentId) {
      throw new AppError(
        'BED_RESERVED_BY_OTHER',
        'Selected bed is temporarily reserved for another student.',
        409
      );
    }

    const pricingRule = await this.billingService.resolveAccommodationPricing({
      billingCycle: feePlan.billingCycle,
      onDate: input.startDate,
      buildingId: room.buildingId,
      roomType: room.roomType,
      roomId: room.id,
      bedId: bed.id,
    });
    const standardCycleRatePaise =
      pricingRule?.amountPaise ?? feePlan.defaultAmountPaise;

    const overrides = await this.billingStore.listOverrides(student.studentId);
    const startDay = parseIsoDateToEpochDay(input.startDate);
    const activeOverride =
      overrides.find((o) => {
        if (!o.isActive) return false;
        const fromOk = parseIsoDateToEpochDay(o.effectiveFrom) <= startDay;
        const toOk =
          !o.effectiveTo || parseIsoDateToEpochDay(o.effectiveTo) >= startDay;
        return fromOk && toOk;
      }) ?? null;

    const applicableRatePaise = activeOverride
      ? activeOverride.adjustedAmountPaise
      : standardCycleRatePaise;

    const bounds = resolveBillingPeriodBounds(
      feePlan.billingCycle,
      input.startDate
    );
    const totalPeriodDays = daysBetweenInclusive(
      bounds.periodStart,
      bounds.periodEnd
    );
    const stayDays = daysBetweenInclusive(input.startDate, bounds.periodEnd);
    const baseChargePaise =
      stayDays >= totalPeriodDays
        ? applicableRatePaise
        : calculateProRata({
            eventType: 'ADMISSION',
            billingCycle: feePlan.billingCycle,
            periodStart: bounds.periodStart,
            periodEnd: bounds.periodEnd,
            effectiveDate: input.startDate,
            previousAccommodationLabel: null,
            previousRatePaise: 0,
            newAccommodationLabel: `${room.roomNumber}/${bed.bedCode}`,
            newRatePaise: applicableRatePaise,
            baselineBilledPaise: 0,
          }).netAdjustmentPaise;

    const discountPaise = !activeOverride ? feePlan.defaultDiscountPaise : 0;
    const firstInvoiceAmountPaise = Math.max(0, baseChargePaise - discountPaise);

    return {
      studentName: student.fullName,
      building,
      room,
      bed,
      feePlan,
      billingCycle: feePlan.billingCycle,
      standardCycleRatePaise,
      activeOverride,
      applicableRatePaise,
      periodStart: bounds.periodStart,
      periodEnd: bounds.periodEnd,
      stayDays,
      totalPeriodDays,
      firstInvoiceAmountPaise,
      isProRata: stayDays < totalPeriodDays,
      currency: feePlan.currency,
    };
  }

  async confirmBedAllocationAndInvoice(input: {
    actorUserId: string;
    studentId: string;
    bedId: string;
    feePlanId: string;
    startDate: string;
    dueDate: string;
    idempotencyKey?: string | null;
    notes?: string | null;
    requestId?: string | null;
  }): Promise<{
    allocationId: string;
    invoice: InvoiceRecord;
    releasedReservationBedIds: string[];
  }> {
    const idemp =
      input.idempotencyKey?.trim() ||
      `alloc-confirm:${input.studentId}:${input.bedId}:${input.startDate}`;

    return runWithTenantCapacityLock(
      this.options.tenantId,
      'ACTIVE_STUDENTS',
      async () => {
        // Idempotent fast-path: repeated confirm returns same allocation + invoice
        const existingAlloc =
          await this.billingStore.findAllocationByIdempotencyKey(idemp);
        if (existingAlloc) {
          const existingInv =
            await this.billingStore.findInvoiceByIdempotencyKey(
              `alloc-inv:${idemp}`
            );
          if (existingInv) {
            return {
              allocationId: existingAlloc.id,
              invoice: existingInv,
              releasedReservationBedIds: [],
            };
          }
          const preview = await this.previewConfirmedAllocation({
            studentId: input.studentId,
            bedId: input.bedId,
            feePlanId: input.feePlanId,
            startDate: input.startDate,
          });
          const invoice = await this.billingService.generateStudentInvoice({
            actorUserId: input.actorUserId,
            studentId: input.studentId,
            billingCycle: preview.billingCycle,
            periodAnchorDate: input.startDate,
            dueDate: input.dueDate,
            idempotencyKey: `alloc-inv:${idemp}`,
            requestId: input.requestId,
          });
          return {
            allocationId: existingAlloc.id,
            invoice,
            releasedReservationBedIds: [],
          };
        }

        const student = await this.billingStore.findStudentById(input.studentId);
        if (!student) {
          throw new AppError('NOT_FOUND', 'Student not found.', 404);
        }
        if (student.currentAllocation) {
          throw new AppError(
            'STUDENT_ALREADY_ALLOCATED',
            'Student already holds an active bed allocation. Use Room/Bed Transfer or Checkout.',
            409
          );
        }
        if (student.accountStatus !== 'ACTIVE' && this.options.entitlements) {
          // If student account is not yet active, check capacity strictly.
          // Already ACTIVE student accounts awaiting bed already hold their slot and are NOT double-counted.
          const activeCount =
            await this.billingStore.countActiveStudentAccounts();
          await this.options.entitlements.assertCanActivateStudentAccount(
            this.options.tenantId,
            activeCount
          );
        }

        const preview = await this.previewConfirmedAllocation({
          studentId: input.studentId,
          bedId: input.bedId,
          feePlanId: input.feePlanId,
          startDate: input.startDate,
        });

        const now = new Date();
        // Confirm reservation if this student holds one on target bed; release any other candidate beds
        const activeRes = await this.store.findActiveReservationForBed(
          preview.bed.id
        );
        if (activeRes && activeRes.studentId === student.studentId) {
          await this.store.updateReservation(activeRes.id, {
            status: 'CONFIRMED',
            updatedAt: now,
          });
        }
        const releasedReservationBedIds =
          await this.store.releaseOtherActiveReservationsForStudent(
            student.studentId,
            activeRes?.id ?? null,
            now
          );

        // Assign selected fee plan with resolved cycle price
        await this.billingService.assignFeePlanToStudent({
          actorUserId: input.actorUserId,
          studentId: student.studentId,
          feePlanId: preview.feePlan.id,
          effectiveFrom: input.startDate,
          requestId: input.requestId,
        });

        // Commit atomic bed allocation & transition student residencyStatus -> ACTIVE
        const { allocation } =
          await this.billingService.recordAllocationAndPreviewProRata({
            actorUserId: input.actorUserId,
            studentId: student.studentId,
            eventType: 'ADMISSION',
            effectiveDate: input.startDate,
            newRoomId: preview.room.id,
            newBedId: preview.bed.id,
            billingCycle: preview.feePlan.billingCycle,
            notes: input.notes ?? 'Confirmed admission bed allocation',
            idempotencyKey: idemp,
            requestId: input.requestId,
          });

        // Generate first invoice strictly idempotently reusing Stage 04 engine
        const invoice = await this.billingService.generateStudentInvoice({
          actorUserId: input.actorUserId,
          studentId: student.studentId,
          billingCycle: preview.billingCycle,
          periodAnchorDate: input.startDate,
          dueDate: input.dueDate,
          idempotencyKey: `alloc-inv:${idemp}`,
          requestId: input.requestId,
        });

        return {
          allocationId: allocation.id,
          invoice,
          releasedReservationBedIds,
        };
      }
    );
  }

  // --- Notifications & Student Portal ---

  async listAdminNotifications() {
    return this.store.listAdminNotifications(50);
  }

  async markAdminNotificationRead(id: string) {
    await this.store.markAdminNotificationRead(id);
  }

  async getStudentPortalSnapshot(userId: string) {
    return this.store.getStudentPortalData(userId);
  }

  async updateStudentOwnName(_input: {
    userId: string;
    fullName: string;
  }): Promise<{ fullName: string }> {
    throw new AppError(
      'FORBIDDEN',
      'Students cannot edit profile identity details. Contact your Hostel Admin.',
      403
    );
  }

  async downloadStudentOwnDocument(input: {
    userId: string;
    documentId: string;
  }): Promise<{
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }> {
    if (!this.store.findLinkedApplicationIdForStudentUser) {
      throw new AppError(
        'UNSUPPORTED_OPERATION',
        'Student document lookup is not supported by this repository.',
        500
      );
    }
    const applicationId =
      await this.store.findLinkedApplicationIdForStudentUser(input.userId);
    if (!applicationId) {
      throw new AppError('NOT_FOUND', 'Authorized document not found.', 404);
    }
    return this.downloadAuthorizedDocument({
      applicationId,
      documentId: input.documentId,
    });
  }

  private buildTenantLink(originBaseUrl: string, relativePath: string): string {
    const cleanBase = originBaseUrl.replace(/\/+$/, '');
    const isLocal =
      cleanBase.includes('localhost') || cleanBase.includes('127.0.0.1');
    if (isLocal) {
      return `${cleanBase}/hostel/${encodeURIComponent(
        this.options.tenantSlug
      )}${relativePath}`;
    }
    return `${cleanBase}${relativePath}`;
  }
}
