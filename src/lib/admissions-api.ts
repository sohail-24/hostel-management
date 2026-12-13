import {
  getTenantApiPrefix,
  type BedDto,
  type BillingCycle,
  type BuildingDto,
  type FeeOverrideDto,
  type FeePlanDto,
  type RoomDto,
} from './hostel-billing-api';

export type QrTokenType = 'PERMANENT' | 'CAMPAIGN';
export type QrTokenStatus = 'ACTIVE' | 'PAUSED' | 'REVOKED';
export type StudentApplicationStatus =
  | 'PENDING_REVIEW'
  | 'UNDER_REVIEW'
  | 'CORRECTION_REQUESTED'
  | 'APPROVED'
  | 'REJECTED';
export type ApplicationDocKind =
  | 'PHOTO'
  | 'IDENTITY_DOCUMENT'
  | 'SUPPORTING_DOCUMENT';

export interface AdmissionQrTokenDto {
  id: string;
  tokenType: QrTokenType;
  publicToken: string;
  campaignName: string;
  description: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  status: QrTokenStatus;
  internalNotes: string | null;
  submissionCount: number;
  lastSubmittedAt: string | null;
  createdAt: string;
}

export interface DuplicateWarningDto {
  matchingPhone: boolean;
  matchingEmail: boolean;
  matchedApplicationIds: string[];
  matchedStudentIds: string[];
}

export interface StudentApplicationDto {
  id: string;
  applicationRef: string;
  qrTokenId: string | null;
  sourceType: string;
  campaignNameSnapshot: string | null;
  status: StudentApplicationStatus;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  mobile: string;
  email: string;
  residentialAddress: string;
  identityDocType: string;
  identityDocNumberMasked: string;
  duplicateWarningJson: DuplicateWarningDto | null;
  versionNumber: number;
  rejectionReason: string | null;
  linkedStudentId: string | null;
  submittedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationDocumentMetaDto {
  id: string;
  applicationId: string;
  docKind: ApplicationDocKind;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  retentionUntil: string | null;
  createdAt: string;
}

export interface ApplicationHistoryDto {
  id: string;
  applicationId: string;
  versionNumber: number;
  eventType: string;
  actorType: string;
  previousValuesJson: Record<string, unknown> | null;
  newValuesJson: Record<string, unknown> | null;
  notes: string | null;
  createdAt: string;
}

export interface ApplicationCorrectionMetaDto {
  id: string;
  requestedFieldsJson: string[];
  reason: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface StudentInvitationMetaDto {
  id: string;
  studentId: string;
  email: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
  deliveryErrorSafe: string | null;
  attemptCount: number;
  lastAttemptAt: string | null;
  createdAt: string;
}

export interface BedReservationDto {
  id: string;
  studentId: string;
  bedId: string;
  status: 'ACTIVE' | 'EXPIRED' | 'RELEASED' | 'CONFIRMED';
  expiresAt: string;
  notes: string | null;
  createdAt: string;
}

export interface AdminAlertDto {
  id: string;
  category: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AllocationOptionsBuildingDto extends BuildingDto {
  allFloors: string[];
  eligibleFloors: string[];
  eligibleBedsCount: number;
}

export interface AllocationOptionsRoomDto extends RoomDto {
  occupiedCount: number;
  availableBedsCount: number;
  occupiedGenders: string[];
  isEligible: boolean;
  ineligibleReason: string | null;
}

export interface AllocationOptionsBedDto extends BedDto {
  isEligible: boolean;
  ineligibleReason: string | null;
  reservedForThisApplicant: boolean;
}

export interface ApplicationAllocationOptionsDto {
  applicationId: string;
  applicantGender: string;
  buildings: AllocationOptionsBuildingDto[];
  rooms: AllocationOptionsRoomDto[];
  beds: AllocationOptionsBedDto[];
  feePlans: FeePlanDto[];
  hasAnyEligibleBed: boolean;
  unassignedRoomsNeedingReconciliation?: Array<{
    id: string;
    roomNumber: string;
    floorLabel: string;
    blockName: string;
  }>;
}

export type AdvancePaymentStatus =
  | 'NOT_REQUESTED'
  | 'PAYMENT_PENDING'
  | 'PARTIALLY_RECEIVED'
  | 'FULLY_RECEIVED';

export interface ApplicationAdvancePaymentDto {
  id: string;
  applicationId: string;
  studentId: string | null;
  amountPaise: number;
  currency: string;
  paymentDate: string;
  paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI_MANUAL' | string;
  referenceNumber: string | null;
  remarks: string | null;
  idempotencyKey: string | null;
  recordedByUserId: string | null;
  createdAt: string;
}

export interface ApplicationAdvanceSummaryDto {
  requestedAdvancePaise: number;
  receivedAdvancePaise: number;
  outstandingAdvancePaise: number;
  advanceStatus: AdvancePaymentStatus;
  currency: string;
  payments: ApplicationAdvancePaymentDto[];
}

export interface AdmissionPreviewDto {
  applicationId: string;
  applicationRef: string;
  applicantName: string;
  applicantGender: string;
  building: BuildingDto;
  floorLabel: string;
  room: RoomDto;
  bed: BedDto;
  beds: BedDto[];
  bedPrices: Array<{
    bedId: string;
    bedCode: string;
    amountPaise: number;
    scope: string;
  }>;
  pricingBasis: 'PER_BED' | 'PER_ROOM';
  selectedBedCount: number;
  feePlan: FeePlanDto | null;
  billingCycle: BillingCycle;
  startDate: string;
  standardCycleRatePaise: number;
  calculatedPricePaise: number;
  finalPricePaise: number;
  activeOverride: FeeOverrideDto | null;
  applicableRatePaise: number;
  discountPaise: number;
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  stayDays: number;
  totalPeriodDays: number;
  firstInvoiceAmountPaise: number;
  nextMonthlyPaymentDate?: string;
  isProRata: boolean;
  currency: string;
  advanceSummary?: ApplicationAdvanceSummaryDto;
}

export interface AllocationPreviewDto {
  studentName: string;
  building: BuildingDto | null;
  room: RoomDto;
  bed: BedDto;
  feePlan: FeePlanDto;
  billingCycle: BillingCycle;
  standardCycleRatePaise: number;
  activeOverride: FeeOverrideDto | null;
  applicableRatePaise: number;
  periodStart: string;
  periodEnd: string;
  stayDays: number;
  totalPeriodDays: number;
  firstInvoiceAmountPaise: number;
  nextMonthlyPaymentDate?: string;
  isProRata: boolean;
  currency: string;
  advanceSummary?: ApplicationAdvanceSummaryDto;
}

export interface PublicQrRegistrationMeta {
  hostelName: string;
  tagline: string | null;
  tokenType: QrTokenType;
  campaignName: string;
  description: string | null;
  maxDocumentBytes: number;
  acceptedMimeTypes: string[];
  identityDocOptions: Array<{ value: string; label: string }>;
}

export interface PublicCorrectionChallengeDto {
  applicationRef: string;
  applicantName: string;
  reason: string;
  requestedFields: string[];
  currentValues: Record<string, string>;
  expiresAt: string;
}

export interface PublicInvitationInfoDto {
  hostelName: string;
  emailHint: string;
  expiresAt: string;
}

export interface StudentPortalSnapshotDto {
  hostel: {
    hostelName: string;
    tagline: string | null;
    primaryColor: string | null;
    supportEmail: string | null;
    supportPhone: string | null;
    addressLine: string | null;
  } | null;
  profile: {
    studentId: string;
    userId: string;
    studentCode: string;
    fullName: string;
    email: string;
    phone: string | null;
    dateOfBirth: string | null;
    gender: string | null;
    residentialAddress: string | null;
    residencyStatus: 'APPLICANT' | 'ACTIVE' | 'CHECKED_OUT' | 'SUSPENDED';
    accountStatus: string;
    checkInDate: string | null;
    applicationStatus: string | null;
    applicationRef: string | null;
  } | null;
  accommodation: {
    buildingName: string | null;
    buildingCode: string | null;
    floorLabel: string | null;
    roomNumber: string | null;
    roomType: string | null;
    occupancyPolicy: string | null;
    bedCode: string | null;
    effectiveFrom: string;
  } | null;
  notices: Array<{
    id: string;
    title: string;
    body: string;
    audience: string;
    publishedAt: string | null;
    createdAt: string;
  }>;
  activeFeePlan: {
    feePlanName: string;
    billingCycle: string;
    standardAmountPaise: number;
    currency: string;
    effectiveFrom: string;
  } | null;
  invoices: Array<{
    id: string;
    invoiceNumber: string | null;
    billingPeriodLabel: string;
    amountDuePaise: number;
    amountPaidPaise: number;
    status: string;
    dueDate: string;
    currency: string;
  }>;
  payments: Array<{
    id: string;
    amountPaise: number;
    paymentMethod: string;
    status: string;
    referenceCode: string | null;
    paidAt: string | null;
    currency: string;
  }>;
  admission?: {
    applicationRef: string;
    fullName: string;
    dateOfBirth: string | null;
    gender: string | null;
    mobile: string;
    email: string;
    residentialAddress: string | null;
    campaignNameSnapshot: string | null;
    submittedAt: string;
    status: string;
  } | null;
  documents?: Array<{
    id: string;
    documentType: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}

export class AdmissionsApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 500, code = 'ADMISSIONS_ERROR') {
    super(message);
    this.name = 'AdmissionsApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function callJson<T>(
  url: string,
  options: {
    method?: string;
    csrfToken?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.csrfToken) {
    headers['X-CSRF-Token'] = options.csrfToken;
  }

  const res = await fetch(url, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;

  if (!res.ok) {
    throw new AdmissionsApiError(
      payload?.error?.message ?? 'Admissions request failed.',
      res.status,
      payload?.error?.code ?? 'ADMISSIONS_ERROR'
    );
  }
  return payload as T;
}

export function buildPublicActionUrl(
  relativePath: string,
  hostelSlug?: string
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const clean = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  if (hostelSlug?.trim()) {
    return `${origin}/hostel/${encodeURIComponent(hostelSlug.trim())}${clean}`;
  }
  return `${origin}${clean}`;
}

export function createPublicAdmissionsApi(hostelSlug?: string) {
  const prefix = getTenantApiPrefix(hostelSlug);
  return {
    getRegistrationMeta: (token: string) =>
      callJson<PublicQrRegistrationMeta>(
        `${prefix}/public/register/${encodeURIComponent(token)}`
      ),

    submitApplication: async (token: string, formData: FormData) => {
      const res = await fetch(
        `${prefix}/public/register/${encodeURIComponent(token)}`,
        {
          method: 'POST',
          body: formData,
        }
      );
      const payload = (await res.json().catch(() => null)) as {
        submitted?: boolean;
        applicationRef?: string;
        sourceType?: string;
        campaignName?: string | null;
        submittedAt?: string;
        documentsCount?: number;
        error?: { code?: string; message?: string };
      } | null;
      if (!res.ok) {
        throw new AdmissionsApiError(
          payload?.error?.message ?? 'Unable to submit application.',
          res.status,
          payload?.error?.code ?? 'SUBMIT_FAILED'
        );
      }
      return payload as {
        submitted: true;
        applicationRef: string;
        sourceType: string;
        campaignName: string | null;
        submittedAt: string;
        documentsCount: number;
      };
    },

    getCorrectionChallenge: (token: string) =>
      callJson<PublicCorrectionChallengeDto>(
        `${prefix}/public/corrections/${encodeURIComponent(token)}`
      ),

    submitCorrection: (token: string, updates: Record<string, string>) =>
      callJson<{
        resubmitted: true;
        applicationRef: string;
        status: StudentApplicationStatus;
        versionNumber: number;
      }>(`${prefix}/public/corrections/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: { updates },
      }),

    getInvitationInfo: (token: string) =>
      callJson<PublicInvitationInfoDto>(
        `${prefix}/public/invitations/${encodeURIComponent(token)}`
      ),

    activateStudentAccount: (
      token: string,
      body: { email: string; dateOfBirth?: string; password: string }
    ) =>
      callJson<{
        activated: true;
        studentCode: string;
        residencyStatus: string;
        accountStatus: string;
      }>(
        `${prefix}/public/invitations/${encodeURIComponent(token)}/activate`,
        { method: 'POST', body }
      ),
  };
}

export function createHostelAdmissionsApi(hostelSlug?: string, csrfToken?: string) {
  const prefix = getTenantApiPrefix(hostelSlug);

  return {
    prefix,

    getQrOverview: () =>
      callJson<{
        permanentQr: AdmissionQrTokenDto;
        permanentHistory: AdmissionQrTokenDto[];
        campaigns: AdmissionQrTokenDto[];
      }>(`${prefix}/admin/qr`),

    createCampaignQr: (body: {
      campaignName: string;
      description?: string;
      startsAt?: string;
      expiresAt: string;
      internalNotes?: string;
    }) =>
      callJson<{ campaign: AdmissionQrTokenDto }>(
        `${prefix}/admin/qr/campaigns`,
        { method: 'POST', csrfToken, body }
      ),

    rotatePermanentQr: () =>
      callJson<{ permanentQr: AdmissionQrTokenDto }>(
        `${prefix}/admin/qr/permanent/rotate`,
        { method: 'POST', csrfToken, body: {} }
      ),

    rotateCampaignQr: (qrId: string) =>
      callJson<{ campaign: AdmissionQrTokenDto }>(
        `${prefix}/admin/qr/campaigns/${encodeURIComponent(qrId)}/rotate`,
        { method: 'POST', csrfToken, body: {} }
      ),

    deleteCampaignQr: (qrId: string) =>
      callJson<{ deleted: true; id: string; campaignName: string }>(
        `${prefix}/admin/qr/campaigns/${encodeURIComponent(qrId)}`,
        { method: 'DELETE', csrfToken }
      ),

    updateQrStatus: (qrId: string, status: QrTokenStatus) =>
      callJson<{ qr: AdmissionQrTokenDto }>(
        `${prefix}/admin/qr/${encodeURIComponent(qrId)}/status`,
        { method: 'POST', csrfToken, body: { status } }
      ),

    listApplications: (query: {
      status?: string;
      search?: string;
      sourceType?: string;
      qrTokenId?: string;
      page?: number;
      pageSize?: number;
    } = {}) => {
      const qs = new URLSearchParams();
      if (query.status) qs.set('status', query.status);
      if (query.search) qs.set('search', query.search);
      if (query.sourceType) qs.set('sourceType', query.sourceType);
      if (query.qrTokenId) qs.set('qrTokenId', query.qrTokenId);
      if (query.page) qs.set('page', String(query.page));
      if (query.pageSize) qs.set('pageSize', String(query.pageSize));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return callJson<{
        items: StudentApplicationDto[];
        total: number;
        page: number;
        pageSize: number;
        counts: {
          pendingReview: number;
          underReview: number;
          correctionRequested: number;
          approved: number;
          rejected: number;
        };
      }>(`${prefix}/admin/applications${suffix}`);
    },

    getApplicationDetail: (applicationId: string) =>
      callJson<{
        application: StudentApplicationDto;
        linkedStudent: {
          studentId: string;
          studentCode: string;
          residencyStatus: string;
          accountStatus: string;
          mustResetPassword?: boolean;
          checkInDate: string | null;
          currentAllocation: {
            allocationId: string;
            buildingId: string | null;
            buildingName: string | null;
            roomId: string | null;
            roomNumber: string | null;
            roomType: string | null;
            bedId: string | null;
            bedCode: string | null;
            effectiveFrom: string;
          } | null;
        } | null;
        linkedInvoices: Array<{
          id: string;
          invoiceNumber: string | null;
          billingCycle: string | null;
          billingPeriodLabel: string;
          amountDuePaise: number;
          amountPaidPaise: number;
          dueDate: string;
          status: string;
          currency: string;
        }>;
        documents: ApplicationDocumentMetaDto[];
        history: ApplicationHistoryDto[];
        correctionRequests: ApplicationCorrectionMetaDto[];
        invitations: StudentInvitationMetaDto[];
        advanceSummary?: ApplicationAdvanceSummaryDto;
      }>(`${prefix}/admin/applications/${encodeURIComponent(applicationId)}`),

    getDocumentUrl: (applicationId: string, documentId: string) =>
      `${prefix}/admin/applications/${encodeURIComponent(
        applicationId
      )}/documents/${encodeURIComponent(documentId)}`,

    markUnderReview: (applicationId: string) =>
      callJson<{ application: StudentApplicationDto }>(
        `${prefix}/admin/applications/${encodeURIComponent(applicationId)}/review`,
        { method: 'POST', csrfToken, body: {} }
      ),

    getApplicationAllocationOptions: (applicationId: string) =>
      callJson<ApplicationAllocationOptionsDto>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/allocation-options`
      ),

    previewAdmissionAllocation: (
      applicationId: string,
      body: {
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
      }
    ) =>
      callJson<{ preview: AdmissionPreviewDto }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/preview-admission`,
        { method: 'POST', csrfToken, body }
      ),

    confirmAdmissionAndAllocateBed: (
      applicationId: string,
      body: {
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
        idempotencyKey?: string;
        notes?: string;
      }
    ) =>
      callJson<{
        idempotentReplay: boolean;
        application: StudentApplicationDto;
        studentId: string;
        studentCode: string;
        allocationId: string;
        invoice: {
          id: string;
          invoiceNumber: string | null;
          amountDuePaise: number;
          status: string;
          dueDate: string;
          currency: string;
        };
        credentials?: {
          username: string;
          temporaryPassword: string;
          mustResetPassword: boolean;
        } | null;
        invitation: {
          invitationId: string;
          deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
          deliveryErrorSafe: string | null;
          expiresAt: string;
        } | null;
        advanceSummary?: ApplicationAdvanceSummaryDto;
      }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/confirm-admission`,
        { method: 'POST', csrfToken, body }
      ),

    updateAdvanceRequest: (
      applicationId: string,
      requestedAdvancePaise: number
    ) =>
      callJson<{ advanceSummary: ApplicationAdvanceSummaryDto }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/advance-request`,
        { method: 'PATCH', csrfToken, body: { requestedAdvancePaise } }
      ),

    recordAdvancePayment: (
      applicationId: string,
      body: {
        amountPaise: number;
        paymentDate: string;
        paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI_MANUAL';
        referenceNumber?: string;
        remarks?: string;
        idempotencyKey?: string;
      }
    ) =>
      callJson<{
        payment: ApplicationAdvancePaymentDto;
        advanceSummary: ApplicationAdvanceSummaryDto;
      }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/advance-payments`,
        { method: 'POST', csrfToken, body }
      ),

    rejectApplication: (
      applicationId: string,
      reason: string,
      confirmPostApproval?: boolean
    ) =>
      callJson<{ application: StudentApplicationDto }>(
        `${prefix}/admin/applications/${encodeURIComponent(applicationId)}/reject`,
        {
          method: 'POST',
          csrfToken,
          body: {
            reason,
            ...(confirmPostApproval ? { confirmPostApproval: true } : {}),
          },
        }
      ),

    deleteApplication: (applicationId: string, reason?: string) =>
      callJson<{ deletedApplicationId: string; applicationRef: string }>(
        `${prefix}/admin/applications/${encodeURIComponent(applicationId)}`,
        {
          method: 'DELETE',
          csrfToken,
          body: reason?.trim() ? { reason: reason.trim() } : {},
        }
      ),

    requestCorrection: (
      applicationId: string,
      body: { requestedFields: string[]; reason: string; expiresHours?: number }
    ) =>
      callJson<{
        correctionRequestId: string;
        expiresAt: string;
        emailDispatched: boolean;
        emailErrorSafe: string | null;
      }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/request-correction`,
        { method: 'POST', csrfToken, body }
      ),

    reissueCorrection: (applicationId: string) =>
      callJson<{
        correctionRequestId: string;
        expiresAt: string;
        emailDispatched: boolean;
        emailErrorSafe: string | null;
      }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/reissue-correction`,
        { method: 'POST', csrfToken, body: {} }
      ),

    createOrResendInvitation: (applicationId: string) =>
      callJson<{
        invitationId: string;
        studentId: string;
        studentCode: string;
        expiresAt: string;
        deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
        deliveryErrorSafe: string | null;
      }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/invite`,
        { method: 'POST', csrfToken, body: {} }
      ),

    resetStudentPassword: (
      applicationId: string,
      options?: { temporaryPassword?: string }
    ) =>
      callJson<{
        username: string;
        temporaryPassword: string;
        mustResetPassword: true;
        deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
        deliveryErrorSafe: string | null;
      }>(
        `${prefix}/admin/applications/${encodeURIComponent(
          applicationId
        )}/reset-password`,
        {
          method: 'POST',
          csrfToken,
          body:
            options?.temporaryPassword !== undefined
              ? { temporaryPassword: options.temporaryPassword }
              : {},
        }
      ),

    listReservations: () =>
      callJson<{ reservations: BedReservationDto[] }>(
        `${prefix}/admin/reservations`
      ),

    createReservation: (body: {
      studentId: string;
      bedId: string;
      hoursValid?: number;
      notes?: string;
    }) =>
      callJson<{ reservation: BedReservationDto }>(
        `${prefix}/admin/reservations`,
        { method: 'POST', csrfToken, body }
      ),

    releaseReservation: (reservationId: string) =>
      callJson<{ reservation: BedReservationDto }>(
        `${prefix}/admin/reservations/${encodeURIComponent(
          reservationId
        )}/release`,
        { method: 'POST', csrfToken, body: {} }
      ),

    previewAllocation: (body: {
      studentId: string;
      bedId: string;
      feePlanId: string;
      startDate: string;
    }) =>
      callJson<{ preview: AllocationPreviewDto }>(
        `${prefix}/admin/allocations/preview`,
        { method: 'POST', csrfToken, body }
      ),

    confirmAllocation: (body: {
      studentId: string;
      bedId: string;
      feePlanId: string;
      startDate: string;
      dueDate: string;
      idempotencyKey?: string;
      notes?: string;
    }) =>
      callJson<{
        allocationId: string;
        invoice: {
          id: string;
          invoiceNumber: string | null;
          amountDuePaise: number;
          status: string;
          dueDate: string;
        };
        releasedReservationBedIds: string[];
      }>(`${prefix}/admin/allocations/confirm`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    listAdminAlerts: () =>
      callJson<{ alerts: AdminAlertDto[] }>(`${prefix}/admin/alerts`),

    markAdminAlertRead: (alertId: string) =>
      callJson<{ ok: true }>(
        `${prefix}/admin/alerts/${encodeURIComponent(alertId)}/read`,
        { method: 'POST', csrfToken, body: {} }
      ),
  };
}

export interface StudentCashPaymentRequestDto {
  readonly id: string;
  readonly feeRecordId: string;
  readonly studentId: string;
  readonly amountPaise: number;
  readonly currency: string;
  readonly paymentDate: string;
  readonly notes: string | null;
  readonly status: 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED';
  readonly reviewedAt: string | null;
  readonly rejectionReason: string | null;
  readonly resultingPaymentId: string | null;
  readonly createdAt: string;
}

export interface StudentPaymentAttemptDto {
  readonly id: string;
  readonly feeRecordId: string;
  readonly studentId: string;
  readonly provider: 'RAZORPAY' | 'STRIPE' | 'MANUAL_OFFLINE';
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
  readonly createdAt: string;
}

export interface StudentFeesDashboardDto {
  readonly razorpayEnabled: boolean;
  readonly invoices: Array<{
    readonly id: string;
    readonly invoiceNumber: string | null;
    readonly billingPeriodLabel: string;
    readonly amountDuePaise: number;
    readonly amountPaidPaise: number;
    readonly status: string;
    readonly dueDate: string;
    readonly currency: string;
  }>;
  readonly payments: Array<{
    readonly id: string;
    readonly feeRecordId: string;
    readonly amountPaise: number;
    readonly paymentMethod: string;
    readonly status: string;
    readonly gatewayOrderId: string | null;
    readonly gatewayPaymentId: string | null;
    readonly paidAt: string | null;
    readonly createdAt: string;
    readonly currency: string;
  }>;
  readonly paymentAttempts: StudentPaymentAttemptDto[];
  readonly cashRequests: StudentCashPaymentRequestDto[];
  readonly summary: {
    readonly totalOutstandingPaise: number;
    readonly totalPaidPaise: number;
    readonly pendingRequestsCount: number;
    readonly nextDueDate: string | null;
  };
}

export function createStudentPortalApi(
  hostelSlug?: string,
  csrfToken?: string
) {
  const prefix = getTenantApiPrefix(hostelSlug);
  return {
    getPortalSnapshot: () =>
      callJson<StudentPortalSnapshotDto>(`${prefix}/student/portal`),
    getStudentFees: () =>
      callJson<StudentFeesDashboardDto>(`${prefix}/student/fees`),
    createRazorpayOrder: (feeRecordId: string, idempotencyKey?: string) =>
      callJson<{
        order: {
          attemptId: string;
          orderId: string;
          keyId: string;
          amountPaise: number;
          currency: string;
          invoiceNumber: string | null;
        };
      }>(`${prefix}/student/fees/razorpay/order`, {
        method: 'POST',
        csrfToken,
        body: { feeRecordId, idempotencyKey },
      }),
    verifyRazorpayPayment: (body: {
      feeRecordId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }) =>
      callJson<{ payment: unknown; deduplicated: boolean }>(
        `${prefix}/student/fees/razorpay/verify`,
        {
          method: 'POST',
          csrfToken,
          body,
        }
      ),
    submitCashPaymentRequest: (body: {
      feeRecordId: string;
      amountPaise: number;
      paymentDate: string;
      notes?: string | null;
      idempotencyKey?: string;
    }) =>
      callJson<{ request: StudentCashPaymentRequestDto }>(
        `${prefix}/student/fees/cash-requests`,
        {
          method: 'POST',
          csrfToken,
          body,
        }
      ),
    getDocumentUrl: (documentId: string) =>
      `${prefix}/student/documents/${encodeURIComponent(documentId)}`,
  };
}
