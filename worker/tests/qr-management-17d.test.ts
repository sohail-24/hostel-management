import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { HostelAdmissionsService } from '../src/modules/admissions/admissions.service';
import type {
  AdmissionQrTokenRecord,
  AdmissionsStore,
  StudentApplicationRecord,
} from '../src/modules/admissions/admissions.repository';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');

function createInMemoryQrStore() {
  const qrTokens = new Map<string, AdmissionQrTokenRecord>();
  const applications = new Map<string, StudentApplicationRecord>();
  let seq = 1;

  const store: Partial<AdmissionsStore> = {
    async listQrTokens() {
      return [...qrTokens.values()];
    },
    async findQrById(id: string) {
      return qrTokens.get(id) ?? null;
    },
    async findQrByTokenHash(tokenHash: string) {
      for (const qr of qrTokens.values()) {
        if (qr.tokenHash === tokenHash) return qr;
      }
      return null;
    },
    async findActivePermanentQr() {
      for (const qr of qrTokens.values()) {
        if (qr.tokenType === 'PERMANENT' && qr.status !== 'REVOKED') return qr;
      }
      return null;
    },
    async createQrToken(input) {
      const id = `qr-${seq++}`;
      const record: AdmissionQrTokenRecord = {
        id,
        tokenType: input.tokenType,
        publicToken: input.publicToken,
        tokenHash: input.tokenHash,
        campaignName: input.campaignName,
        description: input.description,
        startsAt: input.startsAt,
        expiresAt: input.expiresAt,
        status: 'ACTIVE',
        submissionCount: 0,
        lastSubmittedAt: null,
        internalNotes: input.internalNotes,
        createdByUserId: input.createdByUserId,
        createdAt: input.now,
        updatedAt: input.now,
      };
      qrTokens.set(id, record);
      return record;
    },
    async updateQrToken(id, patch) {
      const existing = qrTokens.get(id);
      if (!existing) throw new Error(`QR ${id} not found`);
      const updated: AdmissionQrTokenRecord = {
        ...existing,
        ...patch,
        updatedAt: patch.updatedAt ?? new Date(),
      };
      qrTokens.set(id, updated);
      return updated;
    },
    async deleteQrTokenById(id: string) {
      const existing = qrTokens.get(id);
      if (!existing || existing.tokenType !== 'CAMPAIGN') return false;
      qrTokens.delete(id);
      // Simulate ON DELETE SET NULL on student_applications.qr_token_id
      for (const [appId, app] of applications.entries()) {
        if (app.qrTokenId === id) {
          applications.set(appId, { ...app, qrTokenId: null });
        }
      }
      return true;
    },
  };

  return {
    store: store as AdmissionsStore,
    qrTokens,
    applications,
  };
}

describe('Stage 17D — QR Management UI Redesign & Campaign Delete Functionality', () => {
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

  it('rotates a campaign QR token in place, invalidates the old token, and protects permanent QR', async () => {
    const { store } = createInMemoryQrStore();
    const service = new HostelAdmissionsService(
      store,
      {} as never,
      {} as never,
      {
        tenantId: 'tenant-1',
        tenantSlug: 'sohail-student-residency',
        r2StoragePrefix: 'hostels/tenant-1',
      }
    );

    const overview = await service.listQrManagementOverview('admin-1');
    const permanent = overview.permanentQr;

    await expect(
      service.rotateCampaignQr(permanent.id, 'admin-1')
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN_TYPE',
      statusCode: 400,
    });

    const campaign = await service.createCampaignQr({
      actorUserId: 'admin-1',
      campaignName: 'July 2026 Intake',
      description: 'Engineering batch',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    const oldToken = campaign.publicToken;
    const oldHash = campaign.tokenHash;

    const rotated = await service.rotateCampaignQr(campaign.id, 'admin-1');
    expect(rotated.id).toBe(campaign.id);
    expect(rotated.campaignName).toBe('July 2026 Intake');
    expect(rotated.publicToken).not.toBe(oldToken);
    expect(rotated.tokenHash).not.toBe(oldHash);
    expect(rotated.status).toBe('ACTIVE');

    expect(await store.findQrByTokenHash(oldHash)).toBeNull();
    expect(await store.findQrByTokenHash(rotated.tokenHash)).not.toBeNull();

    await service.updateQrStatus({
      qrId: campaign.id,
      status: 'REVOKED',
      actorUserId: 'admin-1',
    });
    await expect(
      service.rotateCampaignQr(campaign.id, 'admin-1')
    ).rejects.toMatchObject({
      code: 'QR_REVOKED',
      statusCode: 409,
    });
  });

  it('deletes a campaign QR safely while preserving linked applications and blocking permanent QR deletion', async () => {
    const { store, applications } = createInMemoryQrStore();
    const service = new HostelAdmissionsService(
      store,
      {} as never,
      {} as never,
      {
        tenantId: 'tenant-1',
        tenantSlug: 'sohail-student-residency',
        r2StoragePrefix: 'hostels/tenant-1',
      }
    );

    const overview = await service.listQrManagementOverview('admin-1');

    await expect(
      service.deleteCampaignQr(overview.permanentQr.id, 'admin-1')
    ).rejects.toMatchObject({
      code: 'PERMANENT_QR_PROTECTED',
      statusCode: 400,
    });

    const campaign = await service.createCampaignQr({
      actorUserId: 'admin-1',
      campaignName: 'Fall Drive 2026',
      expiresAt: '2027-02-01T00:00:00.000Z',
    });

    applications.set('app-1', {
      id: 'app-1',
      applicationRef: 'APP-202612-100001',
      qrTokenId: campaign.id,
      sourceType: 'CAMPAIGN_QR',
      campaignNameSnapshot: campaign.campaignName,
      fullName: 'Aarav Sharma',
      dateOfBirth: '2003-04-10',
      gender: 'MALE',
      mobile: '9876543210',
      email: 'aarav@example.com',
      residentialAddress: 'Bengaluru',
      identityDocType: 'AADHAAR',
      identityDocNumberMasked: 'XXXX-XXXX-1234',
      status: 'APPROVED',
      duplicateWarningJson: null,
      submissionIdempotencyKey: null,
      versionNumber: 1,
      submittedAt: new Date(),
      reviewedByUserId: 'admin-1',
      reviewedAt: new Date(),
      approvedByUserId: 'admin-1',
      approvedAt: new Date(),
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionReason: null,
      linkedStudentId: 'stu-1',
      deletedAt: null,
      deletedByUserId: null,
      deletionReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const deleted = await service.deleteCampaignQr(campaign.id, 'admin-1');
    expect(deleted).toEqual({
      deleted: true,
      id: campaign.id,
      campaignName: 'Fall Drive 2026',
    });

    // Reloading / 15s sync overview no longer returns deleted campaign
    const afterOverview = await service.listQrManagementOverview('admin-1');
    expect(afterOverview.campaigns.map((c) => c.id)).not.toContain(campaign.id);

    // Linked application & student reference remain completely intact with qrTokenId set to null
    const preservedApp = applications.get('app-1');
    expect(preservedApp).toBeDefined();
    expect(preservedApp?.linkedStudentId).toBe('stu-1');
    expect(preservedApp?.campaignNameSnapshot).toBe('Fall Drive 2026');
    expect(preservedApp?.qrTokenId).toBeNull();

    // Old campaign registration link is permanently invalid
    await expect(
      service.resolvePublicQrRegistration(campaign.publicToken)
    ).rejects.toMatchObject({
      code: 'INVALID_QR_TOKEN',
      statusCode: 404,
    });
  });

  it('exposes rotateCampaignQr and deleteCampaignQr in the frontend API client and renders Stage 17D UI rules', async () => {
    const { createHostelAdmissionsApi } = await viteServer.ssrLoadModule(
      '/src/lib/admissions-api.ts'
    );
    const api = createHostelAdmissionsApi(
      'sohail-student-residency',
      'csrf-test'
    );
    expect(typeof api.rotateCampaignQr).toBe('function');
    expect(typeof api.deleteCampaignQr).toBe('function');

    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    // Task 1: Unread alerts restricted to Applications Queue only
    expect(panelSource).toContain(
      "subTab === 'applications' && (\n        <section\n          aria-label=\"Unread Admission Notifications\""
    );

    // Task 2: Redesigned Permanent Hostel Registration QR
    expect(panelSource).toContain('Hostel Registration QR');
    expect(panelSource).toContain('Rotate Permanent QR');
    expect(panelSource).toContain('Prior Rotations');
    expect(panelSource).toContain('Last Submission');

    // Task 3 & 4: Campaign QR Directory actions & Delete Campaign modal
    expect(panelSource).toContain('Campaign QR Directory');
    expect(panelSource).toContain('Delete Campaign QR');
    expect(panelSource).toContain('Rotate Campaign QR');
    expect(panelSource).toContain('its registration link will stop working immediately');
    expect(panelSource).toContain(
      'Existing student applications, student profiles, bed'
    );
  });

  it('Stage 17D.1: keeps permanent QR lifetime active, removes its description and Last Submission, and preserves Campaign QR Last Submission + Pause/Resume', async () => {
    const { store } = createInMemoryQrStore();
    const service = new HostelAdmissionsService(
      store,
      {} as never,
      {} as never,
      {
        tenantId: 'tenant-1',
        tenantSlug: 'sohail-student-residency',
        r2StoragePrefix: 'hostels/tenant-1',
      }
    );

    const overview = await service.listQrManagementOverview('admin-1');
    const permanent = overview.permanentQr;
    expect(permanent.status).toBe('ACTIVE');

    // Backend blocks pausing or revoking Permanent QR directly
    await expect(
      service.updateQrStatus({
        qrId: permanent.id,
        status: 'PAUSED',
        actorUserId: 'admin-1',
      })
    ).rejects.toMatchObject({
      code: 'PERMANENT_QR_LIFETIME_ACTIVE',
      statusCode: 400,
    });
    await expect(
      service.updateQrStatus({
        qrId: permanent.id,
        status: 'REVOKED',
        actorUserId: 'admin-1',
      })
    ).rejects.toMatchObject({
      code: 'PERMANENT_QR_LIFETIME_ACTIVE',
      statusCode: 400,
    });

    // Permanent QR rotation still works and keeps new token ACTIVE
    const rotatedPerm = await service.rotatePermanentQr('admin-1');
    expect(rotatedPerm.id).not.toBe(permanent.id);
    expect(rotatedPerm.status).toBe('ACTIVE');
    expect(await store.findQrByTokenHash(permanent.tokenHash)).toMatchObject({
      status: 'REVOKED',
    });

    // Campaign QR pause/resume continues working normally
    const campaign = await service.createCampaignQr({
      actorUserId: 'admin-1',
      campaignName: 'Summer 2027 Intake',
      expiresAt: '2027-08-01T00:00:00.000Z',
    });
    const pausedCamp = await service.updateQrStatus({
      qrId: campaign.id,
      status: 'PAUSED',
      actorUserId: 'admin-1',
    });
    expect(pausedCamp.status).toBe('PAUSED');
    const resumedCamp = await service.updateQrStatus({
      qrId: campaign.id,
      status: 'ACTIVE',
      actorUserId: 'admin-1',
    });
    expect(resumedCamp.status).toBe('ACTIVE');

    // UI structural checks for Permanent QR vs Campaign QR
    const panelSource = await fs.readFile(
      path.resolve(
        REPO_ROOT,
        'src/features/hostel-admin/admissions-qr-panel.tsx'
      ),
      'utf8'
    );

    const permSectionStart = panelSource.indexOf(
      'aria-label="Permanent Hostel Registration QR"'
    );
    const permSectionEnd = panelSource.indexOf('{/* Create Campaign QR */}');
    expect(permSectionStart).toBeGreaterThan(-1);
    expect(permSectionEnd).toBeGreaterThan(permSectionStart);
    const permSection = panelSource.slice(permSectionStart, permSectionEnd);

    expect(permSection).toContain('Hostel Registration QR');
    expect(permSection).toContain('ACTIVE');
    expect(permSection).toContain('Rotate Permanent QR');
    expect(permSection).toContain('Submissions');
    expect(permSection).toContain('Prior Rotations');
    expect(permSection).toContain('grid-cols-2');
    expect(permSection).not.toContain('PauseCircle');
    expect(permSection).not.toContain('PlayCircle');
    expect(permSection).not.toContain('Last Submission');
    expect(permSection).not.toContain(
      'Permanent Hostel Registration QR — always-on intake poster QR'
    );

    const campSectionStart = panelSource.indexOf(
      'aria-label="Campaign QR Directory"'
    );
    expect(campSectionStart).toBeGreaterThan(-1);
    const campSection = panelSource.slice(campSectionStart);

    expect(campSection).toContain('Last Submission');
    expect(campSection).toContain('No submissions yet');
    expect(campSection).toContain('PauseCircle');
    expect(campSection).toContain('PlayCircle');
    expect(campSection).toContain('grid-cols-2 gap-2 sm:grid-cols-4');
  });
});
