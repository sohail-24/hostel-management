import type { Context, MiddlewareHandler } from 'hono';
import { Hono } from 'hono';
import type { HostelAdmissionsService } from '@worker/modules/admissions/admissions.service';
import type { ApplicationDocKind } from '@worker/modules/admissions/admissions.repository';
import type { BillingCycle } from '@worker/modules/billing/types';
import { decodeBase64ToUint8 } from '@worker/modules/admissions/security';
import type { AppEnv, AuthenticatedTenantSession } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

export function buildSafeContentDisposition(
  disposition: 'inline' | 'attachment',
  rawFileName: string
): string {
  const cleaned = rawFileName
    // Strip ASCII control chars including CR, LF, NUL
    .replace(/[\x00-\x1F\x7F]/g, '')
    // Replace path separators, quotes, and semicolons to prevent header parameter injection
    .replace(/["\\/;]/g, '_')
    .trim();

  const safeUnicode = cleaned.length > 0 ? cleaned.slice(0, 180) : 'document';
  const asciiFallbackRaw = safeUnicode.replace(/[^\x20-\x7E]/g, '_').trim();
  const asciiFallback = asciiFallbackRaw.length > 0 ? asciiFallbackRaw : 'document';

  const hasNonAscii = /[^\x20-\x7E]/.test(safeUnicode);
  if (!hasNonAscii) {
    return `${disposition}; filename="${asciiFallback}"`;
  }
  const rfc5987 = encodeURIComponent(safeUnicode).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${rfc5987}`;
}

export type TenantAdmissionsServiceRunner = <T>(
  c: Context<AppEnv>,
  fn: (admissions: HostelAdmissionsService) => Promise<T>
) => Promise<T>;

function assertResetCompleted(session: AuthenticatedTenantSession): void {
  if (session.mustResetPassword) {
    throw new AppError(
      'PASSWORD_RESET_REQUIRED',
      'First-login password reset is required before accessing hostel operations.',
      403
    );
  }
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
  }
}

function resolveOriginBaseUrl(c: Context<AppEnv>): string {
  const originHeader = c.req.header('origin');
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return originHeader;
  }
  const url = new URL(c.req.url);
  return `${url.protocol}//${url.host}`;
}

export function registerTenantAdmissionsRoutes(
  routes: Hono<AppEnv>,
  deps: {
    requireAdminSession: MiddlewareHandler<AppEnv>;
    requireStudentSession: MiddlewareHandler<AppEnv>;
    requireCsrf: MiddlewareHandler<AppEnv>;
    runWithTenantAdmissions: TenantAdmissionsServiceRunner;
  }
): void {
  const {
    requireAdminSession,
    requireStudentSession,
    requireCsrf,
    runWithTenantAdmissions,
  } = deps;

  const adminGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
    await requireAdminSession(c, async () => {
      assertResetCompleted(c.get('tenantSession')!);
      await next();
    });
  };

  // =========================================================================
  // PUBLIC REGISTRATION, CORRECTION & ACTIVATION ROUTES (Token-Authenticated)
  // =========================================================================

  routes.get('/public/register/:token', async (c) => {
    const rawToken = c.req.param('token');
    const info = await runWithTenantAdmissions(c, (adm) =>
      adm.resolvePublicQrRegistration(rawToken)
    );
    return c.json(info);
  });

  routes.post('/public/register/:token', async (c) => {
    const rawToken = c.req.param('token');
    const clientIp =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      null;
    const contentType = (c.req.header('content-type') ?? '').toLowerCase();

    let payload: {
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
    };

    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      const getStr = (k: string) => {
        const val = form.get(k);
        return typeof val === 'string' ? val : '';
      };

      const docs: Array<{
        docKind: ApplicationDocKind;
        fileName: string;
        mimeType: string;
        bytes: Uint8Array;
      }> = [];

      const appendFileField = async (
        fieldName: string,
        docKind: ApplicationDocKind
      ) => {
        const entry = form.get(fieldName);
        if (entry && typeof entry === 'object' && 'arrayBuffer' in entry) {
          const buf = await (entry as File).arrayBuffer();
          docs.push({
            docKind,
            fileName: (entry as File).name || `${docKind.toLowerCase()}.bin`,
            mimeType: (entry as File).type || 'application/octet-stream',
            bytes: new Uint8Array(buf),
          });
        }
      };

      await appendFileField('photo', 'PHOTO');

      payload = {
        idempotencyKey: getStr('idempotencyKey') || null,
        fullName: getStr('fullName'),
        dateOfBirth: getStr('dateOfBirth'),
        gender: getStr('gender'),
        mobile: getStr('mobile'),
        email: getStr('email'),
        residentialAddress: getStr('residentialAddress'),
        identityDocType: getStr('identityDocType'),
        identityDocNumber: getStr('identityDocNumber'),
        confirmAccurate:
          getStr('confirmAccurate') === 'true' ||
          getStr('confirmAccurate') === '1',
        documents: docs,
      };
    } else {
      const body = await readJsonBody(c.req.raw);
      const rawDocs = Array.isArray(body.documents) ? body.documents : [];
      const documents: Array<{
        docKind: ApplicationDocKind;
        fileName: string;
        mimeType: string;
        bytes: Uint8Array;
      }> = [];
      for (const item of rawDocs) {
        if (!item || typeof item !== 'object') continue;
        const d = item as Record<string, unknown>;
        const kind = d.docKind === 'PHOTO' ? 'PHOTO' : null;
        const contentB64 =
          typeof d.contentBase64 === 'string' ? d.contentBase64 : '';
        if (kind && contentB64) {
          documents.push({
            docKind: kind,
            fileName: typeof d.fileName === 'string' ? d.fileName : 'upload.bin',
            mimeType:
              typeof d.mimeType === 'string'
                ? d.mimeType
                : 'application/octet-stream',
            bytes: decodeBase64ToUint8(contentB64),
          });
        }
      }

      payload = {
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        dateOfBirth:
          typeof body.dateOfBirth === 'string' ? body.dateOfBirth : '',
        gender: typeof body.gender === 'string' ? body.gender : '',
        mobile: typeof body.mobile === 'string' ? body.mobile : '',
        email: typeof body.email === 'string' ? body.email : '',
        residentialAddress:
          typeof body.residentialAddress === 'string'
            ? body.residentialAddress
            : '',
        identityDocType:
          typeof body.identityDocType === 'string' ? body.identityDocType : '',
        identityDocNumber:
          typeof body.identityDocNumber === 'string'
            ? body.identityDocNumber
            : '',
        confirmAccurate: Boolean(body.confirmAccurate),
        documents,
      };
    }

    const result = await runWithTenantAdmissions(c, (adm) =>
      adm.submitPublicApplication({
        rawToken,
        clientIp,
        ...payload,
      })
    );

    return c.json(
      {
        submitted: true,
        applicationRef: result.application.applicationRef,
        sourceType: result.application.sourceType,
        campaignName: result.application.campaignNameSnapshot,
        submittedAt: result.application.submittedAt,
        documentsCount: result.documentsCount,
      },
      201
    );
  });

  routes.get('/public/corrections/:token', async (c) => {
    const rawToken = c.req.param('token');
    const challenge = await runWithTenantAdmissions(c, (adm) =>
      adm.getPublicCorrectionChallenge(rawToken)
    );
    return c.json(challenge);
  });

  routes.post('/public/corrections/:token', async (c) => {
    const rawToken = c.req.param('token');
    const body = await readJsonBody(c.req.raw);
    const rawUpdates =
      body.updates && typeof body.updates === 'object'
        ? (body.updates as Record<string, unknown>)
        : {};
    const updates: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawUpdates)) {
      updates[k] = typeof v === 'string' ? v : String(v ?? '');
    }

    const updated = await runWithTenantAdmissions(c, (adm) =>
      adm.submitPublicCorrection({ rawToken, updates })
    );
    return c.json({
      resubmitted: true,
      applicationRef: updated.applicationRef,
      status: updated.status,
      versionNumber: updated.versionNumber,
    });
  });

  routes.get('/public/invitations/:token', async (c) => {
    const rawToken = c.req.param('token');
    const info = await runWithTenantAdmissions(c, (adm) =>
      adm.getPublicInvitationDetails(rawToken)
    );
    return c.json(info);
  });

  routes.post('/public/invitations/:token/activate', async (c) => {
    const rawToken = c.req.param('token');
    const body = await readJsonBody(c.req.raw);
    const res = await runWithTenantAdmissions(c, (adm) =>
      adm.activateStudentInvitation({
        rawToken,
        email: typeof body.email === 'string' ? body.email : '',
        dateOfBirth:
          typeof body.dateOfBirth === 'string' ? body.dateOfBirth : null,
        password: typeof body.password === 'string' ? body.password : '',
      })
    );
    return c.json(res);
  });

  // =========================================================================
  // HOSTEL ADMIN QR, APPLICATIONS, INVITATIONS, RESERVATIONS & ALLOCATIONS
  // =========================================================================

  routes.get('/admin/qr', adminGuard, async (c) => {
    const session = c.get('tenantSession')!;
    const data = await runWithTenantAdmissions(c, (adm) =>
      adm.listQrManagementOverview(session.userId)
    );
    return c.json(data);
  });

  routes.post('/admin/qr/campaigns', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const campaign = await runWithTenantAdmissions(c, (adm) =>
      adm.createCampaignQr({
        actorUserId: session.userId,
        campaignName:
          typeof body.campaignName === 'string' ? body.campaignName : '',
        description:
          typeof body.description === 'string' ? body.description : null,
        startsAt: typeof body.startsAt === 'string' ? body.startsAt : null,
        expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : '',
        internalNotes:
          typeof body.internalNotes === 'string' ? body.internalNotes : null,
      })
    );
    return c.json({ campaign }, 201);
  });

  routes.post('/admin/qr/permanent/rotate', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const permanentQr = await runWithTenantAdmissions(c, (adm) =>
      adm.rotatePermanentQr(session.userId)
    );
    return c.json({ permanentQr });
  });

  routes.post('/admin/qr/campaigns/:qrId/rotate', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const qrId = c.req.param('qrId');
    const campaign = await runWithTenantAdmissions(c, (adm) =>
      adm.rotateCampaignQr(qrId, session.userId)
    );
    return c.json({ campaign });
  });

  routes.delete('/admin/qr/campaigns/:qrId', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const qrId = c.req.param('qrId');
    const result = await runWithTenantAdmissions(c, (adm) =>
      adm.deleteCampaignQr(qrId, session.userId)
    );
    return c.json(result);
  });

  routes.post('/admin/qr/:qrId/status', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const qrId = c.req.param('qrId');
    const body = await readJsonBody(c.req.raw);
    const status =
      body.status === 'ACTIVE' ||
      body.status === 'PAUSED' ||
      body.status === 'REVOKED'
        ? body.status
        : null;
    if (!status) {
      throw new AppError('INVALID_INPUT', 'Invalid QR status.', 400);
    }
    const qr = await runWithTenantAdmissions(c, (adm) =>
      adm.updateQrStatus({ qrId, status, actorUserId: session.userId })
    );
    return c.json({ qr });
  });

  routes.get('/admin/applications', adminGuard, async (c) => {
    const data = await runWithTenantAdmissions(c, (adm) =>
      adm.listApplicationsFiltered({
        status: c.req.query('status'),
        search: c.req.query('search'),
        sourceType: c.req.query('sourceType'),
        qrTokenId: c.req.query('qrTokenId'),
        page: Number(c.req.query('page')) || 1,
        pageSize: Number(c.req.query('pageSize')) || 20,
      })
    );
    return c.json(data);
  });

  routes.get('/admin/applications/:applicationId', adminGuard, async (c) => {
    const applicationId = c.req.param('applicationId');
    const detail = await runWithTenantAdmissions(c, (adm) =>
      adm.getApplicationDetail(applicationId)
    );
    return c.json(detail);
  });

  routes.get(
    '/admin/applications/:applicationId/documents/:documentId',
    adminGuard,
    async (c) => {
      const applicationId = c.req.param('applicationId');
      const documentId = c.req.param('documentId');
      const doc = await runWithTenantAdmissions(c, (adm) =>
        adm.downloadAuthorizedDocument({ applicationId, documentId })
      );
      return new Response(doc.bytes.buffer.slice(0) as ArrayBuffer, {
        status: 200,
        headers: {
          'Content-Type': doc.mimeType,
          'Content-Disposition': buildSafeContentDisposition(
            'inline',
            doc.fileName
          ),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      });
    }
  );

  routes.post(
    '/admin/applications/:applicationId/review',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const application = await runWithTenantAdmissions(c, (adm) =>
        adm.markApplicationUnderReview({
          applicationId,
          actorUserId: session.userId,
        })
      );
      return c.json({ application });
    }
  );

  routes.delete(
    '/admin/applications/:applicationId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      let reason: string | null = null;
      try {
        const text = await c.req.raw.text();
        if (text.trim()) {
          const parsed = JSON.parse(text) as Record<string, unknown>;
          if (typeof parsed.reason === 'string') {
            reason = parsed.reason;
          }
        }
      } catch {
        throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
      }

      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.deleteApplication({
          applicationId,
          actorUserId: session.userId,
          reason,
        })
      );
      return c.json(result);
    }
  );

  routes.get(
    '/admin/applications/:applicationId/allocation-options',
    adminGuard,
    async (c) => {
      const applicationId = c.req.param('applicationId');
      const options = await runWithTenantAdmissions(c, (adm) =>
        adm.getApplicationAllocationOptions(applicationId)
      );
      c.header('Cache-Control', 'no-store');
      return c.json(options);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/preview-admission',
    adminGuard,
    requireCsrf,
    async (c) => {
      const applicationId = c.req.param('applicationId');
      const body = await readJsonBody(c.req.raw);
      const cycle =
        body.billingCycle === 'MONTHLY' ||
        body.billingCycle === 'QUARTERLY' ||
        body.billingCycle === 'HALF_YEARLY' ||
        body.billingCycle === 'ANNUAL'
          ? (body.billingCycle as BillingCycle)
          : undefined;
      const preview = await runWithTenantAdmissions(c, (adm) =>
        adm.previewAdmissionAllocation({
          applicationId,
          buildingId:
            typeof body.buildingId === 'string' ? body.buildingId : '',
          floorLabel:
            typeof body.floorLabel === 'string' ? body.floorLabel : null,
          roomId: typeof body.roomId === 'string' ? body.roomId : '',
          bedId: typeof body.bedId === 'string' ? body.bedId : undefined,
          bedIds: Array.isArray(body.bedIds)
            ? body.bedIds.filter((v): v is string => typeof v === 'string')
            : undefined,
          feePlanId:
            typeof body.feePlanId === 'string' ? body.feePlanId : null,
          billingCycle: cycle,
          startDate: typeof body.startDate === 'string' ? body.startDate : '',
          finalPricePaise:
            typeof body.finalPricePaise === 'number'
              ? body.finalPricePaise
              : undefined,
          requestedAdvancePaise:
            typeof body.requestedAdvancePaise === 'number'
              ? body.requestedAdvancePaise
              : undefined,
        })
      );
      return c.json({ preview });
    }
  );

  routes.patch(
    '/admin/applications/:applicationId/advance-request',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body = await readJsonBody(c.req.raw);
      const requestedAdvancePaise =
        typeof body.requestedAdvancePaise === 'number'
          ? body.requestedAdvancePaise
          : -1;
      const advanceSummary = await runWithTenantAdmissions(c, (adm) =>
        adm.updateRequestedAdvance({
          applicationId,
          requestedAdvancePaise,
          actorUserId: session.userId,
        })
      );
      return c.json({ advanceSummary });
    }
  );

  routes.post(
    '/admin/applications/:applicationId/advance-payments',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body = await readJsonBody(c.req.raw);
      const paymentMethod =
        body.paymentMethod === 'CASH' ||
        body.paymentMethod === 'BANK_TRANSFER' ||
        body.paymentMethod === 'UPI_MANUAL'
          ? body.paymentMethod
          : null;
      if (!paymentMethod) {
        throw new AppError(
          'INVALID_PAYMENT_METHOD',
          'Payment method must be CASH, BANK_TRANSFER, or UPI_MANUAL.',
          400
        );
      }
      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.recordAdvancePayment({
          applicationId,
          actorUserId: session.userId,
          amountPaise:
            typeof body.amountPaise === 'number' ? body.amountPaise : 0,
          paymentDate:
            typeof body.paymentDate === 'string' ? body.paymentDate : '',
          paymentMethod,
          referenceNumber:
            typeof body.referenceNumber === 'string'
              ? body.referenceNumber
              : null,
          remarks: typeof body.remarks === 'string' ? body.remarks : null,
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/confirm-admission',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body = await readJsonBody(c.req.raw);
      const cycle =
        body.billingCycle === 'MONTHLY' ||
        body.billingCycle === 'QUARTERLY' ||
        body.billingCycle === 'HALF_YEARLY' ||
        body.billingCycle === 'ANNUAL'
          ? (body.billingCycle as BillingCycle)
          : undefined;
      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.confirmAdmissionAndAllocateBed({
          applicationId,
          actorUserId: session.userId,
          buildingId:
            typeof body.buildingId === 'string' ? body.buildingId : '',
          floorLabel:
            typeof body.floorLabel === 'string' ? body.floorLabel : null,
          roomId: typeof body.roomId === 'string' ? body.roomId : '',
          bedId: typeof body.bedId === 'string' ? body.bedId : undefined,
          bedIds: Array.isArray(body.bedIds)
            ? body.bedIds.filter((v): v is string => typeof v === 'string')
            : undefined,
          feePlanId:
            typeof body.feePlanId === 'string' ? body.feePlanId : null,
          billingCycle: cycle,
          startDate: typeof body.startDate === 'string' ? body.startDate : '',
          dueDate: typeof body.dueDate === 'string' ? body.dueDate : undefined,
          finalPricePaise:
            typeof body.finalPricePaise === 'number'
              ? body.finalPricePaise
              : undefined,
          priceAdjustmentReason:
            typeof body.priceAdjustmentReason === 'string'
              ? body.priceAdjustmentReason
              : null,
          requestedAdvancePaise:
            typeof body.requestedAdvancePaise === 'number'
              ? body.requestedAdvancePaise
              : undefined,
          confirmExplicit: Boolean(body.confirmExplicit),
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
          notes: typeof body.notes === 'string' ? body.notes : null,
          originBaseUrl: resolveOriginBaseUrl(c),
          requestId: c.get('requestId'),
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/approve',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      await runWithTenantAdmissions(c, (adm) =>
        adm.approveApplication({
          applicationId,
          actorUserId: session.userId,
        })
      );
      return c.json({ ok: false }, 400);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/reject',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body = await readJsonBody(c.req.raw);
      const application = await runWithTenantAdmissions(c, (adm) =>
        adm.rejectApplication({
          applicationId,
          actorUserId: session.userId,
          reason: typeof body.reason === 'string' ? body.reason : '',
          confirmPostApproval: body.confirmPostApproval === true,
        })
      );
      return c.json({ application });
    }
  );

  routes.delete(
    '/admin/applications/:applicationId',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      let reason: string | null = null;
      try {
        const text = await c.req.raw.text();
        if (text.trim()) {
          const parsed = JSON.parse(text) as Record<string, unknown>;
          if (typeof parsed.reason === 'string') {
            reason = parsed.reason;
          }
        }
      } catch {
        throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
      }

      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.deleteApplication({
          applicationId,
          actorUserId: session.userId,
          reason,
        })
      );
      return c.json(result);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/request-correction',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body = await readJsonBody(c.req.raw);
      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.requestApplicationCorrection({
          applicationId,
          actorUserId: session.userId,
          requestedFields: Array.isArray(body.requestedFields)
            ? body.requestedFields.filter(
                (v): v is string => typeof v === 'string'
              )
            : [],
          reason: typeof body.reason === 'string' ? body.reason : '',
          originBaseUrl: resolveOriginBaseUrl(c),
          expiresHours:
            typeof body.expiresHours === 'number'
              ? body.expiresHours
              : undefined,
        })
      );
      return c.json(result);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/reissue-correction',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body: Record<string, unknown> = await readJsonBody(c.req.raw).catch(
        () => ({})
      );
      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.reissueCorrectionLink({
          applicationId,
          actorUserId: session.userId,
          originBaseUrl: resolveOriginBaseUrl(c),
          expiresHours:
            typeof body.expiresHours === 'number'
              ? body.expiresHours
              : undefined,
        })
      );
      return c.json(result);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/invite',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body: Record<string, unknown> = await readJsonBody(c.req.raw).catch(
        () => ({})
      );
      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.createOrResendStudentInvitation({
          applicationId,
          actorUserId: session.userId,
          originBaseUrl: resolveOriginBaseUrl(c),
          expiresHours:
            typeof body.expiresHours === 'number'
              ? body.expiresHours
              : undefined,
        })
      );
      return c.json(result, 201);
    }
  );

  routes.post(
    '/admin/applications/:applicationId/reset-password',
    adminGuard,
    requireCsrf,
    async (c) => {
      const session = c.get('tenantSession')!;
      const applicationId = c.req.param('applicationId');
      const body: Record<string, unknown> = await readJsonBody(c.req.raw).catch(
        () => ({})
      );
      const result = await runWithTenantAdmissions(c, (adm) =>
        adm.resetStudentPassword({
          applicationId,
          actorUserId: session.userId,
          originBaseUrl: resolveOriginBaseUrl(c),
          temporaryPassword:
            typeof body.temporaryPassword === 'string'
              ? body.temporaryPassword
              : undefined,
        })
      );
      c.header('Cache-Control', 'no-store');
      return c.json(result, 200);
    }
  );

  // --- Temporary Bed Reservations & Dedicated Allocation ---

  routes.get('/admin/reservations', adminGuard, async (c) => {
    const reservations = await runWithTenantAdmissions(c, (adm) =>
      adm.listReservations()
    );
    return c.json({ reservations });
  });

  routes.post('/admin/reservations', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const reservation = await runWithTenantAdmissions(c, (adm) =>
      adm.createBedReservation({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        bedId: typeof body.bedId === 'string' ? body.bedId : '',
        hoursValid:
          typeof body.hoursValid === 'number' ? body.hoursValid : undefined,
        notes: typeof body.notes === 'string' ? body.notes : null,
      })
    );
    return c.json({ reservation }, 201);
  });

  routes.post(
    '/admin/reservations/:reservationId/release',
    adminGuard,
    requireCsrf,
    async (c) => {
      const reservationId = c.req.param('reservationId');
      const reservation = await runWithTenantAdmissions(c, (adm) =>
        adm.releaseReservation(reservationId)
      );
      return c.json({ reservation });
    }
  );

  routes.post('/admin/allocations/preview', adminGuard, requireCsrf, async (c) => {
    const body = await readJsonBody(c.req.raw);
    const preview = await runWithTenantAdmissions(c, (adm) =>
      adm.previewConfirmedAllocation({
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        bedId: typeof body.bedId === 'string' ? body.bedId : '',
        feePlanId: typeof body.feePlanId === 'string' ? body.feePlanId : '',
        startDate: typeof body.startDate === 'string' ? body.startDate : '',
      })
    );
    return c.json({ preview });
  });

  routes.post('/admin/allocations/confirm', adminGuard, requireCsrf, async (c) => {
    const session = c.get('tenantSession')!;
    const body = await readJsonBody(c.req.raw);
    const result = await runWithTenantAdmissions(c, (adm) =>
      adm.confirmBedAllocationAndInvoice({
        actorUserId: session.userId,
        studentId: typeof body.studentId === 'string' ? body.studentId : '',
        bedId: typeof body.bedId === 'string' ? body.bedId : '',
        feePlanId: typeof body.feePlanId === 'string' ? body.feePlanId : '',
        startDate: typeof body.startDate === 'string' ? body.startDate : '',
        dueDate: typeof body.dueDate === 'string' ? body.dueDate : '',
        idempotencyKey:
          typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
        notes: typeof body.notes === 'string' ? body.notes : null,
        requestId: c.get('requestId'),
      })
    );
    return c.json(result, 201);
  });

  routes.get('/admin/alerts', adminGuard, async (c) => {
    const alerts = await runWithTenantAdmissions(c, (adm) =>
      adm.listAdminNotifications()
    );
    return c.json({ alerts });
  });

  routes.post(
    '/admin/alerts/:alertId/read',
    adminGuard,
    requireCsrf,
    async (c) => {
      const alertId = c.req.param('alertId');
      await runWithTenantAdmissions(c, (adm) =>
        adm.markAdminNotificationRead(alertId)
      );
      return c.json({ ok: true });
    }
  );

  // =========================================================================
  // STUDENT PORTAL SELF VIEW
  // =========================================================================

  routes.get('/student/portal', async (c) => {
    await requireStudentSession(c, async () => {
      const session = c.get('tenantSession')!;
      assertResetCompleted(session);
      const snapshot = await runWithTenantAdmissions(c, (adm) =>
        adm.getStudentPortalSnapshot(session.userId)
      );
      c.res = c.json(snapshot);
    });
    return c.res;
  });

  routes.patch('/student/profile', async (c) => {
    await requireStudentSession(c, async () => {
      await requireCsrf(c, async () => {
        const session = c.get('tenantSession')!;
        assertResetCompleted(session);
        throw new AppError(
          'FORBIDDEN',
          'Students cannot edit profile identity details. Contact your Hostel Admin.',
          403
        );
      });
    });
    return c.res;
  });

  routes.get('/student/documents/:documentId', async (c) => {
    await requireStudentSession(c, async () => {
      const session = c.get('tenantSession')!;
      assertResetCompleted(session);
      const documentId = c.req.param('documentId');
      const doc = await runWithTenantAdmissions(c, (adm) =>
        adm.downloadStudentOwnDocument({
          userId: session.userId,
          documentId,
        })
      );
      c.res = new Response(doc.bytes.buffer.slice(0) as ArrayBuffer, {
        status: 200,
        headers: {
          'Content-Type': doc.mimeType,
          'Content-Disposition': buildSafeContentDisposition(
            'inline',
            doc.fileName
          ),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      });
    });
    return c.res;
  });
}
