import { eq } from 'drizzle-orm';
import { createHostelWebSocketClient } from '@worker/database/hostel/client';
import {
  hostelSessions,
  hostelSettings,
  hostelUsers,
} from '@worker/database/hostel/schema';
import type { SecretProvider } from '@worker/modules/secrets';
import { validateNeonConnectionUrl } from '@worker/security/neon-url-validator';
import { hashPassword } from '@worker/security/password';
import type { WorkerEnv } from '@worker/types/context';
import { AppError } from '@worker/types/errors';
import { assertHostelNotControlDatabase } from './database.service';
import { computeHostelOnboardingStatus } from './onboarding';
import type {
  HostelRegistryRepository,
  RegisteredHostelRecord,
} from './registry.repository';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface TenantAdminSummary {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  readonly mustResetPassword: boolean;
  readonly lastLoginAt: string | null;
  readonly createdAt: string;
}

export interface TenantAdminBootstrapStore {
  findInitialAdmin(connectionUrl: string): Promise<TenantAdminSummary | null>;
  createInitialAdmin(
    connectionUrl: string,
    input: {
      fullName: string;
      email: string;
      passwordHash: string;
      hostelName: string;
      contactEmail: string | null;
      contactPhone: string | null;
      now: Date;
    }
  ): Promise<TenantAdminSummary>;
  resetAdminPassword(
    connectionUrl: string,
    input: {
      adminUserId: string;
      passwordHash: string;
      now: Date;
    }
  ): Promise<TenantAdminSummary>;
}

export const defaultTenantAdminBootstrapStore: TenantAdminBootstrapStore = {
  async findInitialAdmin(
    connectionUrl: string
  ): Promise<TenantAdminSummary | null> {
    const handle = createHostelWebSocketClient('bootstrap-read', connectionUrl);
    try {
      const rows = await handle.db
        .select({
          id: hostelUsers.id,
          fullName: hostelUsers.fullName,
          email: hostelUsers.email,
          status: hostelUsers.status,
          mustResetPassword: hostelUsers.mustResetPassword,
          lastLoginAt: hostelUsers.lastLoginAt,
          createdAt: hostelUsers.createdAt,
        })
        .from(hostelUsers)
        .where(eq(hostelUsers.role, 'HOSTEL_ADMIN'))
        .limit(1);

      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        fullName: row.fullName,
        email: row.email,
        status: row.status,
        mustResetPassword: row.mustResetPassword,
        lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
    } finally {
      await handle.close();
    }
  },

  async createInitialAdmin(connectionUrl, input) {
    const handle = createHostelWebSocketClient(
      'bootstrap-create',
      connectionUrl
    );
    try {
      const existingAdmins = await handle.db
        .select({ id: hostelUsers.id })
        .from(hostelUsers)
        .where(eq(hostelUsers.role, 'HOSTEL_ADMIN'))
        .limit(1);
      if (existingAdmins.length > 0) {
        throw new AppError(
          'INITIAL_ADMIN_ALREADY_EXISTS',
          'An initial HOSTEL_ADMIN already exists in this hostel database.',
          409
        );
      }

      const existingEmail = await handle.db
        .select({ id: hostelUsers.id })
        .from(hostelUsers)
        .where(eq(hostelUsers.email, input.email))
        .limit(1);
      if (existingEmail.length > 0) {
        throw new AppError(
          'DUPLICATE_TENANT_EMAIL',
          `Email "${input.email}" is already registered in this hostel database.`,
          409
        );
      }

      const inserted = await handle.db
        .insert(hostelUsers)
        .values({
          fullName: input.fullName,
          email: input.email,
          role: 'HOSTEL_ADMIN',
          passwordHash: input.passwordHash,
          passwordAlgo: 'v2_pbkdf2_sha512',
          mustResetPassword: true,
          status: 'ACTIVE',
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning();

      const settingsRows = await handle.db
        .select({ id: hostelSettings.id })
        .from(hostelSettings)
        .limit(1);
      if (settingsRows.length === 0) {
        await handle.db.insert(hostelSettings).values({
          hostelName: input.hostelName,
          contactEmail: input.contactEmail,
          contactPhone: input.contactPhone,
          createdAt: input.now,
          updatedAt: input.now,
        });
      }

      const row = inserted[0]!;
      return {
        id: row.id,
        fullName: row.fullName,
        email: row.email,
        status: row.status,
        mustResetPassword: row.mustResetPassword,
        lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
    } finally {
      await handle.close();
    }
  },

  async resetAdminPassword(connectionUrl, input) {
    const handle = createHostelWebSocketClient(
      'bootstrap-reset',
      connectionUrl
    );
    try {
      const updated = await handle.db
        .update(hostelUsers)
        .set({
          passwordHash: input.passwordHash,
          passwordAlgo: 'v2_pbkdf2_sha512',
          mustResetPassword: true,
          updatedAt: input.now,
        })
        .where(eq(hostelUsers.id, input.adminUserId))
        .returning();

      await handle.db
        .update(hostelSessions)
        .set({ revokedAt: input.now })
        .where(eq(hostelSessions.hostelUserId, input.adminUserId));

      const row = updated[0]!;
      return {
        id: row.id,
        fullName: row.fullName,
        email: row.email,
        status: row.status,
        mustResetPassword: row.mustResetPassword,
        lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
    } finally {
      await handle.close();
    }
  },
};

function validatePasswordPair(
  temporaryPassword: string,
  confirmPassword: string
): void {
  if (!temporaryPassword || temporaryPassword.length < 8) {
    throw new AppError(
      'INVALID_INPUT',
      'Temporary password must be at least 8 characters long.',
      400
    );
  }
  if (temporaryPassword.length > 128) {
    throw new AppError(
      'INVALID_INPUT',
      'Temporary password must not exceed 128 characters.',
      400
    );
  }
  if (temporaryPassword !== confirmPassword) {
    throw new AppError(
      'PASSWORDS_DO_NOT_MATCH',
      'Temporary password and confirmation password do not match.',
      400
    );
  }
}

/**
 * Super Master service for creating and resetting the initial HOSTEL_ADMIN
 * directly inside the target hostel's independent Neon database.
 * Never creates tenant admins in the Platform Control Database and never returns passwords.
 */
export class HostelAdminBootstrapService {
  constructor(
    private readonly repo: HostelRegistryRepository,
    private readonly secretProvider: SecretProvider,
    private readonly env: Pick<WorkerEnv, 'CONTROL_DATABASE_URL'>,
    private readonly store: TenantAdminBootstrapStore = defaultTenantAdminBootstrapStore
  ) {}

  private async resolveReadyTenantDbUrl(
    record: RegisteredHostelRecord
  ): Promise<string> {
    if (!record.database) {
      throw new AppError(
        'TENANT_DATABASE_NOT_READY',
        'Hostel database must be registered before managing initial admin accounts.',
        409
      );
    }

    if (record.database.configStatus === 'DISABLED') {
      throw new AppError(
        'TENANT_DATABASE_NOT_READY',
        'Hostel database configuration is disabled.',
        409
      );
    }

    const isConnected =
      record.database.healthStatus === 'CONNECTED' ||
      record.database.healthStatus === 'DEGRADED';
    if (!isConnected || record.database.schemaCompatibility !== 'COMPATIBLE') {
      throw new AppError(
        'TENANT_DATABASE_NOT_READY',
        `Tenant database schema must be verified CONNECTED and COMPATIBLE before initial admin bootstrap (current: ${record.database.healthStatus} / ${record.database.schemaCompatibility}).`,
        409
      );
    }

    const secret = await this.secretProvider.getHostelSecret({
      scope: 'HOSTEL',
      hostelId: record.hostelId,
      kind: 'NEON_DATABASE_URL',
      referenceKey: record.database.secretReference,
      encryptedEnvelope: record.database.encryptedEnvelope,
      keyVersion: record.database.keyVersion,
    });

    validateNeonConnectionUrl(secret.connectionUrl);
    assertHostelNotControlDatabase(
      secret.connectionUrl,
      this.env.CONTROL_DATABASE_URL
    );

    return secret.connectionUrl;
  }

  async getInitialAdminStatus(hostelId: string): Promise<{
    readyForBootstrap: boolean;
    initialAdminCreated: boolean;
    admin: TenantAdminSummary | null;
  }> {
    const record = await this.repo.findHostelById(hostelId);
    if (!record) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const isReady =
      record.database !== null &&
      record.database.configStatus !== 'DISABLED' &&
      (record.database.healthStatus === 'CONNECTED' ||
        record.database.healthStatus === 'DEGRADED') &&
      record.database.schemaCompatibility === 'COMPATIBLE';

    if (!isReady) {
      return {
        readyForBootstrap: false,
        initialAdminCreated: false,
        admin: null,
      };
    }

    const connectionUrl = await this.resolveReadyTenantDbUrl(record);
    const admin = await this.store.findInitialAdmin(connectionUrl);
    const initialAdminCreated = admin !== null;

    if (initialAdminCreated !== record.initialAdminCreated) {
      const now = new Date();
      await this.repo.updateHostel({
        hostelId: record.hostelId,
        initialAdminCreated,
        initialAdminCreatedAt: initialAdminCreated ? now : null,
        onboardingStatus: computeHostelOnboardingStatus({
          hostelStatus: record.hostelStatus,
          database: {
            configStatus: record.database!.configStatus,
            healthStatus: record.database!.healthStatus,
            schemaCompatibility: record.database!.schemaCompatibility,
          },
          domain: record.primaryDomain
            ? {
                hostname: record.primaryDomain.hostname,
                domainStatus: record.primaryDomain.domainStatus,
                verificationStatus: record.primaryDomain.verificationStatus,
                sslStatus: record.primaryDomain.sslStatus,
              }
            : null,
          initialAdminCreated,
        }),
        now,
      });
    }

    return {
      readyForBootstrap: true,
      initialAdminCreated,
      admin,
    };
  }

  async createInitialAdmin(input: {
    actorUserId: string;
    hostelId: string;
    fullName: string;
    email: string;
    temporaryPassword: string;
    confirmPassword: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    admin: TenantAdminSummary;
    initialAdminCreated: true;
  }> {
    const record = await this.repo.findHostelById(input.hostelId);
    if (!record) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const connectionUrl = await this.resolveReadyTenantDbUrl(record);

    const fullName = input.fullName.trim();
    const email = input.email.trim().toLowerCase();

    if (fullName.length < 2 || fullName.length > 160) {
      throw new AppError(
        'INVALID_INPUT',
        'Admin full name must be between 2 and 160 characters.',
        400
      );
    }

    if (!email || email.length > 320 || !EMAIL_REGEX.test(email)) {
      throw new AppError(
        'INVALID_INPUT',
        'Admin email must be a valid email address.',
        400
      );
    }

    validatePasswordPair(input.temporaryPassword, input.confirmPassword);

    const existingAdmin = await this.store.findInitialAdmin(connectionUrl);
    if (existingAdmin) {
      throw new AppError(
        'INITIAL_ADMIN_ALREADY_EXISTS',
        'An initial Hostel Admin account already exists for this hostel.',
        409
      );
    }

    const passwordHash = await hashPassword(input.temporaryPassword);
    const now = new Date();

    const admin = await this.store.createInitialAdmin(connectionUrl, {
      fullName,
      email,
      passwordHash,
      hostelName: record.hostelName,
      contactEmail: record.contactEmail,
      contactPhone: record.contactPhone,
      now,
    });

    const nextOnboardingStatus = computeHostelOnboardingStatus({
      hostelStatus: record.hostelStatus,
      database: {
        configStatus: record.database!.configStatus,
        healthStatus: record.database!.healthStatus,
        schemaCompatibility: record.database!.schemaCompatibility,
      },
      domain: record.primaryDomain
        ? {
            hostname: record.primaryDomain.hostname,
            domainStatus: record.primaryDomain.domainStatus,
            verificationStatus: record.primaryDomain.verificationStatus,
            sslStatus: record.primaryDomain.sslStatus,
          }
        : null,
      initialAdminCreated: true,
    });

    await this.repo.updateHostel({
      hostelId: record.hostelId,
      initialAdminCreated: true,
      initialAdminCreatedAt: now,
      onboardingStatus: nextOnboardingStatus,
      now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: 'INITIAL_HOSTEL_ADMIN_CREATED',
      targetEntity: 'hostel_users',
      targetEntityId: admin.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug: record.hostelSlug,
        adminEmail: admin.email,
        mustResetPassword: true,
      },
    });

    return {
      admin,
      initialAdminCreated: true,
    };
  }

  async resetInitialAdminPassword(input: {
    actorUserId: string;
    hostelId: string;
    temporaryPassword: string;
    confirmPassword: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{ admin: TenantAdminSummary }> {
    const record = await this.repo.findHostelById(input.hostelId);
    if (!record) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }

    const connectionUrl = await this.resolveReadyTenantDbUrl(record);
    validatePasswordPair(input.temporaryPassword, input.confirmPassword);

    const existingAdmin = await this.store.findInitialAdmin(connectionUrl);
    if (!existingAdmin) {
      throw new AppError(
        'INITIAL_ADMIN_NOT_FOUND',
        'No initial Hostel Admin exists yet in this hostel database.',
        404
      );
    }

    const passwordHash = await hashPassword(input.temporaryPassword);
    const now = new Date();

    const admin = await this.store.resetAdminPassword(connectionUrl, {
      adminUserId: existingAdmin.id,
      passwordHash,
      now,
    });

    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: record.hostelId,
      action: 'HOSTEL_ADMIN_PASSWORD_RESET',
      targetEntity: 'hostel_users',
      targetEntityId: admin.id,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostelSlug: record.hostelSlug,
        adminEmail: admin.email,
        sessionsRevoked: true,
      },
    });

    return { admin };
  }
}
