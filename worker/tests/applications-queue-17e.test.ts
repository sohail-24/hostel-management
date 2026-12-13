import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

describe('Stage 17E — Applications Queue Redesign (Senior-Friendly UX + Mobile-First)', () => {
  let viteServer: ViteDevServer;

  beforeAll(async () => {
    viteServer = await createServer({
      root: REPO_ROOT,
      configFile: path.resolve(REPO_ROOT, 'vite.config.ts'),
      server: { middlewareMode: true, hmr: false },
      appType: 'custom',
      logLevel: 'silent',
      ssr: {
        external: [
          'react',
          'react-dom',
          'react-dom/server',
          'react-router',
          'react-router-dom',
          'lucide-react',
          'clsx',
          'tailwind-merge',
        ],
      },
    });
  });

  afterAll(async () => {
    await viteServer?.close();
  });

  it('renders senior-friendly Applications Queue, accessible filters, large alert buttons, and responsive two-column desktop / mobile layout', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const {
      AdmissionsQrPanel,
      ADMISSIONS_POLL_INTERVAL_MS,
      shouldPollAdmissions,
    } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/admissions-qr-panel.tsx'
    );

    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/hostel/sohail-student-residency/admin/admissions' },
        React.createElement(AdmissionsQrPanel, {
          hostelSlug: 'sohail-student-residency',
          admissionsApi: {} as never,
          alerts: [
            {
              id: 'alert-1',
              title: 'New Application',
              message: 'Ali submitted an admission application.',
              entityType: 'student_applications',
              entityId: 'app-1',
              isRead: false,
              createdAt: '2026-12-13T08:00:00Z',
            },
          ] as never,
          onRefreshWorkspace: async () => {},
          onError: () => {},
          onSuccess: () => {},
        })
      )
    );

    // Top Navigation & Refresh
    expect(html).toContain('Applications Queue');
    expect(html).toContain('QR Management');
    expect(html).toContain('Refresh');

    // Compact clickable single-line notifications summary bar inside Applications Queue
    expect(html).toContain('Unread Admission Notifications');
    expect(html).toContain('1 unread notifications');
    expect(html).toContain('Toggle unread admission notifications');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain('flex-nowrap items-center justify-between');
    // Collapsed by default: individual alert cards are hidden until toggled
    expect(html).not.toContain('Ali submitted an admission application.');

    // Simplified, senior-friendly status filters with counts & horizontal mobile scroll
    expect(html).toContain('All Applications');
    expect(html).toContain('Pending (0)');
    expect(html).toContain('Under Review (0)');
    expect(html).toContain('Correction Required (0)');
    expect(html).toContain('Approved (0)');
    expect(html).toContain('Rejected (0)');
    expect(html).toContain('overflow-x-auto');

    // Search & secondary source filter
    expect(html).toContain(
      'Search student name, reference, mobile, or email...'
    );
    expect(html).toContain('All Sources');

    // Split-panel removed: details view is not rendered alongside the queue list
    expect(html).not.toContain('lg:grid-cols-12');
    expect(html).not.toContain('lg:col-span-5');
    expect(html).not.toContain('lg:col-span-7');
    expect(html).toContain('min-h-[40px]');

    // Automatic synchronization preserved
    expect(ADMISSIONS_POLL_INTERVAL_MS).toBe(15_000);
    expect(shouldPollAdmissions('visible', false)).toBe(true);
    expect(shouldPollAdmissions('hidden', false)).toBe(false);
  });

  it('Stage 17E.1 & 17E.2: supports single-line clickable notification bar, full-width desktop table, mobile cards, and dedicated details view', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StaticRouter } = await import('react-router-dom');
    const { AdmissionsQrPanel } = await viteServer.ssrLoadModule(
      '/src/features/hostel-admin/admissions-qr-panel.tsx'
    );

    const multiHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/hostel/sohail-student-residency/admin/admissions' },
        React.createElement(AdmissionsQrPanel, {
          hostelSlug: 'sohail-student-residency',
          admissionsApi: {} as never,
          alerts: Array.from({ length: 6 }, (_, i) => ({
            id: `alert-${i + 1}`,
            category: 'NEW_APPLICATION',
            title: `New Application ${i + 1}`,
            message: `Student ${i + 1} submitted an application.`,
            entityType: 'student_applications',
            entityId: `app-${i + 1}`,
            isRead: false,
            createdAt: '2026-12-13T08:00:00Z',
          })) as never,
          onRefreshWorkspace: async () => {},
          onError: () => {},
          onSuccess: () => {},
        })
      )
    );

    expect(multiHtml).toContain('Unread Admission Notifications');
    expect(multiHtml).toContain('6 unread notifications');
    expect(multiHtml).toContain('aria-expanded="false"');
    expect(multiHtml).not.toContain('Student 1 submitted an application.');
    expect(multiHtml).not.toContain('Student 6 submitted an application.');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/hostel/sohail-student-residency/admin/admissions' },
        React.createElement(AdmissionsQrPanel, {
          hostelSlug: 'sohail-student-residency',
          admissionsApi: {} as never,
          alerts: [] as never,
          onRefreshWorkspace: async () => {},
          onError: () => {},
          onSuccess: () => {},
        })
      )
    );
    expect(emptyHtml).toContain('0 unread notifications');

    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );
    // Clickable notification summary bar (no checkbox)
    expect(panelSource).toContain('No unread notifications');
    expect(panelSource).toContain('setNotificationsExpanded((v) => !v)');
    expect(panelSource).toContain('aria-expanded={notificationsExpanded}');
    expect(panelSource).toContain('ChevronDown');
    expect(panelSource).toContain('ChevronUp');
    expect(panelSource).toContain('Mark as Read');
    expect(panelSource).toContain('Inspect');
    expect(panelSource).toContain('markAdminAlertRead');

    // Full-width desktop table columns & mobile card view
    expect(panelSource).toContain('Student Name');
    expect(panelSource).toContain('Application Reference');
    expect(panelSource).toContain('Mobile Number');
    expect(panelSource).toContain('Application Status');
    expect(panelSource).toContain('Submission Date');
    expect(panelSource).toContain('Registration Source');
    expect(panelSource).toContain('View Details');
    expect(panelSource).toContain('View Application');
    expect(panelSource).toContain('Back to Applications');
    expect(panelSource).toContain('{!selectedId ? (');
  });

  it('includes dedicated mobile list/detail navigation, structured detail sections, and preserved action workflows', async () => {
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    // Dedicated full-width detail view & Back to Applications
    expect(panelSource).toContain('View Application');
    expect(panelSource).toContain('Back to Applications');
    expect(panelSource).toContain('setSelectedId(null)');

    // Structured detail sections
    expect(panelSource).toContain('Student Information');
    expect(panelSource).toContain('Identity Information');
    expect(panelSource).toContain('Registration Information');
    expect(panelSource).toContain('Uploaded Documents');
    expect(panelSource).toContain('Audit Trail &amp; Version History');

    // Existing actions preserved with clear text labels
    expect(panelSource).toContain('Mark Under Review');
    expect(panelSource).toContain('Request Correction');
    expect(panelSource).toContain('Reject');
    expect(panelSource).toContain('Delete');

    // Stage 17E.3: Compact Student Information & Uploaded Document Preview Modal
    expect(panelSource).toContain('h-12 w-12 shrink-0 rounded-lg');
    expect(panelSource).toContain('document-preview-title');
    expect(panelSource).toContain('object-contain');
    expect(panelSource).toContain('Minimize document preview');
    expect(panelSource).toContain('Close document preview');
    expect(panelSource).toContain('Minimized document preview');
    expect(panelSource).toContain('Restore document preview');
    expect(panelSource).toContain('Back to Application');

    // Stage 17E.4: Application Actions & Live Accommodation Availability UI
    expect(panelSource).toContain('grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center');
    expect(panelSource).toContain('Live Accommodation Availability');
    expect(panelSource).toContain('Refresh Availability');
    expect(panelSource).toContain('1. Building *');
    expect(panelSource).toContain('2. Floor *');
    expect(panelSource).toContain('3. Select Room *');
    expect(panelSource).toContain('4. Available Beds *');
    expect(panelSource).toContain('5. Billing Cycle');
    expect(panelSource).toContain('6. Residency Start Date *');
    expect(panelSource).not.toContain('First Invoice Due Date');

    // Stage 17E.5: Final UI Polish assertions
    expect(panelSource).not.toContain('Unassigned Legacy Rooms Excluded');
    expect(panelSource).not.toContain('Remaining Days in Billing Period');
    expect(panelSource).not.toContain('3. Room * (Policy &amp; Gender Filtered)');
    expect(panelSource).toContain('DoorOpen');
    expect(panelSource).toContain('<span>3. Select Room *</span>');
    expect(panelSource).toContain(
      'Room options are filtered according to hostel policy and student gender.'
    );
    expect(panelSource).toContain('whitespace-nowrap');
    expect(panelSource).toContain('eligibleRoomsForFloor');
  });

  it('Stage 17E.5: verifies exact calendar month pro-rata calculations for Jan (31), Feb (28), Feb leap (29), and Apr (30)', async () => {
    const {
      resolveBillingPeriodBounds,
      calculateProRata,
    } = await import('../src/modules/billing/proration');

    const monthlyRatePaise = 300_000; // ₹3,000/month

    // January 2027: 31 days, start Jan 16 -> 16 inclusive days
    const janBounds = resolveBillingPeriodBounds('MONTHLY', '2027-01-16');
    expect(janBounds).toEqual({
      periodStart: '2027-01-01',
      periodEnd: '2027-01-31',
      label: '2027-01',
    });
    const janPro = calculateProRata({
      eventType: 'ADMISSION',
      billingCycle: 'MONTHLY',
      periodStart: janBounds.periodStart,
      periodEnd: janBounds.periodEnd,
      effectiveDate: '2027-01-16',
      residencyStartDate: '2027-01-16',
      previousRatePaise: 0,
      newRatePaise: monthlyRatePaise,
    });
    expect(janPro.daysInPeriod).toBe(31);
    expect(janPro.newDaysCharged).toBe(16);
    expect(janPro.newChargePaise).toBe(Math.round((monthlyRatePaise * 16) / 31));

    // February 2027 (non-leap): 28 days, start Feb 15 -> 14 inclusive days (50%)
    const febBounds = resolveBillingPeriodBounds('MONTHLY', '2027-02-15');
    expect(febBounds).toEqual({
      periodStart: '2027-02-01',
      periodEnd: '2027-02-28',
      label: '2027-02',
    });
    const febPro = calculateProRata({
      eventType: 'ADMISSION',
      billingCycle: 'MONTHLY',
      periodStart: febBounds.periodStart,
      periodEnd: febBounds.periodEnd,
      effectiveDate: '2027-02-15',
      residencyStartDate: '2027-02-15',
      previousRatePaise: 0,
      newRatePaise: monthlyRatePaise,
    });
    expect(febPro.daysInPeriod).toBe(28);
    expect(febPro.newDaysCharged).toBe(14);
    expect(febPro.newChargePaise).toBe(150_000);

    // February 2028 (leap year): 29 days, start Feb 15 -> 15 inclusive days
    const febLeapBounds = resolveBillingPeriodBounds('MONTHLY', '2028-02-15');
    expect(febLeapBounds).toEqual({
      periodStart: '2028-02-01',
      periodEnd: '2028-02-29',
      label: '2028-02',
    });
    const febLeapPro = calculateProRata({
      eventType: 'ADMISSION',
      billingCycle: 'MONTHLY',
      periodStart: febLeapBounds.periodStart,
      periodEnd: febLeapBounds.periodEnd,
      effectiveDate: '2028-02-15',
      residencyStartDate: '2028-02-15',
      previousRatePaise: 0,
      newRatePaise: monthlyRatePaise,
    });
    expect(febLeapPro.daysInPeriod).toBe(29);
    expect(febLeapPro.newDaysCharged).toBe(15);
    expect(febLeapPro.newChargePaise).toBe(
      Math.round((monthlyRatePaise * 15) / 29)
    );

    // April 2027: 30 days, start Apr 16 -> 15 inclusive days (50%)
    const aprBounds = resolveBillingPeriodBounds('MONTHLY', '2027-04-16');
    expect(aprBounds).toEqual({
      periodStart: '2027-04-01',
      periodEnd: '2027-04-30',
      label: '2027-04',
    });
    const aprPro = calculateProRata({
      eventType: 'ADMISSION',
      billingCycle: 'MONTHLY',
      periodStart: aprBounds.periodStart,
      periodEnd: aprBounds.periodEnd,
      effectiveDate: '2027-04-16',
      residencyStartDate: '2027-04-16',
      previousRatePaise: 0,
      newRatePaise: monthlyRatePaise,
    });
    expect(aprPro.daysInPeriod).toBe(30);
    expect(aprPro.newDaysCharged).toBe(15);
    expect(aprPro.newChargePaise).toBe(150_000);
  });

  it('Stage 17E.6: renders single-selection Room cards and Advance Payment UI above Final Agreed Monthly Price', async () => {
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    // Room selection cards (multi-selection with checkbox-style indicator)
    expect(panelSource).toContain('role="group"');
    expect(panelSource).toContain('role="checkbox"');
    expect(panelSource).toContain('aria-checked={selected}');
    expect(panelSource).toContain('3. Select Room *');
    expect(panelSource).toContain('Available');
    expect(panelSource).toContain('Requested Advance Amount (₹)');
    expect(panelSource).toContain('Final Agreed');
  });

  it('Stage 17E.6: enforces Advance Payment rules (default 0, negative reject, partial/full payment, no overpayment, idempotency, audit)', async () => {
    const { HostelAdmissionsService } = await import(
      '../src/modules/admissions/admissions.service'
    );

    let appRecord = {
      id: 'app-adv-1',
      applicationRef: 'APP-202612-900001',
      qrTokenId: null,
      sourceType: 'PERMANENT_QR',
      campaignNameSnapshot: null,
      status: 'UNDER_REVIEW' as const,
      fullName: 'Rohan Mehta',
      dateOfBirth: '2003-05-12',
      gender: 'MALE',
      mobile: '9876500001',
      email: 'rohan@example.com',
      residentialAddress: 'Pune',
      identityDocType: 'AADHAAR',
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
      requestedAdvancePaise: 0,
      submittedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const payments: Array<{
      id: string;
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
      createdAt: Date;
    }> = [];
    const history: Array<{ eventType: string; notes: string | null }> = [];

    const mockStore = {
      async findApplicationById(id: string) {
        return id === appRecord.id ? appRecord : null;
      },
      async updateApplication(_id: string, patch: Partial<typeof appRecord>) {
        appRecord = { ...appRecord, ...patch };
        return appRecord;
      },
      async listAdvancePayments() {
        return [...payments];
      },
      async findAdvancePaymentByIdempotencyKey(
        _appId: string,
        key: string
      ) {
        return payments.find((p) => p.idempotencyKey === key) ?? null;
      },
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
      }) {
        const rec = {
          id: `pay-${payments.length + 1}`,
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
        };
        payments.unshift(rec);
        return rec;
      },
      async insertHistory(input: { eventType: string; notes: string | null }) {
        history.push({ eventType: input.eventType, notes: input.notes });
        return {} as never;
      },
      async listDocumentsForApplication() {
        return [];
      },
      async listHistoryForApplication() {
        return [];
      },
      async listCorrectionRequestsForApplication() {
        return [];
      },
      async listInvitationsForApplication() {
        return [];
      },
    };

    const service = new HostelAdmissionsService(
      mockStore as never,
      {} as never,
      {} as never,
      {
        tenantId: 'tenant-1',
        tenantSlug: 'sohail-student-residency',
        r2StoragePrefix: 'hostels/tenant-1',
      }
    );

    // 1. Default ₹0 -> NOT_REQUESTED
    const initialDetail = await service.getApplicationDetail(appRecord.id);
    expect(initialDetail.advanceSummary).toMatchObject({
      requestedAdvancePaise: 0,
      receivedAdvancePaise: 0,
      outstandingAdvancePaise: 0,
      advanceStatus: 'NOT_REQUESTED',
    });

    // 2. Negative advance rejected
    await expect(
      service.updateRequestedAdvance({
        applicationId: appRecord.id,
        requestedAdvancePaise: -500,
        actorUserId: 'admin-1',
      })
    ).rejects.toMatchObject({ code: 'INVALID_ADVANCE_AMOUNT', statusCode: 400 });

    // 3. Cannot record payment when requested advance is ₹0
    await expect(
      service.recordAdvancePayment({
        applicationId: appRecord.id,
        actorUserId: 'admin-1',
        amountPaise: 50_000,
        paymentDate: '2026-12-13',
        paymentMethod: 'CASH',
      })
    ).rejects.toMatchObject({ code: 'ADVANCE_NOT_REQUESTED', statusCode: 400 });

    // 4. Custom requested advance ₹2,000 -> PAYMENT_PENDING (received remains ₹0)
    const reqRes = await service.updateRequestedAdvance({
      applicationId: appRecord.id,
      requestedAdvancePaise: 200_000,
      actorUserId: 'admin-1',
    });
    expect(reqRes).toMatchObject({
      requestedAdvancePaise: 200_000,
      receivedAdvancePaise: 0,
      outstandingAdvancePaise: 200_000,
      advanceStatus: 'PAYMENT_PENDING',
    });

    // 5. Partial payment ₹500 -> PARTIALLY_RECEIVED, outstanding ₹1,500
    const partRes = await service.recordAdvancePayment({
      applicationId: appRecord.id,
      actorUserId: 'admin-1',
      amountPaise: 50_000,
      paymentDate: '2026-12-13',
      paymentMethod: 'CASH',
      idempotencyKey: 'adv-key-1',
    });
    expect(partRes.advanceSummary).toMatchObject({
      requestedAdvancePaise: 200_000,
      receivedAdvancePaise: 50_000,
      outstandingAdvancePaise: 150_000,
      advanceStatus: 'PARTIALLY_RECEIVED',
    });

    // 6. Duplicate idempotency key rejected
    await expect(
      service.recordAdvancePayment({
        applicationId: appRecord.id,
        actorUserId: 'admin-1',
        amountPaise: 50_000,
        paymentDate: '2026-12-13',
        paymentMethod: 'CASH',
        idempotencyKey: 'adv-key-1',
      })
    ).rejects.toMatchObject({ code: 'DUPLICATE_PAYMENT', statusCode: 409 });

    // 7. Overpayment rejected
    await expect(
      service.recordAdvancePayment({
        applicationId: appRecord.id,
        actorUserId: 'admin-1',
        amountPaise: 150_001,
        paymentDate: '2026-12-13',
        paymentMethod: 'UPI_MANUAL',
        idempotencyKey: 'adv-key-over',
      })
    ).rejects.toMatchObject({
      code: 'PAYMENT_EXCEEDS_REQUESTED',
      statusCode: 400,
    });

    // 8. Cannot lower requested advance below received amount
    await expect(
      service.updateRequestedAdvance({
        applicationId: appRecord.id,
        requestedAdvancePaise: 40_000,
        actorUserId: 'admin-1',
      })
    ).rejects.toMatchObject({ code: 'ADVANCE_BELOW_RECEIVED', statusCode: 409 });

    // 9. Remaining payment ₹1,500 -> FULLY_RECEIVED, outstanding ₹0
    const fullRes = await service.recordAdvancePayment({
      applicationId: appRecord.id,
      actorUserId: 'admin-1',
      amountPaise: 150_000,
      paymentDate: '2026-12-13',
      paymentMethod: 'UPI_MANUAL',
      referenceNumber: 'UTR123456',
      idempotencyKey: 'adv-key-2',
    });
    expect(fullRes.advanceSummary).toMatchObject({
      requestedAdvancePaise: 200_000,
      receivedAdvancePaise: 200_000,
      outstandingAdvancePaise: 0,
      advanceStatus: 'FULLY_RECEIVED',
    });
    expect(fullRes.advanceSummary.payments.length).toBe(2);
    expect(history.map((h) => h.eventType)).toEqual([
      'ADVANCE_REQUEST_UPDATED',
      'ADVANCE_PAYMENT_RECORDED',
      'ADVANCE_PAYMENT_RECORDED',
    ]);
  });

  it('Stage 17E.7: removes unnecessary fields and pro-rata UI while keeping essential admission & payment schedule fields', async () => {
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    // Removed unnecessary fields & pro-rata UI from admission form & live review
    const reviewIdx = panelSource.indexOf(
      'Live Admission, Accommodation &amp; Fee Review'
    );
    const reviewSlice = panelSource.slice(reviewIdx);
    expect(panelSource).not.toContain('First Invoice Due Date');
    expect(panelSource).not.toContain('Admission &amp; Allocation Remarks');
    expect(reviewSlice).not.toContain('First Invoice Amount');
    expect(reviewSlice).not.toContain('Prorated for ');
    expect(reviewSlice).not.toContain('Full-period charge (');
    expect(reviewSlice).not.toContain('Pro-Rata ({allocPreview.stayDays}/');

    // Kept essential fields & Next Monthly Payment Date
    expect(panelSource).toContain('Residency Start Date');
    expect(panelSource).toContain('Next Monthly Payment Date');
    expect(panelSource).toContain('Final Agreed');
    expect(panelSource).toContain('Confirm Admission &amp; Allocate Bed');
    expect(panelSource).toContain('Requested Advance Amount (₹)');
  });

  it('Stage 17E.7: computes recurring monthly payment date anchored to Residency Start Date (including end-of-month clamping and leap years)', async () => {
    const { computeRecurringMonthlyPaymentDate } = await import(
      '../src/modules/billing/proration'
    );

    // Normal mid-month anchor: 13th -> 13th every month
    expect(computeRecurringMonthlyPaymentDate('2026-12-13', 1)).toBe(
      '2027-01-13'
    );
    expect(computeRecurringMonthlyPaymentDate('2026-12-13', 2)).toBe(
      '2027-02-13'
    );
    expect(computeRecurringMonthlyPaymentDate('2026-12-13', 3)).toBe(
      '2027-03-13'
    );

    // End-of-month anchor: Jan 31 -> Feb 28 (non-leap) -> Mar 31 (anchor preserved)
    expect(computeRecurringMonthlyPaymentDate('2027-01-31', 1)).toBe(
      '2027-02-28'
    );
    expect(computeRecurringMonthlyPaymentDate('2027-01-31', 2)).toBe(
      '2027-03-31'
    );

    // Leap year clamping: Jan 31, 2028 -> Feb 29, 2028 -> Mar 31, 2028
    expect(computeRecurringMonthlyPaymentDate('2028-01-31', 1)).toBe(
      '2028-02-29'
    );
    expect(computeRecurringMonthlyPaymentDate('2028-01-31', 2)).toBe(
      '2028-03-31'
    );

    // 30th day anchor: Jan 30 -> Feb 28 -> Mar 30
    expect(computeRecurringMonthlyPaymentDate('2027-01-30', 1)).toBe(
      '2027-02-28'
    );
    expect(computeRecurringMonthlyPaymentDate('2027-01-30', 2)).toBe(
      '2027-03-30'
    );
  });

  it('Stage 17E.7: persists selected application via ?applicationId=, keeps state on Advance Save/Record, validates draft against live options, and supports multi-room selection', async () => {
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    // URL query param persistence
    expect(panelSource).toContain('useSearchParams');
    expect(panelSource).toContain("searchParams.get('applicationId')");
    expect(panelSource).toContain("next.set('applicationId', nextId)");

    // Live-validated sessionStorage draft restoration & unavailable bed warning
    expect(panelSource).toContain('adm-alloc-draft:');
    expect(panelSource).toContain('window.sessionStorage.getItem');
    expect(panelSource).toContain('window.sessionStorage.setItem');
    expect(panelSource).toContain('requestedAdvanceRs');
    expect(panelSource).toContain(
      'Some previously selected beds are no longer available. Please review your bed selection.'
    );

    // Multi-room selection state
    expect(panelSource).toContain('allocRoomIds.includes(b.roomId)');
    expect(panelSource).toContain('allocRoomIds.includes(r.id)');
  });

  it('Stage 17E.8: renders simplified two-input side-by-side pricing UI with automatic first-month payment summary and no advance payment management controls', async () => {
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    // Removed payment management controls from admission form
    expect(panelSource).not.toContain('Amount Received');
    expect(panelSource).not.toContain('Outstanding Advance');
    expect(panelSource).not.toContain('Record Advance Payment');
    expect(panelSource).not.toContain('Save Advance Payment');
    expect(panelSource).not.toContain('PAYMENT PENDING');
    expect(panelSource).not.toContain('handleSaveAdvanceRequest');
    expect(panelSource).not.toContain('handleRecordAdvancePayment');

    // Two editable inputs side by side (equal-width 2-column grid on mobile & desktop)
    expect(panelSource).toContain('grid grid-cols-2 gap-2.5 sm:gap-3');
    expect(panelSource).toContain('id="requested-advance-input"');
    expect(panelSource).toContain('Requested Advance Amount (₹)');
    expect(panelSource).toContain('id="final-agreed-price-input"');
    expect(panelSource).toContain('step="0.01"');
    expect(panelSource).toContain(
      'Enter a valid non-negative advance amount.'
    );
    expect(panelSource).toContain(
      'Enter a valid non-negative monthly price.'
    );

    // Automatic payment summary below the two inputs
    expect(panelSource).toContain('Advance Amount');
    expect(panelSource).toContain('First month only.');
    expect(panelSource).toContain('Monthly Rent');
    expect(panelSource).toContain(
      'Recurring according to the selected billing cycle.'
    );
    expect(panelSource).toContain('Total First-Month Payment');
    expect(panelSource).toContain('parsedAdvancePaise + liveFinalPricePaise');

    // Persistence of requestedAdvancePaise via confirmAdmissionAndAllocateBed & sessionStorage
    expect(panelSource).toContain('requestedAdvancePaise: advPaise');
    expect(panelSource).toContain('requestedAdvanceRs: allocRequestedAdvanceRs');
  });

  it('Stage 17E.8: keeps one-time advance separate from recurring monthly rent during admission confirmation and preview', async () => {
    const { HostelAdmissionsService } = await import(
      '../src/modules/admissions/admissions.service'
    );
    const { computeRecurringMonthlyPaymentDate } = await import(
      '../src/modules/billing/proration'
    );

    let appRecord: Record<string, unknown> = {
      id: 'app-17e8-1',
      applicationRef: 'APP-202612-17E8',
      status: 'UNDER_REVIEW',
      fullName: 'Aarav Patel',
      gender: 'MALE',
      mobile: '9876543210',
      email: 'aarav@example.com',
      dateOfBirth: '2003-05-10',
      residentialAddress: '12 Lake Road',
      sourceType: 'PERMANENT_QR',
      qrTokenId: null,
      campaignNameSnapshot: null,
      requestedAdvancePaise: 0,
      linkedStudentId: null,
      submittedAt: new Date('2026-12-13T10:00:00.000Z'),
      createdAt: new Date('2026-12-13T10:00:00.000Z'),
      updatedAt: new Date('2026-12-13T10:00:00.000Z'),
    };
    let capturedFeeAssignment: Record<string, unknown> | null = null;
    let capturedInvoice: Record<string, unknown> | null = null;
    const advancePayments: Array<Record<string, unknown>> = [];

    const mockStore = {
      findApplicationById: async (id: string) =>
        id === appRecord.id ? appRecord : null,
      listApplications: async () => [appRecord],
      updateApplication: async (_id: string, patch: Record<string, unknown>) => {
        appRecord = { ...appRecord, ...patch, updatedAt: new Date() };
        return appRecord;
      },
      insertHistory: async () => ({ id: 'hist-1' }),
      listAdvancePayments: async () => advancePayments,
      countCommittedStudentSeats: async () => 0,
      expireStaleReservations: async () => 0,
      listReservations: async () => [],
      listInvitationsForApplication: async () => [],
      findStudentUserByEmail: async () => null,
      releaseOtherActiveReservationsForStudent: async () => 0,
      updateReservation: async () => null,
      revokeActiveInvitationsForStudent: async () => 0,
      revokeActiveCorrectionsForApplication: async () => 0,
      createInvitation: async () => ({
        id: 'invt-1',
        expiresAt: new Date(),
      }),
      updateInvitationDelivery: async () => undefined,
      updateInvitation: async () => undefined,
      recordEmailDeliveryLog: async () => undefined,
      createStudentUserAccount: async () => ({
        id: 'susr-1',
        email: 'aarav@example.com',
      }),
      createInvitedStudentFromApplication: async () => ({
        student: { id: 'stu-1', studentCode: 'STU-17E801' },
        studentUser: { id: 'susr-1', email: 'aarav@example.com' },
        invitation: { id: 'invt-1', deliveryStatus: 'SENT', expiresAt: new Date() },
        credentials: { username: 'STU-17E801', temporaryPassword: 'TempPass123!', mustResetPassword: true },
      }),
    };

    const mockBillingStore = {
      findBuildingById: async (id: string) =>
        id === 'b-1'
          ? { id: 'b-1', name: 'KTK', isActive: true, genderPolicy: 'CO_ED' }
          : null,
      findRoomById: async (id: string) =>
        id === 'r-1'
          ? {
              id: 'r-1',
              buildingId: 'b-1',
              roomNumber: '101',
              floorLabel: 'Floor 1',
              roomType: 'DOUBLE',
              capacity: 2,
              status: 'AVAILABLE',
              isActive: true,
              genderRestriction: 'ANY',
            }
          : null,
      listBeds: async () => [
        {
          id: 'bed-1',
          roomId: 'r-1',
          bedCode: '101-B1',
          status: 'VACANT',
          isActive: true,
        },
      ],
      countActiveStudentAccounts: async () => 0,
      findAllocationByIdempotencyKey: async () => null,
      findInvoiceByIdempotencyKey: async () => null,
      listStudents: async () => [],
      listOverrides: async () => [],
      findStudentById: async () => null,
      allocateMultipleBedsForAdmission: async () => ({
        allocationIds: ['alloc-1'],
        bedCodes: ['101-B1'],
      }),
    };

    const mockBillingService = {
      resolveAccommodationPricing: async () => ({
        pricingBasis: 'PER_BED',
        amountPaise: 50_000,
        scope: 'BED',
        currency: 'INR',
      }),
      assignAgreedRateToStudent: async (input: Record<string, unknown>) => {
        capturedFeeAssignment = input;
        return { id: 'fa-1', ...input };
      },
      recordAllocationAndPreviewProRata: async () => ({
        allocationId: 'alloc-1',
        proRata: {
          daysCharged: 19,
          totalPeriodDays: 31,
          amountPaise: 50_000,
        },
      }),
      generateStudentInvoice: async (input: Record<string, unknown>) => {
        capturedInvoice = input;
        return {
          id: 'inv-1',
          invoiceNumber: 'INV-001',
          totalAmountPaise: input.amountPaise ?? 50_000,
          dueDate: input.dueDate,
        };
      },
    };

    const service = new HostelAdmissionsService(
      mockStore as never,
      mockBillingStore as never,
      mockBillingService as never,
      {
        tenantId: 'tenant-1',
        tenantSlug: 'sohail-student-residency',
        r2StoragePrefix: 'hostels/tenant-1',
      }
    );

    // 1. Preview shows join-date recurring monthly date (Dec 13 -> Jan 13)
    const preview = await service.previewAdmissionAllocation({
      applicationId: 'app-17e8-1',
      buildingId: 'b-1',
      floorLabel: 'Floor 1',
      roomId: 'r-1',
      bedIds: ['bed-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-12-13',
      finalPricePaise: 50_000, // ₹500/month
    });
    expect(preview.calculatedPricePaise).toBe(50_000);
    expect(preview.finalPricePaise).toBe(50_000);
    expect(preview.nextMonthlyPaymentDate).toBe('2027-01-13');
    expect(computeRecurringMonthlyPaymentDate('2026-12-13', 2)).toBe(
      '2027-02-13'
    );

    // 2. Negative advance rejected
    await expect(
      service.confirmAdmissionAndAllocateBed({
        applicationId: 'app-17e8-1',
        actorUserId: 'admin-1',
        originBaseUrl: 'http://localhost:5173',
        buildingId: 'b-1',
        floorLabel: 'Floor 1',
        roomId: 'r-1',
        bedIds: ['bed-1'],
        billingCycle: 'MONTHLY',
        startDate: '2026-12-13',
        finalPricePaise: 50_000,
        requestedAdvancePaise: -100,
        confirmExplicit: true,
      })
    ).rejects.toMatchObject({ code: 'INVALID_ADVANCE_AMOUNT', statusCode: 400 });

    // 3. Confirm with ₹2,000 advance (200_000 paise) + ₹500 monthly rent (50_000 paise)
    const confirmRes = await service.confirmAdmissionAndAllocateBed({
      applicationId: 'app-17e8-1',
      actorUserId: 'admin-1',
      originBaseUrl: 'http://localhost:5173',
      buildingId: 'b-1',
      floorLabel: 'Floor 1',
      roomId: 'r-1',
      bedIds: ['bed-1'],
      billingCycle: 'MONTHLY',
      startDate: '2026-12-13',
      finalPricePaise: 50_000,
      requestedAdvancePaise: 200_000,
      confirmExplicit: true,
    });

    // Advance is persisted separately on the application and NOT marked paid
    expect(confirmRes.advanceSummary?.requestedAdvancePaise).toBe(200_000);
    expect(confirmRes.advanceSummary?.receivedAdvancePaise).toBe(0);
    expect(confirmRes.advanceSummary?.outstandingAdvancePaise).toBe(200_000);
    expect(advancePayments.length).toBe(0);

    // Recurring fee assignment & invoice only reflect the ₹500/month rent (never ₹2,500)
    expect(capturedFeeAssignment).toMatchObject({
      standardAmountPaise: 50_000,
      billingCycle: 'MONTHLY',
    });
    expect(capturedInvoice).toMatchObject({
      dueDate: '2027-01-13',
    });
    expect(
      Number(
        (capturedInvoice as Record<string, unknown> | null)?.amountPaise ?? 0
      )
    ).toBeLessThanOrEqual(50_000);
    // Stage 17E.10: generated username uses STC- + last 6 digits of mobile (9876543210 -> STC-543210)
    expect(confirmRes.studentCode).toBe('STC-543210');
    expect(confirmRes.credentials).toMatchObject({
      username: 'STC-543210',
      mustResetPassword: true,
    });
  });

  it('Stage 17E.10: generates STC-XXXXXX student username from mobile, validates mobile length, handles collisions deterministically, and preserves existing STU- usernames', async () => {
    const { generateUniqueStudentUsernameFromMobile } = await import(
      '../src/modules/admissions/admissions.service'
    );

    // 1. STC- + last 6 digits of registered mobile
    expect(generateUniqueStudentUsernameFromMobile('9797979798', [])).toBe(
      'STC-979798'
    );
    expect(generateUniqueStudentUsernameFromMobile('9898989697', [])).toBe(
      'STC-989697'
    );
    expect(generateUniqueStudentUsernameFromMobile('98765266853', [])).toBe(
      'STC-266853'
    );
    expect(generateUniqueStudentUsernameFromMobile('+91 98765-43210', [])).toBe(
      'STC-543210'
    );

    // 2. Validates mobile number has at least 6 digits
    expect(() =>
      generateUniqueStudentUsernameFromMobile('12345', [])
    ).toThrow(/at least 6 digits/i);

    // 3. Collision handling: deterministic unique alternative
    expect(
      generateUniqueStudentUsernameFromMobile('98765266853', ['STC-266853'])
    ).toBe('STC-266853-2');
    expect(
      generateUniqueStudentUsernameFromMobile('98765266853', [
        'STC-266853',
        'STC-266853-2',
      ])
    ).toBe('STC-266853-3');

    // 4. Existing STU- usernames remain valid & unaffected
    expect(
      generateUniqueStudentUsernameFromMobile('98765266853', ['STU-267298'])
    ).toBe('STC-266853');

    // 5. Student login repository supports both STC-XXXXXX and legacy STU- usernames
    const authRepoSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'worker/src/modules/auth/tenant-auth.repository.ts'
      ),
      'utf8'
    );
    expect(authRepoSource).toContain('eq(studentProfiles.studentCode, rawStudentCode)');
  });

  it('Stage 17E.9: renders unified Student Login Credentials without nested cards and preserves responsive controls', async () => {
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    const credStart = panelSource.indexOf('Unified Student Login Credentials Section');
    const credEnd = panelSource.indexOf('{detail.linkedInvoices.length > 0', credStart);
    expect(credStart).toBeGreaterThan(-1);
    expect(credEnd).toBeGreaterThan(credStart);
    const credBlock = panelSource.slice(credStart, credEnd);

    // Unified outer container with horizontal dividers and no nested bordered gray cards
    expect(credBlock).toContain('divide-y divide-slate-100 rounded-xl border border-emerald-200 bg-white');
    expect(credBlock).not.toContain('rounded-lg border border-slate-200 bg-slate-50/70');

    // Preserved subsections & actions
    expect(credBlock).toContain('Student Login');
    expect(credBlock).toContain('Copy Login Link');
    expect(credBlock).toContain('Open Login Page');
    expect(credBlock).toContain('Student Account');
    expect(credBlock).toContain('Username (Student Code)');
    expect(credBlock).toContain('Copy Username');
    expect(credBlock).toContain('Student Password Management');
    expect(credBlock).toContain('Generate Temporary Password');
    expect(credBlock).toContain('Assign/Reset Password');
    expect(credBlock).toContain('Invitation');
    expect(credBlock).toContain('Resend Invitation / Retry Delivery');

    // Mobile & desktop responsiveness (wrapping URL + full-width mobile buttons + comfortable touch height)
    expect(credBlock).toContain('break-all font-mono text-xs text-slate-800');
    expect(credBlock).toContain('min-h-[36px]');
    expect(credBlock).toContain('sm:w-auto');
  });
});
