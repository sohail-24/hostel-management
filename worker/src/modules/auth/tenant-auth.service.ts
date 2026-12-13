import {
  hashPassword,
  needsPasswordRehash,
  TIMING_EQUALIZATION_DUMMY_HASH,
  verifyPassword,
} from '@worker/security/password';
import type { LoginRateLimiter } from '@worker/security/rate-limiter';
import {
  generateOpaqueToken,
  SESSION_ABSOLUTE_MAX_SECONDS,
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_TOUCH_INTERVAL_SECONDS,
  sha256Hex,
} from '@worker/security/session';
import type {
  AuthenticatedTenantSession,
  TenantContext,
} from '@worker/types/context';
import {
  AppError,
  InvalidCredentialsError,
  UnauthenticatedError,
} from '@worker/types/errors';
import { deriveCsrfTokenFromSession } from './super-master-auth.service';
import type { TenantAuthRepository } from './tenant-auth.repository';

export interface TenantLoginResult {
  readonly session: AuthenticatedTenantSession;
  readonly rawSessionToken: string;
  readonly csrfToken: string;
}

/**
 * Hardened tenant-plane authentication service for HOSTEL_ADMIN and STUDENT roles.
 * Operates exclusively within a verified TenantContext and its isolated hostel database.
 */
export class TenantAuthService {
  constructor(
    private readonly repo: TenantAuthRepository,
    private readonly rateLimiter?: LoginRateLimiter
  ) {}

  async loginHostelAdmin(input: {
    tenantContext: TenantContext;
    email: string;
    password: string;
    ipAddress?: string | null;
    now?: Date;
  }): Promise<TenantLoginResult> {
    const now = input.now ?? new Date();
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!normalizedEmail || !input.password) {
      throw new InvalidCredentialsError();
    }

    const throttleTarget = {
      scope: `tenant-admin:${input.tenantContext.tenantId}`,
      ipAddress: input.ipAddress ?? null,
      identifier: normalizedEmail,
    };

    await this.rateLimiter?.assertAllowed(throttleTarget, now);

    const user = await this.repo.findAdminByEmail(normalizedEmail);
    const isEligible = Boolean(
      user && user.role === 'HOSTEL_ADMIN' && user.status === 'ACTIVE'
    );

    const valid = await verifyPassword(
      input.password,
      isEligible ? user!.passwordHash : TIMING_EQUALIZATION_DUMMY_HASH
    );

    if (!isEligible || !valid || !user) {
      await this.rateLimiter?.recordFailure(throttleTarget, now);
      throw new InvalidCredentialsError();
    }

    await this.rateLimiter?.recordSuccess(throttleTarget);

    if (needsPasswordRehash(user.passwordHash)) {
      const upgradedHash = await hashPassword(input.password);
      await this.repo.updatePasswordHash(user.id, upgradedHash, now);
    }

    const expiresAt = new Date(
      now.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000
    );
    const rawSessionToken = generateOpaqueToken(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const csrfToken = await deriveCsrfTokenFromSession(rawSessionToken);
    const csrfTokenHash = await sha256Hex(csrfToken);

    const created = await this.repo.createSession({
      hostelUserId: user.id,
      role: 'HOSTEL_ADMIN',
      tokenHash,
      csrfTokenHash,
      boundDomain: input.tenantContext.canonicalDomain,
      expiresAt,
    });

    await this.repo.updateLastLogin(user.id, now);

    return {
      rawSessionToken,
      csrfToken,
      session: {
        sessionId: created.id,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: 'HOSTEL_ADMIN',
        tenantId: input.tenantContext.tenantId,
        boundDomain: input.tenantContext.canonicalDomain,
        mustResetPassword: Boolean(user.mustResetPassword),
        csrfTokenHash,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async loginStudent(input: {
    tenantContext: TenantContext;
    identifier: string;
    password: string;
    ipAddress?: string | null;
    now?: Date;
  }): Promise<TenantLoginResult> {
    const now = input.now ?? new Date();
    const rawIdentifier = input.identifier.trim();
    const normalizedEmail = rawIdentifier.toLowerCase();
    if (!rawIdentifier || !input.password) {
      throw new InvalidCredentialsError();
    }

    const throttleTarget = {
      scope: `tenant-student:${input.tenantContext.tenantId}`,
      ipAddress: input.ipAddress ?? null,
      identifier: normalizedEmail,
    };

    await this.rateLimiter?.assertAllowed(throttleTarget, now);

    const student = await this.repo.findStudentByIdentifier(
      normalizedEmail,
      rawIdentifier
    );

    const isEligible = Boolean(
      student &&
        student.role === 'STUDENT' &&
        student.status === 'ACTIVE' &&
        student.studentProfileId &&
        student.studentCode &&
        student.residencyStatus === 'ACTIVE' &&
        (student.hasActiveBedAllocation ?? true)
    );

    const valid = await verifyPassword(
      input.password,
      isEligible ? student!.passwordHash : TIMING_EQUALIZATION_DUMMY_HASH
    );

    if (!isEligible || !valid || !student || !student.studentCode) {
      await this.rateLimiter?.recordFailure(throttleTarget, now);
      throw new InvalidCredentialsError();
    }

    await this.rateLimiter?.recordSuccess(throttleTarget);

    if (needsPasswordRehash(student.passwordHash)) {
      const upgradedHash = await hashPassword(input.password);
      await this.repo.updatePasswordHash(student.id, upgradedHash, now);
    }

    const expiresAt = new Date(
      now.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000
    );
    const rawSessionToken = generateOpaqueToken(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const csrfToken = await deriveCsrfTokenFromSession(rawSessionToken);
    const csrfTokenHash = await sha256Hex(csrfToken);

    const created = await this.repo.createSession({
      hostelUserId: student.id,
      role: 'STUDENT',
      tokenHash,
      csrfTokenHash,
      boundDomain: input.tenantContext.canonicalDomain,
      expiresAt,
    });

    await this.repo.updateLastLogin(student.id, now);

    return {
      rawSessionToken,
      csrfToken,
      session: {
        sessionId: created.id,
        userId: student.id,
        email: student.email,
        fullName: student.fullName,
        role: 'STUDENT',
        tenantId: input.tenantContext.tenantId,
        boundDomain: input.tenantContext.canonicalDomain,
        studentCode: student.studentCode,
        mustResetPassword: Boolean(student.mustResetPassword),
        csrfTokenHash,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async verifySession(input: {
    tenantContext: TenantContext;
    rawSessionToken: string | undefined;
    now?: Date;
  }): Promise<{
    session: AuthenticatedTenantSession;
    csrfToken: string;
    renewedMaxAgeSeconds?: number;
  }> {
    if (!input.rawSessionToken) {
      throw new UnauthenticatedError();
    }

    const now = input.now ?? new Date();
    const tokenHash = await sha256Hex(input.rawSessionToken);
    const record = await this.repo.findActiveSessionByTokenHash(tokenHash, now);

    if (
      !record ||
      record.userStatus !== 'ACTIVE' ||
      record.boundDomain !== input.tenantContext.canonicalDomain
    ) {
      throw new UnauthenticatedError('Tenant session is invalid or expired.');
    }

    if (
      record.role === 'STUDENT' &&
      (!record.studentProfileId ||
        record.residencyStatus !== 'ACTIVE' ||
        record.hasActiveBedAllocation === false)
    ) {
      throw new UnauthenticatedError(
        'Student profile is inactive or not allocated to an active bed.'
      );
    }

    const createdAt = record.createdAt ?? record.lastSeenAt;
    const absoluteExpiresAtMs =
      createdAt.getTime() + SESSION_ABSOLUTE_MAX_SECONDS * 1000;
    if (now.getTime() >= absoluteExpiresAtMs) {
      await this.repo.revokeSession(record.sessionId, now);
      throw new UnauthenticatedError(
        'Session expired after maximum lifetime.'
      );
    }

    const idleAgeSeconds =
      (now.getTime() - record.lastSeenAt.getTime()) / 1000;
    if (idleAgeSeconds > SESSION_IDLE_TIMEOUT_SECONDS) {
      await this.repo.revokeSession(record.sessionId, now);
      throw new UnauthenticatedError('Session expired due to inactivity.');
    }

    let effectiveExpiresAt = record.expiresAt;
    let renewedMaxAgeSeconds: number | undefined;
    if (idleAgeSeconds >= SESSION_TOUCH_INTERVAL_SECONDS) {
      const nextIdleExpiryMs =
        now.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000;
      const nextExpiresAt = new Date(
        Math.min(nextIdleExpiryMs, absoluteExpiresAtMs)
      );
      await this.repo.touchSession(record.sessionId, now, nextExpiresAt);
      effectiveExpiresAt = nextExpiresAt;
      renewedMaxAgeSeconds = Math.max(
        1,
        Math.floor((nextExpiresAt.getTime() - now.getTime()) / 1000)
      );
    }

    const csrfToken = await deriveCsrfTokenFromSession(input.rawSessionToken);

    return {
      csrfToken,
      renewedMaxAgeSeconds,
      session: {
        sessionId: record.sessionId,
        userId: record.userId,
        email: record.email,
        fullName: record.fullName,
        role: record.role,
        tenantId: input.tenantContext.tenantId,
        boundDomain: record.boundDomain,
        studentCode: record.studentCode ?? undefined,
        mustResetPassword: Boolean(record.mustResetPassword),
        csrfTokenHash: record.csrfTokenHash,
        expiresAt: effectiveExpiresAt.toISOString(),
      },
    };
  }

  async changePassword(input: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
    now?: Date;
  }): Promise<void> {
    const now = input.now ?? new Date();
    if (!input.currentPassword || !input.newPassword) {
      throw new AppError(
        'INVALID_INPUT',
        'Current password and new password are required.',
        400
      );
    }
    if (input.newPassword.length < 8 || input.newPassword.length > 128) {
      throw new AppError(
        'INVALID_INPUT',
        'New password must be between 8 and 128 characters.',
        400
      );
    }
    if (input.newPassword !== input.confirmPassword) {
      throw new AppError(
        'PASSWORDS_DO_NOT_MATCH',
        'New password and confirmation password do not match.',
        400
      );
    }
    if (input.newPassword === input.currentPassword) {
      throw new AppError(
        'INVALID_INPUT',
        'New password must differ from current password.',
        400
      );
    }

    const userRow = this.repo.findPasswordHashByUserId
      ? await this.repo.findPasswordHashByUserId(input.userId)
      : null;
    const valid = await verifyPassword(
      input.currentPassword,
      userRow?.passwordHash ?? TIMING_EQUALIZATION_DUMMY_HASH
    );
    if (!userRow || !valid) {
      throw new InvalidCredentialsError('Current password is incorrect.');
    }

    const nextHash = await hashPassword(input.newPassword);
    await this.repo.updatePasswordHash(input.userId, nextHash, now);
    await this.repo.clearMustResetPassword?.(input.userId, now);
    await this.repo.revokeAllUserSessions(input.userId, now);
  }

  async logout(sessionId: string): Promise<void> {
    await this.repo.revokeSession(sessionId, new Date());
  }
}
