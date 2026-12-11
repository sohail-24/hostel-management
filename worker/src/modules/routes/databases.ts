import { Hono, type Context } from 'hono';
import {
  createRequirePlatformCsrf,
  createRequirePlatformSession,
  type PlatformAuthServiceProvider,
} from '@worker/middleware/auth-session';
import type { HostelDatabaseRegistryService } from '@worker/modules/databases/registry.service';
import type { AppEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

export type DatabaseRegistryServiceProvider = (
  c: Context<AppEnv>
) => Promise<HostelDatabaseRegistryService>;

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

/**
 * Super Master Combined Database Management API routes (`/api/platform/databases/*`).
 * Requires Control Plane host + authenticated SUPER_MASTER session + CSRF on all mutations.
 */
export function createPlatformDatabaseRoutes(
  getAuthService: PlatformAuthServiceProvider,
  getDbService: DatabaseRegistryServiceProvider
): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const requireSession = createRequirePlatformSession(getAuthService);
  const requireCsrf = createRequirePlatformCsrf();

  routes.use('*', requireSession, requireCsrf);

  routes.get('/overview', async (c) => {
    const session = c.get('platformSession')!;
    const dbService = await getDbService(c);
    const overview = await dbService.getCombinedOverview({
      actorUserId: session.userId,
      search: c.req.query('search'),
      statusFilter: c.req.query('status'),
    });
    return c.json(overview);
  });

  routes.post('/platform/test', async (c) => {
    const session = c.get('platformSession')!;
    const dbService = await getDbService(c);
    const platformDatabase = await dbService.checkAndRecordPlatformHealth({
      actorUserId: session.userId,
      recordAudit: true,
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json({ platformDatabase });
  });

  routes.get('/platform/history', async (c) => {
    const dbService = await getDbService(c);
    const history = await dbService.getPlatformHistory();
    return c.json(history);
  });

  routes.post('/hostels', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonObject(c.req.raw);
    const dbService = await getDbService(c);

    const result = await dbService.registerHostelDatabase({
      actorUserId: session.userId,
      hostelName: typeof body.hostelName === 'string' ? body.hostelName : '',
      hostelSlug: typeof body.hostelSlug === 'string' ? body.hostelSlug : '',
      connectionUrl:
        typeof body.connectionUrl === 'string' ? body.connectionUrl : '',
      description:
        typeof body.description === 'string' ? body.description : undefined,
      activateIfCompatible:
        typeof body.activateIfCompatible === 'boolean'
          ? body.activateIfCompatible
          : true,
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });

    return c.json(result, 201);
  });

  routes.get('/hostels/:hostelId', async (c) => {
    const dbService = await getDbService(c);
    const details = await dbService.getHostelDetails(c.req.param('hostelId'));
    return c.json(details);
  });

  routes.get('/hostels/:hostelId/history', async (c) => {
    const dbService = await getDbService(c);
    const details = await dbService.getHostelDetails(c.req.param('hostelId'));
    return c.json({
      healthHistory: details.healthHistory,
      auditLogs: details.auditLogs,
    });
  });

  routes.post('/hostels/:hostelId/test', async (c) => {
    const session = c.get('platformSession')!;
    const dbService = await getDbService(c);
    const result = await dbService.testHostelConnection({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json(result);
  });

  routes.patch('/hostels/:hostelId', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonObject(c.req.raw);
    const dbService = await getDbService(c);
    const result = await dbService.updateHostelDatabase({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      hostelName:
        typeof body.hostelName === 'string' ? body.hostelName : undefined,
      description:
        typeof body.description === 'string' || body.description === null
          ? (body.description as string | null)
          : undefined,
      connectionUrl:
        typeof body.connectionUrl === 'string' ? body.connectionUrl : undefined,
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json(result);
  });

  routes.post('/hostels/:hostelId/disable', async (c) => {
    const session = c.get('platformSession')!;
    const body = await readJsonObject(c.req.raw);
    const dbService = await getDbService(c);
    const hostel = await dbService.disableHostelDatabase({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      confirm: body.confirm === true,
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json({ hostel });
  });

  routes.post('/hostels/:hostelId/enable', async (c) => {
    const session = c.get('platformSession')!;
    const dbService = await getDbService(c);
    const hostel = await dbService.enableHostelDatabase({
      actorUserId: session.userId,
      hostelId: c.req.param('hostelId'),
      requestId: c.get('requestId'),
      sourceIp: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json({ hostel });
  });

  return routes;
}
