import { and, eq, gt, isNull } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import {
  platformAuditLogs,
  platformSessions,
  platformUsers,
} from '@worker/database/control/schema';

export interface PlatformUserRecord {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: 'SUPER_MASTER';
  readonly passwordHash: string | null;
  readonly status: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
}

export interface PlatformSessionRecord {
  readonly sessionId: string;
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: 'SUPER_MASTER';
  readonly userStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
  readonly csrfTokenHash: string;
  readonly issuedHost: string;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
}

export interface PlatformAuditInput {
  readonly actorPlatformUserId?: string | null;
  readonly actorType: 'SUPER_MASTER' | 'SYSTEM' | 'WEBHOOK';
  readonly action: string;
  readonly targetEntity: string;
  readonly targetEntityId?: string | null;
  readonly requestId?: string | null;
  readonly sourceIp?: string | null;
  readonly userAgent?: string | null;
  readonly metadata?: Record<string, unknown>;
}

export interface PlatformAuthRepository {
  findSuperMaster(): Promise<PlatformUserRecord | null>;
  findUserByEmail(normalizedEmail: string): Promise<PlatformUserRecord | null>;
  createSuperMasterUser(input: {
    email: string;
    fullName: string;
    passwordHash: string;
  }): Promise<PlatformUserRecord>;
  updatePasswordHash(
    userId: string,
    newPasswordHash: string,
    now: Date
  ): Promise<void>;
  updateLastLogin(userId: string, now: Date): Promise<void>;
  createSession(input: {
    platformUserId: string;
    tokenHash: string;
    csrfTokenHash: string;
    issuedHost: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: Date;
  }): Promise<{ id: string }>;
  findActiveSessionByTokenHash(
    tokenHash: string,
    now: Date
  ): Promise<PlatformSessionRecord | null>;
  touchSession(sessionId: string, now: Date): Promise<void>;
  revokeSession(sessionId: string, now: Date): Promise<void>;
  revokeAllUserSessions(userId: string, now: Date): Promise<void>;
  recordAuditEvent(input: PlatformAuditInput): Promise<void>;
}

export class DrizzlePlatformAuthRepository implements PlatformAuthRepository {
  constructor(private readonly controlDb: ControlDatabase) {}

  async findSuperMaster(): Promise<PlatformUserRecord | null> {
    const rows = await this.controlDb
      .select({
        id: platformUsers.id,
        email: platformUsers.email,
        fullName: platformUsers.fullName,
        role: platformUsers.role,
        passwordHash: platformUsers.passwordHash,
        status: platformUsers.status,
      })
      .from(platformUsers)
      .where(eq(platformUsers.role, 'SUPER_MASTER'))
      .limit(1);

    return rows[0] ?? null;
  }

  async findUserByEmail(
    normalizedEmail: string
  ): Promise<PlatformUserRecord | null> {
    const rows = await this.controlDb
      .select({
        id: platformUsers.id,
        email: platformUsers.email,
        fullName: platformUsers.fullName,
        role: platformUsers.role,
        passwordHash: platformUsers.passwordHash,
        status: platformUsers.status,
      })
      .from(platformUsers)
      .where(eq(platformUsers.email, normalizedEmail))
      .limit(1);

    return rows[0] ?? null;
  }

  async createSuperMasterUser(input: {
    email: string;
    fullName: string;
    passwordHash: string;
  }): Promise<PlatformUserRecord> {
    const rows = await this.controlDb
      .insert(platformUsers)
      .values({
        email: input.email,
        fullName: input.fullName,
        role: 'SUPER_MASTER',
        passwordHash: input.passwordHash,
        status: 'ACTIVE',
      })
      .returning({
        id: platformUsers.id,
        email: platformUsers.email,
        fullName: platformUsers.fullName,
        role: platformUsers.role,
        passwordHash: platformUsers.passwordHash,
        status: platformUsers.status,
      });

    return rows[0]!;
  }

  async updatePasswordHash(
    userId: string,
    newPasswordHash: string,
    now: Date
  ): Promise<void> {
    await this.controlDb
      .update(platformUsers)
      .set({ passwordHash: newPasswordHash, updatedAt: now })
      .where(eq(platformUsers.id, userId));
  }

  async updateLastLogin(userId: string, now: Date): Promise<void> {
    await this.controlDb
      .update(platformUsers)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(platformUsers.id, userId));
  }

  async createSession(input: {
    platformUserId: string;
    tokenHash: string;
    csrfTokenHash: string;
    issuedHost: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    const rows = await this.controlDb
      .insert(platformSessions)
      .values({
        platformUserId: input.platformUserId,
        tokenHash: input.tokenHash,
        csrfTokenHash: input.csrfTokenHash,
        issuedHost: input.issuedHost,
        userAgent: input.userAgent,
        ipAddress: input.ipAddress,
        expiresAt: input.expiresAt,
      })
      .returning({ id: platformSessions.id });

    return rows[0]!;
  }

  async findActiveSessionByTokenHash(
    tokenHash: string,
    now: Date
  ): Promise<PlatformSessionRecord | null> {
    const rows = await this.controlDb
      .select({
        sessionId: platformSessions.id,
        userId: platformUsers.id,
        email: platformUsers.email,
        fullName: platformUsers.fullName,
        role: platformUsers.role,
        userStatus: platformUsers.status,
        csrfTokenHash: platformSessions.csrfTokenHash,
        issuedHost: platformSessions.issuedHost,
        lastSeenAt: platformSessions.lastSeenAt,
        expiresAt: platformSessions.expiresAt,
      })
      .from(platformSessions)
      .innerJoin(
        platformUsers,
        eq(platformSessions.platformUserId, platformUsers.id)
      )
      .where(
        and(
          eq(platformSessions.tokenHash, tokenHash),
          isNull(platformSessions.revokedAt),
          gt(platformSessions.expiresAt, now)
        )
      )
      .limit(1);

    return rows[0] ?? null;
  }

  async touchSession(sessionId: string, now: Date): Promise<void> {
    await this.controlDb
      .update(platformSessions)
      .set({ lastSeenAt: now })
      .where(eq(platformSessions.id, sessionId));
  }

  async revokeSession(sessionId: string, now: Date): Promise<void> {
    await this.controlDb
      .update(platformSessions)
      .set({ revokedAt: now })
      .where(eq(platformSessions.id, sessionId));
  }

  async revokeAllUserSessions(userId: string, now: Date): Promise<void> {
    await this.controlDb
      .update(platformSessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(platformSessions.platformUserId, userId),
          isNull(platformSessions.revokedAt)
        )
      );
  }

  async recordAuditEvent(input: PlatformAuditInput): Promise<void> {
    await this.controlDb.insert(platformAuditLogs).values({
      actorPlatformUserId: input.actorPlatformUserId ?? null,
      actorType: input.actorType,
      action: input.action,
      targetEntity: input.targetEntity,
      targetEntityId: input.targetEntityId ?? null,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      userAgent: input.userAgent ?? null,
      metadata: input.metadata ?? {},
    });
  }
}
