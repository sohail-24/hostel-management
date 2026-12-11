import { eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import { authRateLimits } from '@worker/database/control/schema';
import type { HostelDatabase } from '@worker/database/hostel/client';
import { hostelAuthRateLimits } from '@worker/database/hostel/schema';
import { sha256Hex } from '@worker/security/session';
import { RateLimitExceededError } from '@worker/types/errors';

export interface RateLimitBucket {
  readonly bucketKey: string;
  readonly failureCount: number;
  readonly firstFailedAt: Date;
  readonly lastFailedAt: Date;
  readonly lockedUntil: Date | null;
}

export interface RateLimitStore {
  getBucket(bucketKey: string): Promise<RateLimitBucket | null>;
  upsertBucket(bucket: RateLimitBucket, now: Date): Promise<void>;
  deleteBucket(bucketKey: string): Promise<void>;
}

export class DrizzleControlRateLimitStore implements RateLimitStore {
  constructor(private readonly controlDb: ControlDatabase) {}

  async getBucket(bucketKey: string): Promise<RateLimitBucket | null> {
    const rows = await this.controlDb
      .select({
        bucketKey: authRateLimits.bucketKey,
        failureCount: authRateLimits.failureCount,
        firstFailedAt: authRateLimits.firstFailedAt,
        lastFailedAt: authRateLimits.lastFailedAt,
        lockedUntil: authRateLimits.lockedUntil,
      })
      .from(authRateLimits)
      .where(eq(authRateLimits.bucketKey, bucketKey))
      .limit(1);

    return rows[0] ?? null;
  }

  async upsertBucket(bucket: RateLimitBucket, now: Date): Promise<void> {
    await this.controlDb
      .insert(authRateLimits)
      .values({
        bucketKey: bucket.bucketKey,
        failureCount: bucket.failureCount,
        firstFailedAt: bucket.firstFailedAt,
        lastFailedAt: bucket.lastFailedAt,
        lockedUntil: bucket.lockedUntil,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: authRateLimits.bucketKey,
        set: {
          failureCount: bucket.failureCount,
          firstFailedAt: bucket.firstFailedAt,
          lastFailedAt: bucket.lastFailedAt,
          lockedUntil: bucket.lockedUntil,
          updatedAt: now,
        },
      });
  }

  async deleteBucket(bucketKey: string): Promise<void> {
    await this.controlDb
      .delete(authRateLimits)
      .where(eq(authRateLimits.bucketKey, bucketKey));
  }
}

export class DrizzleHostelRateLimitStore implements RateLimitStore {
  constructor(private readonly hostelDb: HostelDatabase) {}

  async getBucket(bucketKey: string): Promise<RateLimitBucket | null> {
    const rows = await this.hostelDb
      .select({
        bucketKey: hostelAuthRateLimits.bucketKey,
        failureCount: hostelAuthRateLimits.failureCount,
        firstFailedAt: hostelAuthRateLimits.firstFailedAt,
        lastFailedAt: hostelAuthRateLimits.lastFailedAt,
        lockedUntil: hostelAuthRateLimits.lockedUntil,
      })
      .from(hostelAuthRateLimits)
      .where(eq(hostelAuthRateLimits.bucketKey, bucketKey))
      .limit(1);

    return rows[0] ?? null;
  }

  async upsertBucket(bucket: RateLimitBucket, now: Date): Promise<void> {
    await this.hostelDb
      .insert(hostelAuthRateLimits)
      .values({
        bucketKey: bucket.bucketKey,
        failureCount: bucket.failureCount,
        firstFailedAt: bucket.firstFailedAt,
        lastFailedAt: bucket.lastFailedAt,
        lockedUntil: bucket.lockedUntil,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: hostelAuthRateLimits.bucketKey,
        set: {
          failureCount: bucket.failureCount,
          firstFailedAt: bucket.firstFailedAt,
          lastFailedAt: bucket.lastFailedAt,
          lockedUntil: bucket.lockedUntil,
          updatedAt: now,
        },
      });
  }

  async deleteBucket(bucketKey: string): Promise<void> {
    await this.hostelDb
      .delete(hostelAuthRateLimits)
      .where(eq(hostelAuthRateLimits.bucketKey, bucketKey));
  }
}

const WINDOW_MS = 15 * 60 * 1000; // 15-minute sliding window
const IP_FAILURE_THRESHOLD = 20;
const IP_COOLDOWN_MS = 15 * 60 * 1000;

function computeAccountCooldownMs(failureCount: number): number {
  if (failureCount >= 12) return 15 * 60 * 1000; // 15 min max cap
  if (failureCount >= 8) return 2 * 60 * 1000; // 2 min
  if (failureCount >= 5) return 30 * 1000; // 30 sec
  return 0;
}

/**
 * Sliding-window login brute-force protector with progressive temporary cooldowns.
 * Never permanently locks any user account via unauthenticated requests.
 */
export class LoginRateLimiter {
  constructor(private readonly store: RateLimitStore) {}

  private async buildKeys(input: {
    scope: string;
    ipAddress?: string | null;
    identifier: string;
  }): Promise<{ ipKey: string; accountIpKey: string }> {
    const normalizedIp = (input.ipAddress ?? 'unknown-ip').trim() || 'unknown-ip';
    const normalizedId = input.identifier.trim().toLowerCase() || 'empty-id';

    const ipHash = (await sha256Hex(normalizedIp)).slice(0, 32);
    const idHash = (await sha256Hex(`${input.scope}:${normalizedId}`)).slice(0, 32);

    return {
      ipKey: `ip:${input.scope}:${ipHash}`,
      accountIpKey: `acct:${input.scope}:${ipHash}:${idHash}`,
    };
  }

  async assertAllowed(
    input: { scope: string; ipAddress?: string | null; identifier: string },
    now: Date = new Date()
  ): Promise<void> {
    const { ipKey, accountIpKey } = await this.buildKeys(input);

    for (const key of [ipKey, accountIpKey]) {
      const bucket = await this.store.getBucket(key);
      if (bucket?.lockedUntil && bucket.lockedUntil.getTime() > now.getTime()) {
        const retrySeconds =
          (bucket.lockedUntil.getTime() - now.getTime()) / 1000;
        throw new RateLimitExceededError(retrySeconds);
      }
    }
  }

  async recordFailure(
    input: { scope: string; ipAddress?: string | null; identifier: string },
    now: Date = new Date()
  ): Promise<{ lockedUntil: Date | null; failureCount: number }> {
    const { ipKey, accountIpKey } = await this.buildKeys(input);

    // 1. Update IP-wide bucket.
    const existingIp = await this.store.getBucket(ipKey);
    const ipWindowExpired =
      !existingIp || now.getTime() - existingIp.firstFailedAt.getTime() > WINDOW_MS;
    const ipFailureCount = ipWindowExpired ? 1 : existingIp.failureCount + 1;
    const ipLockedUntil =
      ipFailureCount >= IP_FAILURE_THRESHOLD
        ? new Date(now.getTime() + IP_COOLDOWN_MS)
        : null;

    await this.store.upsertBucket(
      {
        bucketKey: ipKey,
        failureCount: ipFailureCount,
        firstFailedAt: ipWindowExpired ? now : existingIp.firstFailedAt,
        lastFailedAt: now,
        lockedUntil: ipLockedUntil,
      },
      now
    );

    // 2. Update account+IP progressive cooldown bucket.
    const existingAcct = await this.store.getBucket(accountIpKey);
    const acctWindowExpired =
      !existingAcct ||
      now.getTime() - existingAcct.firstFailedAt.getTime() > WINDOW_MS;
    const acctFailureCount = acctWindowExpired
      ? 1
      : existingAcct.failureCount + 1;
    const cooldownMs = computeAccountCooldownMs(acctFailureCount);
    const acctLockedUntil =
      cooldownMs > 0 ? new Date(now.getTime() + cooldownMs) : null;

    await this.store.upsertBucket(
      {
        bucketKey: accountIpKey,
        failureCount: acctFailureCount,
        firstFailedAt: acctWindowExpired ? now : existingAcct.firstFailedAt,
        lastFailedAt: now,
        lockedUntil: acctLockedUntil,
      },
      now
    );

    return {
      lockedUntil: acctLockedUntil ?? ipLockedUntil,
      failureCount: acctFailureCount,
    };
  }

  async recordSuccess(input: {
    scope: string;
    ipAddress?: string | null;
    identifier: string;
  }): Promise<void> {
    const { accountIpKey } = await this.buildKeys(input);
    await this.store.deleteBucket(accountIpKey);
  }
}
