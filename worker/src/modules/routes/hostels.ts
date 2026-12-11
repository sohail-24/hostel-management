import { Hono, type Context } from 'hono';
import {
  createRequirePlatformCsrf,
  createRequirePlatformSession,
  type PlatformAuthServiceProvider,
} from '@worker/middleware/auth-session';
import type { DomainVerificationService } from '@worker/modules/domains/verification.service';
import type { HostelAdminBootstrapService } from '@worker/modules/hostels/admin-bootstrap.service';
import type { HostelTenantDatabaseService } from '@worker/modules/hostels/database.service';
import type { SupportedHostelIntegrationProvider } from '@worker/modules/hostels/integrations.repository';
import type { HostelIntegrationService } from '@worker/modules/hostels/integrations.service';
import type { HostelRegistryService } from '@worker/modules/hostels/registry.service';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

export type HostelRegistryServiceProvider = (
  c: Context<AppEnv>
) => Promise<HostelRegistryService>;

export type TenantDatabaseServiceProvider = (
  c: Context<AppEnv>
) => Promise<HostelTenantDatabaseService>;

export type HostelAdminBootstrapServiceProvider = (
  c: Context<AppEnv>
) => Promise<HostelAdminBootstrapService>;

export type HostelIntegrationServiceProvider = (
  c: Context<AppEnv>
) => Promise<HostelIntegrationService>;

export type DomainVerificationServiceProvider = (
  c: Context<AppEnv>
) => Promise<DomainVerificationService>;

async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('INVALID_REQUEST', 'Invalid JSON request body.', 400);
  }
}

function readOptionalStringField(
  body: Record<string, unknown>,
  key: string
): string | null | undefined {
  if (!(key in body)) return undefined;
  const val = body[key];
  if (val === null) return null;
  if (typeof val === 'string') return val;
  throw new AppError(
    'INVALID_INPUT',
    `Field "${key}" must be a string or null.`,
    400
  );
}

const PROVIDER_PARAM_MAP: Record<string, SupportedHostelIntegrationProvider> = {
  resend: 'RESEND',
  RESEND: 'RESEND',
  razorpay: 'RAZORPAY_STUDENT_FEES',
  RAZORPAY_STUDENT_FEES: 'RAZORPAY_STUDENT_FEES',
  whatsapp: 'WHATSAPP_BUSINESS',
  WHATSAPP_BUSINESS: 'WHATSAPP_BUSINESS',
  r2: 'CLOUDFLARE_R2',
  CLOUDFLARE_R2: 'CLOUDFLARE_R2',
};

/**
 * Super Master Hostel Registry, Tenant DB Verification/Migration, Initial Admin Bootstrap,
 * and Per-Hostel Integrations API routes (`/api/platform/hostels/*`).
 * Protected by Control Plane isolation, authenticated SUPER_MASTER session,
 * and double-submit CSRF enforcement on all state-changing routes.
 */
export function createPlatformHostelRoutes(
  getAuthService: PlatformAuthServiceProvider,
  getHostelService: HostelRegistryServiceProvider,
  extraProviders?: {
    getTenantDbService?: TenantDatabaseServiceProvider;
    getAdminBootstrapService?: HostelAdminBootstrapServiceProvider;
    getIntegrationService?: HostelIntegrationServiceProvider;
    getDomainVerificationService?: DomainVerificationServiceProvider;
  }
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const requireSession = createRequirePlatformSession(getAuthService);
  const requireCsrf = createRequirePlatformCsrf();

  routes.use('*', requireSession, requireCsrf);

  routes.get('/', async (c) => {
    const hostelService = await getHostelService(c);
    const result = await hostelService.listHostels({
      search: c.req.query('search'),
      statusFilter: c.req.query('status'),
    });
    return c.json(result);
  });

  routes.post('/', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonObject(c.req.raw);
    const hostelService = await getHostelService(c);

    const result = await hostelService.createHostel({
      actorUserId: session.userId,
      hostelName: typeof body.hostelName === 'string' ? body.hostelName : '',
      hostelSlug: typeof body.hostelSlug === 'string' ? body.hostelSlug : '',
      description: readOptionalStringField(body, 'description'),
      contactEmail: readOptionalStringField(body, 'contactEmail'),
      contactPhone: readOptionalStringField(body, 'contactPhone'),
      address: readOptionalStringField(body, 'address'),
      primaryColor: readOptionalStringField(body, 'primaryColor'),
      secondaryColor: readOptionalStringField(body, 'secondaryColor'),
      logoUrl: readOptionalStringField(body, 'logoUrl'),
      customDomain: readOptionalStringField(body, 'customDomain'),
      connectionUrl: readOptionalStringField(body, 'connectionUrl'),
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });

    return c.json(result, 201);
  });

  routes.get('/:hostelId', async (c) => {
    const hostelService = await getHostelService(c);
    const details = await hostelService.getHostelDetails(
      c.req.param('hostelId')
    );
    return c.json(details);
  });

  routes.patch('/:hostelId', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonObject(c.req.raw);
    const hostelService = await getHostelService(c);

    const result = await hostelService.updateHostel({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      hostelName:
        typeof body.hostelName === 'string' ? body.hostelName : undefined,
      hostelSlug:
        typeof body.hostelSlug === 'string' ? body.hostelSlug : undefined,
      description: readOptionalStringField(body, 'description'),
      contactEmail: readOptionalStringField(body, 'contactEmail'),
      contactPhone: readOptionalStringField(body, 'contactPhone'),
      address: readOptionalStringField(body, 'address'),
      primaryColor: readOptionalStringField(body, 'primaryColor'),
      secondaryColor: readOptionalStringField(body, 'secondaryColor'),
      logoUrl: readOptionalStringField(body, 'logoUrl'),
      customDomain: readOptionalStringField(body, 'customDomain'),
      connectionUrl: readOptionalStringField(body, 'connectionUrl'),
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });

    return c.json(result);
  });

  routes.post('/:hostelId/activate', async (c) => {
    const session = c.get('platformSession')!;
    const hostelService = await getHostelService(c);
    const hostel = await hostelService.activateHostel({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json({ hostel });
  });

  routes.post('/:hostelId/deactivate', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonObject(c.req.raw);
    const hostelService = await getHostelService(c);
    const hostel = await hostelService.deactivateHostel({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      confirm: body.confirm === true,
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json({ hostel });
  });

  // PART A — Tenant Database Verification & Migration
  if (extraProviders?.getTenantDbService) {
    const getTenantDbService = extraProviders.getTenantDbService;

    routes.post('/:hostelId/database/verify', async (c) => {
      const session = c.get('platformSession')!;
      const dbService = await getTenantDbService(c);
      const report = await dbService.verifyHostelDatabase({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json({ verification: report });
    });

    routes.post('/:hostelId/database/migrate', async (c) => {
      const session = c.get('platformSession')!;
      const dbService = await getTenantDbService(c);
      const result = await dbService.migrateHostelDatabase({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result);
    });
  }

  // PART B — Initial Hostel Admin Bootstrap & Password Reset
  if (extraProviders?.getAdminBootstrapService) {
    const getAdminBootstrapService = extraProviders.getAdminBootstrapService;

    routes.get('/:hostelId/admin', async (c) => {
      const service = await getAdminBootstrapService(c);
      const result = await service.getInitialAdminStatus(
        c.req.param('hostelId')
      );
      return c.json(result);
    });

    routes.post('/:hostelId/admin/bootstrap', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getAdminBootstrapService(c);
      const result = await service.createInitialAdmin({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        email: typeof body.email === 'string' ? body.email : '',
        temporaryPassword:
          typeof body.temporaryPassword === 'string'
            ? body.temporaryPassword
            : '',
        confirmPassword:
          typeof body.confirmPassword === 'string' ? body.confirmPassword : '',
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result, 201);
    });

    routes.post('/:hostelId/admin/reset-password', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getAdminBootstrapService(c);
      const result = await service.resetInitialAdminPassword({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        temporaryPassword:
          typeof body.temporaryPassword === 'string'
            ? body.temporaryPassword
            : '',
        confirmPassword:
          typeof body.confirmPassword === 'string' ? body.confirmPassword : '',
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result);
    });
  }

  // PART C — Per-Hostel Integrations & Secrets
  if (extraProviders?.getIntegrationService) {
    const getIntegrationService = extraProviders.getIntegrationService;

    routes.get('/:hostelId/integrations', async (c) => {
      const service = await getIntegrationService(c);
      const result = await service.getHostelIntegrations(
        c.req.param('hostelId')
      );
      return c.json(result);
    });

    routes.put('/:hostelId/integrations/resend', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getIntegrationService(c);
      const resend = await service.saveResendIntegration({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
        senderEmail:
          typeof body.senderEmail === 'string' ? body.senderEmail : '',
        senderName: typeof body.senderName === 'string' ? body.senderName : '',
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json({ resend });
    });

    routes.post('/:hostelId/integrations/resend/test', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getIntegrationService(c);
      const result = await service.testResendIntegration({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        recipientEmail:
          typeof body.recipientEmail === 'string' ? body.recipientEmail : '',
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result);
    });

    routes.put('/:hostelId/integrations/razorpay', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getIntegrationService(c);
      const mode = body.mode === 'LIVE' ? 'LIVE' : 'TEST';
      const razorpay = await service.saveRazorpayIntegration({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        mode,
        keyId: typeof body.keyId === 'string' ? body.keyId : undefined,
        keySecret:
          typeof body.keySecret === 'string' ? body.keySecret : undefined,
        webhookSecret:
          typeof body.webhookSecret === 'string'
            ? body.webhookSecret
            : undefined,
        activeMode: body.activeMode === 'LIVE' ? 'LIVE' : undefined,
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json({ razorpay });
    });

    routes.post('/:hostelId/integrations/razorpay/test', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getIntegrationService(c);
      const mode = body.mode === 'LIVE' ? 'LIVE' : 'TEST';
      const result = await service.verifyRazorpayIntegration({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        mode,
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result);
    });

    routes.put('/:hostelId/integrations/whatsapp', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getIntegrationService(c);
      const whatsapp = await service.saveWhatsAppIntegration({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        phoneNumberId: readOptionalStringField(body, 'phoneNumberId'),
        businessAccountId: readOptionalStringField(body, 'businessAccountId'),
        accessToken:
          typeof body.accessToken === 'string' ? body.accessToken : undefined,
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json({ whatsapp });
    });

    routes.put('/:hostelId/integrations/r2', async (c) => {
      const session = c.get('platformSession')!;
      const body = await readJsonObject(c.req.raw);
      const service = await getIntegrationService(c);
      const quotaMb =
        typeof body.quotaMb === 'number'
          ? body.quotaMb
          : Number(body.quotaMb);
      const cloudflareR2 = await service.updateCloudflareR2Policy({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        quotaMb,
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json({ cloudflareR2 });
    });

    routes.delete('/:hostelId/integrations/:provider', async (c) => {
      const session = c.get('platformSession')!;
      const rawProvider = c.req.param('provider');
      const provider = PROVIDER_PARAM_MAP[rawProvider];
      if (!provider) {
        throw new AppError(
          'INVALID_INPUT',
          `Unsupported integration provider "${rawProvider}".`,
          400
        );
      }

      const modeQuery = c.req.query('mode');
      const razorpayMode =
        modeQuery === 'TEST' || modeQuery === 'LIVE' ? modeQuery : undefined;

      const service = await getIntegrationService(c);
      const result = await service.removeIntegration({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        provider,
        razorpayMode,
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result);
    });
  }

  // Domain Ownership Verification (DNS TXT proof)
  if (extraProviders?.getDomainVerificationService) {
    const getDomainVerificationService =
      extraProviders.getDomainVerificationService;

    routes.get('/:hostelId/domain/verification', async (c) => {
      const service = await getDomainVerificationService(c);
      const challenge = await service.getVerificationChallenge(
        c.req.param('hostelId')
      );
      return c.json({ challenge });
    });

    routes.post('/:hostelId/domain/verify', async (c) => {
      const session = c.get('platformSession')!;
      const service = await getDomainVerificationService(c);
      const result = await service.verifyDomainOwnership({
        actorUserId: session.userId,
        hostelId: c.req.param('hostelId'),
        requestId: c.get('requestId'),
        sourceIp: c.req.header('cf-connecting-ip') ?? null,
      });
      return c.json(result);
    });
  }

  return routes;
}
