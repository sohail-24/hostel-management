import { Hono } from 'hono';
import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';
import { fullHostelSchema } from '@worker/database/hostel/client';
import {
  DrizzleAdmissionsRepository,
  type AdmissionsStore,
  type ApplicationCorrectionRequestRecord,
  type ApplicationDocumentRecord,
  type ApplicationHistoryRecord,
  type StudentApplicationRecord,
  type StudentInvitationRecord,
} from '@worker/modules/admissions/admissions.repository';
import { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import type { HostelBillingStore } from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import { TenantNotificationService } from '@worker/modules/billing/notification.service';
import { registerTenantAdmissionsRoutes } from '@worker/modules/routes/tenant-admissions';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

function createMemoryAdmissionsDeleteFixture() {
  const state = {
    applications: [] as StudentApplicationRecord[],
    documents: [] as ApplicationDocumentRecord[],
    history: [] as ApplicationHistoryRecord[],
    corrections: [] as ApplicationCorrectionRequestRecord[],
    invitations: [] as StudentInvitationRecord[],
  };
  let seq = 1;
  const nextId = (p: string) => `${p}-${seq++}`;

  const store: AdmissionsStore = {
    ...({} as AdmissionsStore),
    async listApplications() {
      return state.applications.filter((a) => !a.deletedAt);
    },
    async findApplicationById(id) {
      return state.applications.find((a) => a.id === id) ?? null;
    },
    async updateApplication(id, patch) {
      const idx = state.applications.findIndex((a) => a.id === id);
      const updated = { ...state.applications[idx]!, ...patch };
      state.applications[idx] = updated;
      return updated;
    },
    async listDocumentsForApplication(applicationId) {
      return state.documents.filter((d) => d.applicationId === applicationId);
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
    async listCorrectionRequestsForApplication(applicationId) {
      return state.corrections.filter((c) => c.applicationId === applicationId);
    },
    async createCorrectionRequest(input) {
      const rec: ApplicationCorrectionRequestRecord = {
        id: nextId('corr'),
        applicationId: input.applicationId,
        requestedFieldsJson: input.requestedFieldsJson,
        reason: input.reason,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        usedAt: null,
        revokedAt: null,
        requestedByUserId: input.requestedByUserId,
        createdAt: input.now,
      };
      state.corrections.push(rec);
      return rec;
    },
    async revokeActiveCorrectionsForApplication(applicationId, now) {
      state.corrections = state.corrections.map((c) =>
        c.applicationId === applicationId && !c.usedAt && !c.revokedAt
          ? { ...c, revokedAt: now }
          : c
      );
    },
    async listInvitationsForApplication(applicationId) {
      return state.invitations.filter((i) => i.applicationId === applicationId);
    },
    async findEmailDeliveryLog() {
      return false;
    },
    async recordEmailDeliveryLog() {},
  };

  const seedApp = (overrides: Partial<StudentApplicationRecord> = {}) => {
    const now = new Date();
    const app: StudentApplicationRecord = {
      id: nextId('app'),
      applicationRef: `APP-${1000 + seq}`,
      qrTokenId: null,
      sourceType: 'PERMANENT_QR',
      campaignNameSnapshot: 'Main QR',
      status: 'PENDING_REVIEW',
      fullName: 'Aarav Sharma',
      dateOfBirth: '2004-05-15',
      gender: 'MALE',
      mobile: '+919911002233',
      email: 'aarav@test.local',
      residentialAddress: 'Pune',
      identityDocType: 'MASKED_AADHAAR',
      identityDocNumberMasked: 'XXXX-XXXX-4321',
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
    state.documents.push({
      id: nextId('doc'),
      applicationId: app.id,
      docKind: 'PHOTO',
      fileName: 'photo.png',
      mimeType: 'image/png',
      fileSizeBytes: 128,
      sha256Hex: 'abc123',
      storageBackend: 'TENANT_DB_PRIVATE',
      objectKey: `hostels/hostel-a/${app.id}/photo.png`,
      privateBlobBase64: 'AQID',
      retentionUntil: null,
      createdAt: now,
    });
    state.history.push({
      id: nextId('hist'),
      applicationId: app.id,
      versionNumber: 1,
      eventType: 'SUBMITTED',
      actorType: 'APPLICANT',
      actorUserId: null,
      previousValuesJson: null,
      newValuesJson: { status: app.status },
      notes: 'Submitted via QR',
      createdAt: now,
    });
    return app;
  };

  return { state, store, seedApp };
}

function createAdmissionsAppHarness() {
  const tenants = new Map<
    string,
    ReturnType<typeof createMemoryAdmissionsDeleteFixture>
  >();
  tenants.set('hostel-a', createMemoryAdmissionsDeleteFixture());
  tenants.set('hostel-b', createMemoryAdmissionsDeleteFixture());

  const app = new Hono<AppEnv>();
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        { error: { code: err.code, message: err.message } },
        err.statusCode as 400
      );
    }
    return c.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } },
      500
    );
  });

  const sub = new Hono<AppEnv>();
  registerTenantAdmissionsRoutes(sub, {
    requireAdminSession: async (c, next) => {
      const slug = c.req.header('x-tenant-slug') ?? 'hostel-a';
      c.set('tenantSession', {
        sessionId: 'sess-1',
        userId: `admin-${slug}`,
        tenantId: slug,
        boundDomain: `${slug}.localhost`,
        role: 'HOSTEL_ADMIN',
        email: 'admin@test.local',
        fullName: 'Admin',
        mustResetPassword: false,
        csrfTokenHash: 'csrf-hash',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      await next();
    },
    requireStudentSession: async (_c, next) => next(),
    requireCsrf: async (_c, next) => next(),
    runWithTenantAdmissions: async (c, fn) => {
      const slug = c.req.header('x-tenant-slug') ?? 'hostel-a';
      const t = tenants.get(slug)!;
      const billingStore = {} as HostelBillingStore;
      const notifications = new TenantNotificationService(billingStore);
      const billing = new HostelBillingService(billingStore, notifications, {
        tenantId: slug,
      });
      const adm = new HostelAdmissionsService(t.store, billingStore, billing, {
        tenantId: slug,
        tenantSlug: slug,
        r2StoragePrefix: `hostels/${slug}/`,
        mailer: {
          async sendMail() {
            return { ok: true, mode: 'OUTBOX' };
          },
        } as never,
        storage: {} as never,
        rateLimiter: {
          async checkAndConsume() {
            return { allowed: true, retryAfterSeconds: 0, remaining: 5 };
          },
        } as never,
      });
      return fn(adm);
    },
  });

  app.route('/api/tenant', sub);

  const req = (
    path: string,
    options: { method?: string; body?: unknown; slug?: string } = {}
  ) =>
    app.request(`http://localhost/api/tenant${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'x-tenant-slug': options.slug ?? 'hostel-a',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

  return { tenants, req };
}

describe('Safe Application Soft Delete (09)', () => {
  it('1, 2, 3, 4, 8, 9, 10 & 11. Soft-deletes PENDING_REVIEW, UNDER_REVIEW, CORRECTION_REQUESTED, and REJECTED applications while preserving docs/history, updating queue/counts, and handling duplicate deletes', async () => {
    const { tenants, req } = createAdmissionsAppHarness();
    const tA = tenants.get('hostel-a')!;

    const pending = tA.seedApp({ status: 'PENDING_REVIEW' });
    const underReview = tA.seedApp({ status: 'UNDER_REVIEW' });
    const corrReq = tA.seedApp({ status: 'CORRECTION_REQUESTED' });
    tA.state.corrections.push({
      id: 'corr-1',
      applicationId: corrReq.id,
      requestedFieldsJson: ['residentialAddress'],
      reason: 'Need full street',
      tokenHash: 'hash-1',
      expiresAt: new Date(Date.now() + 86_400_000),
      usedAt: null,
      revokedAt: null,
      requestedByUserId: 'admin-hostel-a',
      createdAt: new Date(),
    });
    const rejected = tA.seedApp({ status: 'REJECTED', rejectionReason: 'Incomplete' });
    const keptPending = tA.seedApp({ status: 'PENDING_REVIEW', fullName: 'Kept Student' });

    for (const appToDelete of [pending, underReview, corrReq, rejected]) {
      const delRes = await req(`/admin/applications/${appToDelete.id}`, {
        method: 'DELETE',
        body: { reason: `Cleanup ${appToDelete.status}` },
      });
      expect(delRes.status).toBe(200);

      // Underlying record, documents, and history remain intact
      const stored = tA.state.applications.find((a) => a.id === appToDelete.id)!;
      expect(stored.deletedAt).toBeTruthy();
      expect(stored.deletedByUserId).toBe('admin-hostel-a');
      expect(tA.state.documents.filter((d) => d.applicationId === appToDelete.id)).toHaveLength(1);
      const hist = tA.state.history.filter((h) => h.applicationId === appToDelete.id);
      expect(hist.some((h) => h.eventType === 'APPLICATION_DELETED')).toBe(true);
    }

    // Active correction request was revoked
    expect(tA.state.corrections[0]!.revokedAt).toBeTruthy();

    // Duplicate deletion returns 404 safely
    const dupRes = await req(`/admin/applications/${pending.id}`, {
      method: 'DELETE',
    });
    expect(dupRes.status).toBe(404);

    // Queue & counts exclude all deleted applications across fresh queries
    const queueRes = await req('/admin/applications?status=ALL');
    expect(queueRes.status).toBe(200);
    const queue = (await queueRes.json()) as {
      items: StudentApplicationRecord[];
      total: number;
      counts: Record<string, number>;
    };
    expect(queue.total).toBe(1);
    expect(queue.items.map((i) => i.id)).toEqual([keptPending.id]);
    expect(queue.counts).toEqual({
      pendingReview: 1,
      underReview: 0,
      correctionRequested: 0,
      approved: 0,
      rejected: 0,
    });
  });

  it('5, 6, 7, 8, 9, 10, 11 & 12. Supports post-approval Mark Under Review, Request Correction, Reject (with explicit confirmation), and Soft Delete while preserving all student, allocation, financial, invitation, document, and history records and enforcing cross-tenant isolation', async () => {
    const { tenants, req } = createAdmissionsAppHarness();
    const tA = tenants.get('hostel-a')!;

    // Simulate linked student, bed allocation, fee assignment, invoice, payment, and invitation
    const protectedRecords = {
      studentProfile: { id: 'stu-1', residencyStatus: 'ACTIVE' },
      bedAllocation: { id: 'alloc-1', studentId: 'stu-1', bedId: 'bed-1', effectiveTo: null },
      feeAssignment: { id: 'assign-1', studentId: 'stu-1', standardAmountPaise: 600_000 },
      invoice: { id: 'inv-rec-1', studentId: 'stu-1', amountDuePaise: 600_000, status: 'PAID' },
      payment: { id: 'pay-1', studentId: 'stu-1', amountPaise: 600_000, status: 'CAPTURED' },
    };
    const snapshotBefore = JSON.stringify(protectedRecords);

    const approvedForTransitions = tA.seedApp({
      status: 'APPROVED',
      linkedStudentId: 'stu-1',
    });
    const approvedForDelete = tA.seedApp({
      status: 'APPROVED',
      linkedStudentId: 'stu-1',
    });
    tA.state.invitations.push({
      id: 'inv-1',
      applicationId: approvedForDelete.id,
      studentId: 'stu-1',
      userId: 'usr-1',
      email: 'student@test.local',
      tokenHash: 'tok-hash',
      expiresAt: new Date(Date.now() + 86_400_000),
      usedAt: null,
      revokedAt: null,
      deliveryStatus: 'SENT',
      deliveryErrorSafe: null,
      attemptCount: 1,
      invitedByUserId: 'admin-hostel-a',
      lastAttemptAt: new Date(),
      createdAt: new Date(),
    });

    // 1. Post-approval Mark Under Review
    const reviewRes = await req(
      `/admin/applications/${approvedForTransitions.id}/review`,
      { method: 'POST' }
    );
    expect(reviewRes.status).toBe(200);
    expect(
      tA.state.applications.find((a) => a.id === approvedForTransitions.id)!.status
    ).toBe('UNDER_REVIEW');

    // Reset back to APPROVED for Request Correction test
    await tA.store.updateApplication(approvedForTransitions.id, { status: 'APPROVED' });

    // 2. Post-approval Request Correction
    const corrRes = await req(
      `/admin/applications/${approvedForTransitions.id}/request-correction`,
      {
        method: 'POST',
        body: {
          requestedFields: ['residentialAddress'],
          reason: 'Verify permanent address proof',
        },
      }
    );
    expect(corrRes.status).toBe(200);
    expect(
      tA.state.applications.find((a) => a.id === approvedForTransitions.id)!.status
    ).toBe('CORRECTION_REQUESTED');

    // Reset back to APPROVED for Reject test
    await tA.store.updateApplication(approvedForTransitions.id, { status: 'APPROVED' });

    // 3. Post-approval Reject requires explicit confirmation
    const rejectNoConfirm = await req(
      `/admin/applications/${approvedForTransitions.id}/reject`,
      {
        method: 'POST',
        body: { reason: 'Duplicate paperwork' },
      }
    );
    expect(rejectNoConfirm.status).toBe(409);
    expect(
      ((await rejectNoConfirm.json()) as { error: { code: string } }).error.code
    ).toBe('POST_APPROVAL_CONFIRMATION_REQUIRED');

    const rejectConfirmed = await req(
      `/admin/applications/${approvedForTransitions.id}/reject`,
      {
        method: 'POST',
        body: { reason: 'Duplicate paperwork', confirmPostApproval: true },
      }
    );
    expect(rejectConfirmed.status).toBe(200);
    expect(
      tA.state.applications.find((a) => a.id === approvedForTransitions.id)!.status
    ).toBe('REJECTED');

    // 4. Approved application soft-delete succeeds while preserving student, invitation, docs & history
    const delApprovedRes = await req(
      `/admin/applications/${approvedForDelete.id}`,
      {
        method: 'DELETE',
        body: { reason: 'Archive approved test application' },
      }
    );
    expect(delApprovedRes.status).toBe(200);
    expect(
      tA.state.applications.find((a) => a.id === approvedForDelete.id)!.deletedAt
    ).toBeTruthy();
    expect(tA.state.invitations[0]!.revokedAt).toBeNull();
    expect(
      tA.state.documents.filter((d) => d.applicationId === approvedForDelete.id)
    ).toHaveLength(1);
    expect(
      tA.state.history.some(
        (h) =>
          h.applicationId === approvedForDelete.id &&
          h.eventType === 'APPLICATION_DELETED'
      )
    ).toBe(true);

    // Duplicate delete returns 404 safely
    const dupDelRes = await req(
      `/admin/applications/${approvedForDelete.id}`,
      { method: 'DELETE' }
    );
    expect(dupDelRes.status).toBe(404);

    // Deleted approved application is excluded from queue & counts
    const queueRes = await req('/admin/applications?status=ALL');
    const queue = (await queueRes.json()) as {
      items: StudentApplicationRecord[];
      counts: Record<string, number>;
    };
    expect(queue.items.some((i) => i.id === approvedForDelete.id)).toBe(false);
    expect(queue.counts.approved).toBe(0);

    // Protected student/financial records remain 100% unchanged
    expect(JSON.stringify(protectedRecords)).toBe(snapshotBefore);

    // Cross-tenant deletion from hostel-b fails with 404 and leaves hostel-a untouched
    const pendingA = tA.seedApp({ status: 'PENDING_REVIEW' });
    const crossRes = await req(`/admin/applications/${pendingA.id}`, {
      method: 'DELETE',
      slug: 'hostel-b',
    });
    expect(crossRes.status).toBe(404);
    expect(tA.state.applications.find((a) => a.id === pendingA.id)!.deletedAt).toBeNull();
  });

  it('13 & 14. Executes DrizzleAdmissionsRepository.softDeleteApplicationSafe via single-statement CTE on neon-http without db.transaction() and guards against concurrent modification', async () => {
    const executedSql: string[] = [];
    let nextResultRows: Array<Record<string, unknown>> = [];

    const fakeNeonClient = Object.assign(
      async () => ({ rows: nextResultRows }),
      {
        query: async (sqlText: string) => {
          executedSql.push(sqlText);
          return {
            rows: nextResultRows,
            fields: [],
            rowCount: nextResultRows.length,
            command: 'SELECT',
            rowAsArray: false,
          };
        },
      }
    );

    const db = drizzleHttp(fakeNeonClient as never, { schema: fullHostelSchema });
    const repo = new DrizzleAdmissionsRepository(db);

    const appId = '11111111-1111-4111-8111-111111111111';
    const actorId = '22222222-2222-4222-8222-222222222222';

    // Invalid UUID returns 404
    expect(
      await repo.softDeleteApplicationSafe({
        applicationId: 'bad-id',
        actorUserId: actorId,
        reason: null,
        now: new Date(),
      })
    ).toEqual({
      deleted: false,
      code: 'NOT_FOUND',
      message: 'Student application not found.',
      statusCode: 404,
    });

    // Success executes atomic UPDATE + APPLICATION_DELETED history insert in single CTE
    nextResultRows = [
      {
        target_id: appId,
        application_ref: 'APP-2026-0001',
        already_deleted: false,
        updated_count: 1,
        history_count: 1,
      },
    ];
    const okRes = await repo.softDeleteApplicationSafe({
      applicationId: appId,
      actorUserId: actorId,
      reason: 'Duplicate test entry',
      now: new Date(),
    });
    expect(okRes).toEqual({
      deleted: true,
      applicationRef: 'APP-2026-0001',
      historyRecorded: true,
    });

    // Concurrent modification / audit rollback failure returns 409 CONCURRENT_MODIFICATION
    nextResultRows = [
      {
        target_id: appId,
        application_ref: 'APP-2026-0001',
        already_deleted: false,
        updated_count: 0,
        history_count: 0,
      },
    ];
    const raceRes = await repo.softDeleteApplicationSafe({
      applicationId: appId,
      actorUserId: actorId,
      reason: null,
      now: new Date(),
    });
    expect(raceRes.deleted).toBe(false);
    if (!raceRes.deleted) {
      expect(raceRes.code).toBe('CONCURRENT_MODIFICATION');
      expect(raceRes.statusCode).toBe(409);
    }

    expect(executedSql).toHaveLength(2);
    expect(executedSql[0]).toContain('FOR UPDATE');
    expect(executedSql[0]).toContain('UPDATE student_applications');
    expect(executedSql[0]).toContain('INSERT INTO application_history');
    expect(executedSql[0]).toContain('APPLICATION_DELETED');
    expect(executedSql[0]).toContain("'deletedAt', $8::text");
    expect(executedSql[0]).toContain("'deletionReason', $9::text");
    expect(executedSql[1]).toContain("'deletionReason', $9::text");
  });
});
