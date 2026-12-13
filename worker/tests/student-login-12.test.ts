import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import type { TenantAuthServiceRunner } from '@worker/middleware/auth-session';
import type {
  AdmissionsStore,
  ApplicationHistoryRecord,
  BedReservationRecord,
  StudentApplicationRecord,
  StudentInvitationRecord,
} from '@worker/modules/admissions/admissions.repository';
import { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import type {
  HostelAdminUserRecord,
  HostelStudentAccountRecord,
  TenantAuthRepository,
} from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import type {
  AllocationHistoryRecord,
  BedRecord,
  BuildingRecord,
  FeeAssignmentRecord,
  FeeOverrideRecord,
  FeePlanRecord,
  FinancialAuditRecord,
  HostelBillingStore,
  InvoiceLineItemRecord,
  InvoiceRecord,
  PricingRuleRecord,
  RoomRecord,
  StudentSummaryRecord,
} from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import {
  TenantNotificationService,
  type NotificationTemplateRecord,
} from '@worker/modules/billing/notification.service';
import type {
  DomainRegistryRepository,
  DomainResolutionRecord,
} from '@worker/modules/domains/repository';
import { UnconfiguredSecretProvider } from '@worker/modules/secrets';
import { hashPassword, verifyPassword } from '@worker/security/password';
import type { TenantContext, WorkerEnv } from '@worker/types/context';

const TEST_ENV: WorkerEnv = {
  APP_ENV: 'local',
  PLATFORM_CONTROL_HOSTS: 'localhost',
  SECRET_PROVIDER_MODE: 'unconfigured',
  NEON_DRIVER_MODE: 'http',
};

const HOSTEL_A: DomainResolutionRecord = {
  domainId: '11111111-1111-4111-8111-111111111111',
  hostname: 'www.hostela.com',
  domainStatus: 'ACTIVE',
  verificationStatus: 'VERIFIED',
  hostelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  hostelSlug: 'hostel-a',
  displayName: 'Hostel Alpha',
  hostelStatus: 'ACTIVE',
  r2StoragePrefix: 'hostel-a/',
  databaseConfiguration: {
    id: 'cfg-a',
    neonProjectId: 'neon-a',
    neonBranchId: null,
    databaseName: 'hostel_a',
    secretReference: 'hostel/a/neon',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

const HOSTEL_B: DomainResolutionRecord = {
  ...HOSTEL_A,
  domainId: '22222222-2222-4222-8222-222222222222',
  hostname: 'www.hostelb.in',
  hostelId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  hostelSlug: 'hostel-b',
  displayName: 'Hostel Beta',
  r2StoragePrefix: 'hostel-b/',
  databaseConfiguration: {
    id: 'cfg-b',
    neonProjectId: 'neon-b',
    neonBranchId: null,
    databaseName: 'hostel_b',
    secretReference: 'hostel/b/neon',
    keyVersion: 'v1',
    driverMode: 'NEON_HTTP',
    status: 'ACTIVE',
  },
};

const TENANT_A: TenantContext = {
  tenantId: HOSTEL_A.hostelId,
  tenantSlug: HOSTEL_A.hostelSlug,
  displayName: HOSTEL_A.displayName,
  canonicalDomain: HOSTEL_A.hostname,
  tenantStatus: HOSTEL_A.hostelStatus,
  r2StoragePrefix: HOSTEL_A.r2StoragePrefix,
  databaseConfigurationReference: HOSTEL_A.databaseConfiguration!,
  resolvedAt: '2026-12-10T00:00:00.000Z',
};

const TENANT_B: TenantContext = {
  tenantId: HOSTEL_B.hostelId,
  tenantSlug: HOSTEL_B.hostelSlug,
  displayName: HOSTEL_B.displayName,
  canonicalDomain: HOSTEL_B.hostname,
  tenantStatus: HOSTEL_B.hostelStatus,
  r2StoragePrefix: HOSTEL_B.r2StoragePrefix,
  databaseConfigurationReference: HOSTEL_B.databaseConfiguration!,
  resolvedAt: '2026-12-10T00:00:00.000Z',
};

interface TestUserRecord {
  userId: string;
  studentId: string | null;
  email: string;
  fullName: string;
  role: 'HOSTEL_ADMIN' | 'STUDENT';
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  passwordHash: string | null;
  mustResetPassword: boolean;
}

interface TestSessionRecord {
  sessionId: string;
  userId: string;
  role: 'HOSTEL_ADMIN' | 'STUDENT';
  csrfTokenHash: string;
  boundDomain: string;
  expiresAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}

function createStudentLoginFixture(options?: { failEmail?: boolean }) {
  let failEmail = options?.failEmail ?? false;
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const state = {
    buildings: [] as BuildingRecord[],
    rooms: [] as RoomRecord[],
    beds: [] as BedRecord[],
    students: [] as StudentSummaryRecord[],
    feePlans: [] as FeePlanRecord[],
    pricingRules: [] as PricingRuleRecord[],
    assignments: [] as FeeAssignmentRecord[],
    overrides: [] as FeeOverrideRecord[],
    allocations: [] as AllocationHistoryRecord[],
    invoices: [] as InvoiceRecord[],
    lineItems: [] as InvoiceLineItemRecord[],
    audits: [] as FinancialAuditRecord[],
    applications: [] as StudentApplicationRecord[],
    history: [] as ApplicationHistoryRecord[],
    reservations: [] as BedReservationRecord[],
    invitations: [] as StudentInvitationRecord[],
    emailLogs: [] as Array<{ to: string; subject: string; status: string }>,
    users: [] as TestUserRecord[],
    sessions: new Map<string, TestSessionRecord>(),
  };

  state.buildings.push({
    id: 'bld-1',
    code: 'B1',
    name: 'KTK Building',
    description: null,
    isActive: true,
  });
  state.rooms.push({
    id: 'room-101',
    buildingId: 'bld-1',
    blockName: 'KTK Building',
    floorLabel: 'Floor 1',
    roomNumber: '101',
    roomType: 'DOUBLE',
    capacity: 2,
    pricingBasis: 'PER_BED',
    occupancyPolicy: 'SINGLE_GENDER',
    genderRestriction: 'MALE',
    status: 'AVAILABLE',
  });
  state.beds.push(
    {
      id: 'bed-101-1',
      roomId: 'room-101',
      bedCode: '101-B1',
      status: 'VACANT',
      assignedStudentId: null,
    },
    {
      id: 'bed-101-2',
      roomId: 'room-101',
      bedCode: '101-B2',
      status: 'VACANT',
      assignedStudentId: null,
    }
  );
  state.pricingRules.push({
    id: 'pr-1',
    feePlanId: null,
    scope: 'ROOM',
    buildingId: null,
    roomType: null,
    roomId: 'room-101',
    bedId: null,
    billingCycle: 'MONTHLY',
    amountPaise: 500000,
    currency: 'INR',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    notes: null,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  });

  const billingStore: HostelBillingStore = {
    ...({} as HostelBillingStore),
    async listBuildings() {
      return [...state.buildings];
    },
    async findBuildingById(id) {
      return state.buildings.find((b) => b.id === id) ?? null;
    },
    async listRooms() {
      return [...state.rooms];
    },
    async findRoomById(id) {
      return state.rooms.find((r) => r.id === id) ?? null;
    },
    async listBeds() {
      return [...state.beds];
    },
    async findBedById(id) {
      return state.beds.find((b) => b.id === id) ?? null;
    },
    async listFeePlans() {
      return [...state.feePlans];
    },
    async findFeePlanById(id) {
      return state.feePlans.find((p) => p.id === id) ?? null;
    },
    async listPricingRules() {
      return [...state.pricingRules];
    },
    async listStudents() {
      return [...state.students];
    },
    async countActiveStudentAccounts() {
      return state.students.filter((s) => s.residencyStatus === 'ACTIVE').length;
    },
    async findStudentById(id) {
      return state.students.find((s) => s.studentId === id) ?? null;
    },
    async listAssignments(studentId) {
      return state.assignments.filter((a) => a.studentId === studentId);
    },
    async upsertStudentAssignment(input) {
      state.assignments = state.assignments.map((a) =>
        a.studentId === input.studentId && a.isActive
          ? { ...a, isActive: false }
          : a
      );
      const rec: FeeAssignmentRecord = {
        id: nextId('asn'),
        studentId: input.studentId,
        feePlanId: input.feePlanId,
        billingCycle: input.billingCycle,
        standardAmountPaise: input.standardAmountPaise,
        currency: input.currency,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: null,
        isActive: true,
        createdAt: new Date(),
      };
      state.assignments.push(rec);
      return rec;
    },
    async listOverrides(studentId) {
      return state.overrides.filter((o) => o.studentId === studentId);
    },
    async findActiveOverride(studentId) {
      return (
        state.overrides.find((o) => o.studentId === studentId && o.isActive) ??
        null
      );
    },
    async listAllocationsForStudent(studentId) {
      return state.allocations.filter((a) => a.studentId === studentId);
    },
    async findAllocationByIdempotencyKey(key) {
      return state.allocations.find((a) => a.idempotencyKey === key) ?? null;
    },
    async allocateMultipleBedsForAdmission(input) {
      const uniqueIds = Array.from(new Set(input.bedIds));
      const targets = uniqueIds.map((id) =>
        state.beds.find((b) => b.id === id)
      );
      if (targets.some((b) => !b)) {
        throw new Error('Bed not found');
      }
      const resolved = targets as BedRecord[];
      const created: AllocationHistoryRecord[] = [];
      for (let i = 0; i < resolved.length; i += 1) {
        const bed = resolved[i]!;
        const idx = state.beds.findIndex((b) => b.id === bed.id);
        state.beds[idx] = {
          ...bed,
          status: 'OCCUPIED',
          assignedStudentId: input.studentId,
        };
        const alloc: AllocationHistoryRecord = {
          id: nextId('alloc'),
          studentId: input.studentId,
          buildingId: input.buildingId,
          roomId: input.roomId,
          bedId: bed.id,
          eventType: 'ADMISSION',
          effectiveFrom: input.effectiveFrom,
          effectiveTo: null,
          previousAllocationId: null,
          notes: input.notes,
          idempotencyKey:
            i === 0
              ? input.idempotencyKeyPrefix
              : `${input.idempotencyKeyPrefix}:${bed.id}`,
          createdAt: new Date(),
        };
        state.allocations.push(alloc);
        created.push(alloc);
      }
      const sIdx = state.students.findIndex(
        (s) => s.studentId === input.studentId
      );
      if (sIdx >= 0) {
        const firstBed = resolved[0]!;
        const room = state.rooms.find((r) => r.id === input.roomId) ?? null;
        const bld = input.buildingId
          ? state.buildings.find((b) => b.id === input.buildingId) ?? null
          : null;
        state.students[sIdx] = {
          ...state.students[sIdx]!,
          residencyStatus: 'ACTIVE',
          checkInDate: input.effectiveFrom,
          checkOutDate: null,
          currentAllocation: {
            allocationId: created[0]!.id,
            buildingId: input.buildingId,
            buildingName: bld?.name ?? null,
            roomId: input.roomId,
            roomNumber: room?.roomNumber ?? null,
            roomType: room?.roomType ?? null,
            bedId: firstBed.id,
            bedCode: firstBed.bedCode,
            effectiveFrom: input.effectiveFrom,
          },
        };
      }
      return created;
    },
    async listInvoices(studentId) {
      return studentId
        ? state.invoices.filter((i) => i.studentId === studentId)
        : [...state.invoices];
    },
    async findInvoiceByIdempotencyKey(key) {
      return state.invoices.find((i) => i.idempotencyKey === key) ?? null;
    },
    async findLatestInvoiceForPeriod(studentId, periodStart, periodEnd) {
      return (
        state.invoices.find(
          (i) =>
            i.studentId === studentId &&
            i.periodStart === periodStart &&
            i.periodEnd === periodEnd
        ) ?? null
      );
    },
    async listInvoiceLineItems(feeRecordId) {
      return state.lineItems.filter((li) => li.feeRecordId === feeRecordId);
    },
    async createInvoiceWithLineItems(input) {
      const inv: InvoiceRecord = {
        id: nextId('inv'),
        studentId: input.studentId,
        feePlanId: input.feePlanId,
        invoiceNumber: input.invoiceNumber,
        billingCycle: input.billingCycle,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        currency: input.currency,
        billingPeriodLabel: input.billingPeriodLabel,
        subtotalPaise: input.subtotalPaise,
        discountPaise: input.discountPaise,
        lateFeePaise: input.lateFeePaise,
        creditPaise: input.creditPaise,
        amountDuePaise: input.amountDuePaise,
        amountPaidPaise: 0,
        dueDate: input.dueDate,
        status: 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date(),
      };
      state.invoices.push(inv);
      return inv;
    },
    async recordAudit(input) {
      state.audits.push({
        id: nextId('aud'),
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        previousValueJson: input.previousValueJson ?? null,
        newValueJson: input.newValueJson ?? null,
        reason: input.reason ?? null,
        createdAt: new Date(),
      });
    },
    async listTemplates() {
      return [] as NotificationTemplateRecord[];
    },
    async findTemplateByEvent() {
      return null;
    },
    async findLogByIdempotencyKey() {
      return null;
    },
    async insertLog(input) {
      return { id: nextId('nlog'), ...input, createdAt: new Date() };
    },
  };

  const admissionsStore: AdmissionsStore = {
    ...({} as AdmissionsStore),
    async listApplications() {
      return state.applications.filter((a) => !a.deletedAt);
    },
    async findApplicationById(id) {
      return (
        state.applications.find((a) => a.id === id && a.deletedAt === null) ??
        null
      );
    },
    async updateApplication(id, patch) {
      const idx = state.applications.findIndex((a) => a.id === id);
      if (idx < 0) throw new Error(`Application not found: ${id}`);
      const updated = { ...state.applications[idx]!, ...patch };
      state.applications[idx] = updated;
      return updated;
    },
    async listHistoryForApplication(applicationId) {
      return state.history.filter((h) => h.applicationId === applicationId);
    },
    async insertHistory(input) {
      const rec: ApplicationHistoryRecord = {
        id: nextId('hist'),
        applicationId: input.applicationId,
        versionNumber: input.versionNumber,
        eventType: input.eventType,
        actorType: input.actorType,
        actorUserId: input.actorUserId,
        previousValuesJson: input.previousValuesJson,
        newValuesJson: input.newValuesJson,
        notes: input.notes,
        createdAt: input.now,
      };
      state.history.push(rec);
      return rec;
    },
    async revokeActiveCorrectionsForApplication() {},
    async expireStaleReservations() {
      return 0;
    },
    async listReservations() {
      return [...state.reservations];
    },
    async findActiveReservationForBed(bedId) {
      return (
        state.reservations.find(
          (r) =>
            r.bedId === bedId &&
            (r.status === 'ACTIVE' || r.status === 'CONFIRMED')
        ) ?? null
      );
    },
    async updateReservation(id, patch) {
      const idx = state.reservations.findIndex((r) => r.id === id);
      const updated = { ...state.reservations[idx]!, ...patch };
      state.reservations[idx] = updated;
      return updated;
    },
    async releaseOtherActiveReservationsForStudent(studentId, keepId, now) {
      const ids: string[] = [];
      state.reservations = state.reservations.map((r) => {
        if (
          r.studentId === studentId &&
          r.id !== keepId &&
          r.status === 'ACTIVE'
        ) {
          ids.push(r.id);
          return { ...r, status: 'RELEASED', updatedAt: now };
        }
        return r;
      });
      return ids;
    },
    async findStudentUserByEmail(email) {
      const u = state.users.find(
        (x) => x.email.toLowerCase() === email.toLowerCase()
      );
      if (!u) return null;
      return {
        userId: u.userId,
        studentId: u.studentId,
        email: u.email,
        status: u.status,
        mustResetPassword: u.mustResetPassword,
      };
    },
    async createInvitedStudentFromApplication(input) {
      const userId = nextId('usr');
      const studentId = nextId('stu');
      const user: TestUserRecord = {
        userId,
        studentId,
        email: input.application.email.toLowerCase(),
        fullName: input.application.fullName,
        role: 'STUDENT',
        status: input.status ?? 'INVITED',
        passwordHash: input.passwordHash ?? null,
        mustResetPassword: input.mustResetPassword ?? true,
      };
      state.users.push(user);
      state.students.push({
        studentId,
        userId,
        studentCode: input.studentCode,
        fullName: input.application.fullName,
        email: input.application.email.toLowerCase(),
        phone: input.application.mobile,
        residencyStatus: 'ACTIVE',
        accountStatus: user.status,
        checkInDate: null,
        checkOutDate: null,
        currentAllocation: null,
      });
      return { userId, studentId };
    },
    async resetStudentUserPassword(input) {
      const idx = state.users.findIndex((u) => u.userId === input.userId);
      if (idx < 0) return;
      state.users[idx] = {
        ...state.users[idx]!,
        passwordHash: input.passwordHash,
        mustResetPassword: true,
        status: 'ACTIVE',
      };
      for (const [tokenHash, session] of state.sessions.entries()) {
        if (session.userId === input.userId && !session.revokedAt) {
          state.sessions.set(tokenHash, {
            ...session,
            revokedAt: input.now,
          });
        }
      }
    },
    async revokeActiveInvitationsForStudent() {},
    async createInvitation(input) {
      const rec: StudentInvitationRecord = {
        id: nextId('invt'),
        userId: input.userId,
        studentId: input.studentId,
        applicationId: input.applicationId,
        email: input.email,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        usedAt: null,
        revokedAt: null,
        deliveryStatus: 'PENDING',
        deliveryErrorSafe: null,
        attemptCount: 1,
        invitedByUserId: input.invitedByUserId,
        lastAttemptAt: input.now,
        createdAt: input.now,
      };
      state.invitations.push(rec);
      return rec;
    },
    async updateInvitation(id, patch) {
      const idx = state.invitations.findIndex((i) => i.id === id);
      const updated = { ...state.invitations[idx]!, ...patch };
      state.invitations[idx] = updated;
      return updated;
    },
    async listInvitationsForApplication(applicationId) {
      return state.invitations.filter(
        (i) => i.applicationId === applicationId
      );
    },
    async recordEmailDeliveryLog(input) {
      state.emailLogs.push({
        to: input.recipient,
        subject: input.subject,
        status: input.status,
      });
    },
    async insertAdminNotification(input) {
      return {
        id: nextId('notif'),
        ...input,
        isRead: false,
        readAt: null,
        createdAt: new Date(),
      };
    },
  };

  const notifications = new TenantNotificationService(billingStore);
  const billingService = new HostelBillingService(billingStore, notifications);
  const admissionsService = new HostelAdmissionsService(
    admissionsStore,
    billingStore,
    billingService,
    {
      tenantId: HOSTEL_A.hostelId,
      tenantSlug: HOSTEL_A.hostelSlug,
      r2StoragePrefix: HOSTEL_A.r2StoragePrefix,
      mailer: {
        async sendMail(msg) {
          if (failEmail) {
            return {
              ok: false,
              errorSafe: 'SMTP connection timeout',
            };
          }
          void msg;
          return { ok: true };
        },
      },
    }
  );

  const authRepo: TenantAuthRepository = {
    async findAdminByEmail(
      normalizedEmail
    ): Promise<HostelAdminUserRecord | null> {
      const u = state.users.find(
        (x) => x.email.toLowerCase() === normalizedEmail.toLowerCase()
      );
      if (!u) return null;
      return {
        id: u.userId,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        passwordHash: u.passwordHash,
        mustResetPassword: u.mustResetPassword,
        status: u.status,
      };
    },
    async findStudentByIdentifier(
      normalizedEmail,
      rawStudentCode
    ): Promise<HostelStudentAccountRecord | null> {
      const u = state.users.find((x) => {
        if (x.email.toLowerCase() === normalizedEmail.toLowerCase()) return true;
        if (x.studentId) {
          const sp = state.students.find((s) => s.studentId === x.studentId);
          return (
            sp !== undefined &&
            sp.studentCode.toLowerCase() === rawStudentCode.trim().toLowerCase()
          );
        }
        return false;
      });
      if (!u) return null;
      const sp = u.studentId
        ? state.students.find((s) => s.studentId === u.studentId)
        : undefined;
      const hasActiveBedAllocation = u.studentId
        ? state.beds.some(
            (b) =>
              b.assignedStudentId === u.studentId && b.status === 'OCCUPIED'
          )
        : false;
      return {
        id: u.userId,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        passwordHash: u.passwordHash,
        mustResetPassword: u.mustResetPassword,
        status: u.status,
        studentProfileId: sp?.studentId ?? null,
        studentCode: sp?.studentCode ?? null,
        residencyStatus: sp?.residencyStatus ?? null,
        hasActiveBedAllocation,
      };
    },
    async findPasswordHashByUserId(userId) {
      const u = state.users.find((x) => x.userId === userId);
      if (!u) return null;
      return { id: u.userId, passwordHash: u.passwordHash };
    },
    async updatePasswordHash(userId, newPasswordHash) {
      const idx = state.users.findIndex((x) => x.userId === userId);
      if (idx >= 0) {
        state.users[idx] = {
          ...state.users[idx]!,
          passwordHash: newPasswordHash,
        };
      }
    },
    async clearMustResetPassword(userId) {
      const idx = state.users.findIndex((x) => x.userId === userId);
      if (idx >= 0) {
        state.users[idx] = {
          ...state.users[idx]!,
          mustResetPassword: false,
        };
      }
    },
    async updateLastLogin() {},
    async createSession(input) {
      const sessionId = nextId('sess');
      state.sessions.set(input.tokenHash, {
        sessionId,
        userId: input.hostelUserId,
        role: input.role,
        csrfTokenHash: input.csrfTokenHash,
        boundDomain: input.boundDomain,
        expiresAt: input.expiresAt,
        lastSeenAt: new Date(),
        revokedAt: null,
      });
      return { id: sessionId };
    },
    async findActiveSessionByTokenHash(tokenHash, now) {
      const s = state.sessions.get(tokenHash);
      if (!s || s.revokedAt || s.expiresAt <= now) return null;
      const u = state.users.find((x) => x.userId === s.userId);
      if (!u) return null;
      const sp = u.studentId
        ? state.students.find((st) => st.studentId === u.studentId)
        : undefined;
      const hasActiveBedAllocation = u.studentId
        ? state.beds.some(
            (b) =>
              b.assignedStudentId === u.studentId && b.status === 'OCCUPIED'
          )
        : false;
      return {
        sessionId: s.sessionId,
        userId: u.userId,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        userStatus: u.status,
        mustResetPassword: u.mustResetPassword,
        boundDomain: s.boundDomain,
        csrfTokenHash: s.csrfTokenHash,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        studentProfileId: sp?.studentId ?? null,
        studentCode: sp?.studentCode ?? null,
        residencyStatus: sp?.residencyStatus ?? null,
        hasActiveBedAllocation,
      };
    },
    async touchSession(sessionId, now) {
      for (const [k, v] of state.sessions.entries()) {
        if (v.sessionId === sessionId) {
          state.sessions.set(k, { ...v, lastSeenAt: now });
        }
      }
    },
    async revokeSession(sessionId, now) {
      for (const [k, v] of state.sessions.entries()) {
        if (v.sessionId === sessionId) {
          state.sessions.set(k, { ...v, revokedAt: now });
        }
      }
    },
    async revokeAllUserSessions(userId, now) {
      for (const [k, v] of state.sessions.entries()) {
        if (v.userId === userId && !v.revokedAt) {
          state.sessions.set(k, { ...v, revokedAt: now });
        }
      }
    },
  };

  const authService = new TenantAuthService(authRepo);

  function seedApplication(overrides?: Partial<StudentApplicationRecord>) {
    const id = overrides?.id ?? nextId('app');
    const now = new Date('2026-12-01T10:00:00.000Z');
    const app: StudentApplicationRecord = {
      id,
      applicationRef: overrides?.applicationRef ?? `APP-202612-${seq}`,
      qrTokenId: null,
      sourceType: 'QR',
      campaignNameSnapshot: null,
      status: overrides?.status ?? 'PENDING_REVIEW',
      fullName: overrides?.fullName ?? 'Zaid Khan',
      dateOfBirth: '2004-01-01',
      gender: 'MALE',
      mobile: '9999999999',
      email: overrides?.email ?? `zaid${seq}@example.com`,
      residentialAddress: 'Hyderabad',
      identityDocType: 'AADHAAR',
      identityDocNumberMasked: 'XXXX-1234',
      duplicateWarningJson: null,
      submissionIdempotencyKey: null,
      versionNumber: 1,
      reviewedByUserId: null,
      reviewedAt: null,
      approvedByUserId: null,
      approvedAt: null,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      linkedStudentId: null,
      deletedAt: null,
      deletedByUserId: null,
      deletionReason: null,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
    state.applications.push(app);
    return app;
  }

  return {
    state,
    admissionsService,
    authService,
    authRepo,
    seedApplication,
    setFailEmail(value: boolean) {
      failEmail = value;
    },
  };
}

describe('Student Login Account Creation & First-Login Password Change', () => {
  it('1 & 2. Approved and allocated student gets one ACTIVE login account with Student Code username (case-insensitive)', async () => {
    const fx = createStudentLoginFixture();
    const app = fx.seedApplication({ email: 'ali@example.com' });

    const res = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-1',
    });

    expect(res.idempotentReplay).toBe(false);
    expect(res.credentials).not.toBeNull();
    expect(res.credentials?.username).toBe(res.studentCode);
    expect(res.credentials?.username).toMatch(/^STC-\d{6}(-\d+)?$/);
    expect(res.credentials?.mustResetPassword).toBe(true);
    expect(res.credentials?.temporaryPassword.length).toBeGreaterThanOrEqual(
      10
    );

    expect(fx.state.users).toHaveLength(1);
    const createdUser = fx.state.users[0]!;
    expect(createdUser.status).toBe('ACTIVE');
    expect(createdUser.mustResetPassword).toBe(true);
    expect(createdUser.role).toBe('STUDENT');

    const loginResult = await fx.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: res.studentCode.toLowerCase(),
      password: res.credentials!.temporaryPassword,
    });
    expect(loginResult.session.role).toBe('STUDENT');
    expect(loginResult.session.studentCode).toBe(res.studentCode);
    expect(loginResult.session.mustResetPassword).toBe(true);
  });

  it('3. Temporary password is randomly generated and hashed with PBKDF2-SHA256 (never stored in plaintext)', async () => {
    const fx = createStudentLoginFixture();
    const app1 = fx.seedApplication({ email: 's1@example.com' });
    const app2 = fx.seedApplication({ email: 's2@example.com' });

    const r1 = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app1.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-r1',
    });
    const r2 = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app2.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-2'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-r2',
    });

    const p1 = r1.credentials!.temporaryPassword;
    const p2 = r2.credentials!.temporaryPassword;
    expect(p1).not.toBe(p2);

    const user1 = fx.state.users[0]!;
    expect(user1.passwordHash).toBeTruthy();
    expect(user1.passwordHash).toMatch(/^v2\$pbkdf2_sha512\$/);
    expect(user1.passwordHash).not.toContain(p1);
    expect(await verifyPassword(p1, user1.passwordHash!)).toBe(true);

    const historyJson = JSON.stringify(fx.state.history);
    const auditJson = JSON.stringify(fx.state.audits);
    expect(historyJson).not.toContain(p1);
    expect(auditJson).not.toContain(p1);
  });

  it('4 & 12. Duplicate approval / resend invitation does not create duplicate accounts', async () => {
    const fx = createStudentLoginFixture();
    const app = fx.seedApplication({ email: 'dup@example.com' });

    const first = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-dup',
    });

    const replay = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-dup',
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.credentials ?? null).toBeNull();
    expect(fx.state.users).toHaveLength(1);

    const resend = await fx.admissionsService.createOrResendStudentInvitation({
      applicationId: app.id,
      actorUserId: 'admin-1',
      originBaseUrl: 'https://www.hostela.com',
    });
    expect(resend.deliveryStatus).toBe('SENT');
    expect(fx.state.users).toHaveLength(1);
    expect(fx.state.students).toHaveLength(1);
    expect(first.studentId).toBe(replay.studentId);
  });

  it('5, 6, 7. Rejected, unallocated, or checked-out/inactive students cannot log in', async () => {
    const fx = createStudentLoginFixture();
    const tempPass = 'TempPass!12345';
    const pwHash = await hashPassword(tempPass);

    fx.state.users.push({
      userId: 'u-rej',
      studentId: 's-rej',
      email: 'rej@example.com',
      fullName: 'Rejected Student',
      role: 'STUDENT',
      status: 'ACTIVE',
      passwordHash: pwHash,
      mustResetPassword: true,
    });
    fx.state.students.push({
      studentId: 's-rej',
      userId: 'u-rej',
      studentCode: 'STU-900001',
      fullName: 'Rejected Student',
      email: 'rej@example.com',
      phone: '+919999990001',
      residencyStatus: 'APPLICANT',
      accountStatus: 'ACTIVE',
      checkInDate: null,
      checkOutDate: null,
      currentAllocation: null,
    });
    await expect(
      fx.authService.loginStudent({
        tenantContext: TENANT_A,
        identifier: 'STU-900001',
        password: tempPass,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    fx.state.users.push({
      userId: 'u-unalloc',
      studentId: 's-unalloc',
      email: 'unalloc@example.com',
      fullName: 'Unallocated Student',
      role: 'STUDENT',
      status: 'ACTIVE',
      passwordHash: pwHash,
      mustResetPassword: true,
    });
    fx.state.students.push({
      studentId: 's-unalloc',
      userId: 'u-unalloc',
      studentCode: 'STU-900002',
      fullName: 'Unallocated Student',
      email: 'unalloc@example.com',
      phone: '+919999990002',
      residencyStatus: 'ACTIVE',
      accountStatus: 'ACTIVE',
      checkInDate: '2026-12-01',
      checkOutDate: null,
      currentAllocation: null,
    });
    await expect(
      fx.authService.loginStudent({
        tenantContext: TENANT_A,
        identifier: 'STU-900002',
        password: tempPass,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    fx.state.users.push({
      userId: 'u-out',
      studentId: 's-out',
      email: 'out@example.com',
      fullName: 'CheckedOut Student',
      role: 'STUDENT',
      status: 'ACTIVE',
      passwordHash: pwHash,
      mustResetPassword: true,
    });
    fx.state.students.push({
      studentId: 's-out',
      userId: 'u-out',
      studentCode: 'STU-900003',
      fullName: 'CheckedOut Student',
      email: 'out@example.com',
      phone: '+919999990003',
      residencyStatus: 'CHECKED_OUT',
      accountStatus: 'ACTIVE',
      checkInDate: '2026-12-01',
      checkOutDate: '2026-12-05',
      currentAllocation: null,
    });
    await expect(
      fx.authService.loginStudent({
        tenantContext: TENANT_A,
        identifier: 'STU-900003',
        password: tempPass,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    fx.state.users.push({
      userId: 'u-susp',
      studentId: 's-susp',
      email: 'susp@example.com',
      fullName: 'Suspended User',
      role: 'STUDENT',
      status: 'SUSPENDED',
      passwordHash: pwHash,
      mustResetPassword: false,
    });
    fx.state.students.push({
      studentId: 's-susp',
      userId: 'u-susp',
      studentCode: 'STU-900004',
      fullName: 'Suspended User',
      email: 'susp@example.com',
      phone: '+919999990004',
      residencyStatus: 'ACTIVE',
      accountStatus: 'SUSPENDED',
      checkInDate: '2026-12-01',
      checkOutDate: null,
      currentAllocation: null,
    });
    fx.state.beds.push({
      id: 'bed-susp',
      roomId: 'room-101',
      bedCode: '101-B9',
      status: 'OCCUPIED',
      assignedStudentId: 's-susp',
    });
    await expect(
      fx.authService.loginStudent({
        tenantContext: TENANT_A,
        identifier: 'STU-900004',
        password: tempPass,
      })
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('8, 9, 10. First login forces password change; changing password clears flag, revokes old sessions, rejects old temp password', async () => {
    const fx = createStudentLoginFixture();
    const app = fx.seedApplication({ email: 'first@example.com' });

    const res = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-first',
    });

    const tempPassword = res.credentials!.temporaryPassword;
    const firstLogin = await fx.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: res.studentCode,
      password: tempPassword,
    });

    expect(firstLogin.session.mustResetPassword).toBe(true);

    const sessionBefore = await fx.authService.verifySession({
      tenantContext: TENANT_A,
      rawSessionToken: firstLogin.rawSessionToken,
    });
    expect(sessionBefore?.session.mustResetPassword).toBe(true);

    const newPassword = 'MyNewSecurePass!2026';
    await fx.authService.changePassword({
      userId: firstLogin.session.userId,
      currentPassword: tempPassword,
      newPassword,
      confirmPassword: newPassword,
    });

    await expect(
      fx.authService.verifySession({
        tenantContext: TENANT_A,
        rawSessionToken: firstLogin.rawSessionToken,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    await expect(
      fx.authService.loginStudent({
        tenantContext: TENANT_A,
        identifier: res.studentCode,
        password: tempPassword,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    const secondLogin = await fx.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: res.studentCode,
      password: newPassword,
    });
    expect(secondLogin.session.mustResetPassword).toBe(false);

    const sessionReady = await fx.authService.verifySession({
      tenantContext: TENANT_A,
      rawSessionToken: secondLogin.rawSessionToken,
    });
    expect(sessionReady?.session.mustResetPassword).toBe(false);
    expect(sessionReady?.session.role).toBe('STUDENT');
  });

  it('11 & 12. Invitation email failure retains student account safely and retry delivery succeeds without duplicate accounts', async () => {
    const fx = createStudentLoginFixture({ failEmail: true });
    const app = fx.seedApplication({ email: 'mailfail@example.com' });

    const res = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-mailfail',
    });

    expect(res.credentials).not.toBeNull();
    expect(res.invitation?.deliveryStatus).toBe('FAILED');
    expect(fx.state.users).toHaveLength(1);
    expect(fx.state.users[0]!.status).toBe('ACTIVE');

    const login = await fx.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: res.studentCode,
      password: res.credentials!.temporaryPassword,
    });
    expect(login.session.studentCode).toBe(res.studentCode);

    fx.setFailEmail(false);
    const retry = await fx.admissionsService.createOrResendStudentInvitation({
      applicationId: app.id,
      actorUserId: 'admin-1',
      originBaseUrl: 'https://www.hostela.com',
    });
    expect(retry.deliveryStatus).toBe('SENT');
    expect(fx.state.users).toHaveLength(1);
  });

  it('13. Tenant isolation: Hostel A student session cannot access Hostel B', async () => {
    const fxA = createStudentLoginFixture();
    const fxB = createStudentLoginFixture();

    const appA = fxA.seedApplication({ email: 'tenanta@example.com' });
    const resA = await fxA.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: appA.id,
      actorUserId: 'admin-a',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-ta',
    });

    const loginA = await fxA.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: resA.studentCode,
      password: resA.credentials!.temporaryPassword,
    });

    const verifiedA = await fxA.authService.verifySession({
      tenantContext: TENANT_A,
      rawSessionToken: loginA.rawSessionToken,
    });
    expect(verifiedA?.session.studentCode).toBe(resA.studentCode);

    await expect(
      fxA.authService.verifySession({
        tenantContext: TENANT_B,
        rawSessionToken: loginA.rawSessionToken,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    await expect(
      fxB.authService.verifySession({
        tenantContext: TENANT_B,
        rawSessionToken: loginA.rawSessionToken,
      })
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('14. Unauthorized users cannot call POST /api/tenant/admin/applications/:id/reset-password (401)', async () => {
    const fx = createStudentLoginFixture();
    const domainRegistry: DomainRegistryRepository = {
      async findByHostname(hostname) {
        return hostname === HOSTEL_A.hostname ? HOSTEL_A : null;
      },
    };
    const runner: TenantAuthServiceRunner = async (_c, run) =>
      run(fx.authService);

    const workerApp = createApp({
      domainRegistryProvider: async () => domainRegistry,
      secretProvider: new UnconfiguredSecretProvider(),
      tenantAuthServiceRunner: runner,
    });

    const unauthRes = await workerApp.request(
      'https://www.hostela.com/api/tenant/admin/applications/app-1/reset-password',
      {
        method: 'POST',
        headers: { Host: HOSTEL_A.hostname },
      },
      TEST_ENV
    );
    expect(unauthRes.status).toBe(401);
  });

  it('Admin resetStudentPassword issues new temp password, sets mustResetPassword, and revokes existing sessions', async () => {
    const fx = createStudentLoginFixture();
    const app = fx.seedApplication({ email: 'reset@example.com' });

    const res = await fx.admissionsService.confirmAdmissionAndAllocateBed({
      applicationId: app.id,
      actorUserId: 'admin-1',
      buildingId: 'bld-1',
      roomId: 'room-101',
      bedIds: ['bed-101-1'],
      startDate: '2026-12-10',
      billingCycle: 'MONTHLY',
      confirmExplicit: true,
      finalPricePaise: 500000,
      originBaseUrl: 'https://www.hostela.com',
      idempotencyKey: 'adm-reset',
    });

    const firstTemp = res.credentials!.temporaryPassword;
    const login1 = await fx.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: res.studentCode,
      password: firstTemp,
    });

    const resetResult = await fx.admissionsService.resetStudentPassword({
      applicationId: app.id,
      actorUserId: 'admin-1',
      originBaseUrl: 'https://www.hostela.com',
    });

    expect(resetResult.username).toBe(res.studentCode);
    expect(resetResult.mustResetPassword).toBe(true);
    expect(resetResult.temporaryPassword).not.toBe(firstTemp);

    await expect(
      fx.authService.verifySession({
        tenantContext: TENANT_A,
        rawSessionToken: login1.rawSessionToken,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    await expect(
      fx.authService.loginStudent({
        tenantContext: TENANT_A,
        identifier: res.studentCode,
        password: firstTemp,
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    const login2 = await fx.authService.loginStudent({
      tenantContext: TENANT_A,
      identifier: res.studentCode,
      password: resetResult.temporaryPassword,
    });
    expect(login2.session.mustResetPassword).toBe(true);
  });
});
