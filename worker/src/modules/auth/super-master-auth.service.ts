import {
  hashPassword,
  needsPasswordRehash,
  TIMING_EQUALIZATION_DUMMY_HASH,
  verifyPassword,
} from '@worker/security/password';
import type { LoginRateLimiter } from '@worker/security/rate-limiter';
import {
  generateOpaqueToken,
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_TOUCH_INTERVAL_SECONDS,
  SESSION_TTL_SECONDS,
  sha256Hex,
} from '@worker/security/session';
import type {
  AuthenticatedPlatformSession,
  WorkerEnv,
} from '@worker/types/context';
import {
  BootstrapStateError,
  InvalidCredentialsError,
  MissingConfigurationError,
  RateLimitExceededError,
  UnauthenticatedError,
} from '@worker/types/errors';
import type { PlatformAuthRepository } from './platform-auth.repository';

export interface SuperMasterBootstrapResult {
  readonly outcome: 'CREATED' | 'ALREADY_INITIALIZED';
  readonly userId: string;
}

export interface SuperMasterLoginResult {
  readonly session: AuthenticatedPlatformSession;
  readonly rawSessionToken: string;
  readonly csrfToken: string;
}

export async function deriveCsrfTokenFromSession(
  rawSessionToken: string
): Promise<string> {
  return sha256Hex(`csrf:${rawSessionToken}`);
}

/**
 * Hardened Super Master authentication & one-time idempotent bootstrap service.
 *
 * Security Invariants:
 * - Database `password_hash` is the sole authentication source of truth after bootstrap.
 * - Legacy v1 hashes (`pbkdf2_sha256`) are transparently upgraded to v2 (`pbkdf2_sha512`) on login.
 * - Timing equalization runs PBKDF2 even when the email is absent.
 * - Brute-force throttling uses bounded temporary cooldowns (no permanent lockout DoS).
 */
export class SuperMasterAuthService {
  constructor(
    private readonly repo: PlatformAuthRepository,
    private readonly rateLimiter?: LoginRateLimiter
  ) {}

  async bootstrapFromEnv(
    env: Pick<WorkerEnv, 'SUPER_MASTER_EMAIL' | 'SUPER_MASTER_PASSWORD'>,
    auditContext: { requestId?: string; sourceIp?: string | null } = {}
  ): Promise<SuperMasterBootstrapResult> {
    const existing = await this.repo.findSuperMaster();
    if (existing) {
      if (existing.status !== 'ACTIVE' || !existing.passwordHash) {
        await this.repo.recordAuditEvent({
          actorPlatformUserId: existing.id,
          actorType: 'SYSTEM',
          action: 'SUPER_MASTER_BOOTSTRAP_REJECTED_STATE',
          targetEntity: 'platform_users',
          targetEntityId: existing.id,
          requestId: auditContext.requestId ?? null,
          sourceIp: auditContext.sourceIp ?? null,
          metadata: { status: existing.status },
        });
        throw new BootstrapStateError(
          'Existing Super Master account is not in an active, valid state.'
        );
      }

      await this.repo.recordAuditEvent({
        actorPlatformUserId: existing.id,
        actorType: 'SYSTEM',
        action: 'SUPER_MASTER_BOOTSTRAP_SKIPPED_EXISTS',
        targetEntity: 'platform_users',
        targetEntityId: existing.id,
        requestId: auditContext.requestId ?? null,
        sourceIp: auditContext.sourceIp ?? null,
      });

      return {
        outcome: 'ALREADY_INITIALIZED',
        userId: existing.id,
      };
    }

    const rawEmail = env.SUPER_MASTER_EMAIL?.trim();
    if (!rawEmail) {
      throw new MissingConfigurationError(
        'Missing required bootstrap variable: SUPER_MASTER_EMAIL.'
      );
    }

    const rawPassword = env.SUPER_MASTER_PASSWORD;
    if (!rawPassword || !rawPassword.trim()) {
      throw new MissingConfigurationError(
        'Missing required bootstrap variable: SUPER_MASTER_PASSWORD.'
      );
    }

    const normalizedEmail = rawEmail.toLowerCase();
    const passwordHash = await hashPassword(rawPassword);

    try {
      const created = await this.repo.createSuperMasterUser({
        email: normalizedEmail,
        fullName: 'Super Master',
        passwordHash,
      });

      await this.repo.recordAuditEvent({
        actorPlatformUserId: created.id,
        actorType: 'SYSTEM',
        action: 'SUPER_MASTER_BOOTSTRAPPED',
        targetEntity: 'platform_users',
        targetEntityId: created.id,
        requestId: auditContext.requestId ?? null,
        sourceIp: auditContext.sourceIp ?? null,
      });

      return {
        outcome: 'CREATED',
        userId: created.id,
      };
    } catch {
      const racedExisting = await this.repo.findSuperMaster();
      if (
        racedExisting &&
        racedExisting.status === 'ACTIVE' &&
        racedExisting.passwordHash
      ) {
        return {
          outcome: 'ALREADY_INITIALIZED',
          userId: racedExisting.id,
        };
      }
      throw new BootstrapStateError();
    }
  }

  async login(input: {
    email: string;
    password: string;
    issuedHost: string;
    requestId?: string;
    userAgent?: string | null;
    ipAddress?: string | null;
    now?: Date;
  }): Promise<SuperMasterLoginResult> {
    const now = input.now ?? new Date();
    const normalizedEmail = input.email.trim().toLowerCase();

    if (!normalizedEmail || !input.password) {
      throw new InvalidCredentialsError();
    }

    const throttleTarget = {
      scope: 'platform',
      ipAddress: input.ipAddress ?? null,
      identifier: normalizedEmail,
    };

    try {
      await this.rateLimiter?.assertAllowed(throttleTarget, now);
    } catch (error) {
      if (error instanceof RateLimitExceededError) {
        await this.repo.recordAuditEvent({
          actorPlatformUserId: null,
          actorType: 'SYSTEM',
          action: 'SUPER_MASTER_LOGIN_RATE_LIMITED',
          targetEntity: 'auth_rate_limits',
          requestId: input.requestId ?? null,
          sourceIp: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          metadata: { retryAfterSeconds: error.retryAfterSeconds },
        });
      }
      throw error;
    }

    const user = await this.repo.findUserByEmail(normalizedEmail);
    const isActiveAccount = Boolean(
      user && user.role === 'SUPER_MASTER' && user.status === 'ACTIVE'
    );

    // Always execute PBKDF2 verification to eliminate email-enumeration timing leaks.
    const validPassword = await verifyPassword(
      input.password,
      isActiveAccount ? user!.passwordHash : TIMING_EQUALIZATION_DUMMY_HASH
    );

    if (!isActiveAccount || !validPassword || !user) {
      const failureResult = await this.rateLimiter?.recordFailure(
        throttleTarget,
        now
      );
      await this.repo.recordAuditEvent({
        actorPlatformUserId: user?.id ?? null,
        actorType: 'SYSTEM',
        action: 'SUPER_MASTER_LOGIN_FAILED',
        targetEntity: 'platform_users',
        targetEntityId: user?.id ?? null,
        requestId: input.requestId ?? null,
        sourceIp: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        metadata: {
          reason: isActiveAccount
            ? 'invalid_password'
            : 'account_missing_or_inactive',
          ...(failureResult?.lockedUntil
            ? { temporaryCooldownUntil: failureResult.lockedUntil.toISOString() }
            : {}),
        },
      });
      throw new InvalidCredentialsError();
    }

    await this.rateLimiter?.recordSuccess(throttleTarget);

    // Transparently upgrade legacy password hashes (e.g., v1 -> v2 PBKDF2-SHA512).
    if (needsPasswordRehash(user.passwordHash)) {
      const upgradedHash = await hashPassword(input.password);
      await this.repo.updatePasswordHash(user.id, upgradedHash, now);
      await this.repo.recordAuditEvent({
        actorPlatformUserId: user.id,
        actorType: 'SYSTEM',
        action: 'PASSWORD_HASH_UPGRADED',
        targetEntity: 'platform_users',
        targetEntityId: user.id,
        requestId: input.requestId ?? null,
        sourceIp: input.ipAddress ?? null,
        metadata: { targetVersion: 'v2_pbkdf2_sha512' },
      });
    }

    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
    const rawSessionToken = generateOpaqueToken(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const csrfToken = await deriveCsrfTokenFromSession(rawSessionToken);
    const csrfTokenHash = await sha256Hex(csrfToken);

    const createdSession = await this.repo.createSession({
      platformUserId: user.id,
      tokenHash,
      csrfTokenHash,
      issuedHost: input.issuedHost,
      userAgent: input.userAgent ?? null,
      ipAddress: input.ipAddress ?? null,
      expiresAt,
    });

    await this.repo.updateLastLogin(user.id, now);
    await this.repo.recordAuditEvent({
      actorPlatformUserId: user.id,
      actorType: 'SUPER_MASTER',
      action: 'SUPER_MASTER_LOGIN_SUCCESS',
      targetEntity: 'platform_sessions',
      targetEntityId: createdSession.id,
      requestId: input.requestId ?? null,
      sourceIp: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });

    return {
      rawSessionToken,
      csrfToken,
      session: {
        sessionId: createdSession.id,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: 'SUPER_MASTER',
        issuedHost: input.issuedHost,
        csrfTokenHash,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  async verifySession(
    rawSessionToken: string | undefined,
    canonicalHost: string,
    now: Date = new Date()
  ): Promise<{ session: AuthenticatedPlatformSession; csrfToken: string }> {
    if (!rawSessionToken) {
      throw new UnauthenticatedError();
    }

    const tokenHash = await sha256Hex(rawSessionToken);
    const record = await this.repo.findActiveSessionByTokenHash(tokenHash, now);

    if (
      !record ||
      record.userStatus !== 'ACTIVE' ||
      record.role !== 'SUPER_MASTER' ||
      record.issuedHost !== canonicalHost
    ) {
      throw new UnauthenticatedError('Session is invalid or expired.');
    }

    const idleAgeSeconds =
      (now.getTime() - record.lastSeenAt.getTime()) / 1000;
    if (idleAgeSeconds > SESSION_IDLE_TIMEOUT_SECONDS) {
      await this.repo.revokeSession(record.sessionId, now);
      throw new UnauthenticatedError('Session expired due to inactivity.');
    }

    if (idleAgeSeconds >= SESSION_TOUCH_INTERVAL_SECONDS) {
      await this.repo.touchSession(record.sessionId, now);
    }

    const csrfToken = await deriveCsrfTokenFromSession(rawSessionToken);

    return {
      csrfToken,
      session: {
        sessionId: record.sessionId,
        userId: record.userId,
        email: record.email,
        fullName: record.fullName,
        role: 'SUPER_MASTER',
        issuedHost: record.issuedHost,
        csrfTokenHash: record.csrfTokenHash,
        expiresAt: record.expiresAt.toISOString(),
      },
    };
  }

  async logout(input: {
    sessionId: string;
    userId: string;
    requestId?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<void> {
    await this.repo.revokeSession(input.sessionId, new Date());
    await this.repo.recordAuditEvent({
      actorPlatformUserId: input.userId,
      actorType: 'SUPER_MASTER',
      action: 'SUPER_MASTER_LOGOUT',
      targetEntity: 'platform_sessions',
      targetEntityId: input.sessionId,
      requestId: input.requestId ?? null,
      sourceIp: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });
  }
}
