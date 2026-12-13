import { and, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { HostelDatabase } from '@worker/database/hostel/client';
import {
  admissionQrTokens,
  applicationAdvancePayments,
  applicationCorrectionRequests,
  applicationDocuments,
  applicationHistory,
  bedReservations,
  beds,
  buildings,
  hostelAdminNotifications,
  hostelNotificationLogs,
  hostelSessions,
  hostelSettings,
  hostelUsers,
  notices,
  rooms,
  studentApplications,
  studentBedAllocations,
  studentFeeAssignments,
  studentFeeRecords,
  studentInvitations,
  studentPayments,
  studentProfiles,
} from '@worker/database/hostel/schema';
import { hashPassword } from '@worker/security/password';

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
export type InvitationDeliveryStatus =
  | 'PENDING'
  | 'SENT'
  | 'LOGGED_OUTBOX'
  | 'FAILED';
export type BedReservationStatus =
  | 'ACTIVE'
  | 'CONFIRMED'
  | 'RELEASED'
  | 'EXPIRED';

export interface AdmissionQrTokenRecord {
  readonly id: string;
  readonly tokenType: QrTokenType;
  readonly publicToken: string;
  readonly tokenHash: string;
  readonly campaignName: string;
  readonly description: string | null;
  readonly startsAt: Date | null;
  readonly expiresAt: Date | null;
  readonly status: QrTokenStatus;
  readonly internalNotes: string | null;
  readonly submissionCount: number;
  readonly lastSubmittedAt: Date | null;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DuplicateWarningMeta {
  matchingPhone: boolean;
  matchingEmail: boolean;
  matchedApplicationIds: string[];
  matchedStudentIds: string[];
}

export interface StudentApplicationRecord {
  readonly id: string;
  readonly applicationRef: string;
  readonly qrTokenId: string | null;
  readonly sourceType: string;
  readonly campaignNameSnapshot: string | null;
  readonly status: StudentApplicationStatus;
  readonly fullName: string;
  readonly dateOfBirth: string;
  readonly gender: string;
  readonly mobile: string;
  readonly email: string;
  readonly residentialAddress: string;
  readonly identityDocType: string;
  readonly identityDocNumberMasked: string;
  readonly duplicateWarningJson: DuplicateWarningMeta | null;
  readonly submissionIdempotencyKey: string | null;
  readonly versionNumber: number;
  readonly reviewedByUserId: string | null;
  readonly reviewedAt: Date | null;
  readonly approvedByUserId: string | null;
  readonly approvedAt: Date | null;
  readonly rejectedByUserId: string | null;
  readonly rejectedAt: Date | null;
  readonly rejectionReason: string | null;
  readonly linkedStudentId: string | null;
  readonly deletedAt?: Date | null;
  readonly deletedByUserId?: string | null;
  readonly deletionReason?: string | null;
  readonly requestedAdvancePaise?: number;
  readonly submittedAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ApplicationAdvancePaymentRecord {
  readonly id: string;
  readonly applicationId: string;
  readonly studentId: string | null;
  readonly amountPaise: number;
  readonly currency: string;
  readonly paymentDate: string;
  readonly paymentMethod: string;
  readonly referenceNumber: string | null;
  readonly remarks: string | null;
  readonly idempotencyKey: string | null;
  readonly recordedByUserId: string | null;
  readonly createdAt: Date;
}

export interface ApplicationDocumentRecord {
  readonly id: string;
  readonly applicationId: string;
  readonly docKind: ApplicationDocKind;
  readonly fileName: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Hex: string;
  readonly storageBackend: string;
  readonly objectKey: string;
  readonly privateBlobBase64: string | null;
  readonly retentionUntil: Date | null;
  readonly createdAt: Date;
}

export interface ApplicationHistoryRecord {
  readonly id: string;
  readonly applicationId: string;
  readonly versionNumber: number;
  readonly eventType: string;
  readonly actorType: string;
  readonly actorUserId: string | null;
  readonly previousValuesJson: Record<string, unknown> | null;
  readonly newValuesJson: Record<string, unknown> | null;
  readonly notes: string | null;
  readonly createdAt: Date;
}

export interface ApplicationCorrectionRequestRecord {
  readonly id: string;
  readonly applicationId: string;
  readonly requestedFieldsJson: string[];
  readonly reason: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
  readonly revokedAt: Date | null;
  readonly requestedByUserId: string | null;
  readonly createdAt: Date;
}

export interface StudentInvitationRecord {
  readonly id: string;
  readonly applicationId: string | null;
  readonly studentId: string;
  readonly userId: string;
  readonly email: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
  readonly revokedAt: Date | null;
  readonly deliveryStatus: InvitationDeliveryStatus;
  readonly deliveryErrorSafe: string | null;
  readonly attemptCount: number;
  readonly invitedByUserId: string | null;
  readonly lastAttemptAt: Date;
  readonly createdAt: Date;
}

export interface BedReservationRecord {
  readonly id: string;
  readonly studentId: string;
  readonly bedId: string;
  readonly reservedByUserId: string | null;
  readonly status: BedReservationStatus;
  readonly expiresAt: Date;
  readonly notes: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface HostelAdminNotificationRecord {
  readonly id: string;
  readonly eventType: string;
  readonly title: string;
  readonly message: string;
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly isRead: boolean;
  readonly idempotencyKey: string | null;
  readonly createdAt: Date;
}

export interface StudentPortalNoticeSummary {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly publishedAt: Date | null;
}

export interface HostelSettingsSummary {
  readonly hostelName: string;
  readonly tagline: string | null;
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly currency: string;
}

export type SafeApplicationDeleteResult =
  | {
      readonly deleted: true;
      readonly applicationRef: string;
      readonly historyRecorded: boolean;
    }
  | {
      readonly deleted: false;
      readonly code: string;
      readonly message: string;
      readonly statusCode: 404 | 409;
    };

export interface AdmissionsStore {
  getHostelSettings(): Promise<HostelSettingsSummary | null>;

  // QR Codes
  listQrTokens(): Promise<AdmissionQrTokenRecord[]>;
  findQrById(id: string): Promise<AdmissionQrTokenRecord | null>;
  findQrByTokenHash(tokenHash: string): Promise<AdmissionQrTokenRecord | null>;
  findActivePermanentQr(): Promise<AdmissionQrTokenRecord | null>;
  createQrToken(input: {
    tokenType: QrTokenType;
    publicToken: string;
    tokenHash: string;
    campaignName: string;
    description: string | null;
    startsAt: Date | null;
    expiresAt: Date | null;
    internalNotes: string | null;
    createdByUserId: string;
    now: Date;
  }): Promise<AdmissionQrTokenRecord>;
  updateQrToken(
    id: string,
    patch: Partial<{
      publicToken: string;
      tokenHash: string;
      campaignName: string;
      description: string | null;
      startsAt: Date | null;
      expiresAt: Date | null;
      status: QrTokenStatus;
      internalNotes: string | null;
      updatedAt: Date;
    }>
  ): Promise<AdmissionQrTokenRecord>;
  deleteQrTokenById?(id: string): Promise<boolean>;
  incrementQrSubmission(qrId: string, submittedAt: Date): Promise<void>;

  // Applications & Documents & History
  listApplications(): Promise<StudentApplicationRecord[]>;
  findApplicationById(id: string): Promise<StudentApplicationRecord | null>;
  findApplicationByRef(ref: string): Promise<StudentApplicationRecord | null>;
  findApplicationByIdempotencyKey(
    key: string
  ): Promise<StudentApplicationRecord | null>;
  findDuplicateCandidates(input: {
    mobile: string;
    email: string;
    excludeApplicationId?: string;
  }): Promise<DuplicateWarningMeta>;
  createApplication(input: {
    applicationRef: string;
    qrTokenId: string | null;
    sourceType: 'PERMANENT_QR' | 'CAMPAIGN_QR';
    campaignNameSnapshot: string | null;
    fullName: string;
    dateOfBirth: string;
    gender: string;
    mobile: string;
    email: string;
    residentialAddress: string;
    identityDocType: string;
    identityDocNumberMasked: string;
    duplicateWarningJson: DuplicateWarningMeta | null;
    submissionIdempotencyKey: string | null;
    now: Date;
  }): Promise<StudentApplicationRecord>;
  updateApplication(
    id: string,
    patch: Partial<{
      status: StudentApplicationStatus;
      fullName: string;
      dateOfBirth: string;
      gender: string;
      mobile: string;
      email: string;
      residentialAddress: string;
      identityDocType: string;
      identityDocNumberMasked: string;
      duplicateWarningJson: DuplicateWarningMeta | null;
      versionNumber: number;
      reviewedByUserId: string | null;
      reviewedAt: Date | null;
      approvedByUserId: string | null;
      approvedAt: Date | null;
      rejectedByUserId: string | null;
      rejectedAt: Date | null;
      rejectionReason: string | null;
      linkedStudentId: string | null;
      deletedAt: Date | null;
      deletedByUserId: string | null;
      deletionReason: string | null;
      requestedAdvancePaise: number;
      updatedAt: Date;
    }>
  ): Promise<StudentApplicationRecord>;
  listAdvancePayments?(
    applicationId: string
  ): Promise<ApplicationAdvancePaymentRecord[]>;
  findAdvancePaymentByIdempotencyKey?(
    applicationId: string,
    idempotencyKey: string
  ): Promise<ApplicationAdvancePaymentRecord | null>;
  createAdvancePayment?(input: {
    applicationId: string;
    studentId: string | null;
    amountPaise: number;
    currency: string;
    paymentDate: string;
    paymentMethod: string;
    referenceNumber: string | null;
    remarks: string | null;
    idempotencyKey: string | null;
    recordedByUserId: string | null;
    now: Date;
  }): Promise<ApplicationAdvancePaymentRecord>;
  softDeleteApplicationSafe?(input: {
    applicationId: string;
    actorUserId: string;
    reason: string | null;
    now: Date;
  }): Promise<SafeApplicationDeleteResult>;

  listDocumentsForApplication(
    applicationId: string
  ): Promise<ApplicationDocumentRecord[]>;
  findDocumentById(
    documentId: string
  ): Promise<ApplicationDocumentRecord | null>;
  insertDocument(input: {
    id?: string;
    applicationId: string;
    docKind: ApplicationDocKind;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hex: string;
    storageBackend: string;
    objectKey: string;
    privateBlobBase64: string | null;
    retentionUntil: Date | null;
    now: Date;
  }): Promise<ApplicationDocumentRecord>;

  listHistoryForApplication(
    applicationId: string
  ): Promise<ApplicationHistoryRecord[]>;
  insertHistory(input: {
    applicationId: string;
    versionNumber: number;
    eventType: string;
    actorType: 'APPLICANT' | 'HOSTEL_ADMIN' | 'SYSTEM';
    actorUserId: string | null;
    previousValuesJson: Record<string, unknown> | null;
    newValuesJson: Record<string, unknown> | null;
    notes: string | null;
    now: Date;
  }): Promise<ApplicationHistoryRecord>;

  // Corrections
  listCorrectionRequestsForApplication(
    applicationId: string
  ): Promise<ApplicationCorrectionRequestRecord[]>;
  findCorrectionByTokenHash(
    tokenHash: string
  ): Promise<ApplicationCorrectionRequestRecord | null>;
  createCorrectionRequest(input: {
    applicationId: string;
    requestedFieldsJson: string[];
    reason: string;
    tokenHash: string;
    expiresAt: Date;
    requestedByUserId: string;
    now: Date;
  }): Promise<ApplicationCorrectionRequestRecord>;
  revokeActiveCorrectionsForApplication(
    applicationId: string,
    revokedAt: Date
  ): Promise<void>;
  markCorrectionUsed(id: string, usedAt: Date): Promise<void>;

  // Invitations & Account Activation
  findStudentUserByEmail(email: string): Promise<{
    userId: string;
    studentId: string | null;
    email: string;
    status: string;
    mustResetPassword?: boolean;
  } | null>;
  createInvitedStudentFromApplication(input: {
    application: StudentApplicationRecord;
    studentCode: string;
    now: Date;
    passwordHash?: string;
    status?: 'INVITED' | 'ACTIVE';
    mustResetPassword?: boolean;
  }): Promise<{ studentId: string; userId: string }>;
  resetStudentUserPassword?(input: {
    userId: string;
    passwordHash: string;
    now: Date;
  }): Promise<void>;
  listInvitationsForApplication(
    applicationId: string
  ): Promise<StudentInvitationRecord[]>;
  findInvitationById(id: string): Promise<StudentInvitationRecord | null>;
  findInvitationByTokenHash(
    tokenHash: string
  ): Promise<StudentInvitationRecord | null>;
  revokeActiveInvitationsForStudent(
    studentId: string,
    revokedAt: Date
  ): Promise<void>;
  createInvitation(input: {
    applicationId: string | null;
    studentId: string;
    userId: string;
    email: string;
    tokenHash: string;
    expiresAt: Date;
    invitedByUserId: string;
    now: Date;
  }): Promise<StudentInvitationRecord>;
  updateInvitation(
    id: string,
    patch: Partial<{
      usedAt: Date | null;
      revokedAt: Date | null;
      deliveryStatus: InvitationDeliveryStatus;
      deliveryErrorSafe: string | null;
      attemptCount: number;
      lastAttemptAt: Date;
    }>
  ): Promise<StudentInvitationRecord>;
  activateInvitedStudentAccount(input: {
    userId: string;
    passwordHash: string;
    now: Date;
  }): Promise<void>;

  // Bed Reservations
  listReservations(): Promise<BedReservationRecord[]>;
  findReservationById(id: string): Promise<BedReservationRecord | null>;
  findActiveReservationForBed(
    bedId: string
  ): Promise<BedReservationRecord | null>;
  expireStaleReservations(now: Date): Promise<number>;
  createReservation(input: {
    studentId: string;
    bedId: string;
    reservedByUserId: string;
    expiresAt: Date;
    notes: string | null;
    now: Date;
  }): Promise<BedReservationRecord>;
  updateReservation(
    id: string,
    patch: Partial<{
      status: BedReservationStatus;
      expiresAt: Date;
      notes: string | null;
      updatedAt: Date;
    }>
  ): Promise<BedReservationRecord>;
  releaseOtherActiveReservationsForStudent(
    studentId: string,
    exceptReservationId: string | null,
    now: Date
  ): Promise<string[]>;
  syncBedStatus(
    bedId: string,
    status: 'VACANT' | 'RESERVED' | 'OCCUPIED' | 'MAINTENANCE'
  ): Promise<void>;

  // Admin In-App Notifications & Idempotency Log
  listAdminNotifications(limit?: number): Promise<HostelAdminNotificationRecord[]>;
  insertAdminNotification(input: {
    eventType: string;
    title: string;
    message: string;
    entityType: string | null;
    entityId: string | null;
    idempotencyKey: string | null;
    now: Date;
  }): Promise<HostelAdminNotificationRecord | null>;
  markAdminNotificationRead(id: string): Promise<void>;

  findEmailDeliveryLog(idempotencyKey: string): Promise<boolean>;
  recordEmailDeliveryLog(input: {
    studentId: string | null;
    channel: 'EMAIL' | 'WHATSAPP' | 'SMS' | 'IN_APP';
    recipient: string;
    subject: string;
    bodyRendered: string;
    status: 'PENDING' | 'SENT' | 'SKIPPED' | 'FAILED';
    idempotencyKey: string;
    errorMessageSafe: string | null;
    now: Date;
  }): Promise<void>;

  // Student Portal & Occupancy Eligibility Helpers
  listRoomOccupantGenders?(): Promise<Record<string, string[]>>;
  countCommittedStudentSeats?(): Promise<number>;
  getStudentPortalData(userId: string): Promise<{
    hostel: HostelSettingsSummary | null;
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
      residencyStatus: string;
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
    notices: StudentPortalNoticeSummary[];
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
  }>;
  updateStudentProfileName?(input: {
    userId: string;
    fullName: string;
    now: Date;
  }): Promise<{ fullName: string } | null>;
  findLinkedApplicationIdForStudentUser?(
    userId: string
  ): Promise<string | null>;
}

export class DrizzleAdmissionsRepository implements AdmissionsStore {
  constructor(private readonly db: HostelDatabase) {}

  async getHostelSettings(): Promise<HostelSettingsSummary | null> {
    const rows = await this.db
      .select({
        hostelName: hostelSettings.hostelName,
        tagline: hostelSettings.tagline,
        contactEmail: hostelSettings.contactEmail,
        contactPhone: hostelSettings.contactPhone,
        city: hostelSettings.city,
        state: hostelSettings.state,
        currency: hostelSettings.currency,
      })
      .from(hostelSettings)
      .limit(1);
    return rows[0] ?? null;
  }

  async listQrTokens(): Promise<AdmissionQrTokenRecord[]> {
    return this.db
      .select()
      .from(admissionQrTokens)
      .orderBy(desc(admissionQrTokens.createdAt));
  }

  async findQrById(id: string): Promise<AdmissionQrTokenRecord | null> {
    const rows = await this.db
      .select()
      .from(admissionQrTokens)
      .where(eq(admissionQrTokens.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findQrByTokenHash(
    tokenHash: string
  ): Promise<AdmissionQrTokenRecord | null> {
    const rows = await this.db
      .select()
      .from(admissionQrTokens)
      .where(eq(admissionQrTokens.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  }

  async findActivePermanentQr(): Promise<AdmissionQrTokenRecord | null> {
    const rows = await this.db
      .select()
      .from(admissionQrTokens)
      .where(
        and(
          eq(admissionQrTokens.tokenType, 'PERMANENT'),
          eq(admissionQrTokens.status, 'ACTIVE')
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async createQrToken(input: {
    tokenType: QrTokenType;
    publicToken: string;
    tokenHash: string;
    campaignName: string;
    description: string | null;
    startsAt: Date | null;
    expiresAt: Date | null;
    internalNotes: string | null;
    createdByUserId: string;
    now: Date;
  }): Promise<AdmissionQrTokenRecord> {
    const [row] = await this.db
      .insert(admissionQrTokens)
      .values({
        tokenType: input.tokenType,
        publicToken: input.publicToken,
        tokenHash: input.tokenHash,
        campaignName: input.campaignName,
        description: input.description,
        startsAt: input.startsAt,
        expiresAt: input.expiresAt,
        status: 'ACTIVE',
        internalNotes: input.internalNotes,
        createdByUserId: input.createdByUserId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();
    return row!;
  }

  async updateQrToken(
    id: string,
    patch: Partial<{
      publicToken: string;
      tokenHash: string;
      campaignName: string;
      description: string | null;
      startsAt: Date | null;
      expiresAt: Date | null;
      status: QrTokenStatus;
      internalNotes: string | null;
      updatedAt: Date;
    }>
  ): Promise<AdmissionQrTokenRecord> {
    const [row] = await this.db
      .update(admissionQrTokens)
      .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
      .where(eq(admissionQrTokens.id, id))
      .returning();
    return row!;
  }

  async deleteQrTokenById(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(admissionQrTokens)
      .where(
        and(
          eq(admissionQrTokens.id, id),
          eq(admissionQrTokens.tokenType, 'CAMPAIGN')
        )
      )
      .returning();
    return deleted.length > 0;
  }

  async incrementQrSubmission(qrId: string, submittedAt: Date): Promise<void> {
    await this.db
      .update(admissionQrTokens)
      .set({
        submissionCount: sql`${admissionQrTokens.submissionCount} + 1`,
        lastSubmittedAt: submittedAt,
        updatedAt: submittedAt,
      })
      .where(eq(admissionQrTokens.id, qrId));
  }

  async listApplications(): Promise<StudentApplicationRecord[]> {
    return this.db
      .select()
      .from(studentApplications)
      .where(isNull(studentApplications.deletedAt))
      .orderBy(desc(studentApplications.submittedAt));
  }

  async findApplicationById(
    id: string
  ): Promise<StudentApplicationRecord | null> {
    const rows = await this.db
      .select()
      .from(studentApplications)
      .where(eq(studentApplications.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findApplicationByRef(
    ref: string
  ): Promise<StudentApplicationRecord | null> {
    const rows = await this.db
      .select()
      .from(studentApplications)
      .where(eq(studentApplications.applicationRef, ref))
      .limit(1);
    return rows[0] ?? null;
  }

  async findApplicationByIdempotencyKey(
    key: string
  ): Promise<StudentApplicationRecord | null> {
    const rows = await this.db
      .select()
      .from(studentApplications)
      .where(eq(studentApplications.submissionIdempotencyKey, key))
      .limit(1);
    return rows[0] ?? null;
  }

  async findDuplicateCandidates(input: {
    mobile: string;
    email: string;
    excludeApplicationId?: string;
  }): Promise<DuplicateWarningMeta> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedMobile = input.mobile.trim();

    const [matchingApps, matchingUsers] = await Promise.all([
      this.db
        .select({
          id: studentApplications.id,
          mobile: studentApplications.mobile,
          email: studentApplications.email,
        })
        .from(studentApplications)
        .where(
          and(
            isNull(studentApplications.deletedAt),
            or(
              eq(studentApplications.mobile, normalizedMobile),
              eq(studentApplications.email, normalizedEmail)
            )
          )
        ),
      this.db
        .select({
          studentId: studentProfiles.id,
          email: hostelUsers.email,
          phone: hostelUsers.phone,
        })
        .from(hostelUsers)
        .leftJoin(studentProfiles, eq(studentProfiles.userId, hostelUsers.id))
        .where(
          or(
            eq(hostelUsers.email, normalizedEmail),
            eq(hostelUsers.phone, normalizedMobile)
          )
        ),
    ]);

    const filteredApps = matchingApps.filter(
      (a) => a.id !== input.excludeApplicationId
    );
    const matchingPhone =
      filteredApps.some((a) => a.mobile === normalizedMobile) ||
      matchingUsers.some((u) => u.phone === normalizedMobile);
    const matchingEmail =
      filteredApps.some((a) => a.email.toLowerCase() === normalizedEmail) ||
      matchingUsers.some((u) => u.email.toLowerCase() === normalizedEmail);

    return {
      matchingPhone,
      matchingEmail,
      matchedApplicationIds: filteredApps.map((a) => a.id),
      matchedStudentIds: matchingUsers
        .map((u) => u.studentId)
        .filter((v): v is string => Boolean(v)),
    };
  }

  async createApplication(input: {
    applicationRef: string;
    qrTokenId: string | null;
    sourceType: 'PERMANENT_QR' | 'CAMPAIGN_QR';
    campaignNameSnapshot: string | null;
    fullName: string;
    dateOfBirth: string;
    gender: string;
    mobile: string;
    email: string;
    residentialAddress: string;
    identityDocType: string;
    identityDocNumberMasked: string;
    duplicateWarningJson: DuplicateWarningMeta | null;
    submissionIdempotencyKey: string | null;
    now: Date;
  }): Promise<StudentApplicationRecord> {
    const [row] = await this.db
      .insert(studentApplications)
      .values({
        applicationRef: input.applicationRef,
        qrTokenId: input.qrTokenId,
        sourceType: input.sourceType,
        campaignNameSnapshot: input.campaignNameSnapshot,
        status: 'PENDING_REVIEW',
        fullName: input.fullName,
        dateOfBirth: input.dateOfBirth,
        gender: input.gender,
        mobile: input.mobile,
        email: input.email,
        residentialAddress: input.residentialAddress,
        identityDocType: input.identityDocType,
        identityDocNumberMasked: input.identityDocNumberMasked,
        duplicateWarningJson: input.duplicateWarningJson,
        submissionIdempotencyKey: input.submissionIdempotencyKey,
        versionNumber: 1,
        submittedAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();
    return row!;
  }

  async updateApplication(
    id: string,
    patch: Parameters<AdmissionsStore['updateApplication']>[1]
  ): Promise<StudentApplicationRecord> {
    const [row] = await this.db
      .update(studentApplications)
      .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
      .where(eq(studentApplications.id, id))
      .returning();
    return row!;
  }

  async listAdvancePayments(
    applicationId: string
  ): Promise<ApplicationAdvancePaymentRecord[]> {
    return this.db
      .select()
      .from(applicationAdvancePayments)
      .where(eq(applicationAdvancePayments.applicationId, applicationId))
      .orderBy(desc(applicationAdvancePayments.createdAt));
  }

  async findAdvancePaymentByIdempotencyKey(
    applicationId: string,
    idempotencyKey: string
  ): Promise<ApplicationAdvancePaymentRecord | null> {
    const rows = await this.db
      .select()
      .from(applicationAdvancePayments)
      .where(
        and(
          eq(applicationAdvancePayments.applicationId, applicationId),
          eq(applicationAdvancePayments.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async createAdvancePayment(input: {
    applicationId: string;
    studentId: string | null;
    amountPaise: number;
    currency: string;
    paymentDate: string;
    paymentMethod: string;
    referenceNumber: string | null;
    remarks: string | null;
    idempotencyKey: string | null;
    recordedByUserId: string | null;
    now: Date;
  }): Promise<ApplicationAdvancePaymentRecord> {
    const [row] = await this.db
      .insert(applicationAdvancePayments)
      .values({
        applicationId: input.applicationId,
        studentId: input.studentId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        paymentDate: input.paymentDate,
        paymentMethod: input.paymentMethod,
        referenceNumber: input.referenceNumber,
        remarks: input.remarks,
        idempotencyKey: input.idempotencyKey,
        recordedByUserId: input.recordedByUserId,
        createdAt: input.now,
      })
      .returning();
    return row!;
  }

  async softDeleteApplicationSafe(input: {
    applicationId: string;
    actorUserId: string;
    reason: string | null;
    now: Date;
  }): Promise<SafeApplicationDeleteResult> {
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(input.applicationId)) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Student application not found.',
        statusCode: 404,
      };
    }

    const actorId = uuidRe.test(input.actorUserId) ? input.actorUserId : null;
    const nowIso = input.now.toISOString();
    const reason = input.reason?.trim() || null;

    const res = await this.db.execute(sql`
      WITH target AS (
        SELECT
          id,
          application_ref,
          status,
          full_name,
          linked_student_id,
          version_number,
          deleted_at
        FROM student_applications
        WHERE id = ${input.applicationId}::uuid
        FOR UPDATE
      ),
      flags AS (
        SELECT
          EXISTS(SELECT 1 FROM target WHERE deleted_at IS NULL) AS found_active,
          EXISTS(SELECT 1 FROM target WHERE deleted_at IS NOT NULL) AS already_deleted
      ),
      updated_app AS (
        UPDATE student_applications sa
        SET
          deleted_at = ${nowIso}::timestamptz,
          deleted_by_user_id = ${actorId}::uuid,
          deletion_reason = ${reason}::text,
          updated_at = ${nowIso}::timestamptz
        FROM target t, flags f
        WHERE sa.id = t.id
          AND f.found_active
          AND sa.deleted_at IS NULL
        RETURNING
          sa.id,
          t.application_ref,
          t.status,
          t.full_name,
          t.linked_student_id,
          t.version_number
      ),
      revoked_corr AS (
        UPDATE application_correction_requests acr
        SET revoked_at = ${nowIso}::timestamptz
        FROM updated_app u
        WHERE acr.application_id = u.id
          AND acr.used_at IS NULL
          AND acr.revoked_at IS NULL
        RETURNING acr.id
      ),
      read_alerts AS (
        UPDATE hostel_admin_notifications han
        SET is_read = true
        FROM updated_app u
        WHERE han.entity_type = 'student_applications'
          AND han.entity_id = u.id
          AND han.is_read = false
        RETURNING han.id
      ),
      history_log AS (
        INSERT INTO application_history (
          application_id,
          version_number,
          event_type,
          actor_type,
          actor_user_id,
          previous_values_json,
          new_values_json,
          notes,
          created_at
        )
        SELECT
          u.id,
          u.version_number,
          'APPLICATION_DELETED',
          'HOSTEL_ADMIN',
          ${actorId}::uuid,
          jsonb_build_object(
            'status', u.status,
            'applicationRef', u.application_ref,
            'fullName', u.full_name,
            'linkedStudentId', u.linked_student_id
          ),
          jsonb_build_object(
            'deletedAt', ${nowIso}::text,
            'deletionReason', ${reason}::text,
            'studentRecordsPreserved', (u.linked_student_id IS NOT NULL)
          ),
          ${reason ?? 'Removed from Applications Queue by Hostel Admin.'}::text,
          ${nowIso}::timestamptz
        FROM updated_app u
        RETURNING id
      )
      SELECT
        (SELECT id::text FROM target LIMIT 1) AS target_id,
        (SELECT application_ref FROM target LIMIT 1) AS application_ref,
        (SELECT already_deleted FROM flags) AS already_deleted,
        (SELECT count(*)::int FROM updated_app) AS updated_count,
        (SELECT count(*)::int FROM history_log) AS history_count
    `);

    const row = (res.rows?.[0] ?? {}) as {
      target_id?: string | null;
      application_ref?: string | null;
      already_deleted?: boolean;
      updated_count?: number;
      history_count?: number;
    };

    if (!row.target_id || row.already_deleted) {
      return {
        deleted: false,
        code: 'NOT_FOUND',
        message: 'Student application not found or already deleted.',
        statusCode: 404,
      };
    }

    const appRef = row.application_ref ?? '';
    if ((row.updated_count ?? 0) === 0 || (row.history_count ?? 0) === 0) {
      return {
        deleted: false,
        code: 'CONCURRENT_MODIFICATION',
        message: `Application ${appRef} was modified concurrently. Refresh and try again.`,
        statusCode: 409,
      };
    }

    return {
      deleted: true,
      applicationRef: appRef,
      historyRecorded: true,
    };
  }

  async listDocumentsForApplication(
    applicationId: string
  ): Promise<ApplicationDocumentRecord[]> {
    return this.db
      .select()
      .from(applicationDocuments)
      .where(eq(applicationDocuments.applicationId, applicationId))
      .orderBy(applicationDocuments.createdAt);
  }

  async findDocumentById(
    documentId: string
  ): Promise<ApplicationDocumentRecord | null> {
    const rows = await this.db
      .select()
      .from(applicationDocuments)
      .where(eq(applicationDocuments.id, documentId))
      .limit(1);
    return rows[0] ?? null;
  }

  async insertDocument(
    input: Parameters<AdmissionsStore['insertDocument']>[0]
  ): Promise<ApplicationDocumentRecord> {
    const [row] = await this.db
      .insert(applicationDocuments)
      .values({
        ...(input.id ? { id: input.id } : {}),
        applicationId: input.applicationId,
        docKind: input.docKind,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Hex: input.sha256Hex,
        storageBackend: input.storageBackend,
        objectKey: input.objectKey,
        privateBlobBase64: input.privateBlobBase64,
        retentionUntil: input.retentionUntil,
        createdAt: input.now,
      })
      .returning();
    return row!;
  }

  async listHistoryForApplication(
    applicationId: string
  ): Promise<ApplicationHistoryRecord[]> {
    return this.db
      .select()
      .from(applicationHistory)
      .where(eq(applicationHistory.applicationId, applicationId))
      .orderBy(desc(applicationHistory.createdAt));
  }

  async insertHistory(
    input: Parameters<AdmissionsStore['insertHistory']>[0]
  ): Promise<ApplicationHistoryRecord> {
    const [row] = await this.db
      .insert(applicationHistory)
      .values({
        applicationId: input.applicationId,
        versionNumber: input.versionNumber,
        eventType: input.eventType,
        actorType: input.actorType,
        actorUserId: input.actorUserId,
        previousValuesJson: input.previousValuesJson,
        newValuesJson: input.newValuesJson,
        notes: input.notes,
        createdAt: input.now,
      })
      .returning();
    return row!;
  }

  async listCorrectionRequestsForApplication(
    applicationId: string
  ): Promise<ApplicationCorrectionRequestRecord[]> {
    return this.db
      .select()
      .from(applicationCorrectionRequests)
      .where(eq(applicationCorrectionRequests.applicationId, applicationId))
      .orderBy(desc(applicationCorrectionRequests.createdAt));
  }

  async findCorrectionByTokenHash(
    tokenHash: string
  ): Promise<ApplicationCorrectionRequestRecord | null> {
    const rows = await this.db
      .select()
      .from(applicationCorrectionRequests)
      .where(eq(applicationCorrectionRequests.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  }

  async createCorrectionRequest(
    input: Parameters<AdmissionsStore['createCorrectionRequest']>[0]
  ): Promise<ApplicationCorrectionRequestRecord> {
    const [row] = await this.db
      .insert(applicationCorrectionRequests)
      .values({
        applicationId: input.applicationId,
        requestedFieldsJson: input.requestedFieldsJson,
        reason: input.reason,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        requestedByUserId: input.requestedByUserId,
        createdAt: input.now,
      })
      .returning();
    return row!;
  }

  async revokeActiveCorrectionsForApplication(
    applicationId: string,
    revokedAt: Date
  ): Promise<void> {
    await this.db
      .update(applicationCorrectionRequests)
      .set({ revokedAt })
      .where(
        and(
          eq(applicationCorrectionRequests.applicationId, applicationId),
          isNull(applicationCorrectionRequests.usedAt),
          isNull(applicationCorrectionRequests.revokedAt)
        )
      );
  }

  async markCorrectionUsed(id: string, usedAt: Date): Promise<void> {
    await this.db
      .update(applicationCorrectionRequests)
      .set({ usedAt })
      .where(eq(applicationCorrectionRequests.id, id));
  }

  async findStudentUserByEmail(email: string) {
    const rows = await this.db
      .select({
        userId: hostelUsers.id,
        email: hostelUsers.email,
        status: hostelUsers.status,
        mustResetPassword: hostelUsers.mustResetPassword,
        studentId: studentProfiles.id,
      })
      .from(hostelUsers)
      .leftJoin(studentProfiles, eq(studentProfiles.userId, hostelUsers.id))
      .where(eq(hostelUsers.email, email.trim().toLowerCase()))
      .limit(1);
    return rows[0] ?? null;
  }

  async createInvitedStudentFromApplication(input: {
    application: StudentApplicationRecord;
    studentCode: string;
    now: Date;
    passwordHash?: string;
    status?: 'INVITED' | 'ACTIVE';
    mustResetPassword?: boolean;
  }): Promise<{ studentId: string; userId: string }> {
    const passwordHash =
      input.passwordHash ?? (await hashPassword(crypto.randomUUID()));
    const [user] = await this.db
      .insert(hostelUsers)
      .values({
        email: input.application.email.trim().toLowerCase(),
        phone: input.application.mobile,
        fullName: input.application.fullName,
        role: 'STUDENT',
        passwordHash,
        passwordAlgo: 'pbkdf2-sha256',
        mustResetPassword: input.mustResetPassword ?? false,
        status: input.status ?? 'INVITED',
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();

    const [profile] = await this.db
      .insert(studentProfiles)
      .values({
        userId: user!.id,
        expectedRole: 'STUDENT',
        studentCode: input.studentCode,
        dateOfBirth: input.application.dateOfBirth,
        gender: input.application.gender,
        residentialAddress: input.application.residentialAddress,
        identityDocType: input.application.identityDocType,
        identityDocNumberMasked: input.application.identityDocNumberMasked,
        residencyStatus: 'APPLICANT',
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();

    return { studentId: profile!.id, userId: user!.id };
  }

  async resetStudentUserPassword(input: {
    userId: string;
    passwordHash: string;
    now: Date;
  }): Promise<void> {
    await this.db
      .update(hostelUsers)
      .set({
        passwordHash: input.passwordHash,
        passwordAlgo: 'pbkdf2-sha256',
        mustResetPassword: true,
        status: 'ACTIVE',
        updatedAt: input.now,
      })
      .where(eq(hostelUsers.id, input.userId));

    await this.db
      .update(hostelSessions)
      .set({ revokedAt: input.now })
      .where(
        and(
          eq(hostelSessions.hostelUserId, input.userId),
          isNull(hostelSessions.revokedAt)
        )
      );
  }

  async listInvitationsForApplication(
    applicationId: string
  ): Promise<StudentInvitationRecord[]> {
    return this.db
      .select()
      .from(studentInvitations)
      .where(eq(studentInvitations.applicationId, applicationId))
      .orderBy(desc(studentInvitations.createdAt));
  }

  async findInvitationById(id: string): Promise<StudentInvitationRecord | null> {
    const rows = await this.db
      .select()
      .from(studentInvitations)
      .where(eq(studentInvitations.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findInvitationByTokenHash(
    tokenHash: string
  ): Promise<StudentInvitationRecord | null> {
    const rows = await this.db
      .select()
      .from(studentInvitations)
      .where(eq(studentInvitations.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  }

  async revokeActiveInvitationsForStudent(
    studentId: string,
    revokedAt: Date
  ): Promise<void> {
    await this.db
      .update(studentInvitations)
      .set({ revokedAt })
      .where(
        and(
          eq(studentInvitations.studentId, studentId),
          isNull(studentInvitations.usedAt),
          isNull(studentInvitations.revokedAt)
        )
      );
  }

  async createInvitation(
    input: Parameters<AdmissionsStore['createInvitation']>[0]
  ): Promise<StudentInvitationRecord> {
    const [row] = await this.db
      .insert(studentInvitations)
      .values({
        applicationId: input.applicationId,
        studentId: input.studentId,
        userId: input.userId,
        email: input.email,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        deliveryStatus: 'PENDING',
        attemptCount: 1,
        invitedByUserId: input.invitedByUserId,
        lastAttemptAt: input.now,
        createdAt: input.now,
      })
      .returning();
    return row!;
  }

  async updateInvitation(
    id: string,
    patch: Parameters<AdmissionsStore['updateInvitation']>[1]
  ): Promise<StudentInvitationRecord> {
    const [row] = await this.db
      .update(studentInvitations)
      .set(patch)
      .where(eq(studentInvitations.id, id))
      .returning();
    return row!;
  }

  async activateInvitedStudentAccount(input: {
    userId: string;
    passwordHash: string;
    now: Date;
  }): Promise<void> {
    await this.db
      .update(hostelUsers)
      .set({
        passwordHash: input.passwordHash,
        passwordAlgo: 'pbkdf2-sha256',
        mustResetPassword: false,
        status: 'ACTIVE',
        updatedAt: input.now,
      })
      .where(eq(hostelUsers.id, input.userId));
  }

  async listReservations(): Promise<BedReservationRecord[]> {
    return this.db
      .select()
      .from(bedReservations)
      .orderBy(desc(bedReservations.createdAt));
  }

  async findReservationById(id: string): Promise<BedReservationRecord | null> {
    const rows = await this.db
      .select()
      .from(bedReservations)
      .where(eq(bedReservations.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findActiveReservationForBed(
    bedId: string
  ): Promise<BedReservationRecord | null> {
    const rows = await this.db
      .select()
      .from(bedReservations)
      .where(
        and(
          eq(bedReservations.bedId, bedId),
          eq(bedReservations.status, 'ACTIVE')
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async expireStaleReservations(now: Date): Promise<number> {
    const expired = await this.db
      .update(bedReservations)
      .set({ status: 'EXPIRED', updatedAt: now })
      .where(
        and(
          eq(bedReservations.status, 'ACTIVE'),
          lte(bedReservations.expiresAt, now)
        )
      )
      .returning();

    if (expired.length > 0) {
      const bedIds = expired.map((r) => r.bedId);
      await this.db
        .update(beds)
        .set({ status: 'VACANT', updatedAt: now })
        .where(and(inArray(beds.id, bedIds), eq(beds.status, 'RESERVED')));
    }
    return expired.length;
  }

  async createReservation(
    input: Parameters<AdmissionsStore['createReservation']>[0]
  ): Promise<BedReservationRecord> {
    const [row] = await this.db
      .insert(bedReservations)
      .values({
        studentId: input.studentId,
        bedId: input.bedId,
        reservedByUserId: input.reservedByUserId,
        status: 'ACTIVE',
        expiresAt: input.expiresAt,
        notes: input.notes,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();
    return row!;
  }

  async updateReservation(
    id: string,
    patch: Parameters<AdmissionsStore['updateReservation']>[1]
  ): Promise<BedReservationRecord> {
    const [row] = await this.db
      .update(bedReservations)
      .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
      .where(eq(bedReservations.id, id))
      .returning();
    return row!;
  }

  async releaseOtherActiveReservationsForStudent(
    studentId: string,
    exceptReservationId: string | null,
    now: Date
  ): Promise<string[]> {
    const rows = await this.db
      .select()
      .from(bedReservations)
      .where(
        and(
          eq(bedReservations.studentId, studentId),
          eq(bedReservations.status, 'ACTIVE')
        )
      );

    const toRelease = rows.filter((r) => r.id !== exceptReservationId);
    if (toRelease.length === 0) return [];

    const releaseIds = toRelease.map((r) => r.id);
    const bedIds = toRelease.map((r) => r.bedId);

    await this.db
      .update(bedReservations)
      .set({ status: 'RELEASED', updatedAt: now })
      .where(inArray(bedReservations.id, releaseIds));

    await this.db
      .update(beds)
      .set({ status: 'VACANT', updatedAt: now })
      .where(and(inArray(beds.id, bedIds), eq(beds.status, 'RESERVED')));

    return bedIds;
  }

  async syncBedStatus(
    bedId: string,
    status: 'VACANT' | 'RESERVED' | 'OCCUPIED' | 'MAINTENANCE'
  ): Promise<void> {
    await this.db
      .update(beds)
      .set({ status, updatedAt: new Date() })
      .where(eq(beds.id, bedId));
  }

  async listAdminNotifications(
    limit = 50
  ): Promise<HostelAdminNotificationRecord[]> {
    return this.db
      .select()
      .from(hostelAdminNotifications)
      .orderBy(desc(hostelAdminNotifications.createdAt))
      .limit(limit);
  }

  async insertAdminNotification(
    input: Parameters<AdmissionsStore['insertAdminNotification']>[0]
  ): Promise<HostelAdminNotificationRecord | null> {
    if (input.idempotencyKey) {
      const existing = await this.db
        .select()
        .from(hostelAdminNotifications)
        .where(eq(hostelAdminNotifications.idempotencyKey, input.idempotencyKey))
        .limit(1);
      if (existing[0]) return existing[0];
    }
    const [row] = await this.db
      .insert(hostelAdminNotifications)
      .values({
        eventType: input.eventType,
        title: input.title,
        message: input.message,
        entityType: input.entityType,
        entityId: input.entityId,
        idempotencyKey: input.idempotencyKey,
        createdAt: input.now,
      })
      .returning();
    return row ?? null;
  }

  async markAdminNotificationRead(id: string): Promise<void> {
    await this.db
      .update(hostelAdminNotifications)
      .set({ isRead: true })
      .where(eq(hostelAdminNotifications.id, id));
  }

  async findEmailDeliveryLog(idempotencyKey: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: hostelNotificationLogs.id })
      .from(hostelNotificationLogs)
      .where(eq(hostelNotificationLogs.idempotencyKey, idempotencyKey))
      .limit(1);
    return Boolean(rows[0]);
  }

  async recordEmailDeliveryLog(input: {
    studentId: string | null;
    channel: 'EMAIL' | 'WHATSAPP' | 'SMS' | 'IN_APP';
    recipient: string;
    subject: string;
    bodyRendered: string;
    status: 'PENDING' | 'SENT' | 'SKIPPED' | 'FAILED';
    idempotencyKey: string;
    errorMessageSafe: string | null;
    now: Date;
  }): Promise<void> {
    await this.db
      .insert(hostelNotificationLogs)
      .values({
        studentId: input.studentId,
        eventType: 'INVOICE_GENERATED',
        channel: input.channel,
        recipient: input.recipient,
        subject: input.subject,
        bodyRendered: input.bodyRendered,
        status: input.status,
        idempotencyKey: input.idempotencyKey,
        errorMessageSafe: input.errorMessageSafe,
        sentAt: input.status === 'SENT' ? input.now : null,
        createdAt: input.now,
      })
      .onConflictDoNothing();
  }

  async listRoomOccupantGenders(): Promise<Record<string, string[]>> {
    const now = new Date();
    const [bedRows, resRows] = await Promise.all([
      this.db
        .select({
          roomId: beds.roomId,
          gender: studentProfiles.gender,
        })
        .from(beds)
        .innerJoin(studentProfiles, eq(beds.assignedStudentId, studentProfiles.id))
        .where(eq(beds.status, 'OCCUPIED')),
      this.db
        .select({
          roomId: beds.roomId,
          gender: studentProfiles.gender,
        })
        .from(bedReservations)
        .innerJoin(beds, eq(bedReservations.bedId, beds.id))
        .innerJoin(
          studentProfiles,
          eq(bedReservations.studentId, studentProfiles.id)
        )
        .where(
          and(
            eq(bedReservations.status, 'ACTIVE'),
            sql`${bedReservations.expiresAt} > ${now}`
          )
        ),
    ]);

    const result: Record<string, string[]> = {};
    for (const row of [...bedRows, ...resRows]) {
      const g = row.gender?.trim().toUpperCase();
      if (!g) continue;
      if (!result[row.roomId]) result[row.roomId] = [];
      if (!result[row.roomId]!.includes(g)) result[row.roomId]!.push(g);
    }
    return result;
  }

  async countCommittedStudentSeats(): Promise<number> {
    const rows = await this.db
      .select({ cnt: sql<number>`count(distinct ${hostelUsers.id})::int` })
      .from(hostelUsers)
      .leftJoin(studentProfiles, eq(studentProfiles.userId, hostelUsers.id))
      .where(
        and(
          eq(hostelUsers.role, 'STUDENT'),
          or(
            eq(hostelUsers.status, 'ACTIVE'),
            eq(studentProfiles.residencyStatus, 'ACTIVE')
          )
        )
      );
    return rows[0]?.cnt ?? 0;
  }

  async getStudentPortalData(userId: string) {
    const [settingsRows, userRows, noticeRows] = await Promise.all([
      this.getHostelSettings(),
      this.db
        .select()
        .from(hostelUsers)
        .leftJoin(studentProfiles, eq(studentProfiles.userId, hostelUsers.id))
        .where(eq(hostelUsers.id, userId))
        .limit(1),
      this.db
        .select({
          id: notices.id,
          title: notices.title,
          body: notices.body,
          publishedAt: notices.publishedAt,
        })
        .from(notices)
        .where(
          and(
            eq(notices.status, 'PUBLISHED'),
            or(eq(notices.audience, 'ALL'), eq(notices.audience, 'STUDENTS'))
          )
        )
        .orderBy(desc(notices.publishedAt))
        .limit(20),
    ]);

    const matched = userRows[0];
    if (!matched || !matched.student_profiles) {
      return {
        hostel: settingsRows,
        profile: null,
        accommodation: null,
        notices: noticeRows,
        activeFeePlan: null,
        invoices: [],
        payments: [],
      };
    }

    const user = matched.hostel_users;
    const prof = matched.student_profiles;

    const [apps, allocRows, assignRows, invoiceRows, paymentRows] =
      await Promise.all([
        this.db
          .select({
            id: studentApplications.id,
            status: studentApplications.status,
            applicationRef: studentApplications.applicationRef,
            fullName: studentApplications.fullName,
            dateOfBirth: studentApplications.dateOfBirth,
            gender: studentApplications.gender,
            mobile: studentApplications.mobile,
            email: studentApplications.email,
            residentialAddress: studentApplications.residentialAddress,
            campaignNameSnapshot: studentApplications.campaignNameSnapshot,
            submittedAt: studentApplications.submittedAt,
          })
          .from(studentApplications)
          .where(eq(studentApplications.linkedStudentId, prof.id))
          .orderBy(
            sql`CASE WHEN ${studentApplications.deletedAt} IS NULL THEN 0 ELSE 1 END`,
            desc(studentApplications.submittedAt),
            desc(studentApplications.createdAt)
          )
          .limit(1),
        this.db
          .select()
          .from(studentBedAllocations)
          .where(
            and(
              eq(studentBedAllocations.studentId, prof.id),
              isNull(studentBedAllocations.effectiveTo)
            )
          )
          .orderBy(desc(studentBedAllocations.createdAt))
          .limit(1),
        this.db
          .select()
          .from(studentFeeAssignments)
          .where(
            and(
              eq(studentFeeAssignments.studentId, prof.id),
              eq(studentFeeAssignments.isActive, true)
            )
          )
          .limit(1),
        this.db
          .select()
          .from(studentFeeRecords)
          .where(eq(studentFeeRecords.studentId, prof.id))
          .orderBy(desc(studentFeeRecords.dueDate)),
        this.db
          .select()
          .from(studentPayments)
          .where(eq(studentPayments.studentId, prof.id))
          .orderBy(desc(studentPayments.createdAt)),
      ]);

    const activeAlloc = allocRows[0];
    let accommodation = null;
    if (
      activeAlloc &&
      activeAlloc.eventType !== 'CHECKOUT' &&
      activeAlloc.bedId
    ) {
      const [bldRows, rmRows, bdRows] = await Promise.all([
        activeAlloc.buildingId
          ? this.db
              .select()
              .from(buildings)
              .where(eq(buildings.id, activeAlloc.buildingId))
              .limit(1)
          : Promise.resolve([]),
        activeAlloc.roomId
          ? this.db
              .select()
              .from(rooms)
              .where(eq(rooms.id, activeAlloc.roomId))
              .limit(1)
          : Promise.resolve([]),
        this.db
          .select()
          .from(beds)
          .where(eq(beds.id, activeAlloc.bedId))
          .limit(1),
      ]);
      const bld = bldRows[0];
      const rm = rmRows[0];
      const bd = bdRows[0];
      accommodation = {
        buildingName: bld?.name ?? rm?.blockName ?? null,
        buildingCode: bld?.code ?? null,
        floorLabel: rm?.floorLabel ?? null,
        roomNumber: rm?.roomNumber ?? null,
        roomType: rm?.roomType ?? null,
        occupancyPolicy: rm?.occupancyPolicy ?? null,
        bedCode: bd?.bedCode ?? null,
        effectiveFrom: activeAlloc.effectiveFrom,
      };
    }

    const activeAssign = assignRows[0];
    const linkedApp = apps[0] ?? null;
    const docRows = linkedApp
      ? await this.db
          .select({
            id: applicationDocuments.id,
            documentType: applicationDocuments.docKind,
            fileName: applicationDocuments.fileName,
            mimeType: applicationDocuments.mimeType,
            sizeBytes: applicationDocuments.fileSizeBytes,
            createdAt: applicationDocuments.createdAt,
          })
          .from(applicationDocuments)
          .where(eq(applicationDocuments.applicationId, linkedApp.id))
          .orderBy(applicationDocuments.createdAt)
      : [];

    return {
      hostel: settingsRows,
      profile: {
        studentId: prof.id,
        userId: user.id,
        studentCode: prof.studentCode,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        dateOfBirth: prof.dateOfBirth,
        gender: prof.gender,
        residentialAddress: prof.residentialAddress,
        residencyStatus: prof.residencyStatus,
        accountStatus: user.status,
        checkInDate: prof.checkInDate,
        applicationStatus: apps[0]?.status ?? null,
        applicationRef: apps[0]?.applicationRef ?? null,
      },
      accommodation,
      notices: noticeRows,
      activeFeePlan: activeAssign
        ? {
            feePlanName: 'Assigned Hostel Fee Plan',
            billingCycle: activeAssign.billingCycle,
            standardAmountPaise: activeAssign.standardAmountPaise,
            currency: activeAssign.currency,
            effectiveFrom: activeAssign.effectiveFrom,
          }
        : null,
      invoices: invoiceRows.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        billingPeriodLabel: i.billingPeriodLabel,
        amountDuePaise: i.amountDuePaise,
        amountPaidPaise: i.amountPaidPaise,
        status: i.status,
        dueDate: i.dueDate,
        currency: i.currency,
      })),
      payments: paymentRows.map((p) => ({
        id: p.id,
        amountPaise: p.amountPaise,
        paymentMethod: p.paymentMethod,
        status: p.status,
        referenceCode: p.gatewayPaymentId ?? p.gatewayOrderId ?? null,
        paidAt: p.paidAt ? p.paidAt.toISOString() : null,
        currency: p.currency,
      })),
      admission: linkedApp
        ? {
            applicationRef: linkedApp.applicationRef,
            fullName: linkedApp.fullName,
            dateOfBirth: linkedApp.dateOfBirth,
            gender: linkedApp.gender,
            mobile: linkedApp.mobile,
            email: linkedApp.email,
            residentialAddress: linkedApp.residentialAddress,
            campaignNameSnapshot: linkedApp.campaignNameSnapshot,
            submittedAt: linkedApp.submittedAt.toISOString(),
            status: linkedApp.status,
          }
        : null,
      documents: docRows.map((d) => ({
        id: d.id,
        documentType: d.documentType,
        fileName: d.fileName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt.toISOString(),
      })),
    };
  }

  async updateStudentProfileName(input: {
    userId: string;
    fullName: string;
    now: Date;
  }): Promise<{ fullName: string } | null> {
    const rows = await this.db
      .update(hostelUsers)
      .set({
        fullName: input.fullName,
        updatedAt: input.now,
      })
      .where(
        and(eq(hostelUsers.id, input.userId), eq(hostelUsers.role, 'STUDENT'))
      )
      .returning();
    return rows[0] ? { fullName: rows[0].fullName } : null;
  }

  async findLinkedApplicationIdForStudentUser(
    userId: string
  ): Promise<string | null> {
    const rows = await this.db
      .select({ applicationId: studentApplications.id })
      .from(studentProfiles)
      .innerJoin(
        studentApplications,
        eq(studentApplications.linkedStudentId, studentProfiles.id)
      )
      .where(eq(studentProfiles.userId, userId))
      .orderBy(
        sql`CASE WHEN ${studentApplications.deletedAt} IS NULL THEN 0 ELSE 1 END`,
        desc(studentApplications.submittedAt),
        desc(studentApplications.createdAt)
      )
      .limit(1);
    return rows[0]?.applicationId ?? null;
  }
}
