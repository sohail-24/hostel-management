import { describe, expect, it } from 'vitest';
import {
  assertValidSecretReference,
  UnconfiguredSecretProvider,
} from '@worker/modules/secrets';
import { sanitizeSensitiveText } from '@worker/security/error-sanitizer';
import {
  PlaneIsolationError,
  SecretUnavailableError,
} from '@worker/types/errors';

describe('SecretProvider foundation', () => {
  it('fails closed when unconfigured for both global and hostel secrets', async () => {
    const provider = new UnconfiguredSecretProvider();
    expect(provider.isConfigured()).toBe(false);
    expect(provider.modeName).toBe('unconfigured');

    await expect(
      provider.getGlobalSecret({
        scope: 'GLOBAL',
        kind: 'GOOGLE_OAUTH',
        referenceKey: 'global/google-oauth',
      })
    ).rejects.toBeInstanceOf(SecretUnavailableError);

    await expect(
      provider.getHostelSecret({
        scope: 'HOSTEL',
        hostelId: 'hostel-a',
        kind: 'NEON_DATABASE_URL',
        referenceKey: 'hostel/hostel-a/neon-url',
      })
    ).rejects.toBeInstanceOf(SecretUnavailableError);
  });

  it('rejects empty secret references or missing hostel scope IDs', () => {
    expect(() =>
      assertValidSecretReference({
        scope: 'HOSTEL',
        hostelId: '',
        kind: 'RAZORPAY_STUDENT_FEES',
        referenceKey: 'hostel/a/razorpay',
      })
    ).toThrow(PlaneIsolationError);

    expect(() =>
      assertValidSecretReference({
        scope: 'GLOBAL',
        kind: 'WHATSAPP_BUSINESS',
        referenceKey: '   ',
      })
    ).toThrow(PlaneIsolationError);
  });

  it('sanitizes PostgreSQL URLs, bearer tokens, and Razorpay/Resend keys', () => {
    const raw =
      'Failed connecting to postgres://admin:pass@db.neon.tech/app with Bearer tok123 and rzp_live_abc123 and re_test_999';
    const cleaned = sanitizeSensitiveText(raw);

    expect(cleaned).not.toContain('pass@db.neon.tech');
    expect(cleaned).not.toContain('tok123');
    expect(cleaned).not.toContain('rzp_live_abc123');
    expect(cleaned).not.toContain('re_test_999');
  });
});
