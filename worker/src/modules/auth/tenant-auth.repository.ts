import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { HostelDatabase } from '@worker/database/hostel/client';
import {
  beds,
  hostelSessions,
  hostelUsers,
  studentProfiles,
} from '@worker/database/hostel/schema';

export interface HostelAdminUserRecord {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: 'HOSTEL_ADMIN' | 'STUDENT';
  readonly passwordHash: string | null;
  readonly mustResetPassword?: boolean;
  readonly status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
}

export interface HostelStudentAccountRecord extends HostelAdminUserRecord {
  readonly studentProfileId: string | null;
  readonly studentCode: string | null;
  readonly residencyStatus:
    | 'APPLICANT'
    | 'ACTIVE'
    | 'CHECKED_OUT'
    | 'SUSPENDED'
    | null;
  readonly hasActiveBedAllocation?: boolean;
}

export interface TenantSessionRecord {
  readonly sessionId: string;
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: 'HOSTEL_ADMIN' | 'STUDENT';
  readonly userStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  readonly mustResetPassword?: boolean;
  readonly boundDomain: string;
  readonly csrfTokenHash: string;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly createdAt?: Date;
  readonly studentProfileId: string | null;
  readonly studentCode: string | null;
  readonly residencyStatus:
    | 'APPLICANT'
    | 'ACTIVE'
    | 'CHECKED_OUT'
    | 'SUSPENDED'
    | null;
  readonly hasActiveBedAllocation?: boolean;
}

export interface TenantAuthRepository {
  findAdminByEmail(normalizedEmail: string): Promise<HostelAdminUserRecord | null>;
  findStudentByIdentifier(
    normalizedEmail: string,
    rawStudentCode: string
  ): Promise<HostelStudentAccountRecord | null>;
  updatePasswordHash(
    userId: string,
    newPasswordHash: string,
    now: Date
  ): Promise<void>;
  findPasswordHashByUserId?(
    userId: string
  ): Promise<{ id: string; passwordHash: string | null } | null>;
  clearMustResetPassword?(userId: string, now: Date): Promise<void>;
  updateLastLogin(userId: string, now: Date): Promise<void>;
  createSession(input: {
    hostelUserId: string;
    role: 'HOSTEL_ADMIN' | 'STUDENT';
    tokenHash: string;
    csrfTokenHash: string;
    boundDomain: string;
    expiresAt: Date;
  }): Promise<{ id: string }>;
  findActiveSessionByTokenHash(
    tokenHash: string,
    now: Date
  ): Promise<TenantSessionRecord | null>;
  touchSession(sessionId: string, now: Date, expiresAt?: Date): Promise<void>;
  revokeSession(sessionId: string, now: Date): Promise<void>;
  revokeAllUserSessions(userId: string, now: Date): Promise<void>;
}

/**
 * Operates exclusively against a single resolved hostel's Neon database.
 */
export class DrizzleTenantAuthRepository implements TenantAuthRepository {
  constructor(private readonly hostelDb: HostelDatabase) {}

  async findAdminByEmail(
    normalizedEmail: string
  ): Promise<HostelAdminUserRecord | null> {
    const rows = await this.hostelDb
      .select({
        id: hostelUsers.id,
        email: hostelUsers.email,
        fullName: hostelUsers.fullName,
        role: hostelUsers.role,
        passwordHash: hostelUsers.passwordHash,
        mustResetPassword: hostelUsers.mustResetPassword,
        status: hostelUsers.status,
      })
      .from(hostelUsers)
      .where(eq(hostelUsers.email, normalizedEmail))
      .limit(1);

    return rows[0] ?? null;
  }

  async findStudentByIdentifier(
    normalizedEmail: string,
    rawStudentCode: string
  ): Promise<HostelStudentAccountRecord | null> {
    const rows = await this.hostelDb
      .select({
        id: hostelUsers.id,
        email: hostelUsers.email,
        fullName: hostelUsers.fullName,
        role: hostelUsers.role,
        passwordHash: hostelUsers.passwordHash,
        mustResetPassword: hostelUsers.mustResetPassword,
        status: hostelUsers.status,
        studentProfileId: studentProfiles.id,
        studentCode: studentProfiles.studentCode,
        residencyStatus: studentProfiles.residencyStatus,
        hasActiveBedAllocation: sql<boolean>`EXISTS(
          SELECT 1 FROM ${beds}
          WHERE ${beds.assignedStudentId} = ${studentProfiles.id}
            AND ${beds.status} = 'OCCUPIED'
        )`,
      })
      .from(hostelUsers)
      .leftJoin(studentProfiles, eq(studentProfiles.userId, hostelUsers.id))
      .where(
        or(
          eq(hostelUsers.email, normalizedEmail),
          eq(studentProfiles.studentCode, rawStudentCode),
          eq(studentProfiles.studentCode, rawStudentCode.toUpperCase())
        )
      )
      .limit(1);

    return rows[0] ?? null;
  }

  async updatePasswordHash(
    userId: string,
    newPasswordHash: string,
    now: Date
  ): Promise<void> {
    await this.hostelDb
      .update(hostelUsers)
      .set({
        passwordHash: newPasswordHash,
        passwordAlgo: 'v2_pbkdf2_sha512',
        updatedAt: now,
      })
      .where(eq(hostelUsers.id, userId));
  }

  async findPasswordHashByUserId(
    userId: string
  ): Promise<{ id: string; passwordHash: string | null } | null> {
    const rows = await this.hostelDb
      .select({
        id: hostelUsers.id,
        passwordHash: hostelUsers.passwordHash,
      })
      .from(hostelUsers)
      .where(eq(hostelUsers.id, userId))
      .limit(1);
    return rows[0] ?? null;
  }

  async clearMustResetPassword(userId: string, now: Date): Promise<void> {
    await this.hostelDb
      .update(hostelUsers)
      .set({
        mustResetPassword: false,
        updatedAt: now,
      })
      .where(eq(hostelUsers.id, userId));
  }

  async updateLastLogin(userId: string, now: Date): Promise<void> {
    await this.hostelDb
      .update(hostelUsers)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(hostelUsers.id, userId));
  }

  async createSession(input: {
    hostelUserId: string;
    role: 'HOSTEL_ADMIN' | 'STUDENT';
    tokenHash: string;
    csrfTokenHash: string;
    boundDomain: string;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    const rows = await this.hostelDb
      .insert(hostelSessions)
      .values({
        hostelUserId: input.hostelUserId,
        role: input.role,
        tokenHash: input.tokenHash,
        csrfTokenHash: input.csrfTokenHash,
        boundDomain: input.boundDomain,
        expiresAt: input.expiresAt,
      })
      .returning();

    return { id: rows[0]!.id };
  }

  async findActiveSessionByTokenHash(
    tokenHash: string,
    now: Date
  ): Promise<TenantSessionRecord | null> {
    const rows = await this.hostelDb
      .select({
        sessionId: hostelSessions.id,
        userId: hostelUsers.id,
        email: hostelUsers.email,
        fullName: hostelUsers.fullName,
        role: hostelUsers.role,
        userStatus: hostelUsers.status,
        mustResetPassword: hostelUsers.mustResetPassword,
        boundDomain: hostelSessions.boundDomain,
        csrfTokenHash: hostelSessions.csrfTokenHash,
        lastSeenAt: hostelSessions.lastSeenAt,
        expiresAt: hostelSessions.expiresAt,
        createdAt: hostelSessions.createdAt,
        studentProfileId: studentProfiles.id,
        studentCode: studentProfiles.studentCode,
        residencyStatus: studentProfiles.residencyStatus,
        hasActiveBedAllocation: sql<boolean>`EXISTS(
          SELECT 1 FROM ${beds}
          WHERE ${beds.assignedStudentId} = ${studentProfiles.id}
            AND ${beds.status} = 'OCCUPIED'
        )`,
      })
      .from(hostelSessions)
      .innerJoin(hostelUsers, eq(hostelSessions.hostelUserId, hostelUsers.id))
      .leftJoin(studentProfiles, eq(studentProfiles.userId, hostelUsers.id))
      .where(
        and(
          eq(hostelSessions.tokenHash, tokenHash),
          isNull(hostelSessions.revokedAt),
          gt(hostelSessions.expiresAt, now)
        )
      )
      .limit(1);

    return rows[0] ?? null;
  }

  async touchSession(
    sessionId: string,
    now: Date,
    expiresAt?: Date
  ): Promise<void> {
    await this.hostelDb
      .update(hostelSessions)
      .set(expiresAt ? { lastSeenAt: now, expiresAt } : { lastSeenAt: now })
      .where(eq(hostelSessions.id, sessionId));
  }

  async revokeSession(sessionId: string, now: Date): Promise<void> {
    await this.hostelDb
      .update(hostelSessions)
      .set({ revokedAt: now })
      .where(eq(hostelSessions.id, sessionId));
  }

  async revokeAllUserSessions(userId: string, now: Date): Promise<void> {
    await this.hostelDb
      .update(hostelSessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(hostelSessions.hostelUserId, userId),
          isNull(hostelSessions.revokedAt)
        )
      );
  }
}
