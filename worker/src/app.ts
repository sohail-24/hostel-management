import { Hono } from 'hono';
import { parseWorkerConfig } from '@worker/config/env';
import { ROUTE_PREFIXES } from '@worker/config/platform';
import { DatabaseConnectionManager } from '@worker/database/connection-manager';
import type {
  PlatformAuthServiceProvider,
  TenantAuthServiceRunner,
} from '@worker/middleware/auth-session';
import {
  createDevTenantResolverMiddleware,
  createDomainResolverMiddleware,
  type DomainRegistryProvider,
} from '@worker/middleware/domain-resolver';
import { requestIdMiddleware } from '@worker/middleware/request-id';
import { DrizzlePlatformAuthRepository } from '@worker/modules/auth/platform-auth.repository';
import { SuperMasterAuthService } from '@worker/modules/auth/super-master-auth.service';
import { DrizzleTenantAuthRepository } from '@worker/modules/auth/tenant-auth.repository';
import { TenantAuthService } from '@worker/modules/auth/tenant-auth.service';
import { DatabaseHealthService } from '@worker/modules/databases/health.service';
import { DrizzleDatabaseRegistryRepository } from '@worker/modules/databases/registry.repository';
import { HostelDatabaseRegistryService } from '@worker/modules/databases/registry.service';
import { DrizzleDomainRegistryRepository } from '@worker/modules/domains/repository';
import { DomainVerificationService } from '@worker/modules/domains/verification.service';
import { DrizzleHostelRegistryRepository } from '@worker/modules/hostels/registry.repository';
import { HostelRegistryService } from '@worker/modules/hostels/registry.service';
import { HostelTenantDatabaseService } from '@worker/modules/hostels/database.service';
import { HostelAdminBootstrapService } from '@worker/modules/hostels/admin-bootstrap.service';
import { DrizzleHostelIntegrationRepository } from '@worker/modules/hostels/integrations.repository';
import { HostelIntegrationService } from '@worker/modules/hostels/integrations.service';
import type { DatabaseRegistryServiceProvider } from '@worker/modules/routes/databases';
import type {
  DomainVerificationServiceProvider,
  HostelAdminBootstrapServiceProvider,
  HostelIntegrationServiceProvider,
  HostelRegistryServiceProvider,
  TenantDatabaseServiceProvider,
} from '@worker/modules/routes/hostels';
import { createHealthRoutes } from '@worker/modules/routes/health';
import { createPlatformRoutes } from '@worker/modules/routes/platform';
import type {
  HostelCapacityUsageProvider,
  SubscriptionServiceProvider,
} from '@worker/modules/routes/subscriptions';
import { createTenantRoutes } from '@worker/modules/routes/tenant';
import type { TenantAdmissionsServiceRunner } from '@worker/modules/routes/tenant-admissions';
import type { TenantBillingServiceRunner } from '@worker/modules/routes/tenant-billing';
import { DrizzleAdmissionsRepository } from '@worker/modules/admissions/admissions.repository';
import {
  HostelAdmissionsService,
  type AdmissionDocumentStorageAdapter,
  type AdmissionMailerAdapter,
} from '@worker/modules/admissions/admissions.service';
import { DrizzleHostelBillingRepository } from '@worker/modules/billing/billing.repository';
import { HostelBillingService } from '@worker/modules/billing/billing.service';
import { DrizzleHostelFinanceRepository } from '@worker/modules/finance/finance.repository';
import { HostelFinanceService } from '@worker/modules/finance/finance.service';
import { TenantNotificationService } from '@worker/modules/billing/notification.service';
import { TenantPaymentGatewayService } from '@worker/modules/billing/payment-gateway.service';
import { DrizzleSubscriptionRepository } from '@worker/modules/subscriptions/subscription.repository';
import { PlatformSubscriptionService } from '@worker/modules/subscriptions/subscription.service';
import {
  buildEnvelopeAad,
  decryptSecretEnvelope,
  resolveSecretProvider,
  type SecretProvider,
} from '@worker/modules/secrets';
import {
  DrizzleControlRateLimitStore,
  DrizzleHostelRateLimitStore,
  LoginRateLimiter,
} from '@worker/security/rate-limiter';
import { toSafeErrorMessage } from '@worker/security/error-sanitizer';
import type { AppEnv } from '@worker/types/context';
import { AppError, RateLimitExceededError } from '@worker/types/errors';

export interface AppDependencies {
  readonly secretProvider?: SecretProvider;
  readonly domainRegistryProvider?: DomainRegistryProvider;
  readonly platformAuthServiceProvider?: PlatformAuthServiceProvider;
  readonly tenantAuthServiceRunner?: TenantAuthServiceRunner;
  readonly databaseRegistryServiceProvider?: DatabaseRegistryServiceProvider;
  readonly hostelRegistryServiceProvider?: HostelRegistryServiceProvider;
  readonly tenantDatabaseServiceProvider?: TenantDatabaseServiceProvider;
  readonly hostelAdminBootstrapServiceProvider?: HostelAdminBootstrapServiceProvider;
  readonly hostelIntegrationServiceProvider?: HostelIntegrationServiceProvider;
  readonly domainVerificationServiceProvider?: DomainVerificationServiceProvider;
  readonly subscriptionServiceProvider?: SubscriptionServiceProvider;
  readonly hostelCapacityUsageProvider?: HostelCapacityUsageProvider;
  readonly tenantBillingServiceRunner?: TenantBillingServiceRunner;
  readonly tenantAdmissionsServiceRunner?: TenantAdmissionsServiceRunner;
}

/**
 * Creates the centralized Cloudflare Workers Hono modular monolith application.
 * Resolves Worker `env` bindings per request so local `.dev.vars` and future
 * Cloudflare secrets/R2 bindings work identically in Wrangler and Vitest.
 */
export function createApp(deps: AppDependencies = {}): Hono<AppEnv> {
  const createConnectionManager = (c: { env: AppEnv['Bindings'] }) => {
    const config = parseWorkerConfig(c.env);
    const secretProvider =
      deps.secretProvider ?? resolveSecretProvider(c.env);
    return new DatabaseConnectionManager(
      secretProvider,
      undefined,
      config.controlDbSecretRef
    );
  };

  const defaultDomainRegistryProvider: DomainRegistryProvider = async (c) => {
    const connectionManager = createConnectionManager(c);
    const controlDb = await connectionManager.getControlDatabase();
    return new DrizzleDomainRegistryRepository(controlDb);
  };

  const defaultPlatformAuthServiceProvider: PlatformAuthServiceProvider = async (
    c
  ) => {
    const connectionManager = createConnectionManager(c);
    const controlDb = await connectionManager.getControlDatabase();
    return new SuperMasterAuthService(
      new DrizzlePlatformAuthRepository(controlDb),
      new LoginRateLimiter(new DrizzleControlRateLimitStore(controlDb))
    );
  };

  const defaultTenantAuthServiceRunner: TenantAuthServiceRunner = async (
    c,
    fn
  ) => {
    const tenantContext = c.get('tenantContext')!;
    const connectionManager = createConnectionManager(c);
    return connectionManager.withHostelDatabase(tenantContext, (hostelDb) => {
      const authService = new TenantAuthService(
        new DrizzleTenantAuthRepository(hostelDb),
        new LoginRateLimiter(new DrizzleHostelRateLimitStore(hostelDb))
      );
      return fn(authService);
    });
  };

  const defaultSubscriptionServiceProvider: SubscriptionServiceProvider = async (
    c
  ) => {
    const connectionManager = createConnectionManager(c);
    const controlDb = await connectionManager.getControlDatabase();
    return new PlatformSubscriptionService(
      new DrizzleSubscriptionRepository(controlDb),
      c.env.SECRET_MASTER_KEK_B64?.trim(),
      c.env.SECRET_KEY_VERSION?.trim() || 'v1'
    );
  };

  const defaultHostelCapacityUsageProvider: HostelCapacityUsageProvider = async (
    c,
    hostelId
  ) => {
    try {
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      const hostelRepo = new DrizzleHostelRegistryRepository(controlDb);
      const record = await hostelRepo.findHostelById(hostelId);
      if (
        !record ||
        !record.database ||
        record.database.configStatus === 'DISABLED'
      ) {
        return null;
      }
      const syntheticCtx = {
        plane: 'TENANT_PLANE' as const,
        tenantId: record.hostelId,
        tenantSlug: record.hostelSlug,
        displayName: record.hostelName,
        canonicalDomain:
          record.primaryDomain?.hostname ?? `dev:${record.hostelSlug}`,
        originHost: 'localhost',
        resolutionMode: 'DEV_SLUG' as const,
        tenantStatus: record.hostelStatus,
        domainStatus: record.primaryDomain?.domainStatus ?? 'ACTIVE',
        verificationStatus:
          record.primaryDomain?.verificationStatus ?? 'PENDING',
        r2StoragePrefix: record.r2StoragePrefix,
        databaseConfigurationReference: {
          id: record.database.databaseConfigId,
          neonProjectId: record.database.neonProjectId,
          neonBranchId: null,
          databaseName: record.database.databaseName,
          secretReference: record.database.secretReference,
          encryptedEnvelope: record.database.encryptedEnvelope,
          keyVersion: record.database.keyVersion,
          driverMode: 'NEON_HTTP' as const,
          status: record.database.configStatus,
        },
        resolvedAt: new Date().toISOString(),
      };
      return await connectionManager.withHostelDatabase(
        syntheticCtx,
        async (hostelDb) => {
          const repo = new DrizzleHostelBillingRepository(hostelDb);
          const svc = new HostelBillingService(
            repo,
            new TenantNotificationService(repo)
          );
          return svc.getCapacityUsageSummary();
        }
      );
    } catch {
      return null;
    }
  };

  const defaultTenantBillingServiceRunner: TenantBillingServiceRunner = async (
    c,
    fn
  ) => {
    const tenantContext = c.get('tenantContext')!;
    const connectionManager = createConnectionManager(c);
    const masterKeyB64 = c.env.SECRET_MASTER_KEK_B64?.trim();
    const keyVersion = c.env.SECRET_KEY_VERSION?.trim() || 'v1';
    const secretProvider =
      deps.secretProvider ?? resolveSecretProvider(c.env);
    const controlDb = await connectionManager.getControlDatabase();

    const subscriptionService = deps.subscriptionServiceProvider
      ? await deps.subscriptionServiceProvider(c)
      : new PlatformSubscriptionService(
          new DrizzleSubscriptionRepository(controlDb),
          masterKeyB64,
          keyVersion
        );

    const integrationRepo = new DrizzleHostelIntegrationRepository(controlDb);
    const integrationService = new HostelIntegrationService(
      new DrizzleHostelRegistryRepository(controlDb),
      integrationRepo,
      secretProvider,
      c.env
    );

    const controlManagedGatewayResolver = async (
      provider: 'RAZORPAY' | 'STRIPE' | 'MANUAL_OFFLINE'
    ) => {
      if (provider !== 'RAZORPAY') return null;
      const rec = await integrationRepo.findByHostelAndProvider(
        tenantContext.tenantId,
        'RAZORPAY_STUDENT_FEES'
      );
      if (!rec || rec.status !== 'ACTIVE' || !rec.encryptedEnvelope) {
        return null;
      }
      const meta = (rec.publicMetadata ?? {}) as { activeMode?: 'TEST' | 'LIVE' };
      const mode = meta.activeMode === 'LIVE' ? 'live' : 'test';
      const aad = buildEnvelopeAad(
        'HOSTEL',
        tenantContext.tenantId,
        'RAZORPAY_STUDENT_FEES',
        rec.keyVersion ?? keyVersion
      );
      const decrypted = JSON.parse(
        await decryptSecretEnvelope({
          envelope: rec.encryptedEnvelope,
          masterKeyB64,
          expectedAad: aad,
        })
      ) as {
        test?: { keyId?: string; keySecret?: string; webhookSecret?: string };
        live?: { keyId?: string; keySecret?: string; webhookSecret?: string };
      };
      return {
        configured: true,
        keyId: decrypted[mode]?.keyId,
        keySecret: decrypted[mode]?.keySecret,
        webhookSecret: decrypted[mode]?.webhookSecret,
      };
    };

    const getSafeIntegrationStatus = async () => {
      const overview = await integrationService.getHostelIntegrations(
        tenantContext.tenantId
      );
      return {
        razorpay: overview.razorpay,
        resend: overview.resend,
        whatsapp: overview.whatsapp,
        cloudflareR2: overview.cloudflareR2,
      };
    };

    return connectionManager.withHostelDatabase(tenantContext, (hostelDb) => {
      const repo = new DrizzleHostelBillingRepository(hostelDb);
      const notifications = new TenantNotificationService(repo);
      const gateways = new TenantPaymentGatewayService(
        tenantContext.tenantId,
        repo,
        notifications,
        masterKeyB64,
        keyVersion,
        controlManagedGatewayResolver
      );
      const billing = new HostelBillingService(repo, notifications, {
        tenantId: tenantContext.tenantId,
        entitlements: subscriptionService,
      });
      const financeRepo = new DrizzleHostelFinanceRepository(hostelDb);
      const finance = new HostelFinanceService(financeRepo, repo);
      return fn({
        billing,
        gateways,
        notifications,
        finance,
        subscriptions: subscriptionService,
        getSafeIntegrationStatus,
      });
    });
  };

  const defaultTenantAdmissionsServiceRunner: TenantAdmissionsServiceRunner =
    async (c, fn) => {
      const tenantContext = c.get('tenantContext')!;
      const connectionManager = createConnectionManager(c);
      const masterKeyB64 = c.env.SECRET_MASTER_KEK_B64?.trim();
      const keyVersion = c.env.SECRET_KEY_VERSION?.trim() || 'v1';
      const controlDb = await connectionManager.getControlDatabase();

      const subscriptionService = deps.subscriptionServiceProvider
        ? await deps.subscriptionServiceProvider(c)
        : new PlatformSubscriptionService(
            new DrizzleSubscriptionRepository(controlDb),
            masterKeyB64,
            keyVersion
          );

      const integrationRepo = new DrizzleHostelIntegrationRepository(controlDb);

      const mailer: AdmissionMailerAdapter = {
        async sendMail(input) {
          const rec = await integrationRepo.findByHostelAndProvider(
            tenantContext.tenantId,
            'RESEND'
          );
          if (
            !rec ||
            rec.status !== 'ACTIVE' ||
            !rec.encryptedEnvelope ||
            !masterKeyB64
          ) {
            return {
              ok: false,
              errorSafe:
                'Resend email integration is not active for this hostel.',
            };
          }
          try {
            const aad = buildEnvelopeAad(
              'HOSTEL',
              tenantContext.tenantId,
              'RESEND',
              rec.keyVersion ?? keyVersion
            );
            const decrypted = JSON.parse(
              await decryptSecretEnvelope({
                envelope: rec.encryptedEnvelope,
                masterKeyB64,
                expectedAad: aad,
              })
            ) as { apiKey?: string };
            const meta = (rec.publicMetadata ?? {}) as {
              senderEmail?: string;
              senderName?: string;
            };
            if (!decrypted.apiKey || !meta.senderEmail) {
              return {
                ok: false,
                errorSafe: 'Resend sender configuration is incomplete.',
              };
            }
            const sender = meta.senderName
              ? `${meta.senderName} <${meta.senderEmail}>`
              : meta.senderEmail;
            const res = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${decrypted.apiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: sender,
                to: [input.to],
                subject: input.subject,
                html: input.html,
                text: input.text,
              }),
            });
            if (!res.ok) {
              return {
                ok: false,
                errorSafe: `Email provider returned HTTP ${res.status}.`,
              };
            }
            return { ok: true };
          } catch {
            return {
              ok: false,
              errorSafe: 'Unable to dispatch email via Resend provider.',
            };
          }
        },
      };

      const storage: AdmissionDocumentStorageAdapter = {
        async putObject(key, bytes, contentType) {
          const bucket = c.env.HOSTEL_STORAGE;
          if (!bucket) return 'TENANT_DB_PRIVATE';
          try {
            await bucket.put(key, bytes, {
              httpMetadata: { contentType },
            });
            return 'R2';
          } catch {
            return 'TENANT_DB_PRIVATE';
          }
        },
        async getObject(key) {
          const bucket = c.env.HOSTEL_STORAGE;
          if (!bucket) return null;
          try {
            const obj = await bucket.get(key);
            return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
          } catch {
            return null;
          }
        },
      };

      return connectionManager.withHostelDatabase(tenantContext, (hostelDb) => {
        const billingRepo = new DrizzleHostelBillingRepository(hostelDb);
        const notifications = new TenantNotificationService(billingRepo);
        const billingService = new HostelBillingService(
          billingRepo,
          notifications,
          {
            tenantId: tenantContext.tenantId,
            entitlements: subscriptionService,
          }
        );
        const admissionsRepo = new DrizzleAdmissionsRepository(hostelDb);
        const rateLimiter = new LoginRateLimiter(
          new DrizzleHostelRateLimitStore(hostelDb)
        );
        const admissions = new HostelAdmissionsService(
          admissionsRepo,
          billingRepo,
          billingService,
          {
            tenantId: tenantContext.tenantId,
            tenantSlug: tenantContext.tenantSlug,
            r2StoragePrefix: `hostels/${tenantContext.tenantSlug}/`,
            entitlements: subscriptionService,
            mailer,
            storage,
            rateLimiter,
          }
        );
        return fn(admissions);
      });
    };

  const defaultDatabaseRegistryServiceProvider: DatabaseRegistryServiceProvider =
    async (c) => {
      const secretProvider =
        deps.secretProvider ?? resolveSecretProvider(c.env);
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      return new HostelDatabaseRegistryService(
        new DrizzleDatabaseRegistryRepository(controlDb),
        new DatabaseHealthService(),
        secretProvider,
        c.env
      );
    };

  const defaultHostelRegistryServiceProvider: HostelRegistryServiceProvider =
    async (c) => {
      const secretProvider =
        deps.secretProvider ?? resolveSecretProvider(c.env);
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      return new HostelRegistryService(
        new DrizzleHostelRegistryRepository(controlDb),
        new DatabaseHealthService(),
        secretProvider,
        c.env
      );
    };

  const defaultTenantDatabaseServiceProvider: TenantDatabaseServiceProvider =
    async (c) => {
      const secretProvider =
        deps.secretProvider ?? resolveSecretProvider(c.env);
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      return new HostelTenantDatabaseService(
        new DrizzleHostelRegistryRepository(controlDb),
        secretProvider,
        c.env
      );
    };

  const defaultHostelAdminBootstrapServiceProvider: HostelAdminBootstrapServiceProvider =
    async (c) => {
      const secretProvider =
        deps.secretProvider ?? resolveSecretProvider(c.env);
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      return new HostelAdminBootstrapService(
        new DrizzleHostelRegistryRepository(controlDb),
        secretProvider,
        c.env
      );
    };

  const defaultHostelIntegrationServiceProvider: HostelIntegrationServiceProvider =
    async (c) => {
      const secretProvider =
        deps.secretProvider ?? resolveSecretProvider(c.env);
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      return new HostelIntegrationService(
        new DrizzleHostelRegistryRepository(controlDb),
        new DrizzleHostelIntegrationRepository(controlDb),
        secretProvider,
        c.env
      );
    };

  const defaultDomainVerificationServiceProvider: DomainVerificationServiceProvider =
    async (c) => {
      const connectionManager = createConnectionManager(c);
      const controlDb = await connectionManager.getControlDatabase();
      return new DomainVerificationService(
        new DrizzleHostelRegistryRepository(controlDb)
      );
    };

  const domainRegistryProvider =
    deps.domainRegistryProvider ?? defaultDomainRegistryProvider;
  const platformAuthServiceProvider =
    deps.platformAuthServiceProvider ?? defaultPlatformAuthServiceProvider;
  const tenantAuthServiceRunner =
    deps.tenantAuthServiceRunner ?? defaultTenantAuthServiceRunner;
  const tenantBillingServiceRunner =
    deps.tenantBillingServiceRunner ?? defaultTenantBillingServiceRunner;
  const tenantAdmissionsServiceRunner =
    deps.tenantAdmissionsServiceRunner ?? defaultTenantAdmissionsServiceRunner;
  const databaseRegistryServiceProvider =
    deps.databaseRegistryServiceProvider ??
    defaultDatabaseRegistryServiceProvider;
  const hostelRegistryServiceProvider =
    deps.hostelRegistryServiceProvider ?? defaultHostelRegistryServiceProvider;
  const tenantDatabaseServiceProvider =
    deps.tenantDatabaseServiceProvider ?? defaultTenantDatabaseServiceProvider;
  const hostelAdminBootstrapServiceProvider =
    deps.hostelAdminBootstrapServiceProvider ??
    defaultHostelAdminBootstrapServiceProvider;
  const hostelIntegrationServiceProvider =
    deps.hostelIntegrationServiceProvider ??
    defaultHostelIntegrationServiceProvider;
  const domainVerificationServiceProvider =
    deps.domainVerificationServiceProvider ??
    defaultDomainVerificationServiceProvider;
  const subscriptionServiceProvider =
    deps.subscriptionServiceProvider ?? defaultSubscriptionServiceProvider;
  const hostelCapacityUsageProvider =
    deps.hostelCapacityUsageProvider ?? defaultHostelCapacityUsageProvider;

  const app = new Hono<AppEnv>();

  app.use('*', requestIdMiddleware);

  // Health endpoint runs before tenant domain resolution so edge probes never fail on unknown hosts.
  app.route(ROUTE_PREFIXES.HEALTH, createHealthRoutes(deps.secretProvider));

  // Enforce domain resolution & plane separation across all API routes.
  const domainResolver = createDomainResolverMiddleware(domainRegistryProvider);
  app.use(`${ROUTE_PREFIXES.PLATFORM}/*`, domainResolver);
  app.use(`${ROUTE_PREFIXES.TENANT}/*`, domainResolver);

  // Host-aware root entry classification for the SPA `/` route.
  app.get('/api/entry', domainResolver, (c) => {
    c.header('Cache-Control', 'no-store');
    const requestPlane = c.get('requestPlane');
    if (requestPlane === 'CONTROL_PLANE') {
      return c.json({ plane: 'CONTROL_PLANE' as const });
    }
    const tenantContext = c.get('tenantContext');
    if (!tenantContext) {
      throw new AppError(
        'TENANT_CONTEXT_MISSING',
        'Tenant context could not be resolved.',
        404
      );
    }
    return c.json({
      plane: 'TENANT_PLANE' as const,
      tenant: {
        displayName: tenantContext.displayName,
        canonicalDomain: tenantContext.canonicalDomain,
      },
    });
  });

  app.route(
    ROUTE_PREFIXES.PLATFORM,
    createPlatformRoutes(
      platformAuthServiceProvider,
      databaseRegistryServiceProvider,
      hostelRegistryServiceProvider,
      {
        getTenantDbService: tenantDatabaseServiceProvider,
        getAdminBootstrapService: hostelAdminBootstrapServiceProvider,
        getIntegrationService: hostelIntegrationServiceProvider,
        getDomainVerificationService: domainVerificationServiceProvider,
        getSubscriptionService: subscriptionServiceProvider,
        getHostelUsage: hostelCapacityUsageProvider,
      }
    )
  );
  app.route(
    ROUTE_PREFIXES.TENANT,
    createTenantRoutes(
      tenantAuthServiceRunner,
      tenantBillingServiceRunner,
      tenantAdmissionsServiceRunner
    )
  );

  // Development-only slug-scoped tenant endpoints (`/api/dev/hostels/:hostelSlug/...`).
  // Strict middleware gate rejects all requests when APP_ENV != local/development or
  // ENABLE_DEV_TENANT_PATH_ROUTING != 'true'.
  app.use(
    `${ROUTE_PREFIXES.DEV_HOSTEL}/:hostelSlug/*`,
    createDevTenantResolverMiddleware(domainRegistryProvider)
  );
  app.route(
    `${ROUTE_PREFIXES.DEV_HOSTEL}/:hostelSlug`,
    createTenantRoutes(
      tenantAuthServiceRunner,
      tenantBillingServiceRunner,
      tenantAdmissionsServiceRunner
    )
  );

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found.',
          requestId: c.get('requestId'),
        },
      },
      404
    )
  );

  app.onError((err, c) => {
    const appEnv = (c.env.APP_ENV ?? '').trim().toLowerCase();
    const isDevLoggingEnabled = appEnv === 'local' || appEnv === 'development';

    if (err instanceof RateLimitExceededError) {
      c.header('Retry-After', String(err.retryAfterSeconds));
    }

    if (err instanceof AppError) {
      if (isDevLoggingEnabled) {
        const layer =
          err.code === 'DEV_ROUTING_DISABLED' ||
          err.code === 'UNKNOWN_DOMAIN' ||
          err.code === 'INVALID_HOSTNAME' ||
          err.code === 'INVALID_HOSTEL_SLUG' ||
          err.code === 'UNVERIFIED_DOMAIN'
            ? 'TENANT_RESOLUTION'
            : err.code === 'PLANE_ISOLATION_VIOLATION' ||
                err.code === 'TENANT_CONTEXT_MISSING' ||
                err.code === 'TENANT_SUSPENDED'
              ? 'PLANE_OR_LIFECYCLE_GUARD'
              : err.code === 'DATABASE_CONFIGURATION_ERROR' ||
                  err.code === 'SECRET_PROVIDER_UNCONFIGURED' ||
                  err.code === 'TENANT_SCHEMA_OUTDATED'
                ? 'DATABASE_OR_SECRET_LAYER'
                : 'AUTH_OR_REQUEST_LAYER';
        console.warn('[worker:dev-diagnostic]', {
          layer,
          code: err.code,
          statusCode: err.statusCode,
          method: c.req.method,
          path: c.req.path,
          requestId: c.get('requestId'),
          message: toSafeErrorMessage(err),
        });
      }

      return c.json(
        {
          error: {
            code: err.code,
            message: toSafeErrorMessage(err),
            requestId: c.get('requestId'),
          },
        },
        err.statusCode as 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503
      );
    }

    if (isDevLoggingEnabled) {
      console.error('[worker:dev-diagnostic]', {
        layer: 'UNHANDLED_SERVER_LAYER',
        code: 'INTERNAL_ERROR',
        statusCode: 500,
        method: c.req.method,
        path: c.req.path,
        requestId: c.get('requestId'),
        message: toSafeErrorMessage(err),
      });
    }

    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected server error occurred.',
          requestId: c.get('requestId'),
        },
      },
      500
    );
  });

  return app;
}
